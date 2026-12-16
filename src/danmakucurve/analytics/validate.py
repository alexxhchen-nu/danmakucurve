"""跨垂类抽样、盲标模板导出、标注者间信度（Cohen's kappa / Krippendorff's alpha）、
硬/软混淆矩阵与多后端评估工具。

仅使用 Python 标准库与仓库内部模块，支持完全离线运行。
"""
import argparse
import csv
import inspect
import json
import math
import os
import random
from collections import Counter

import numpy as np

from danmakucurve.analytics.calibrate import fit_temperature
from danmakucurve.sources.danmaku import bvid_from_url, parse_xml
from danmakucurve.sources.importers import load_corpus
from danmakucurve.nlp.label import LABELS, label as rule_label
from danmakucurve.nlp.taxonomy import load_taxonomy


def _parse_input_spec(entry, genre_override="", title_override=""):
    if isinstance(entry, dict):
        path = os.fspath(entry["path"])
        video_id = entry.get("video_id")
        genre = entry.get("genre", genre_override)
        title = entry.get("title", title_override)
    elif isinstance(entry, (tuple, list)):
        if len(entry) == 2:
            path, genre = os.fspath(entry[0]), entry[1]
            video_id = None
            title = title_override
        elif len(entry) == 3:
            path, video_id, genre = os.fspath(entry[0]), entry[1], entry[2]
            title = title_override
        else:
            raise ValueError(f"输入条目格式应为 (path, genre) 或 (path, video_id, genre)，实际为: {entry!r}")
    else:
        path = os.fspath(entry)
        video_id = None
        genre = genre_override
        title = title_override

    if not video_id:
        base = os.path.basename(path)
        try:
            video_id = bvid_from_url(base)
        except ValueError:
            video_id = os.path.splitext(base)[0]
    return path, str(video_id), str(genre or ""), str(title or os.path.splitext(os.path.basename(path))[0])


def _load_comments(path):
    lower = path.lower()
    if lower.endswith((".jsonl", ".ndjson")):
        rows, _ = load_corpus(path)
        return rows
    if lower.endswith(".csv"):
        rows = []
        with open(path, encoding="utf-8-sig", newline="") as f:
            reader = csv.DictReader(f)
            if not reader.fieldnames:
                return rows
            sec_col = (
                "秒" if "秒" in reader.fieldnames
                else ("sec" if "sec" in reader.fieldnames
                      else ("video_sec" if "video_sec" in reader.fieldnames else None))
            )
            txt_col = "弹幕" if "弹幕" in reader.fieldnames else ("text" if "text" in reader.fieldnames else None)
            if txt_col is None:
                raise ValueError(f"CSV 缺少弹幕文本列（'弹幕' 或 'text'）: {path}")
            for row in reader:
                txt = (row.get(txt_col) or "").strip()
                if not txt:
                    continue
                sec_raw = row.get(sec_col, "0") if sec_col else "0"
                try:
                    sec = float(sec_raw)
                except (TypeError, ValueError):
                    sec = 0.0
                rows.append((sec, txt))
        rows.sort(key=lambda r: r[0])
        return rows

    with open(path, encoding="utf-8") as f:
        return parse_xml(f.read())


def _sample_indices_time_stratified(rows, k, rng):
    """按时间戳等宽分层并在各层内确定性无放回抽样。"""
    n = len(rows)
    if k >= n:
        return list(range(n))
    n_strata = min(5, k)
    min_t = rows[0][0]
    max_t = rows[-1][0]
    span = max_t - min_t
    buckets = [[] for _ in range(n_strata)]
    for idx, (sec, _) in enumerate(rows):
        if span <= 0:
            b = int(idx * n_strata / n)
        else:
            b = min(int(((sec - min_t) / span) * n_strata), n_strata - 1)
        buckets[b].append(idx)

    chosen = []
    base_q, rem = divmod(k, n_strata)
    remaining_pool = []
    for bi, idxs in enumerate(buckets):
        quota = base_q + (1 if bi < rem else 0)
        take = min(quota, len(idxs))
        if take > 0:
            picked = rng.sample(idxs, take)
            chosen.extend(picked)
            picked_set = set(picked)
            remaining_pool.extend(i for i in idxs if i not in picked_set)
        else:
            remaining_pool.extend(idxs)

    shortfall = k - len(chosen)
    if shortfall > 0 and remaining_pool:
        chosen.extend(rng.sample(remaining_pool, min(shortfall, len(remaining_pool))))
    return sorted(chosen)


def sample_datasets(
    inputs,
    n_per_video=50,
    seed=42,
    stratify="uniform",
    include_context=False,
    context_window=0,
    titles=None,
):
    """从多个 XML/CSV/JSONL 数据集中可复现地无放回抽样弹幕，返回结构化样本列表。"""
    if isinstance(n_per_video, bool) or not isinstance(n_per_video, int) or n_per_video <= 0:
        raise ValueError(f"n_per_video 必须是正整数，当前为: {n_per_video!r}")
    if stratify not in ("uniform", "time"):
        raise ValueError(f"stratify 仅支持 'uniform' 或 'time'，当前为: {stratify!r}")
    entries = list(inputs)
    if not entries:
        raise ValueError("inputs 不能为空")
    if titles is not None and len(titles) != len(entries):
        raise ValueError(f"titles 长度 ({len(titles)}) 必须与 inputs ({len(entries)}) 一致")

    win = int(context_window or 0)
    if include_context and win <= 0:
        win = 2

    rng = random.Random(seed)
    samples = []
    global_idx = 0
    for e_idx, entry in enumerate(entries):
        t_override = titles[e_idx] if titles is not None else ""
        path, video_id, genre, title = _parse_input_spec(entry, title_override=t_override)
        rows = _load_comments(path)
        if not rows:
            continue
        k = min(n_per_video, len(rows))
        if stratify == "time":
            chosen_indices = _sample_indices_time_stratified(rows, k, rng)
        else:
            chosen_indices = sorted(rng.sample(range(len(rows)), k))
        all_texts = [r[1] for r in rows]
        for idx in chosen_indices:
            global_idx += 1
            sec, text = rows[idx]
            item = {
                "sample_id": f"{global_idx:04d}",
                "video_id": video_id,
                "genre": genre,
                "sec": round(float(sec), 3),
                "text": text,
            }
            if include_context:
                prev_t = all_texts[max(0, idx - win):idx]
                next_t = all_texts[idx + 1:min(len(all_texts), idx + 1 + win)]
                item["video_title"] = title
                item["prev_texts"] = " || ".join(prev_t)
                item["next_texts"] = " || ".join(next_t)
            samples.append(item)

    if not samples:
        raise ValueError("所有输入文件中均未读取到有效弹幕样本")
    return samples


def export_annotation_template(samples, out_csv, include_context=False):
    """导出盲标双人标注模板 CSV（annotator_1 / annotator_2 / adjudicated 均严格留空）。

    默认严格保持 8 列向后兼容；仅当 include_context=True 时附加 video_title / prev_texts / next_texts。
    """
    parent = os.path.dirname(os.path.abspath(out_csv))
    if parent:
        os.makedirs(parent, exist_ok=True)

    header = ["sample_id", "video_id", "genre", "sec", "text", "annotator_1", "annotator_2", "adjudicated"]
    if include_context:
        header.extend(["video_title", "prev_texts", "next_texts"])

    with open(out_csv, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(header)
        for s in samples:
            sec_val = s.get("sec", "")
            sec_str = f"{float(sec_val):.1f}" if isinstance(sec_val, (int, float)) else str(sec_val)
            row = [
                s["sample_id"],
                s.get("video_id", ""),
                s.get("genre", ""),
                sec_str,
                s["text"],
                "",
                "",
                "",
            ]
            if include_context:
                row.extend([
                    s.get("video_title", ""),
                    s.get("prev_texts", ""),
                    s.get("next_texts", ""),
                ])
            w.writerow(row)
    return out_csv


def _clean_label(val, categories):
    if val is None:
        return None
    s = str(val).strip()
    if not s:
        return None
    if s not in categories:
        raise ValueError(f"无效标签 {s!r}，有效标签为: {list(categories)}")
    return s


def cohen_kappa(labels_a, labels_b, categories=LABELS):
    """计算两位标注者间的 Cohen's kappa；当 1 - p_e == 0 且完全一致时返回 1.0。"""
    cats = list(categories)
    if len(labels_a) != len(labels_b):
        raise ValueError(f"两位标注者样本数不一致: {len(labels_a)} != {len(labels_b)}")

    pairs = []
    for raw_a, raw_b in zip(labels_a, labels_b):
        a = _clean_label(raw_a, cats)
        b = _clean_label(raw_b, cats)
        if a is not None and b is not None:
            pairs.append((a, b))

    n = len(pairs)
    if n == 0:
        raise ValueError("没有成对的有效标注可用于计算 Cohen's kappa")

    po = sum(1 for a, b in pairs if a == b) / n
    ca = Counter(a for a, _ in pairs)
    cb = Counter(b for _, b in pairs)
    pe = sum(ca[c] * cb[c] for c in cats) / (n * n)
    if abs(1.0 - pe) < 1e-12:
        return 1.0 if abs(1.0 - po) < 1e-12 else 0.0
    return (po - pe) / (1.0 - pe)


def krippendorff_alpha(units, categories=LABELS):
    """计算名义型（nominal）Krippendorff's alpha，支持缺失值与 >=2 位标注者；D_e == 0 且完全一致时返回 1.0。"""
    cats = list(categories)
    pairable_units = []
    for unit in units:
        cleaned = [_clean_label(v, cats) for v in unit]
        valid = [v for v in cleaned if v is not None]
        if len(valid) >= 2:
            pairable_units.append(valid)

    if not pairable_units:
        raise ValueError("至少需要一条包含 >=2 个有效标注的样本来计算 Krippendorff's alpha")

    n = sum(len(u) for u in pairable_units)
    total_counts = Counter()
    do_num = 0.0
    for u in pairable_units:
        m_u = len(u)
        cu = Counter(u)
        total_counts.update(cu)
        sum_sq = sum(cnt * cnt for cnt in cu.values())
        do_num += (m_u * m_u - sum_sq) / (m_u - 1)

    d_o = do_num / n
    d_e = (n * n - sum(cnt * cnt for cnt in total_counts.values())) / (n * (n - 1))
    if abs(d_e) < 1e-12:
        return 1.0 if abs(d_o) < 1e-12 else 0.0
    return 1.0 - (d_o / d_e)


def per_class_metrics(y_true, y_pred, categories=LABELS):
    """计算各情绪类的精确率、召回率、F1、support、pred_count 及整体准确率/宏平均指标。"""
    cats = list(categories)
    if len(y_true) != len(y_pred):
        raise ValueError(f"y_true ({len(y_true)}) 与 y_pred ({len(y_pred)}) 长度不一致")
    if not y_true:
        raise ValueError("y_true 不能为空")

    clean_true = []
    clean_pred = []
    for yt_raw, yp_raw in zip(y_true, y_pred):
        yt = _clean_label(yt_raw, cats)
        yp = _clean_label(yp_raw, cats)
        if yt is None or yp is None:
            raise ValueError("per_class_metrics 不接受空标签")
        clean_true.append(yt)
        clean_pred.append(yp)

    per_class = {}
    for c in cats:
        tp = sum(1 for yt, yp in zip(clean_true, clean_pred) if yt == c and yp == c)
        fp = sum(1 for yt, yp in zip(clean_true, clean_pred) if yt != c and yp == c)
        fn = sum(1 for yt, yp in zip(clean_true, clean_pred) if yt == c and yp != c)
        support = tp + fn
        pred_count = tp + fp
        precision = tp / pred_count if pred_count > 0 else 0.0
        recall = tp / support if support > 0 else 0.0
        f1 = (2.0 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0
        per_class[c] = {
            "precision": precision,
            "recall": recall,
            "f1": f1,
            "support": support,
            "pred_count": pred_count,
            "tp": tp,
            "fp": fp,
            "fn": fn,
        }

    n = len(clean_true)
    accuracy = sum(1 for yt, yp in zip(clean_true, clean_pred) if yt == yp) / n
    macro_precision = sum(m["precision"] for m in per_class.values()) / len(cats)
    macro_recall = sum(m["recall"] for m in per_class.values()) / len(cats)
    macro_f1 = sum(m["f1"] for m in per_class.values()) / len(cats)
    return {
        "n": n,
        "accuracy": accuracy,
        "macro_precision": macro_precision,
        "macro_recall": macro_recall,
        "macro_f1": macro_f1,
        "per_class": per_class,
    }


def compute_confusion_matrix_hard(y_true, y_pred, categories=LABELS):
    """返回按 categories 顺序排列的 K x K 整数混淆矩阵（行=gold，列=pred）。"""
    cats = list(categories)
    idx = {c: i for i, c in enumerate(cats)}
    k = len(cats)
    cm = [[0] * k for _ in range(k)]
    for yt, yp in zip(y_true, y_pred):
        cm[idx[yt]][idx[yp]] += 1
    return cm


def _clean_prob_vector(p_dict, categories):
    vec = np.array([float(p_dict.get(c, 0.0)) for c in categories], dtype=np.float64)
    if not np.all(np.isfinite(vec)):
        raise ValueError("软概率包含 NaN 或 Inf 值")
    return np.maximum(vec, 0.0)


def compute_confusion_matrix_soft(y_true, probs_list, categories=LABELS):
    """返回按 categories 顺序排列的 K x K 软概率混淆矩阵（行=gold，列=该真实类下的平均预测概率）。"""
    cats = list(categories)
    idx = {c: i for i, c in enumerate(cats)}
    k = len(cats)
    sums = [[0.0] * k for _ in range(k)]
    counts = [0] * k
    for yt, p_dict in zip(y_true, probs_list):
        r = idx[yt]
        counts[r] += 1
        vec = _clean_prob_vector(p_dict, cats)
        for j in range(k):
            sums[r][j] += float(vec[j])
    return [
        [round(sums[i][j] / counts[i], 6) if counts[i] > 0 else 0.0 for j in range(k)]
        for i in range(k)
    ]


def compute_prob_metrics(y_true, probs_list, categories=LABELS, n_ece_bins=10):
    """计算软概率评估指标：NLL、Brier score 与 10 桶 ECE。"""
    cats = list(categories)
    n = len(y_true)
    if n == 0:
        return {"nll": None, "brier_score": None, "ece": None}
    nll_sum = 0.0
    brier_sum = 0.0
    bin_conf = [[] for _ in range(n_ece_bins)]
    bin_acc = [[] for _ in range(n_ece_bins)]

    for yt, p_dict in zip(y_true, probs_list):
        vec = _clean_prob_vector(p_dict, cats)
        total_p = float(vec.sum())
        if total_p > 0.0:
            vec = vec / total_p
        gold_i = cats.index(yt)
        p_gold = max(float(vec[gold_i]), 1e-12)
        nll_sum += -math.log(p_gold)
        brier_sum += sum((float(vec[j]) - (1.0 if j == gold_i else 0.0)) ** 2 for j in range(len(cats)))

        pred_i = max(range(len(cats)), key=lambda j: float(vec[j]))
        conf = float(vec[pred_i])
        acc = 1.0 if pred_i == gold_i else 0.0
        b = min(int(conf * n_ece_bins), n_ece_bins - 1)
        bin_conf[b].append(conf)
        bin_acc[b].append(acc)

    ece = 0.0
    for b in range(n_ece_bins):
        if bin_conf[b]:
            avg_c = sum(bin_conf[b]) / len(bin_conf[b])
            avg_a = sum(bin_acc[b]) / len(bin_acc[b])
            ece += (len(bin_conf[b]) / n) * abs(avg_a - avg_c)

    return {
        "nll": round(nll_sum / n, 6),
        "brier_score": round(brier_sum / n, 6),
        "ece": round(ece, 6),
    }


def _compute_subset_iaa(sub_rows, fieldnames, annotator_cols, categories, gold_col):
    n_paired = 0
    kappa = None
    if "annotator_1" in fieldnames and "annotator_2" in fieldnames:
        col1 = [r.get("annotator_1", "") for r in sub_rows]
        col2 = [r.get("annotator_2", "") for r in sub_rows]
        for a, b in zip(col1, col2):
            if _clean_label(a, categories) is not None and _clean_label(b, categories) is not None:
                n_paired += 1
        if n_paired > 0:
            kappa = cohen_kappa(col1, col2, categories=categories)
        elif gold_col is None:
            kappa = cohen_kappa(col1, col2, categories=categories)

    alpha = None
    n_alpha_units = 0
    if len(annotator_cols) >= 2:
        units = [[r.get(c, "") for c in annotator_cols] for r in sub_rows]
        for u in units:
            valid = [v for v in (_clean_label(x, categories) for x in u) if v is not None]
            if len(valid) >= 2:
                n_alpha_units += 1
        if n_alpha_units > 0:
            alpha = krippendorff_alpha(units, categories=categories)
        elif gold_col is None:
            alpha = krippendorff_alpha(units, categories=categories)

    return n_paired, kappa, n_alpha_units, alpha


def _build_comment_context(row):
    from danmakucurve.nlp.llm_label import CommentContext

    video_title = (row.get("video_title") or "").strip()
    genre = (row.get("genre") or "").strip()
    raw_prev = (row.get("prev_texts") or "").strip()
    raw_next = (row.get("next_texts") or "").strip()
    prev_texts = tuple(p.strip() for p in raw_prev.split(" || ") if p.strip()) if raw_prev else ()
    next_texts = tuple(p.strip() for p in raw_next.split(" || ") if p.strip()) if raw_next else ()
    return CommentContext(
        video_title=video_title,
        genre=genre,
        prev_texts=prev_texts,
        next_texts=next_texts,
    )


def _call_predictor_row(pred_fn, text, ctx, ctx_mode):
    if ctx_mode == "kw_context":
        return pred_fn(text, context=ctx)
    if ctx_mode == "kw_ctx":
        return pred_fn(text, ctx=ctx)
    if ctx_mode == "pos":
        return pred_fn(text, ctx)
    return pred_fn(text)


def _detect_predictor_ctx_mode(pred_fn, include_context):
    if not include_context:
        return "none"
    try:
        sig = inspect.signature(pred_fn)
    except (TypeError, ValueError):
        return "none"
    params = list(sig.parameters.values())
    names = {p.name for p in params}
    if "context" in names:
        return "kw_context"
    if "ctx" in names:
        return "kw_ctx"
    pos_params = [
        p for p in params
        if p.kind in (inspect.Parameter.POSITIONAL_ONLY, inspect.Parameter.POSITIONAL_OR_KEYWORD)
    ]
    has_var_pos = any(p.kind == inspect.Parameter.VAR_POSITIONAL for p in params)
    if len(pos_params) >= 2 or has_var_pos:
        return "pos"
    return "none"


def evaluate_annotations(
    csv_path,
    predictor=None,
    gold_col=None,
    taxonomy=None,
    pred_col=None,
    prob_prefix=None,
    include_context=False,
):
    """读取人工双标注 CSV，计算整体与分垂类 IAA、精确率/召回率、硬/软混淆矩阵与概率指标。"""
    tax = load_taxonomy(taxonomy) if taxonomy is not None else None
    categories = list(tax.labels) if tax is not None else list(LABELS)

    with open(csv_path, encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        fieldnames = list(reader.fieldnames or [])
        rows = list(reader)

    if not rows:
        raise ValueError(f"标注文件为空: {csv_path}")

    annotator_cols = [c for c in fieldnames if c.startswith("annotator_")]
    if len(annotator_cols) < 2 and gold_col is None:
        raise ValueError(f"标注文件缺少至少两个 annotator_* 列: {fieldnames}")

    n_paired, kappa, n_alpha_units, alpha = _compute_subset_iaa(
        rows, fieldnames, annotator_cols, categories, gold_col
    )

    gold_rows = []
    y_true = []
    n_skipped = 0
    if gold_col is not None:
        if gold_col not in fieldnames:
            raise ValueError(f"指定的黄金标签列不存在: {gold_col}")
        for r in rows:
            g = _clean_label(r.get(gold_col), categories)
            if g is not None:
                gold_rows.append(r)
                y_true.append(g)
            else:
                n_skipped += 1
    else:
        for r in rows:
            adj = _clean_label(r.get("adjudicated"), categories) if "adjudicated" in fieldnames else None
            if adj is not None:
                gold_rows.append(r)
                y_true.append(adj)
                continue
            if "annotator_1" in fieldnames and "annotator_2" in fieldnames:
                a1 = _clean_label(r.get("annotator_1"), categories)
                a2 = _clean_label(r.get("annotator_2"), categories)
                if a1 is not None and a2 is not None and a1 == a2:
                    gold_rows.append(r)
                    y_true.append(a1)
                    continue
            n_skipped += 1

    if not gold_rows:
        raise ValueError("没有可用于评估的黄金标注样本（请填写 adjudicated 或一致的 annotator_1/annotator_2）")

    # 读取或生成预测与可选软概率
    y_pred = []
    probs_list = None

    if pred_col is not None or prob_prefix is not None:
        if pred_col is not None and pred_col not in fieldnames:
            raise ValueError(f"指定的预测列不存在: {pred_col}")
        prob_cols = None
        if prob_prefix is not None:
            prob_cols = [f"{prob_prefix}{c}" for c in categories]
            missing_p = [c for c in prob_cols if c not in fieldnames]
            if missing_p:
                raise ValueError(f"缺少概率列: {missing_p}")
            probs_list = []

        for r in gold_rows:
            if prob_cols is not None:
                p_dict = {c: float(r[f"{prob_prefix}{c}"]) for c in categories}
                vec = _clean_prob_vector(p_dict, categories)
                probs_list.append({c: float(vec[j]) for j, c in enumerate(categories)})
                if pred_col is not None:
                    pred = _clean_label(r.get(pred_col), categories)
                else:
                    pred = categories[int(np.argmax(vec))]
            else:
                pred = _clean_label(r.get(pred_col), categories)
            if pred is None:
                raise ValueError("预测列包含空标签")
            y_pred.append(pred)
    else:
        contexts = [_build_comment_context(r) for r in gold_rows] if include_context else None
        texts = [(r.get("text") if "text" in r else r.get("弹幕", "")) or "" for r in gold_rows]
        if predictor is not None and callable(getattr(predictor, "label_texts_with_probs", None)):
            batch_fn = predictor.label_texts_with_probs
            call_kw = {}
            try:
                sig = inspect.signature(batch_fn)
                params = sig.parameters
                has_var_kw = any(p.kind == inspect.Parameter.VAR_KEYWORD for p in params.values())
                if "taxonomy" in params or has_var_kw:
                    call_kw["taxonomy"] = tax
                if contexts is not None and ("contexts" in params or has_var_kw):
                    call_kw["contexts"] = contexts
            except (TypeError, ValueError):
                pass
            batch_out = batch_fn(texts, **call_kw)
            if len(batch_out) != len(gold_rows):
                raise ValueError(
                    f"label_texts_with_probs 返回长度 ({len(batch_out)}) 与样本数 ({len(gold_rows)}) 不一致"
                )
            collected_probs = []
            has_any_probs = False
            for raw_out in batch_out:
                if isinstance(raw_out, tuple) and len(raw_out) == 2 and isinstance(raw_out[1], dict):
                    pred = _clean_label(raw_out[0], categories)
                    collected_probs.append(raw_out[1])
                    has_any_probs = True
                else:
                    pred = _clean_label(raw_out, categories)
                if pred is None:
                    raise ValueError("predictor 返回了空标签")
                y_pred.append(pred)
            if has_any_probs and len(collected_probs) == len(gold_rows):
                probs_list = collected_probs
        else:
            pred_fn = predictor or (lambda t: rule_label(t, taxonomy=tax))
            ctx_mode = _detect_predictor_ctx_mode(pred_fn, include_context)
            collected_probs = []
            has_any_probs = False
            for i, txt in enumerate(texts):
                ctx = contexts[i] if contexts is not None else None
                raw_out = _call_predictor_row(pred_fn, txt, ctx, ctx_mode)
                if isinstance(raw_out, tuple) and len(raw_out) == 2 and isinstance(raw_out[1], dict):
                    pred = _clean_label(raw_out[0], categories)
                    collected_probs.append(raw_out[1])
                    has_any_probs = True
                else:
                    pred = _clean_label(raw_out, categories)
                if pred is None:
                    raise ValueError("predictor 返回了空标签")
                y_pred.append(pred)
            if has_any_probs and len(collected_probs) == len(gold_rows):
                probs_list = collected_probs

    metrics = per_class_metrics(y_true, y_pred, categories=categories)
    cm_hard = compute_confusion_matrix_hard(y_true, y_pred, categories=categories)
    cm_soft = compute_confusion_matrix_soft(y_true, probs_list, categories=categories) if probs_list is not None else None
    p_metrics = compute_prob_metrics(y_true, probs_list, categories=categories) if probs_list is not None else None
    fitted_temp = None
    if probs_list is not None:
        cat_idx = {c: i for i, c in enumerate(categories)}
        probs_mat = np.vstack([_clean_prob_vector(p_dict, categories) for p_dict in probs_list])
        gold_idx = [cat_idx[yt] for yt in y_true]
        fitted_temp = round(float(fit_temperature(probs_mat, gold_idx)), 6)

    # 分垂类统计 by_genre
    by_genre = {}
    genres_present = list(dict.fromkeys((r.get("genre") or "").strip() for r in rows if (r.get("genre") or "").strip()))
    for g in genres_present:
        g_all_rows = [r for r in rows if (r.get("genre") or "").strip() == g]
        g_idx = [i for i, r in enumerate(gold_rows) if (r.get("genre") or "").strip() == g]
        g_paired, g_kappa, g_alpha_u, g_alpha = _compute_subset_iaa(
            g_all_rows, fieldnames, annotator_cols, categories, gold_col="force_optional"
        )
        entry = {
            "n_rows": len(g_all_rows),
            "n_paired": g_paired,
            "cohen_kappa": g_kappa,
            "n_alpha_units": g_alpha_u,
            "krippendorff_alpha": g_alpha,
            "n_evaluated": len(g_idx),
        }
        if g_idx:
            g_true = [y_true[i] for i in g_idx]
            g_pred = [y_pred[i] for i in g_idx]
            entry["metrics"] = per_class_metrics(g_true, g_pred, categories=categories)
            entry["confusion_matrix_hard"] = compute_confusion_matrix_hard(g_true, g_pred, categories=categories)
            if probs_list is not None:
                g_probs = [probs_list[i] for i in g_idx]
                entry["confusion_matrix_soft"] = compute_confusion_matrix_soft(g_true, g_probs, categories=categories)
                entry["prob_metrics"] = compute_prob_metrics(g_true, g_probs, categories=categories)
        by_genre[g] = entry

    report = {
        "taxonomy_name": tax.name if tax is not None else "zh_danmaku_5",
        "taxonomy_hash": tax.config_hash if tax is not None else None,
        "labels": categories,
        "matrix_axis": "gold_by_pred",
        "n_rows": len(rows),
        "n_paired": n_paired,
        "cohen_kappa": kappa,
        "n_alpha_units": n_alpha_units,
        "krippendorff_alpha": alpha,
        "n_evaluated": len(gold_rows),
        "n_skipped": n_skipped,
        "metrics": metrics,
        "confusion_matrix_hard": cm_hard,
        "by_genre": by_genre,
    }
    if cm_soft is not None:
        report["confusion_matrix_soft"] = cm_soft
        report["prob_metrics"] = p_metrics
        report["temperature"] = fitted_temp
    return report


def main(argv=None):
    ap = argparse.ArgumentParser(description="DanmakuCurve 跨垂类抽样与人工标注一致性评估工具")
    sub = ap.add_subparsers(dest="command", required=True)

    sp = sub.add_parser("sample", help="跨视频抽样并导出盲标双人标注模板 CSV")
    sp.add_argument("--inputs", nargs="+", required=True, help="XML、CSV 或 JSONL 输入文件路径列表")
    sp.add_argument("--genres", nargs="*", default=None, help="与 --inputs 一一对应的视频垂类名称")
    sp.add_argument("--titles", nargs="*", default=None, help="可选：与 --inputs 一一对应的视频标题")
    sp.add_argument("--n-per-video", type=int, default=50, help="每个视频抽样条数（默认 50）")
    sp.add_argument("--seed", type=int, default=42, help="随机种子（默认 42）")
    sp.add_argument("--stratify", choices=["uniform", "time"], default="uniform", help="抽样策略：uniform（均匀随机）或 time（时间分层）")
    sp.add_argument("--include-context", action="store_true", help="在导出模板中附加 video_title/prev_texts/next_texts 语境列")
    sp.add_argument("--context-window", type=int, default=0, help="导出前后邻近弹幕条数（配合 --include-context 使用，默认 2）")
    sp.add_argument("--taxonomy", default=None, help="可选：标签体系名称或 YAML 路径（默认 zh_danmaku_5）")
    sp.add_argument("--out", required=True, help="输出标注模板 CSV 路径")

    ev = sub.add_parser("evaluate", help="计算标注者间信度（kappa/alpha）、分垂类指标与硬/软混淆矩阵")
    ev.add_argument("--csv", required=True, help="已完成人工标注的 CSV 文件路径")
    ev.add_argument("--gold-col", default=None, help="可选：显式指定黄金标签列名")
    ev.add_argument("--taxonomy", default=None, help="可选：标签体系名称或 YAML 路径（默认 zh_danmaku_5）")
    ev.add_argument("--pred-col", default=None, help="可选：直接从 CSV 指定列读取模型硬预测")
    ev.add_argument("--prob-prefix", default=None, help="可选：从 CSV 读取软概率列前缀（如 概率_）")
    ev.add_argument("--backend", choices=["rule", "hf", "vllm"], default="rule", help="预测后端（未指定 --pred-col 时生效，默认 rule）")
    ev.add_argument("--model", default=None, help="可选：hf/vllm 后端使用的模型 ID")
    ev.add_argument("--include-context", action="store_true", help="将 CSV 中的语境列传入模型预测")
    ev.add_argument("--json-out", default=None, help="可选：将完整评估结果保存为 JSON")

    args = ap.parse_args(argv)
    if args.command == "sample":
        if args.taxonomy:
            load_taxonomy(args.taxonomy)
        if args.genres is not None and len(args.genres) not in (0, len(args.inputs)):
            raise SystemExit("--genres 数量必须与 --inputs 一致")
        if args.titles is not None and len(args.titles) not in (0, len(args.inputs)):
            raise SystemExit("--titles 数量必须与 --inputs 一致")
        genres = args.genres if args.genres else [""] * len(args.inputs)
        entries = list(zip(args.inputs, genres))
        samples = sample_datasets(
            entries,
            n_per_video=args.n_per_video,
            seed=args.seed,
            stratify=args.stratify,
            include_context=args.include_context,
            context_window=args.context_window,
            titles=(args.titles if args.titles else None),
        )
        export_annotation_template(samples, args.out, include_context=args.include_context)
        print(f"已抽样 {len(samples)} 条弹幕 -> {args.out}")
        return 0

    tax = load_taxonomy(args.taxonomy) if args.taxonomy else None
    predictor = None
    if args.pred_col is None and args.prob_prefix is None and args.backend in ("hf", "vllm"):
        from danmakucurve.nlp.llm_label import DEFAULT_MODEL

        chosen_model = args.model or DEFAULT_MODEL
        if args.backend == "vllm":
            from danmakucurve.nlp.vllm_label import VLLMLabeler

            lbl = VLLMLabeler(model_name=chosen_model, taxonomy=tax)
        else:
            from danmakucurve.nlp.llm_label import LLMLabeler

            lbl = LLMLabeler(model_name=chosen_model, taxonomy=tax)
        predictor = lbl

    report = evaluate_annotations(
        args.csv,
        predictor=predictor,
        gold_col=args.gold_col,
        taxonomy=tax,
        pred_col=args.pred_col,
        prob_prefix=args.prob_prefix,
        include_context=args.include_context,
    )
    m = report["metrics"]
    kappa_str = f"{report['cohen_kappa']:.4f}" if report["cohen_kappa"] is not None else "N/A"
    alpha_str = f"{report['krippendorff_alpha']:.4f}" if report["krippendorff_alpha"] is not None else "N/A"
    print(
        f"样本 {report['n_rows']} 条 | 成对 {report['n_paired']} 条 | "
        f"Cohen's kappa={kappa_str} | Krippendorff's alpha={alpha_str}"
    )
    print(
        f"评估 {report['n_evaluated']} 条（跳过 {report['n_skipped']} 条） | "
        f"Accuracy={m['accuracy']:.4f} | Macro-F1={m['macro_f1']:.4f}"
    )
    for lab in report["labels"]:
        c = m["per_class"][lab]
        print(
            f"  {lab}: P={c['precision']:.4f} R={c['recall']:.4f} "
            f"F1={c['f1']:.4f} support={c['support']} pred={c['pred_count']}"
        )
    if args.json_out:
        parent = os.path.dirname(os.path.abspath(args.json_out))
        if parent:
            os.makedirs(parent, exist_ok=True)
        with open(args.json_out, "w", encoding="utf-8") as f:
            json.dump(report, f, ensure_ascii=False, indent=2)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
