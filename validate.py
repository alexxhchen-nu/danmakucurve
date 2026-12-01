"""跨垂类抽样、盲标模板导出、标注者间信度（Cohen's kappa / Krippendorff's alpha）与分情绪评估工具。

仅使用 Python 标准库与仓库内部模块，支持完全离线运行。
"""
import argparse
import csv
import json
import os
import random
from collections import Counter

from danmaku import bvid_from_url, parse_xml
from label import LABELS, label as rule_label


def _parse_input_spec(entry, genre_override=""):
    if isinstance(entry, dict):
        path = os.fspath(entry["path"])
        video_id = entry.get("video_id")
        genre = entry.get("genre", genre_override)
    elif isinstance(entry, (tuple, list)):
        if len(entry) == 2:
            path, genre = os.fspath(entry[0]), entry[1]
            video_id = None
        elif len(entry) == 3:
            path, video_id, genre = os.fspath(entry[0]), entry[1], entry[2]
        else:
            raise ValueError(f"输入条目格式应为 (path, genre) 或 (path, video_id, genre)，实际为: {entry!r}")
    else:
        path = os.fspath(entry)
        video_id = None
        genre = genre_override

    if not video_id:
        base = os.path.basename(path)
        try:
            video_id = bvid_from_url(base)
        except ValueError:
            video_id = os.path.splitext(base)[0]
    return path, str(video_id), str(genre or "")


def _load_comments(path):
    if path.lower().endswith(".csv"):
        rows = []
        with open(path, encoding="utf-8-sig", newline="") as f:
            reader = csv.DictReader(f)
            if not reader.fieldnames:
                return rows
            sec_col = "秒" if "秒" in reader.fieldnames else ("sec" if "sec" in reader.fieldnames else None)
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


def sample_datasets(inputs, n_per_video=50, seed=42):
    """从多个 XML/CSV 数据集中可复现地无放回抽样弹幕，返回结构化样本列表。"""
    if isinstance(n_per_video, bool) or not isinstance(n_per_video, int) or n_per_video <= 0:
        raise ValueError(f"n_per_video 必须是正整数，当前为: {n_per_video!r}")
    entries = list(inputs)
    if not entries:
        raise ValueError("inputs 不能为空")

    rng = random.Random(seed)
    samples = []
    global_idx = 0
    for entry in entries:
        path, video_id, genre = _parse_input_spec(entry)
        rows = _load_comments(path)
        if not rows:
            continue
        k = min(n_per_video, len(rows))
        chosen_indices = sorted(rng.sample(range(len(rows)), k))
        for idx in chosen_indices:
            global_idx += 1
            sec, text = rows[idx]
            samples.append({
                "sample_id": f"{global_idx:04d}",
                "video_id": video_id,
                "genre": genre,
                "sec": round(float(sec), 3),
                "text": text,
            })

    if not samples:
        raise ValueError("所有输入文件中均未读取到有效弹幕样本")
    return samples


def export_annotation_template(samples, out_csv):
    """导出盲标双人标注模板 CSV（annotator_1 / annotator_2 / adjudicated 均严格留空）。"""
    parent = os.path.dirname(os.path.abspath(out_csv))
    if parent:
        os.makedirs(parent, exist_ok=True)

    header = ["sample_id", "video_id", "genre", "sec", "text", "annotator_1", "annotator_2", "adjudicated"]
    with open(out_csv, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(header)
        for s in samples:
            sec_val = s.get("sec", "")
            sec_str = f"{float(sec_val):.1f}" if isinstance(sec_val, (int, float)) else str(sec_val)
            w.writerow([
                s["sample_id"],
                s.get("video_id", ""),
                s.get("genre", ""),
                sec_str,
                s["text"],
                "",
                "",
                "",
            ])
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


def evaluate_annotations(csv_path, predictor=None, gold_col=None):
    """读取人工双标注 CSV，计算 IAA（kappa / alpha）与各情绪类精确率、召回率。"""
    with open(csv_path, encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        fieldnames = list(reader.fieldnames or [])
        rows = list(reader)

    if not rows:
        raise ValueError(f"标注文件为空: {csv_path}")

    annotator_cols = [c for c in fieldnames if c.startswith("annotator_")]
    if len(annotator_cols) < 2 and gold_col is None:
        raise ValueError(f"标注文件缺少至少两个 annotator_* 列: {fieldnames}")

    n_paired = 0
    kappa = None
    if "annotator_1" in fieldnames and "annotator_2" in fieldnames:
        col1 = [r.get("annotator_1", "") for r in rows]
        col2 = [r.get("annotator_2", "") for r in rows]
        for a, b in zip(col1, col2):
            if _clean_label(a, LABELS) is not None and _clean_label(b, LABELS) is not None:
                n_paired += 1
        if n_paired > 0 or gold_col is None:
            kappa = cohen_kappa(col1, col2, categories=LABELS)

    alpha = None
    n_alpha_units = 0
    if len(annotator_cols) >= 2:
        units = [[r.get(c, "") for c in annotator_cols] for r in rows]
        for u in units:
            valid = [v for v in (_clean_label(x, LABELS) for x in u) if v is not None]
            if len(valid) >= 2:
                n_alpha_units += 1
        if n_alpha_units > 0 or gold_col is None:
            alpha = krippendorff_alpha(units, categories=LABELS)

    gold_rows = []
    y_true = []
    n_skipped = 0
    if gold_col is not None:
        if gold_col not in fieldnames:
            raise ValueError(f"指定的黄金标签列不存在: {gold_col}")
        for r in rows:
            g = _clean_label(r.get(gold_col), LABELS)
            if g is not None:
                gold_rows.append(r)
                y_true.append(g)
            else:
                n_skipped += 1
    else:
        for r in rows:
            adj = _clean_label(r.get("adjudicated"), LABELS) if "adjudicated" in fieldnames else None
            if adj is not None:
                gold_rows.append(r)
                y_true.append(adj)
                continue
            if "annotator_1" in fieldnames and "annotator_2" in fieldnames:
                a1 = _clean_label(r.get("annotator_1"), LABELS)
                a2 = _clean_label(r.get("annotator_2"), LABELS)
                if a1 is not None and a2 is not None and a1 == a2:
                    gold_rows.append(r)
                    y_true.append(a1)
                    continue
            n_skipped += 1

    if not gold_rows:
        raise ValueError("没有可用于评估的黄金标注样本（请填写 adjudicated 或一致的 annotator_1/annotator_2）")

    pred_fn = predictor or rule_label
    y_pred = []
    for r in gold_rows:
        txt = r.get("text") if "text" in r else r.get("弹幕", "")
        pred = _clean_label(pred_fn(txt or ""), LABELS)
        if pred is None:
            raise ValueError("predictor 返回了空标签")
        y_pred.append(pred)

    metrics = per_class_metrics(y_true, y_pred, categories=LABELS)
    return {
        "n_rows": len(rows),
        "n_paired": n_paired,
        "cohen_kappa": kappa,
        "n_alpha_units": n_alpha_units,
        "krippendorff_alpha": alpha,
        "n_evaluated": len(gold_rows),
        "n_skipped": n_skipped,
        "metrics": metrics,
    }


def main(argv=None):
    ap = argparse.ArgumentParser(description="DanmakuCurve 跨垂类抽样与人工标注一致性评估工具")
    sub = ap.add_subparsers(dest="command", required=True)

    sp = sub.add_parser("sample", help="跨视频抽样并导出盲标双人标注模板 CSV")
    sp.add_argument("--inputs", nargs="+", required=True, help="XML 或 CSV 输入文件路径列表")
    sp.add_argument("--genres", nargs="*", default=None, help="与 --inputs 一一对应的视频垂类名称")
    sp.add_argument("--n-per-video", type=int, default=50, help="每个视频抽样条数（默认 50）")
    sp.add_argument("--seed", type=int, default=42, help="随机种子（默认 42）")
    sp.add_argument("--out", required=True, help="输出标注模板 CSV 路径")

    ev = sub.add_parser("evaluate", help="计算标注者间信度（kappa/alpha）与分情绪精确率/召回率")
    ev.add_argument("--csv", required=True, help="已完成人工标注的 CSV 文件路径")
    ev.add_argument("--gold-col", default=None, help="可选：显式指定黄金标签列名")
    ev.add_argument("--json-out", default=None, help="可选：将完整评估结果保存为 JSON")

    args = ap.parse_args(argv)
    if args.command == "sample":
        if args.genres is not None and len(args.genres) not in (0, len(args.inputs)):
            raise SystemExit("--genres 数量必须与 --inputs 一致")
        genres = args.genres if args.genres else [""] * len(args.inputs)
        entries = list(zip(args.inputs, genres))
        samples = sample_datasets(entries, n_per_video=args.n_per_video, seed=args.seed)
        export_annotation_template(samples, args.out)
        print(f"已抽样 {len(samples)} 条弹幕 -> {args.out}")
        return 0

    report = evaluate_annotations(args.csv, gold_col=args.gold_col)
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
    for lab in LABELS:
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
