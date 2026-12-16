"""教师-学生轻量软概率蒸馏与零人工自动对标体检单（纯 Python 标准库 + numpy）。

定位：高精度大模型（本地 GPU/服务器或个人 Colab）为默认主路；
本模块提供零人工标注的轻量 CPU 蒸馏样例模型，并自动输出「学生 vs 教师」红绿灯对比体检单。
"""
import argparse
import csv
import hashlib
import json
import math
import os
import re

import numpy as np

from danmakucurve.analytics.curve import bin_soft_proportions, resolve_bin_sec
from danmakucurve.runtime.manifest import sha256_file
from danmakucurve.nlp.taxonomy import load_taxonomy


def _hash_token(tok, feature_dim):
    digest = hashlib.md5(tok.encode("utf-8")).digest()
    val = int.from_bytes(digest[:4], "little")
    idx = val % feature_dim
    sign = 1.0 if (digest[4] & 1) == 0 else -1.0
    return idx, sign


def _iter_ngrams(text):
    s = re.sub(r"\s+", " ", (text or "").strip().lower())
    if not s:
        return
    # 字符 1–3 gram（对中文/日文弹幕极有效）
    compact = s.replace(" ", "")
    n = len(compact)
    for k in (1, 2, 3):
        for i in range(max(0, n - k + 1)):
            yield f"c{k}:{compact[i:i + k]}"
    # 词 1–2 gram（对英文/空格分词聊天有效）
    words = s.split(" ")
    for i, w in enumerate(words):
        if w:
            yield f"w1:{w}"
            if i + 1 < len(words) and words[i + 1]:
                yield f"w2:{w}_{words[i + 1]}"


def extract_features(texts, feature_dim=4096):
    """确定性特征哈希 + L2 归一化，返回 (N, feature_dim) float32 矩阵。"""
    n = len(texts)
    X = np.zeros((n, int(feature_dim)), dtype=np.float32)
    for row_i, txt in enumerate(texts):
        for tok in _iter_ngrams(txt):
            idx, sign = _hash_token(tok, feature_dim)
            X[row_i, idx] += sign
        norm = float(np.linalg.norm(X[row_i]))
        if norm > 0.0:
            X[row_i] /= norm
    return X


def _softmax_2d(logits):
    shifted = logits - np.max(logits, axis=1, keepdims=True)
    exps = np.exp(shifted)
    return exps / np.sum(exps, axis=1, keepdims=True)


def _pearson(a, b):
    a_arr = np.asarray(a, dtype=np.float64)
    b_arr = np.asarray(b, dtype=np.float64)
    if a_arr.size < 2:
        return None
    sa = float(np.std(a_arr))
    sb = float(np.std(b_arr))
    if sa < 1e-12 or sb < 1e-12:
        return None
    return float(np.corrcoef(a_arr, b_arr)[0, 1])


def compare_student_to_teacher(
    student_probs,
    teacher_probs,
    labels=None,
    timestamps=None,
    bin_sec=10,
    taxonomy=None,
    default_label=None,
):
    """零人工标注自动对标学生模型与教师软概率，返回结构化体检单与红绿灯建议。"""
    tax = load_taxonomy(taxonomy) if taxonomy is not None else None
    if labels is None:
        if tax is not None:
            labels = list(tax.labels)
        else:
            raise ValueError("必须提供 labels 或 taxonomy")
    else:
        labels = list(labels)
    if default_label is None and tax is not None:
        default_label = tax.default_label

    k = len(labels)
    n = len(teacher_probs)
    if n == 0 or len(student_probs) != n:
        raise ValueError("student_probs 与 teacher_probs 必须非空且长度一致")

    raw_s = np.array([[float(p.get(l, 0.0)) for l in labels] for p in student_probs], dtype=np.float64)
    raw_t = np.array([[float(p.get(l, 0.0)) for l in labels] for p in teacher_probs], dtype=np.float64)
    if not np.all(np.isfinite(raw_s)) or not np.all(np.isfinite(raw_t)):
        raise ValueError("student_probs 或 teacher_probs 包含 NaN 或 Inf 概率值")
    P_s = np.maximum(raw_s, 1e-12)
    P_t = np.maximum(raw_t, 1e-12)
    P_s = P_s / P_s.sum(axis=1, keepdims=True)
    P_t = P_t / P_t.sum(axis=1, keepdims=True)

    y_s = np.argmax(P_s, axis=1)
    y_t = np.argmax(P_t, axis=1)
    agreement = float(np.mean(y_s == y_t))

    f1s = []
    for c in range(k):
        tp = int(np.sum((y_t == c) & (y_s == c)))
        fp = int(np.sum((y_t != c) & (y_s == c)))
        fn = int(np.sum((y_t == c) & (y_s != c)))
        prec = tp / (tp + fp) if (tp + fp) > 0 else 0.0
        rec = tp / (tp + fn) if (tp + fn) > 0 else 0.0
        f1s.append((2.0 * prec * rec / (prec + rec)) if (prec + rec) > 0 else 0.0)
    macro_f1 = float(np.mean(f1s))

    mean_kl = float(np.mean(np.sum(P_t * (np.log(P_t) - np.log(P_s)), axis=1)))
    mean_abs_err = float(np.mean(np.abs(P_s - P_t)))

    mean_curve_corr = None
    peak_overlap_top3 = None
    top_n = 3
    if timestamps is not None and len(timestamps) == n:
        labeled_s = [(float(t), "", labels[i]) for t, i in zip(timestamps, y_s)]
        labeled_t = [(float(t), "", labels[i]) for t, i in zip(timestamps, y_t)]
        eff_bin, _ = resolve_bin_sec(labeled_t, bin_sec=bin_sec)
        starts_s, props_s = bin_soft_proportions(
            labeled_s, student_probs, bin_sec=eff_bin, taxonomy=tax, labels=labels
        )
        starts_t, props_t = bin_soft_proportions(
            labeled_t, teacher_probs, bin_sec=eff_bin, taxonomy=tax, labels=labels
        )
        if len(starts_t) >= 2:
            corrs = []
            for lab in labels:
                r = _pearson(props_s.get(lab, []), props_t.get(lab, []))
                if r is not None and math.isfinite(r):
                    corrs.append(r)
            if corrs:
                mean_curve_corr = round(float(np.mean(corrs)), 4)

            # 对比非默认类总强度 Top N 峰值箱重合度
            if default_label is not None and default_label in labels:
                non_def = [l for l in labels if l != default_label] or list(labels)
            else:
                non_def = labels[:-1] if len(labels) > 1 else list(labels)
            s_tot = [sum(props_s.get(l, [0.0] * len(starts_s))[i] for l in non_def) for i in range(len(starts_s))]
            t_tot = [sum(props_t.get(l, [0.0] * len(starts_t))[i] for l in non_def) for i in range(len(starts_t))]
            top_n = min(3, len(starts_t))
            top_s = set(sorted(range(len(s_tot)), key=lambda i: s_tot[i], reverse=True)[:top_n])
            top_t = set(sorted(range(len(t_tot)), key=lambda i: t_tot[i], reverse=True)[:top_n])
            peak_overlap_top3 = len(top_s & top_t)

    if agreement >= 0.85 and (mean_curve_corr is None or mean_curve_corr >= 0.85):
        verdict = "green"
        advice = "绿灯：轻量学生模型与大模型老师高度一致，可用于同题材超大批量纯 CPU 提速。"
    elif agreement >= 0.70 or (mean_curve_corr is not None and mean_curve_corr >= 0.70):
        verdict = "yellow"
        advice = "黄灯：轻量学生模型存在一定偏差，建议配合 Stage 2 比例校准使用，或仅用于快速样例预览。"
    else:
        verdict = "red"
        advice = "红灯：轻量学生模型与大模型老师差异较大，建议继续使用本地 GPU 或 Google Colab 跑高精度大模型。"

    md_lines = [
        "#### 学生 vs 教师零人工对比体检单",
        f"- 评估留出样本：**{n}** 条 | 综合评级：**{verdict.upper()}**",
        f"- 逐条硬标签一致率：**{agreement * 100:.1f}%** | 宏平均 F1：**{macro_f1:.3f}**",
        f"- 软概率平均 KL 散度：**{mean_kl:.4f}** | 平均绝对概率误差：**{mean_abs_err:.4f}**",
    ]
    if mean_curve_corr is not None:
        md_lines.append(
            f"- 情绪曲线平均相关系数：**{mean_curve_corr:.3f}** | Top {top_n} 峰值重合度：**{peak_overlap_top3}/{top_n}**"
        )
    md_lines.append(f"- 建议：{advice}")

    return {
        "n_eval": n,
        "agreement": round(agreement, 4),
        "macro_f1": round(macro_f1, 4),
        "mean_kl": round(mean_kl, 6),
        "mean_abs_prob_err": round(mean_abs_err, 6),
        "mean_curve_corr": mean_curve_corr,
        "peak_overlap_top3": peak_overlap_top3,
        "verdict": verdict,
        "advice": advice,
        "markdown": "\n".join(md_lines),
    }


def train_student(
    texts,
    soft_probs,
    out_path,
    taxonomy=None,
    feature_dim=4096,
    epochs=40,
    lr=0.05,
    l2=1e-4,
    batch_size=128,
    val_ratio=0.2,
    seed=42,
    teacher_backend_id="teacher_llm",
    timestamps=None,
):
    """纯 NumPy 训练 KL 散度软概率蒸馏模型并保存至 .npz，返回元信息与零人工体检单。"""
    tax = load_taxonomy(taxonomy) if taxonomy is not None else load_taxonomy("zh_danmaku_5")
    labels = list(tax.labels)
    k = len(labels)
    n = len(texts)
    if n == 0 or len(soft_probs) != n:
        raise ValueError("训练样本 texts 与 soft_probs 必须非空且长度一致")

    X_all = extract_features(texts, feature_dim=feature_dim)
    raw_Q = np.array(
        [[float(p.get(l, 0.0)) for l in labels] for p in soft_probs],
        dtype=np.float64,
    )
    if not np.all(np.isfinite(raw_Q)):
        raise ValueError("教师软概率包含 NaN 或 Inf，无法蒸馏")
    Q_all = np.maximum(raw_Q, 0.0).astype(np.float32)
    row_sums = Q_all.sum(axis=1, keepdims=True)
    if np.any(row_sums <= 0):
        raise ValueError("教师软概率存在全零行，无法蒸馏")
    Q_all = Q_all / row_sums

    rng = np.random.default_rng(int(seed))
    perm = rng.permutation(n)
    if n >= 10 and 0.0 < val_ratio < 0.5:
        n_val = max(2, int(round(n * val_ratio)))
        val_idx = perm[:n_val]
        tr_idx = perm[n_val:]
    else:
        tr_idx = perm
        val_idx = perm

    X_tr, Q_tr = X_all[tr_idx], Q_all[tr_idx]
    W = np.zeros((int(feature_dim), k), dtype=np.float32)
    b = np.zeros((k,), dtype=np.float32)

    # Adam 优化器（纯 numpy）
    mW = np.zeros_like(W)
    vW = np.zeros_like(W)
    mb = np.zeros_like(b)
    vb = np.zeros_like(b)
    beta1, beta2, eps = 0.9, 0.999, 1e-8
    step = 0
    bs = max(1, int(batch_size))

    for _ in range(int(epochs)):
        ep_perm = rng.permutation(len(X_tr))
        for start in range(0, len(X_tr), bs):
            idx = ep_perm[start:start + bs]
            xb = X_tr[idx]
            qb = Q_tr[idx]
            pb = _softmax_2d(xb @ W + b)
            diff = (pb - qb) / float(len(idx))
            gW = xb.T @ diff + float(l2) * W
            gb = np.sum(diff, axis=0)

            step += 1
            mW = beta1 * mW + (1.0 - beta1) * gW
            vW = beta2 * vW + (1.0 - beta2) * (gW * gW)
            mb = beta1 * mb + (1.0 - beta1) * gb
            vb = beta2 * vb + (1.0 - beta2) * (gb * gb)

            mW_hat = mW / (1.0 - beta1 ** step)
            vW_hat = vW / (1.0 - beta2 ** step)
            mb_hat = mb / (1.0 - beta1 ** step)
            vb_hat = vb / (1.0 - beta2 ** step)

            W -= float(lr) * mW_hat / (np.sqrt(vW_hat) + eps)
            b -= float(lr) * mb_hat / (np.sqrt(vb_hat) + eps)

    # 在留出集上自动生成「学生 vs 教师」零人工对比体检单
    P_val = _softmax_2d(X_all[val_idx] @ W + b)
    student_val_probs = [{lab: float(row[j]) for j, lab in enumerate(labels)} for row in P_val]
    teacher_val_probs = [soft_probs[i] for i in val_idx]
    val_ts = [timestamps[i] for i in val_idx] if timestamps is not None else None
    benchmark = compare_student_to_teacher(
        student_val_probs,
        teacher_val_probs,
        labels=labels,
        timestamps=val_ts,
        taxonomy=tax,
        default_label=tax.default_label,
    )

    meta = {
        "schema_version": "1.0",
        "taxonomy_name": tax.name,
        "taxonomy_hash": tax.config_hash,
        "labels": labels,
        "default_label": tax.default_label,
        "feature_dim": int(feature_dim),
        "teacher_backend_id": str(teacher_backend_id),
        "n_train_samples": int(len(tr_idx)),
        "n_val_samples": int(len(val_idx)),
        "seed": int(seed),
        "benchmark_summary": benchmark,
    }

    out_path = os.fspath(out_path)
    if not out_path.lower().endswith(".npz"):
        out_path = f"{out_path}.npz"
    parent = os.path.dirname(os.path.abspath(out_path))
    if parent:
        os.makedirs(parent, exist_ok=True)
    np.savez_compressed(
        out_path,
        W=W,
        b=b,
        meta_json=np.array(json.dumps(meta, ensure_ascii=False)),
    )
    meta["model_path"] = out_path
    meta["model_sha256"] = sha256_file(out_path)
    return meta


def train_student_from_csv(
    csv_path,
    out_path,
    taxonomy=None,
    prob_prefix="概率_",
    text_col=None,
    **train_kw,
):
    """从教师标注导出的带概率列 CSV 直接蒸馏轻量学生模型。"""
    tax = load_taxonomy(taxonomy) if taxonomy is not None else load_taxonomy("zh_danmaku_5")
    labels = list(tax.labels)
    prob_cols = [f"{prob_prefix}{l}" for l in labels]

    texts = []
    probs = []
    timestamps = []
    has_sec = False
    with open(csv_path, encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        fields = list(reader.fieldnames or [])
        missing = [c for c in prob_cols if c not in fields]
        if missing:
            raise ValueError(f"教师 CSV 缺少必需的概率列 {missing}（可用列: {fields}）")
        t_col = text_col or ("弹幕" if "弹幕" in fields else ("text" if "text" in fields else None))
        if t_col is None or t_col not in fields:
            raise ValueError(f"教师 CSV 缺少文本列（'弹幕' 或 'text'）")
        sec_col = "秒" if "秒" in fields else ("video_sec" if "video_sec" in fields else ("sec" if "sec" in fields else None))
        has_sec = sec_col is not None

        for row in reader:
            txt = (row.get(t_col) or "").strip()
            if not txt:
                continue
            p_dict = {l: float(row[f"{prob_prefix}{l}"]) for l in labels}
            texts.append(txt)
            probs.append(p_dict)
            if has_sec:
                try:
                    timestamps.append(float(row.get(sec_col, 0.0)))
                except (TypeError, ValueError):
                    timestamps.append(0.0)

    if not texts:
        raise ValueError(f"教师 CSV 中没有有效训练样本: {csv_path}")
    return train_student(
        texts,
        probs,
        out_path,
        taxonomy=tax,
        timestamps=(timestamps if has_sec else None),
        **train_kw,
    )


def train_student_from_cache(cache_db, backend_id, out_path, taxonomy=None, **train_kw):
    """直接从本地 SQLite label_cache_v2 中提取教师软概率记录蒸馏学生模型。"""
    import sqlite3

    tax = load_taxonomy(taxonomy) if taxonomy is not None else load_taxonomy("zh_danmaku_5")
    conn = sqlite3.connect(str(cache_db))
    try:
        rows = conn.execute(
            "SELECT text, probs_json FROM label_cache_v2 WHERE backend_id = ? AND taxonomy_hash = ?",
            (str(backend_id), str(tax.config_hash)),
        ).fetchall()
    finally:
        conn.close()
    if not rows:
        raise ValueError(f"缓存库中未找到 backend_id={backend_id!r}, taxonomy_hash={tax.config_hash!r} 的软概率记录")
    texts = [r[0] for r in rows]
    probs = [json.loads(r[1]) for r in rows]
    return train_student(
        texts,
        probs,
        out_path,
        taxonomy=tax,
        teacher_backend_id=backend_id,
        **train_kw,
    )


class StudentLabeler:
    """轻量 CPU 学生分类器，实现与 LLMLabeler / VLLMLabeler 统一的软概率接口。"""

    def __init__(self, model_path, taxonomy=None):
        if not os.path.isfile(model_path):
            raise FileNotFoundError(f"找不到学生模型文件: {model_path}")
        self.model_path = str(model_path)
        self.model_sha256 = sha256_file(self.model_path)
        self.backend_id = f"student:{self.model_sha256[:12]}"
        self.model_name = os.path.basename(self.model_path)

        with np.load(self.model_path, allow_pickle=False) as data:
            self.W = data["W"].astype(np.float32)
            self.b = data["b"].astype(np.float32)
            self.meta = json.loads(str(data["meta_json"].item()))
        self.labels = list(self.meta["labels"])
        self.feature_dim = int(self.meta["feature_dim"])
        self.taxonomy_hash = self.meta["taxonomy_hash"]
        self.taxonomy = taxonomy

        if taxonomy is not None and taxonomy.config_hash != self.taxonomy_hash:
            raise ValueError(
                f"学生模型标签体系哈希不匹配：模型为 {self.meta.get('taxonomy_name')} ({self.taxonomy_hash[:12]}...)，"
                f"当前请求为 {taxonomy.name} ({taxonomy.config_hash[:12]}...)，拒绝静默错配。"
            )

    def label_texts_with_probs(
        self,
        texts,
        batch_size=512,
        progress=None,
        taxonomy=None,
        cache=None,
        cache_stats=None,
        contexts=None,
        bypass_fixed=False,
    ):
        """[文本] -> [(情绪, {情绪: 概率})]，纯 CPU 高吞吐批量打分。"""
        if taxonomy is not None and taxonomy.config_hash != self.taxonomy_hash:
            raise ValueError(
                f"学生模型标签体系哈希不匹配：模型为 {self.taxonomy_hash[:12]}...，请求为 {taxonomy.config_hash[:12]}..."
            )
        if not texts:
            return []

        uniq = list(dict.fromkeys(texts))
        out = {}
        if cache is not None:
            cached = cache.get_labels_bulk(self.backend_id, self.taxonomy_hash, uniq, context_hash="")
            out.update(cached)
            if cache_stats is not None:
                cache_stats["label_hits"] = cache_stats.get("label_hits", 0) + len(cached)
            uniq = [t for t in uniq if t not in cached]
            if cache_stats is not None:
                cache_stats["label_misses"] = cache_stats.get("label_misses", 0) + len(uniq)

        newly_scored = []
        step = max(1, int(batch_size or 512))
        for i in range(0, len(uniq), step):
            chunk = uniq[i:i + step]
            X = extract_features(chunk, feature_dim=self.feature_dim)
            P = _softmax_2d(X @ self.W + self.b)
            for txt, row in zip(chunk, P):
                best_idx = int(np.argmax(row))
                p_dict = {lab: float(row[j]) for j, lab in enumerate(self.labels)}
                out[txt] = (self.labels[best_idx], p_dict)
                newly_scored.append(("", txt, self.labels[best_idx], p_dict))
            if progress:
                progress(min(i + step, len(uniq)), len(uniq))

        if cache is not None and newly_scored:
            cache.put_labels_bulk(self.backend_id, self.taxonomy_hash, newly_scored)

        return [(out[t][0], dict(out[t][1])) for t in texts]

    def label_texts(self, texts, batch_size=512, progress=None, taxonomy=None, **kw):
        return [
            lab
            for lab, _ in self.label_texts_with_probs(
                texts, batch_size=batch_size, progress=progress, taxonomy=taxonomy, **kw
            )
        ]


def main(argv=None):
    ap = argparse.ArgumentParser(description="DanmakuCurve 教师-学生轻量软概率蒸馏与自动对标工具")
    src = ap.add_mutually_exclusive_group(required=True)
    src.add_argument("--from-csv", help="教师模型导出的含 概率_<label> 列 CSV 路径")
    src.add_argument("--from-cache", help="本地 SQLite 缓存库路径（从 label_cache_v2 提取软概率）")
    ap.add_argument("--backend-id", default=None, help="配合 --from-cache 使用的教师 backend_id")
    ap.add_argument("--taxonomy", default=None, help="标签体系名称或 YAML 路径（默认 zh_danmaku_5）")
    ap.add_argument("--out", required=True, help="输出学生模型 .npz 路径")
    ap.add_argument("--feature-dim", type=int, default=4096, help="哈希特征维度（默认 4096）")
    ap.add_argument("--epochs", type=int, default=40, help="训练轮数（默认 40）")
    ap.add_argument("--seed", type=int, default=42, help="随机种子（默认 42）")
    args = ap.parse_args(argv)

    if args.from_csv:
        meta = train_student_from_csv(
            args.from_csv,
            args.out,
            taxonomy=args.taxonomy,
            feature_dim=args.feature_dim,
            epochs=args.epochs,
            seed=args.seed,
        )
    else:
        if not args.backend_id:
            raise SystemExit("使用 --from-cache 时必须指定 --backend-id")
        meta = train_student_from_cache(
            args.from_cache,
            args.backend_id,
            args.out,
            taxonomy=args.taxonomy,
            feature_dim=args.feature_dim,
            epochs=args.epochs,
            seed=args.seed,
        )

    print(f"已保存学生模型 -> {meta['model_path']} (sha256: {meta['model_sha256'][:12]})")
    print(meta["benchmark_summary"]["markdown"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
