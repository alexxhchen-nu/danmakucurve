"""按视频时间分段，统计每段各情绪条数或占比，画成 PNG。"""
import math
import os

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib import font_manager

from danmakucurve.nlp.label import LABELS

# SPEED 高对比双模主色（Retro Nectarine / Fresh Blue / Turquoise / Rage Red）
COLORS = {"开心": "#f17b1e", "惊讶": "#07a4f6", "感动": "#32b39b",
          "愤怒": "#f1280a", "无感": "#71717a"}
BAR = "#e1e8ee"  # 每段弹幕总数的底色（冷调浅灰）

_CJK = ["WenQuanYi Zen Hei", "Noto Sans CJK SC", "Noto Sans CJK JP", "Noto Sans SC", "PingFang SC",
        "Microsoft YaHei", "SimHei", "Heiti SC", "Source Han Sans SC"]


_CJK_FONT_CONFIGURED = None


def _set_cjk_font():
    global _CJK_FONT_CONFIGURED
    if _CJK_FONT_CONFIGURED is not None:
        return _CJK_FONT_CONFIGURED
    # Colab 装完 fonts-noto-cjk 后，matplotlib 还不认识，手动登记一下
    import glob
    for path in glob.glob("/usr/share/fonts/**/*CJK*", recursive=True):
        try:
            font_manager.fontManager.addfont(path)
        except Exception:
            pass
    have = {f.name for f in font_manager.fontManager.ttflist}
    for name in _CJK:
        if name in have:
            # 英文和数字用 DejaVu Sans（matplotlib 自带），中文字符自动回退到中文字体
            plt.rcParams["font.family"] = ["DejaVu Sans", name]
            plt.rcParams["axes.unicode_minus"] = False
            _CJK_FONT_CONFIGURED = True
            return True
    _CJK_FONT_CONFIGURED = False
    return False


def _validate_bin_sec(bin_sec):
    if (
        isinstance(bin_sec, bool)
        or not isinstance(bin_sec, (int, float))
        or not math.isfinite(bin_sec)
        or bin_sec <= 0
    ):
        raise ValueError(f"bin_sec 必须是大于 0 的有限数值，当前为: {bin_sec!r}")


def recommend_bin_sec(duration):
    """按视频总时长（秒）自适应推荐分段秒数：<=180s->5s, <=900s->15s, <=2700s->30s, >2700s->60s。"""
    if (
        isinstance(duration, bool)
        or not isinstance(duration, (int, float))
        or not math.isfinite(duration)
        or duration < 0
    ):
        raise ValueError(f"duration 必须是非负有限数值，当前为: {duration!r}")
    if duration <= 180:
        return 5
    if duration <= 900:
        return 15
    if duration <= 2700:
        return 30
    return 60


def resolve_bin_sec(labeled, bin_sec=10, duration=None):
    """解析 bin_sec（支持正数或 'auto'），返回 (实际秒数, 是否自动分箱)。"""
    if bin_sec is None or (isinstance(bin_sec, str) and bin_sec.strip().lower() == "auto"):
        max_t = duration if duration is not None else (max((r[0] for r in labeled), default=0.0))
        return recommend_bin_sec(max_t), True
    if isinstance(bin_sec, str):
        try:
            fval = float(bin_sec.strip())
            bin_sec = int(fval) if fval.is_integer() else fval
        except ValueError as e:
            raise ValueError(f"bin_sec 必须是正数或 'auto'，当前为: {bin_sec!r}") from e
    _validate_bin_sec(bin_sec)
    return bin_sec, False


def _fmt_mmss(sec):
    s = max(0, int(round(sec)))
    m, r = divmod(s, 60)
    return f"{m:02d}:{r:02d}"


def bin_relative_progress(labeled, n_bins=20, taxonomy=None, duration=None):
    """将语料映射到 0%–100% 相对进度桶（默认 20 桶，每桶 5%），安全处理零时长语料。"""
    if isinstance(n_bins, bool) or not isinstance(n_bins, int) or n_bins < 1:
        raise ValueError(f"n_bins 必须是正整数，当前为: {n_bins!r}")
    labels, _, _ = _resolve_taxonomy_meta(taxonomy)
    for row in labeled:
        t = row[0]
        if isinstance(t, bool) or not isinstance(t, (int, float)) or not math.isfinite(t) or t < 0:
            raise ValueError(f"弹幕视频时间戳必须是非负有限数值，当前为: {t!r}")
    max_t = float(duration) if (duration is not None and float(duration) > 0) else max((row[0] for row in labeled), default=0.0)
    counts = {lab: [0] * n_bins for lab in labels}
    for row in labeled:
        t, lab = row[0], row[2]
        if lab not in counts:
            counts[lab] = [0] * n_bins
        if max_t <= 0:
            idx = 0
        else:
            idx = min(int((t / max_t) * n_bins), n_bins - 1)
        counts[lab][idx] += 1
    step = 100.0 / n_bins
    return [i * step for i in range(n_bins)], counts


def assess_sparsity(counts, labels=None):
    """评估分箱样本稀疏度：平均每段 < 5 条或非空分段占比 < 50% 时返回告警。"""
    active_labels = list(labels) if labels is not None else list(counts.keys())
    n_bins = len(next(iter(counts.values()), []))
    totals = [sum(counts.get(lab, [0] * n_bins)[i] for lab in active_labels) for i in range(n_bins)]
    total_items = sum(totals)
    non_empty = sum(1 for v in totals if v > 0)
    mean_per_bin = (total_items / n_bins) if n_bins > 0 else 0.0
    non_empty_ratio = (non_empty / n_bins) if n_bins > 0 else 0.0

    warnings = []
    if n_bins > 0 and mean_per_bin < 5.0:
        warnings.append(
            f"样本偏稀疏：平均每段仅 {mean_per_bin:.1f} 条（低于 5 条建议阈值），建议增大分箱秒数或启用自动分段，并谨慎解读占比波动。"
        )
    if n_bins > 0 and non_empty_ratio < 0.5:
        warnings.append(
            f"空段偏多：仅 {non_empty_ratio * 100:.1f}% 的分段包含数据（低于 50%），建议增大分箱秒数以平滑曲线。"
        )
    return {
        "n_bins": n_bins,
        "total_items": total_items,
        "mean_per_bin": round(mean_per_bin, 3),
        "non_empty_ratio": round(non_empty_ratio, 4),
        "is_sparse": bool(warnings),
        "warnings": warnings,
    }


def summarize_peaks(
    labeled,
    bin_sec=10,
    taxonomy=None,
    top_k=3,
    max_quotes=3,
    relative_progress=False,
    n_bins=20,
):
    """生成结构化峰值信息与面向非技术研究者的白话 Markdown 摘要。"""
    labels, default_label, _ = _resolve_taxonomy_meta(taxonomy)
    non_default = [l for l in labels if l != default_label]
    duration_sec = max((r[0] for r in labeled), default=0.0)
    actual_bin_sec, is_auto = resolve_bin_sec(labeled, bin_sec=bin_sec, duration=duration_sec)

    if relative_progress:
        starts, counts = bin_relative_progress(labeled, n_bins=n_bins, taxonomy=taxonomy)
        n = len(starts)
        step = 100.0 / n_bins
        buckets = [[] for _ in range(n)]
        for row in labeled:
            idx = 0 if duration_sec <= 0 else min(int((row[0] / duration_sec) * n_bins), n_bins - 1)
            buckets[idx].append(row)
    else:
        starts, counts = bin_counts(labeled, bin_sec=actual_bin_sec, taxonomy=taxonomy)
        n = len(starts)
        buckets = [[] for _ in range(n)]
        for row in labeled:
            idx = min(int(row[0] // actual_bin_sec), n - 1)
            buckets[idx].append(row)

    sparsity = assess_sparsity(counts, labels=labels)
    totals = [sum(counts[l][i] for l in labels) for i in range(n)]
    non_default_totals = [sum(counts[l][i] for l in non_default) for i in range(n)]
    use_non_default = any(v > 0 for v in non_default_totals)

    candidates = [i for i in range(n) if totals[i] > 0]
    candidates.sort(
        key=lambda i: (non_default_totals[i] if use_non_default else totals[i], totals[i], -i),
        reverse=True,
    )

    peaks = []
    for idx in candidates[:top_k]:
        if use_non_default and non_default_totals[idx] > 0:
            dom = max(non_default, key=lambda l: counts[l][idx])
        else:
            dom = max(labels, key=lambda l: counts[l][idx])

        # 选取最多 max_quotes 条代表性不重复原句（优先主导情绪）
        seen_txt = set()
        quotes = []
        ordered_rows = sorted(
            buckets[idx],
            key=lambda r: (0 if r[2] == dom else (1 if r[2] != default_label else 2)),
        )
        for r in ordered_rows:
            txt = r[1]
            if txt not in seen_txt:
                seen_txt.add(txt)
                quotes.append(txt)
            if len(quotes) >= max_quotes:
                break

        if relative_progress:
            p_start = starts[idx]
            p_end = min(100.0, p_start + (100.0 / n_bins))
            time_label = f"{p_start:.0f}%–{p_end:.0f}%"
            start_sec = duration_sec * (p_start / 100.0)
        else:
            start_sec = starts[idx]
            time_label = f"{_fmt_mmss(start_sec)}–{_fmt_mmss(start_sec + actual_bin_sec)}"

        peaks.append({
            "bin_index": idx,
            "time_label": time_label,
            "start_sec": round(float(start_sec), 1),
            "dominant_label": dom,
            "dominant_count": counts[dom][idx],
            "total_count": totals[idx],
            "quotes": quotes,
        })

    # 拼装白话 Markdown 摘要
    bin_desc = (
        f"相对进度 0%–100%（共 {n_bins} 段，每段 {100.0 / n_bins:.0f}%）"
        if relative_progress
        else f"每 {actual_bin_sec} 秒一段" + ("（自动分段）" if is_auto else "")
    )
    md_lines = [
        "#### 峰值解读摘要",
        f"- 共分析 **{len(labeled)}** 条记录，覆盖时长 **{_fmt_mmss(duration_sec)}**（{duration_sec:.1f} 秒），分箱策略：{bin_desc}。",
    ]
    if peaks:
        md_lines.append(f"- 前 {len(peaks)} 个情绪峰值区间：")
        for rank, pk in enumerate(peaks, start=1):
            quote_str = " / ".join(f"「{q}」" for q in pk["quotes"]) if pk["quotes"] else "无"
            md_lines.append(
                f"  {rank}. **{pk['time_label']}** — 主导分类 **{pk['dominant_label']}**（{pk['dominant_count']}/{pk['total_count']} 条），代表性原句：{quote_str}"
            )
    else:
        md_lines.append("- 未检测到有效峰值区间。")

    if sparsity["warnings"]:
        for w in sparsity["warnings"]:
            md_lines.append(f"- ⚠️ 稀疏度提醒：{w}")

    return {
        "total": len(labeled),
        "duration_sec": round(float(duration_sec), 2),
        "bin_sec": actual_bin_sec,
        "auto_bin": is_auto,
        "relative_progress": bool(relative_progress),
        "sparsity": sparsity,
        "peaks": peaks,
        "markdown": "\n".join(md_lines),
    }


def _resolve_taxonomy_meta(taxonomy=None):
    if taxonomy is None:
        return list(LABELS), "无感", dict(COLORS)
    return list(taxonomy.labels), taxonomy.default_label, dict(taxonomy.colors)


def bin_counts(labeled, bin_sec=10, duration=None, taxonomy=None):
    """-> (起点秒数列表, {情绪: [每段条数]})"""
    _validate_bin_sec(bin_sec)
    labels, _, _ = _resolve_taxonomy_meta(taxonomy)
    if duration is not None:
        if (
            isinstance(duration, bool)
            or not isinstance(duration, (int, float))
            or not math.isfinite(duration)
            or duration < 0
        ):
            raise ValueError(f"duration 必须是非负有限数值，当前为: {duration!r}")
    for row in labeled:
        t = row[0]
        if isinstance(t, bool) or not isinstance(t, (int, float)) or not math.isfinite(t) or t < 0:
            raise ValueError(f"弹幕视频时间戳必须是非负有限数值，当前为: {t!r}")
    end = duration if duration is not None else (max(row[0] for row in labeled) if labeled else 0)
    n = int(end // bin_sec) + 1
    counts = {lab: [0] * n for lab in labels}
    for row in labeled:
        t, lab = row[0], row[2]
        if lab not in counts:
            counts[lab] = [0] * n
        i = min(int(t // bin_sec), n - 1)
        counts[lab][i] += 1
    return [i * bin_sec for i in range(n)], counts


def bin_proportions(labeled, bin_sec=10, duration=None, taxonomy=None):
    """-> (起点秒数列表, {情绪: [每段占比]})；分母为各类总数，空段返回 0.0。"""
    labels, _, _ = _resolve_taxonomy_meta(taxonomy)
    starts, counts = bin_counts(labeled, bin_sec=bin_sec, duration=duration, taxonomy=taxonomy)
    n = len(starts)
    totals = [sum(counts[lab][i] for lab in labels) for i in range(n)]
    props = {
        lab: [counts[lab][i] / totals[i] if totals[i] > 0 else 0.0 for i in range(n)]
        for lab in labels
    }
    return starts, props


def bin_soft_proportions(
    labeled,
    probs,
    bin_sec=10,
    duration=None,
    taxonomy=None,
    relative_progress=False,
    n_bins=20,
    labels=None,
):
    """按分箱聚合逐条软概率均值，空分段返回 0.0。"""
    if len(probs) != len(labeled):
        raise ValueError(f"probs 长度 ({len(probs)}) 与 labeled ({len(labeled)}) 不一致")
    if relative_progress and (isinstance(n_bins, bool) or not isinstance(n_bins, int) or n_bins < 1):
        raise ValueError(f"n_bins 必须是正整数，当前为: {n_bins!r}")
    if duration is not None:
        if (
            isinstance(duration, bool)
            or not isinstance(duration, (int, float))
            or not math.isfinite(duration)
            or duration < 0
        ):
            raise ValueError(f"duration 必须是非负有限数值，当前为: {duration!r}")
    for row in labeled:
        t = row[0]
        if isinstance(t, bool) or not isinstance(t, (int, float)) or not math.isfinite(t) or t < 0:
            raise ValueError(f"弹幕视频时间戳必须是非负有限数值，当前为: {t!r}")
    if labels is not None:
        active_labels = list(labels)
    else:
        active_labels, _, _ = _resolve_taxonomy_meta(taxonomy)
    end = duration if duration is not None else (max((r[0] for r in labeled), default=0.0))
    if relative_progress:
        n = int(n_bins)
        step = 100.0 / n
        starts = [i * step for i in range(n)]
        sums = {lab: [0.0] * n for lab in active_labels}
        cnts = [0] * n
        for row, p_dict in zip(labeled, probs):
            idx = 0 if end <= 0 else min(int((row[0] / end) * n), n - 1)
            cnts[idx] += 1
            for lab in active_labels:
                val = float(p_dict.get(lab, 0.0))
                if not math.isfinite(val):
                    raise ValueError(f"probs 包含非有限值: {val!r}")
                sums[lab][idx] += max(val, 0.0)
    else:
        actual_bin_sec, _ = resolve_bin_sec(labeled, bin_sec=bin_sec, duration=end)
        n = int(end // actual_bin_sec) + 1
        starts = [i * actual_bin_sec for i in range(n)]
        sums = {lab: [0.0] * n for lab in active_labels}
        cnts = [0] * n
        for row, p_dict in zip(labeled, probs):
            idx = min(int(row[0] // actual_bin_sec), n - 1)
            cnts[idx] += 1
            for lab in active_labels:
                val = float(p_dict.get(lab, 0.0))
                if not math.isfinite(val):
                    raise ValueError(f"probs 包含非有限值: {val!r}")
                sums[lab][idx] += max(val, 0.0)
    props = {
        lab: [sums[lab][i] / cnts[i] if cnts[i] > 0 else 0.0 for i in range(n)]
        for lab in active_labels
    }
    return starts, props


def project_heatmap_to_bins(
    heatmap,
    starts,
    *,
    bin_sec=None,
    duration_sec=None,
    relative_progress=False,
    n_bins=20,
):
    """将归一化 YouTube heatmap 区间投影到当前分箱网格，输出与 starts 等长的 [0.0, 1.0] 列表。"""
    n = len(starts)
    if n == 0:
        return []
    if not heatmap:
        return [0.0] * n

    items = []
    max_end = 0.0
    for h in heatmap:
        st = h["start_time"] if isinstance(h, dict) else getattr(h, "start_time", None)
        et = h["end_time"] if isinstance(h, dict) else getattr(h, "end_time", st)
        val = h["value"] if isinstance(h, dict) else getattr(h, "value", None)
        if st is None or val is None or isinstance(st, bool) or isinstance(val, bool):
            continue
        st_f, et_f, val_f = float(st), float(et if et is not None else st), float(val)
        if not (math.isfinite(st_f) and math.isfinite(et_f) and math.isfinite(val_f)):
            continue
        if et_f < st_f:
            et_f = st_f
        max_end = max(max_end, et_f)
        items.append((st_f, et_f, max(0.0, min(1.0, val_f))))
    if not items:
        return [0.0] * n

    eff_dur = float(duration_sec) if (duration_sec is not None and float(duration_sec) > 0) else max_end
    if eff_dur <= 0:
        eff_dur = 1.0

    out = [0.0] * n
    for i in range(n):
        if relative_progress:
            b_start = eff_dur * (i / max(n_bins, 1))
            b_end = eff_dur * ((i + 1) / max(n_bins, 1))
        else:
            step = float(bin_sec) if (bin_sec is not None and float(bin_sec) > 0) else (
                float(starts[1] - starts[0]) if n > 1 else eff_dur
            )
            b_start = float(starts[i])
            b_end = b_start + step

        weighted = 0.0
        covered = 0.0
        nearest_val = None
        for st_f, et_f, val_f in items:
            olap = min(b_end, et_f) - max(b_start, st_f)
            if olap > 0:
                weighted += olap * val_f
                covered += olap
            elif et_f == st_f and b_start <= st_f <= b_end:
                nearest_val = max(nearest_val or 0.0, val_f)
        if covered > 0:
            out[i] = round(max(0.0, min(1.0, weighted / covered)), 4)
        elif nearest_val is not None:
            out[i] = round(max(0.0, min(1.0, nearest_val)), 4)
    return out


def project_chapters_to_bins(
    chapters,
    *,
    bin_sec=None,
    duration_sec=None,
    relative_progress=False,
    n_bins=20,
    total_bins=None,
):
    """将章节列表映射到当前横轴（支持绝对秒数与 0%–100% 相对进度坐标换算）。"""
    if not chapters:
        return []
    eff_dur = float(duration_sec) if (duration_sec is not None and float(duration_sec) > 0) else 0.0
    if eff_dur <= 0:
        for ch in chapters:
            et = ch["end_time"] if isinstance(ch, dict) else getattr(ch, "end_time", 0.0)
            st = ch["start_time"] if isinstance(ch, dict) else getattr(ch, "start_time", 0.0)
            eff_dur = max(eff_dur, float(et or 0.0), float(st or 0.0))

    max_bin = (total_bins - 1) if (total_bins is not None and total_bins > 0) else (
        (n_bins - 1) if relative_progress else (
            int(eff_dur // float(bin_sec)) if (bin_sec and float(bin_sec) > 0 and eff_dur > 0) else 0
        )
    )
    out = []
    for ch in chapters:
        st = ch["start_time"] if isinstance(ch, dict) else getattr(ch, "start_time", None)
        et = ch["end_time"] if isinstance(ch, dict) else getattr(ch, "end_time", st)
        title = ch["title"] if isinstance(ch, dict) else getattr(ch, "title", "")
        if st is None or isinstance(st, bool) or not str(title).strip():
            continue
        st_f = max(0.0, float(st))
        et_f = max(st_f, float(et if et is not None else st_f))
        pct = round(min(100.0, max(0.0, (st_f / eff_dur) * 100.0)), 2) if eff_dur > 0 else 0.0
        if relative_progress:
            b_idx = 0 if eff_dur <= 0 else min(int((st_f / eff_dur) * n_bins), max(max_bin, 0))
        elif bin_sec and float(bin_sec) > 0:
            b_idx = min(int(st_f // float(bin_sec)), max(max_bin, 0))
        else:
            b_idx = 0
        out.append({
            "start_time": round(st_f, 2),
            "end_time": round(et_f, 2),
            "title": str(title).strip(),
            "bin_index": int(max(0, b_idx)),
            "progress_pct": pct,
        })
    return out


def plot(
    labeled,
    out_png,
    title="",
    bin_sec=10,
    show_neutral=False,
    proportion=False,
    taxonomy=None,
    relative_progress=False,
    n_bins=20,
    auto_bin=False,
    probs=None,
    calibrated_props=None,
    ci_bounds=None,
    heatmap=None,
    chapters=None,
    backdrop_mode="count",
):
    labels, default_label, colors = _resolve_taxonomy_meta(taxonomy)
    if relative_progress:
        starts, counts = bin_relative_progress(labeled, n_bins=n_bins, taxonomy=taxonomy)
        bar_width = (100.0 / n_bins) * 0.9
        actual_bin_sec = None
        is_auto = False
    else:
        actual_bin_sec, resolved_auto = resolve_bin_sec(
            labeled, bin_sec=("auto" if auto_bin else bin_sec)
        )
        is_auto = bool(auto_bin or resolved_auto)
        starts, counts = bin_counts(labeled, bin_sec=actual_bin_sec, taxonomy=taxonomy)
        bar_width = actual_bin_sec * 0.9

    total = [sum(counts[l][i] for l in labels) for i in range(len(starts))]
    duration_est = max((r[0] for r in labeled), default=0.0)
    use_heatmap_bars = bool(backdrop_mode == "heatmap" and heatmap)
    bar_vals = (
        project_heatmap_to_bins(
            heatmap,
            starts,
            bin_sec=actual_bin_sec,
            duration_sec=duration_est,
            relative_progress=relative_progress,
            n_bins=n_bins,
        )
        if use_heatmap_bars
        else total
    )
    bar_label = "重播热度" if use_heatmap_bars else "全部弹幕"
    _set_cjk_font()
    fig, ax = plt.subplots(figsize=(11, 4.5), dpi=150)
    try:
        labs = [l for l in labels if show_neutral or l != default_label]
        use_prop_mode = bool(proportion or calibrated_props is not None or ci_bounds is not None)
        if use_prop_mode:
            if calibrated_props is not None:
                props = calibrated_props
            elif probs is not None:
                _, props = bin_soft_proportions(
                    labeled,
                    probs,
                    bin_sec=(actual_bin_sec if actual_bin_sec is not None else 10),
                    taxonomy=taxonomy,
                    relative_progress=relative_progress,
                    n_bins=n_bins,
                )
            else:
                props = {
                    lab: [counts[lab][i] / total[i] if total[i] > 0 else 0.0 for i in range(len(starts))]
                    for lab in labels
                }

            ci_lo_map = None
            ci_hi_map = None
            if ci_bounds is not None:
                if isinstance(ci_bounds, dict):
                    ci_lo_map = ci_bounds.get("low")
                    ci_hi_map = ci_bounds.get("high")
                elif isinstance(ci_bounds, (tuple, list)) and len(ci_bounds) == 2:
                    ci_lo_map, ci_hi_map = ci_bounds[0], ci_bounds[1]

            for lab in labs:
                col = colors.get(lab, "#71717a")
                ax.plot(starts, props[lab], marker="o", ms=3, lw=2, color=col, label=lab)
                if ci_lo_map is not None and ci_hi_map is not None and lab in ci_lo_map and lab in ci_hi_map:
                    raw_lo = ci_lo_map[lab]
                    raw_hi = ci_hi_map[lab]
                    valid = [lo is not None and hi is not None for lo, hi in zip(raw_lo, raw_hi)]
                    if any(valid):
                        lo_clean = [0.0 if v is None else float(v) for v in raw_lo]
                        hi_clean = [0.0 if v is None else float(v) for v in raw_hi]
                        ax.fill_between(starts, lo_clean, hi_clean, where=valid, color=col, alpha=0.18, linewidth=0)

            ax.set_ylim(0, 1.05)
            ax.set_ylabel("情绪占比（校准）" if calibrated_props is not None else "情绪占比")
            ax2 = ax.twinx()
            ax2.bar(starts, bar_vals, width=bar_width, align="edge", color=BAR,
                    alpha=0.65, label=bar_label, zorder=0)
            ax2.set_ylabel("重播热度 (0–1)" if use_heatmap_bars else "全部弹幕条数")
            if use_heatmap_bars:
                ax2.set_ylim(0, 1.05)
            ax.set_zorder(ax2.get_zorder() + 1)
            ax.patch.set_visible(False)
            ax.spines["top"].set_visible(False)
            ax2.spines["top"].set_visible(False)
            h1, l1 = ax.get_legend_handles_labels()
            h2, l2 = ax2.get_legend_handles_labels()
            ax.legend(h1 + h2, l1 + l2, ncol=min(len(labs) + 1, 6), loc="upper right", frameon=False, fontsize=9)
        else:
            for lab in labs:
                ax.plot(starts, counts[lab], marker="o", ms=3, lw=2, color=colors.get(lab, "#71717a"), label=lab)
            if use_heatmap_bars:
                ax2 = ax.twinx()
                ax2.bar(starts, bar_vals, width=bar_width, align="edge", color=BAR,
                        alpha=0.65, label=bar_label, zorder=0)
                ax2.set_ylim(0, 1.05)
                ax2.set_ylabel("重播热度 (0–1)")
                ax.set_zorder(ax2.get_zorder() + 1)
                ax.patch.set_visible(False)
                ax.spines["top"].set_visible(False)
                ax2.spines["top"].set_visible(False)
                h1, l1 = ax.get_legend_handles_labels()
                h2, l2 = ax2.get_legend_handles_labels()
                ax.legend(h1 + h2, l1 + l2, ncol=min(len(labs) + 1, 6), loc="upper right", frameon=False, fontsize=9)
            else:
                ax.bar(starts, total, width=bar_width, align="edge", color=BAR,
                       label="全部弹幕", zorder=0)
                ax.legend(ncol=min(len(labs) + 1, 6), loc="upper right", frameon=False, fontsize=9)
                ax.spines[["top", "right"]].set_visible(False)
            ax.set_ylabel("弹幕条数")

        if chapters:
            proj_ch = project_chapters_to_bins(
                chapters,
                bin_sec=actual_bin_sec,
                duration_sec=duration_est,
                relative_progress=relative_progress,
                n_bins=n_bins,
                total_bins=len(starts),
            )
            y_top = ax.get_ylim()[1]
            for ch in proj_ch:
                x_pos = ch["progress_pct"] if relative_progress else ch["start_time"]
                ax.axvline(x_pos, color="#71717a", linestyle="--", linewidth=0.9, alpha=0.55, zorder=1)
                ax.text(
                    x_pos,
                    y_top * 0.96,
                    ch["title"][:16],
                    fontsize=7.5,
                    color="#52525b",
                    rotation=0,
                    va="top",
                    ha="left",
                    alpha=0.85,
                )

        if relative_progress:
            ax.set_xlim(0, 100)
            ax.set_xticks([0, 20, 40, 60, 80, 100])
            ax.set_xticklabels(["0%", "20%", "40%", "60%", "80%", "100%"])
            ax.set_xlabel(f"视频相对进度（0%–100%，每 {100.0 / n_bins:.0f}% 一段）")
        elif is_auto:
            ax.set_xlabel(f"视频时间（秒，自动每 {actual_bin_sec} 秒一段）")
        else:
            ax.set_xlabel(f"视频时间（秒，每 {actual_bin_sec} 秒一段）")

        ax.set_title(title or "弹幕情绪曲线")
        fig.tight_layout()
        parent = os.path.dirname(os.path.abspath(out_png))
        if parent:
            os.makedirs(parent, exist_ok=True)
        fig.savefig(out_png)
    finally:
        plt.close(fig)
    return out_png
