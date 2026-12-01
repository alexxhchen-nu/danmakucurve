"""多视频批量处理：并发抓弹幕 + 单模跨视频去重批量推理 + 跨视频汇总表。"""
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import csv
import os
import re

from curve import bin_counts, plot
from danmaku import bvid_from_url, fetch_xml, parse_xml, parse_xml_with_metadata
from label import LABELS, label_all, write_csv


def parse_targets(raw_targets):
    """解析多视频输入：支持字符串（换行/逗号分隔）、路径列表或 .txt 清单文件。"""
    if isinstance(raw_targets, str):
        items = [raw_targets]
    else:
        items = list(raw_targets)

    out = []
    for item in items:
        if not item:
            continue
        text = str(item).strip()
        if os.path.isfile(text) and text.lower().endswith(".txt"):
            with open(text, encoding="utf-8") as f:
                for line in f:
                    s = line.strip()
                    if s and not s.startswith("#"):
                        out.append(s)
            continue
        for part in re.split(r"[\r\n,;，；]+", text):
            s = part.strip()
            if s and not s.startswith("#"):
                out.append(s)
    return out


def _make_slug(target, idx, used):
    if os.path.isfile(target):
        base = os.path.splitext(os.path.basename(target))[0]
    else:
        try:
            base = bvid_from_url(target)
        except ValueError:
            base = re.sub(r"[^0-9A-Za-z_-]+", "_", target).strip("_") or f"video_{idx + 1}"
    slug = base
    n = 2
    while slug in used:
        slug = f"{base}_{n}"
        n += 1
    used.add(slug)
    return slug


def fetch_many(targets, max_workers=3, fetcher=None):
    """并发抓取或读取多个视频弹幕，保持输入顺序，单项失败不中断整批。

    返回 [(target, slug, title, xml_text, error_str_or_None)]。
    """
    fetch_fn = fetcher or fetch_xml
    used = set()
    indexed = [(idx, t, _make_slug(t, idx, used)) for idx, t in enumerate(targets)]

    def _one(entry):
        _, target, slug = entry
        try:
            if os.path.isfile(target):
                with open(target, encoding="utf-8") as f:
                    return (target, slug, os.path.basename(target), f.read(), None)
            title, xml_text = fetch_fn(target)
            return (target, slug, title, xml_text, None)
        except Exception as e:
            return (target, slug, target, None, f"{type(e).__name__}: {e}")

    workers = max(1, min(int(max_workers), len(indexed) or 1))
    if workers == 1:
        return [_one(e) for e in indexed]
    with ThreadPoolExecutor(max_workers=workers) as ex:
        return list(ex.map(_one, indexed))


def run_batch(
    targets,
    out_dir,
    bin_sec=10,
    proportion=False,
    show_neutral=False,
    include_meta=False,
    meta_bucket_sec=3600,
    meta_salt=None,
    labeler=None,
    backend_name=None,
    max_workers=3,
    fetcher=None,
    progress=None,
):
    """批量跑多视频：并发抓取 -> 跨视频去重批量标注 -> 各自画图/存表 -> 写 batch_summary.csv。"""
    target_list = parse_targets(targets)
    if not target_list:
        raise ValueError("批量任务至少需要 1 个有效视频链接或 XML 文件")

    os.makedirs(out_dir, exist_ok=True)
    fetched = fetch_many(target_list, max_workers=max_workers, fetcher=fetcher)

    parsed = []
    errors = []
    for target, slug, title, xml_text, err in fetched:
        if err is not None:
            errors.append({"target": target, "error": err})
            continue
        try:
            if include_meta:
                meta_rows = parse_xml_with_metadata(
                    xml_text, bucket_sec=meta_bucket_sec, primary_salt=meta_salt
                )
                rows = [(sec, txt) for sec, txt, _, _ in meta_rows]
                metadata = [(tb, anon) for _, _, tb, anon in meta_rows]
            else:
                rows = parse_xml(xml_text)
                metadata = None
            if not rows:
                errors.append({"target": target, "error": "ValueError: XML 中没有有效弹幕"})
                continue
            parsed.append({
                "target": target,
                "slug": slug,
                "title": title,
                "rows": rows,
                "metadata": metadata,
            })
        except Exception as e:
            errors.append({"target": target, "error": f"{type(e).__name__}: {e}"})

    # 单模跨视频合并去重推理：所有视频共享同一次 GPU 批量打分
    text_to_scored = None
    if labeler is not None and parsed:
        all_unique = list(dict.fromkeys(txt for item in parsed for _, txt in item["rows"]))
        scored_unique = labeler.label_texts_with_probs(all_unique, progress=progress)
        text_to_scored = dict(zip(all_unique, scored_unique))
        used_backend = backend_name or "LLM+笑类词表"
    else:
        used_backend = backend_name or "规则+词表"

    results = []
    summary_rows = []
    for item in parsed:
        rows = item["rows"]
        if text_to_scored is not None:
            labeled = []
            probs = []
            for t, txt in rows:
                lab, p_dict = text_to_scored[txt]
                labeled.append((t, txt, lab))
                probs.append(p_dict)
        else:
            labeled = label_all(rows)
            probs = None

        png_name = f"curve_{item['slug']}.png"
        csv_name = f"labels_{item['slug']}.csv"
        png_path = os.path.join(out_dir, png_name)
        csv_path = os.path.join(out_dir, csv_name)

        write_csv(csv_path, labeled, probs=probs, metadata=item["metadata"])
        plot(
            labeled,
            png_path,
            title=f"《{item['title']}》{len(labeled)} 条弹幕（{used_backend}）",
            bin_sec=bin_sec,
            show_neutral=show_neutral,
            proportion=proportion,
        )

        counts = Counter(lab for _, _, lab in labeled)
        starts, b_counts = bin_counts(labeled, bin_sec=bin_sec)
        totals = [sum(b_counts[l][i] for l in LABELS) for i in range(len(starts))]
        peak_idx = max(range(len(totals)), key=lambda i: totals[i]) if totals else 0
        peak_sec = starts[peak_idx] if starts else 0
        peak_vol = totals[peak_idx] if totals else 0
        total_n = len(labeled)

        row_summary = {
            "视频": item["title"],
            "标识": item["slug"],
            "弹幕数": total_n,
            "标注方式": used_backend,
            "峰值秒": peak_sec,
            "峰值弹幕数": peak_vol,
        }
        for lab in LABELS:
            c = counts.get(lab, 0)
            row_summary[f"{lab}数"] = c
            row_summary[f"{lab}占比"] = f"{(c / total_n):.4f}" if total_n else "0.0000"
        row_summary["曲线文件"] = png_name
        row_summary["标注文件"] = csv_name
        summary_rows.append(row_summary)

        results.append({
            "target": item["target"],
            "slug": item["slug"],
            "title": item["title"],
            "count": total_n,
            "counts": dict(counts),
            "png": png_path,
            "csv": csv_path,
            "peak_sec": peak_sec,
            "peak_volume": peak_vol,
        })

    summary_csv = os.path.join(out_dir, "batch_summary.csv")
    fieldnames = ["视频", "标识", "弹幕数", "标注方式", "峰值秒", "峰值弹幕数"]
    for lab in LABELS:
        fieldnames.extend([f"{lab}数", f"{lab}占比"])
    fieldnames.extend(["曲线文件", "标注文件"])

    with open(summary_csv, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.DictWriter(f, fieldnames=fieldnames)
        w.writeheader()
        w.writerows(summary_rows)

    return {"results": results, "errors": errors, "summary_csv": summary_csv}
