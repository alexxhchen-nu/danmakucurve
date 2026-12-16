"""软概率/硬标签比例校准、温度缩放与置信区间估计（纯 Python 标准库 + numpy，无 scipy 依赖）。

支持四类方法：
  - hard_matrix : 基于验证集 M_hard 混淆矩阵的单形约束反演（仅用于硬标签计数占比）
  - soft_matrix : 基于验证集 M_soft 软混淆矩阵的单形约束反演（仅用于软概率均值）
  - temperature : 纯 numpy 拟合温度缩放 T > 0 后的软概率均值
  - soft_avg    : 直接软概率分箱均值 + Bootstrap/Wilson 置信区间
"""
import csv
import json
import math
import os

import numpy as np

from danmakucurve.analytics.curve import _fmt_mmss, _resolve_taxonomy_meta, resolve_bin_sec


VALID_METHODS = ("hard_matrix", "soft_matrix", "temperature", "soft_avg")


def _normal_z(ci_level):
    """常用置信水平双侧标准正态分位数，无需 scipy。"""
    if not (0.0 < ci_level < 1.0):
        raise ValueError(f"ci_level 必须在 (0, 1) 之间，当前为: {ci_level!r}")
    table = {
        0.80: 1.2815515655,
        0.90: 1.6448536269,
        0.95: 1.9599639845,
        0.99: 2.5758293035,
    }
    for k, z in table.items():
        if abs(ci_level - k) < 1e-6:
            return z
    # Acklam 有理近似求正态逆 CDF
    p = 0.5 + ci_level / 2.0
    a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02,
         1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00]
    b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02,
         6.680131188771972e+01, -1.328068155288572e+01]
    c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00,
         -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00]
    d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00,
         3.754408661907416e+00]
    plow = 0.02425
    phigh = 1.0 - plow
    if p < plow:
        q = math.sqrt(-2.0 * math.log(p))
        return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1.0)
    if p <= phigh:
        q = p - 0.5
        r = q * q
        return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1.0)
    q = math.sqrt(-2.0 * math.log(1.0 - p))
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1.0)


def wilson_ci(p, n, ci_level=0.95):
    """Wilson score 区间，适用于小样本或解析置信区间。"""
    if n <= 0:
        return None, None
    z = _normal_z(ci_level)
    z2 = z * z
    denom = 1.0 + z2 / n
    center = (p + z2 / (2.0 * n)) / denom
    half = (z * math.sqrt((p * (1.0 - p) + z2 / (4.0 * n)) / n)) / denom
    return max(0.0, center - half), min(1.0, center + half)


def project_simplex(v):
    """Duchi et al. (2008) 欧几里得单形投影：保证 pi >= 0 且 sum(pi) == 1.0。"""
    arr = np.asarray(v, dtype=np.float64)
    k = arr.shape[0]
    if k == 0:
        return arr
    u = np.sort(arr)[::-1]
    cssv = np.cumsum(u) - 1.0
    ind = np.arange(1, k + 1, dtype=np.float64)
    cond = u - cssv / ind > 0
    if not np.any(cond):
        return np.full(k, 1.0 / k, dtype=np.float64)
    rho = int(np.nonzero(cond)[0][-1])
    theta = cssv[rho] / float(rho + 1)
    w = np.maximum(arr - theta, 0.0)
    s = float(w.sum())
    return (w / s) if s > 0 else np.full(k, 1.0 / k, dtype=np.float64)


def _prepare_simplex_solver(M):
    M_arr = np.asarray(M, dtype=np.float64)
    if M_arr.shape[1] == 0:
        return M_arr, None, 0.0
    MtM = M_arr.T @ M_arr
    eigvals = np.linalg.eigvalsh(MtM)
    L = float(max(eigvals[-1], 1e-12))
    step = 1.0 / L
    return M_arr, MtM, step


def solve_simplex_calibration(M, p_hat, tol=1e-9, max_iter=2000, _precomputed=None):
    """单形约束二次规划：min_{pi in Delta_K} 0.5 * ||M @ pi - p_hat||_2^2（纯 numpy 投影梯度）。"""
    if _precomputed is not None:
        M_arr, MtM, step = _precomputed
    else:
        M_arr, MtM, step = _prepare_simplex_solver(M)
    y = np.asarray(p_hat, dtype=np.float64)
    k = M_arr.shape[1]
    if k == 0:
        return np.array([], dtype=np.float64)

    Mty = M_arr.T @ y

    pi = project_simplex(y)
    for _ in range(max_iter):
        grad = MtM @ pi - Mty
        pi_next = project_simplex(pi - step * grad)
        if float(np.linalg.norm(pi_next - pi, ord=1)) < tol:
            pi = pi_next
            break
        pi = pi_next
    # 最终数值清洗，确保严格位于单形内
    pi = np.clip(pi, 0.0, 1.0)
    s = float(pi.sum())
    return (pi / s) if s > 0 else np.full(k, 1.0 / k, dtype=np.float64)


def fit_temperature(probs_matrix, gold_indices, t_min=0.05, t_max=10.0):
    """纯 numpy 温度缩放拟合：最小化验证集 NLL，返回最优 T > 0。"""
    P = np.asarray(probs_matrix, dtype=np.float64)
    y = np.asarray(gold_indices, dtype=np.int64)
    if P.ndim != 2 or P.shape[0] == 0 or P.shape[0] != y.shape[0]:
        raise ValueError("probs_matrix 与 gold_indices 形状非法或为空")
    if not np.all(np.isfinite(P)):
        raise ValueError("probs_matrix 包含 NaN 或 Inf 概率值")
    P = np.maximum(P, 0.0)
    row_sums = P.sum(axis=1, keepdims=True)
    safe_sums = np.where(row_sums > 0, row_sums, 1.0)
    P = np.where(row_sums > 0, P / safe_sums, 1.0 / P.shape[1])
    log_p = np.log(np.clip(P, 1e-12, 1.0))

    def _nll(T):
        scaled = log_p / float(T)
        scaled = scaled - np.max(scaled, axis=1, keepdims=True)
        lse = np.log(np.sum(np.exp(scaled), axis=1))
        gold_logits = scaled[np.arange(len(y)), y]
        return float(np.mean(lse - gold_logits))

    grid = np.geomspace(t_min, t_max, 40)
    losses = [_nll(t) for t in grid]
    best_i = int(np.argmin(losses))
    lo = float(grid[max(0, best_i - 1)])
    hi = float(grid[min(len(grid) - 1, best_i + 1)])

    # 黄金分割精细搜索
    phi = (math.sqrt(5.0) - 1.0) / 2.0
    for _ in range(40):
        c = hi - phi * (hi - lo)
        d = lo + phi * (hi - lo)
        if _nll(c) < _nll(d):
            hi = d
        else:
            lo = c
    return float((lo + hi) / 2.0)


def apply_temperature(probs_dict, labels, temperature):
    """对单条概率字典施加温度缩放 T > 0 并重新归一。"""
    if temperature <= 0 or not math.isfinite(temperature):
        raise ValueError(f"temperature 必须为正有限数，当前为: {temperature!r}")
    raw_vec = np.array([float(probs_dict.get(l, 0.0)) for l in labels], dtype=np.float64)
    if not np.all(np.isfinite(raw_vec)):
        raise ValueError("probs_dict 包含 NaN 或 Inf 概率值")
    vec = np.maximum(raw_vec, 1e-12)
    scaled = np.log(vec) / float(temperature)
    scaled = scaled - np.max(scaled)
    exps = np.exp(scaled)
    norm = exps / float(np.sum(exps))
    return {lab: float(p) for lab, p in zip(labels, norm)}


def build_calibration_matrix(
    val_report,
    labels,
    method="hard_matrix",
    min_support=30,
    max_cond=1e4,
    allow_degenerate=False,
):
    """从 validate.py 评测报告构造列归一化校准矩阵 M（M[pred_j, gold_k]），并执行退化护栏检查。"""
    if val_report is None:
        raise ValueError(f"校准方法 {method!r} 需要提供验证报告 val_report")

    rep_labels = val_report.get("labels")
    if rep_labels is not None and list(rep_labels) != list(labels):
        raise ValueError(f"验证报告标签顺序 {rep_labels} 与当前标签体系 {list(labels)} 不一致")

    axis = val_report.get("matrix_axis", "gold_by_pred")
    if axis != "gold_by_pred":
        raise ValueError(f"不支持的混淆矩阵轴约定 matrix_axis={axis!r}（仅支持 'gold_by_pred'）")

    warnings = []
    n_eval = int(val_report.get("n_evaluated", 0))
    if n_eval < int(min_support):
        msg = f"验证集有效样本数 {n_eval} 低于最小支持度阈值 min_support={min_support}"
        if not allow_degenerate:
            raise ValueError(msg)
        warnings.append(msg)
        return None, warnings

    cm_hard = val_report.get("confusion_matrix_hard")
    if cm_hard is None:
        raise ValueError("验证报告缺少 confusion_matrix_hard")
    cm_hard_arr = np.asarray(cm_hard, dtype=np.float64)
    supports = cm_hard_arr.sum(axis=1)
    zero_classes = [labels[i] for i, s in enumerate(supports) if s <= 0]
    if zero_classes:
        msg = f"验证集存在零支持度类别 {zero_classes}，无法安全反演校准矩阵"
        if not allow_degenerate:
            raise ValueError(msg)
        warnings.append(msg)
        return None, warnings

    if method == "hard_matrix":
        # M[j, k] = P(pred=j | gold=k)
        M = (cm_hard_arr / supports[:, None]).T
    elif method == "soft_matrix":
        cm_soft = val_report.get("confusion_matrix_soft")
        if cm_soft is None:
            raise ValueError("method='soft_matrix' 要求验证报告包含 confusion_matrix_soft，拒绝混用硬混淆矩阵")
        cm_soft_arr = np.asarray(cm_soft, dtype=np.float64)
        row_sums = cm_soft_arr.sum(axis=1)
        if np.any(row_sums <= 0):
            msg = "confusion_matrix_soft 存在全零行，无法归一化"
            if not allow_degenerate:
                raise ValueError(msg)
            warnings.append(msg)
            return None, warnings
        M = (cm_soft_arr / row_sums[:, None]).T
    else:
        raise ValueError(f"build_calibration_matrix 不支持 method={method!r}")

    cond = float(np.linalg.cond(M))
    if not math.isfinite(cond) or cond > float(max_cond):
        msg = f"校准矩阵条件数 cond(M)={cond:.2f} 超过阈值 max_cond={max_cond}，矩阵接近奇异"
        if not allow_degenerate:
            raise ValueError(msg)
        warnings.append(msg)
        return None, warnings

    return M, warnings


def calibrate_bins(
    labeled,
    probs=None,
    bin_sec=10,
    relative_progress=False,
    n_bins=20,
    taxonomy=None,
    method="soft_avg",
    val_report=None,
    temperature=None,
    ci_level=0.95,
    bootstrap_n=200,
    seed=42,
    min_support=30,
    max_cond=1e4,
    allow_degenerate=False,
    propagate_val_uncertainty=False,
):
    """分箱聚合、可选比例校准与可复现 Bootstrap/Wilson 置信区间估计。"""
    if method not in VALID_METHODS:
        raise ValueError(f"不支持的校准方法 {method!r}，可选: {VALID_METHODS}")
    if method in ("soft_matrix", "temperature", "soft_avg") and probs is None:
        raise ValueError(f"method={method!r} 需要提供逐条软概率 probs，不能混用硬标签输入")
    if probs is not None and len(probs) != len(labeled):
        raise ValueError(f"probs 长度 ({len(probs)}) 与 labeled ({len(labeled)}) 不一致")
    if relative_progress and (isinstance(n_bins, bool) or not isinstance(n_bins, int) or n_bins < 1):
        raise ValueError(f"n_bins 必须是正整数，当前为: {n_bins!r}")
    for row in labeled:
        t = row[0]
        if isinstance(t, bool) or not isinstance(t, (int, float)) or not math.isfinite(t) or t < 0:
            raise ValueError(f"弹幕视频时间戳必须是非负有限数值，当前为: {t!r}")

    labels, _, _ = _resolve_taxonomy_meta(taxonomy)
    k = len(labels)
    lab_to_idx = {l: i for i, l in enumerate(labels)}

    duration_sec = max((r[0] for r in labeled), default=0.0)
    if relative_progress:
        actual_bin_sec = None
        num_bins = int(n_bins)
        step = 100.0 / num_bins
        bin_starts = [i * step for i in range(num_bins)]
        bin_labels = [f"{i * step:.0f}%–{min(100.0, (i + 1) * step):.0f}%" for i in range(num_bins)]
        buckets = [[] for _ in range(num_bins)]
        for idx_r, row in enumerate(labeled):
            b = 0 if duration_sec <= 0 else min(int((row[0] / duration_sec) * num_bins), num_bins - 1)
            buckets[b].append(idx_r)
    else:
        actual_bin_sec, _ = resolve_bin_sec(labeled, bin_sec=bin_sec, duration=duration_sec)
        num_bins = int(duration_sec // actual_bin_sec) + 1
        bin_starts = [i * actual_bin_sec for i in range(num_bins)]
        bin_labels = [f"{_fmt_mmss(s)}–{_fmt_mmss(s + actual_bin_sec)}" for s in bin_starts]
        buckets = [[] for _ in range(num_bins)]
        for idx_r, row in enumerate(labeled):
            b = min(int(row[0] // actual_bin_sec), num_bins - 1)
            buckets[b].append(idx_r)

    M = None
    warnings = []
    if method in ("hard_matrix", "soft_matrix"):
        M, warnings = build_calibration_matrix(
            val_report,
            labels,
            method=method,
            min_support=min_support,
            max_cond=max_cond,
            allow_degenerate=allow_degenerate,
        )
    precomputed_M = _prepare_simplex_solver(M) if M is not None else None

    eff_temp = 1.0
    if method == "temperature":
        if temperature is not None:
            eff_temp = float(temperature)
        elif val_report is not None and val_report.get("temperature") is not None:
            eff_temp = float(val_report["temperature"])
        else:
            raise ValueError(
                "method='temperature' 需要显式提供 temperature 参数，或提供包含 'temperature' 字段的 val_report"
            )
        if not math.isfinite(eff_temp) or eff_temp <= 0:
            raise ValueError(f"temperature 必须为正有限数，当前为: {eff_temp!r}")

    # 预构每条观测向量 (N, K)
    obs = np.zeros((len(labeled), k), dtype=np.float64)
    if method == "hard_matrix":
        for i, row in enumerate(labeled):
            lab = row[2]
            if lab in lab_to_idx:
                obs[i, lab_to_idx[lab]] = 1.0
    else:
        for i, p_dict in enumerate(probs):
            raw_vec = np.array([float(p_dict.get(l, 0.0)) for l in labels], dtype=np.float64)
            if not np.all(np.isfinite(raw_vec)):
                raise ValueError("probs 包含 NaN 或 Inf 概率值")
            if method == "temperature":
                pd = apply_temperature(p_dict, labels, eff_temp)
                vec = np.array([max(float(pd.get(l, 0.0)), 0.0) for l in labels], dtype=np.float64)
            else:
                vec = np.maximum(raw_vec, 0.0)
            s = float(vec.sum())
            obs[i] = (vec / s) if s > 0 else np.full(k, 1.0 / k)

    rng = np.random.default_rng(int(seed))
    alpha_half = (1.0 - float(ci_level)) / 2.0
    cm_hard_val = (
        np.asarray(val_report["confusion_matrix_hard"], dtype=np.float64)
        if (propagate_val_uncertainty and val_report is not None and "confusion_matrix_hard" in val_report)
        else None
    )

    bins_out = []
    raw_series = {l: [] for l in labels}
    cal_series = {l: [] for l in labels}
    ci_low_series = {l: [] for l in labels}
    ci_high_series = {l: [] for l in labels}

    for b_idx, row_indices in enumerate(buckets):
        n_b = len(row_indices)
        is_sparse = n_b < 5
        if n_b == 0:
            raw_map = {l: 0.0 for l in labels}
            cal_map = {l: 0.0 for l in labels}
            lo_map = {l: None for l in labels}
            hi_map = {l: None for l in labels}
        else:
            sub = obs[row_indices]
            p_raw = np.mean(sub, axis=0)
            p_cal = (
                solve_simplex_calibration(M, p_raw, _precomputed=precomputed_M)
                if M is not None
                else p_raw.copy()
            )

            raw_map = {l: float(p_raw[j]) for j, l in enumerate(labels)}
            cal_map = {l: float(p_cal[j]) for j, l in enumerate(labels)}

            if int(bootstrap_n) > 0:
                reps = np.empty((int(bootstrap_n), k), dtype=np.float64)
                for r_i in range(int(bootstrap_n)):
                    idx_boot = rng.integers(0, n_b, size=n_b)
                    p_boot = np.mean(sub[idx_boot], axis=0)
                    if M is not None and cm_hard_val is not None and method == "hard_matrix":
                        cm_b = np.zeros_like(cm_hard_val)
                        for row_k in range(k):
                            cnt_k = int(round(cm_hard_val[row_k].sum()))
                            probs_k = cm_hard_val[row_k] / cnt_k
                            cm_b[row_k] = rng.multinomial(cnt_k, probs_k)
                        M_use = (cm_b / cm_b.sum(axis=1, keepdims=True)).T
                        reps[r_i] = solve_simplex_calibration(M_use, p_boot)
                    elif M is not None:
                        reps[r_i] = solve_simplex_calibration(M, p_boot, _precomputed=precomputed_M)
                    else:
                        reps[r_i] = p_boot
                lo_vec = np.clip(np.quantile(reps, alpha_half, axis=0), 0.0, 1.0)
                hi_vec = np.clip(np.quantile(reps, 1.0 - alpha_half, axis=0), 0.0, 1.0)
                lo_map = {l: float(lo_vec[j]) for j, l in enumerate(labels)}
                hi_map = {l: float(hi_vec[j]) for j, l in enumerate(labels)}
            else:
                lo_map = {}
                hi_map = {}
                for j, l in enumerate(labels):
                    lo_v, hi_v = wilson_ci(float(p_cal[j]), n_b, ci_level=ci_level)
                    lo_map[l] = lo_v
                    hi_map[l] = hi_v

        for l in labels:
            raw_series[l].append(raw_map[l])
            cal_series[l].append(cal_map[l])
            ci_low_series[l].append(lo_map[l])
            ci_high_series[l].append(hi_map[l])

        bins_out.append({
            "bin_index": b_idx,
            "start": bin_starts[b_idx],
            "bin_label": bin_labels[b_idx],
            "n": n_b,
            "is_sparse": is_sparse,
            "raw": raw_map,
            "calibrated": cal_map,
            "ci_low": lo_map,
            "ci_high": hi_map,
        })

    return {
        "method": method,
        "labels": labels,
        "bin_sec": actual_bin_sec,
        "relative_progress": bool(relative_progress),
        "n_bins": len(bin_starts),
        "starts": bin_starts,
        "ci_level": float(ci_level),
        "bootstrap_n": int(bootstrap_n),
        "seed": int(seed),
        "warnings": warnings,
        "bins": bins_out,
        "raw_series": raw_series,
        "calibrated_series": cal_series,
        "ci_low_series": ci_low_series,
        "ci_high_series": ci_high_series,
    }


def write_bin_stats_csv(path, cal_result):
    """写出 UTF-8 with BOM 的分箱校准统计表 bin_stats.csv（空箱 CI 写空字符串 ""）。"""
    parent = os.path.dirname(os.path.abspath(path))
    if parent:
        os.makedirs(parent, exist_ok=True)
    labels = cal_result["labels"]
    header = ["bin_index", "bin_label", "n", "is_sparse"]
    for l in labels:
        header.extend([f"raw_{l}", f"cal_{l}", f"ci_low_{l}", f"ci_high_{l}"])

    with open(path, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(header)
        for b in cal_result["bins"]:
            row = [b["bin_index"], b["bin_label"], b["n"], b["is_sparse"]]
            for l in labels:
                lo = b["ci_low"][l]
                hi = b["ci_high"][l]
                row.extend([
                    f"{b['raw'][l]:.6f}",
                    f"{b['calibrated'][l]:.6f}",
                    "" if lo is None else f"{lo:.6f}",
                    "" if hi is None else f"{hi:.6f}",
                ])
            w.writerow(row)
    return path


def write_calibrated_json(path, cal_result):
    """写出结构化校准曲线 calibrated_curve.json（空箱 CI 保持 JSON null/None）。"""
    parent = os.path.dirname(os.path.abspath(path))
    if parent:
        os.makedirs(parent, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(cal_result, f, ensure_ascii=False, indent=2)
        f.write("\n")
    return path
