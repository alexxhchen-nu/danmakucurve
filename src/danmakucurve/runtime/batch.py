"""多视频批量处理：并发抓弹幕 + 单模跨视频去重批量推理 + SQLite 缓存 + 断点续跑 + 跨视频汇总表。"""
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import csv
import os
import re
import time

from danmakucurve.runtime.cache import DanmakuCache
from danmakucurve.analytics.curve import bin_counts, plot, resolve_bin_sec, summarize_peaks
from danmakucurve.sources.danmaku import bvid_from_url, fetch_xml
from danmakucurve.sources.importers import detect_format, load_corpus
from danmakucurve.nlp.label import label_all, write_csv
from danmakucurve.nlp.llm_label import build_comment_contexts
from danmakucurve.runtime.manifest import build_batch_manifest, read_manifest, write_manifest
from danmakucurve.nlp.taxonomy import load_taxonomy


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


def _try_load_completed_result(
    out_dir,
    target,
    slug,
    bin_sec,
    active_labels,
    tax,
    used_backend,
    relative_progress=False,
    calibrate_method=None,
):
    """检查目标是否已产出完整非空的 PNG 与 CSV（及校准模式下的校准产物）；有效则返回重建的 (result_dict, summary_row)，否则 None。"""
    png_name = f"curve_{slug}.png"
    csv_name = f"labels_{slug}.csv"
    png_path = os.path.join(out_dir, png_name)
    csv_path = os.path.join(out_dir, csv_name)
    if not (os.path.isfile(png_path) and os.path.isfile(csv_path)):
        return None
    if os.path.getsize(png_path) == 0 or os.path.getsize(csv_path) == 0:
        return None
    if calibrate_method:
        bin_stats_path = os.path.join(out_dir, f"bin_stats_{slug}.csv")
        cal_json_path = os.path.join(out_dir, f"calibrated_curve_{slug}.json")
        if not (os.path.isfile(bin_stats_path) and os.path.isfile(cal_json_path)):
            return None
        if os.path.getsize(bin_stats_path) == 0 or os.path.getsize(cal_json_path) == 0:
            return None
    try:
        labeled = []
        with open(csv_path, encoding="utf-8-sig") as f:
            reader = csv.DictReader(f)
            if not reader.fieldnames or "秒" not in reader.fieldnames or "情绪" not in reader.fieldnames:
                return None
            for row in reader:
                t = float(row["秒"])
                txt = row.get("弹幕", "")
                lab = row["情绪"]
                labeled.append((t, txt, lab))
        if not labeled:
            return None
    except Exception:
        return None

    actual_bin_sec, is_auto_bin = resolve_bin_sec(labeled, bin_sec=bin_sec)
    counts = Counter(lab for _, _, lab in labeled)
    starts, b_counts = bin_counts(labeled, bin_sec=actual_bin_sec, taxonomy=tax)
    peak_summary = summarize_peaks(
        labeled,
        bin_sec=("auto" if is_auto_bin else actual_bin_sec),
        taxonomy=tax,
        relative_progress=relative_progress,
    )
    totals = [sum(b_counts[l][i] for l in active_labels) for i in range(len(starts))]
    peak_idx = max(range(len(totals)), key=lambda i: totals[i]) if totals else 0
    peak_sec = starts[peak_idx] if starts else 0
    peak_vol = totals[peak_idx] if totals else 0
    total_n = len(labeled)
    title = os.path.basename(target) if os.path.isfile(target) else slug

    row_summary = {
        "视频": title,
        "标识": slug,
        "弹幕数": total_n,
        "标注方式": used_backend,
        "峰值秒": peak_sec,
        "峰值弹幕数": peak_vol,
    }
    for lab in active_labels:
        c = counts.get(lab, 0)
        row_summary[f"{lab}数"] = c
        row_summary[f"{lab}占比"] = f"{(c / total_n):.4f}" if total_n else "0.0000"
    row_summary["曲线文件"] = png_name
    row_summary["标注文件"] = csv_name

    res = {
        "target": target,
        "slug": slug,
        "title": title,
        "count": total_n,
        "counts": dict(counts),
        "png": png_path,
        "csv": csv_path,
        "peak_sec": peak_sec,
        "peak_volume": peak_vol,
        "sparsity": peak_summary["sparsity"],
        "resumed": True,
    }
    return res, row_summary


def fetch_many(targets, max_workers=3, fetcher=None, cache=None, cache_stats=None, slugs=None):
    """并发抓取或读取多个视频弹幕，保持输入顺序，单项失败不中断整批。

    返回 [(target, slug, title, raw_text, error_str_or_None)]。
    """
    fetch_fn = fetcher or fetch_xml
    if slugs is not None:
        indexed = [(idx, t, slugs[idx]) for idx, t in enumerate(targets)]
    else:
        used = set()
        indexed = [(idx, t, _make_slug(t, idx, used)) for idx, t in enumerate(targets)]

    def _one(entry):
        _, target, slug = entry
        try:
            if os.path.isfile(target):
                with open(target, encoding="utf-8-sig") as f:
                    return (target, slug, os.path.basename(target), f.read(), None, None)
            bvid = None
            if cache is not None:
                try:
                    bvid = bvid_from_url(target)
                except ValueError:
                    bvid = None
                if bvid:
                    hit = cache.get_fetch(bvid)
                    if hit is not None:
                        return (target, slug, hit[0], hit[1], None, "hit")
            title, xml_text = fetch_fn(target)
            if cache is not None and bvid:
                cache.put_fetch(bvid, title, xml_text)
                return (target, slug, title, xml_text, None, "miss")
            return (target, slug, title, xml_text, None, None)
        except Exception as e:
            return (target, slug, target, None, f"{type(e).__name__}: {e}", None)

    workers = max(1, min(int(max_workers), len(indexed) or 1))
    if workers == 1:
        raw_results = [_one(e) for e in indexed]
    else:
        with ThreadPoolExecutor(max_workers=workers) as ex:
            raw_results = list(ex.map(_one, indexed))

    out = []
    for target, slug, title, raw_text, err, cache_status in raw_results:
        if cache_stats is not None:
            if cache_status == "hit":
                cache_stats["fetch_hits"] = cache_stats.get("fetch_hits", 0) + 1
            elif cache_status == "miss":
                cache_stats["fetch_misses"] = cache_stats.get("fetch_misses", 0) + 1
        out.append((target, slug, title, raw_text, err))
    return out


def run_batch(
    targets,
    out_dir,
    bin_sec=10,
    relative_progress=False,
    proportion=False,
    show_neutral=False,
    include_meta=False,
    meta_bucket_sec=3600,
    meta_salt=None,
    col_map=None,
    platform="auto",
    taxonomy=None,
    labeler=None,
    backend_name=None,
    model_id=None,
    max_workers=3,
    fetcher=None,
    progress=None,
    cache_db=None,
    no_cache=False,
    resume=False,
    batch_size=None,
    context_window=0,
    video_title=None,
    genre=None,
    context_bypass_fixed=False,
    stage2_meta=None,
    calibrate_method=None,
    val_report=None,
    ci_level=0.95,
    bootstrap_n=200,
    seed=42,
    allow_degenerate=False,
):
    """批量跑多视频：并发抓取 -> 跨视频去重批量标注 -> 各自画图/存表 -> 写 batch_summary.csv 与 run_manifest.json。"""
    t0 = time.perf_counter()
    target_list = parse_targets(targets)
    if not target_list:
        raise ValueError("批量任务至少需要 1 个有效视频链接或语料文件")

    tax = load_taxonomy(taxonomy) if taxonomy is not None else load_taxonomy("zh_danmaku_5")
    active_labels = list(tax.labels)
    used_backend = backend_name or ("LLM+规则" if labeler is not None else "规则+词表")

    os.makedirs(out_dir, exist_ok=True)
    warnings = []
    if resume:
        old_manifest = read_manifest(out_dir)
        old_hash = (old_manifest or {}).get("taxonomy", {}).get("config_hash")
        if old_hash and old_hash != tax.config_hash:
            warn_msg = (
                f"检测到输出目录已有旧 manifest 的 taxonomy_hash ({old_hash[:12]}...) "
                f"与当前标签体系 ({tax.config_hash[:12]}...) 不一致，建议更换输出目录或清理旧产物。"
            )
            warnings.append(warn_msg)
            print(f"⚠️ {warn_msg}")

    used_slugs = set()
    all_entries = [(idx, t, _make_slug(t, idx, used_slugs)) for idx, t in enumerate(target_list)]

    ordered_results = {}
    ordered_summary = {}
    pending_entries = []
    resumed_skipped = 0

    for idx, target, slug in all_entries:
        if resume:
            completed = _try_load_completed_result(
                out_dir,
                target,
                slug,
                bin_sec,
                active_labels,
                tax,
                used_backend,
                relative_progress=relative_progress,
                calibrate_method=calibrate_method,
            )
            if completed is not None:
                res, row_sum = completed
                ordered_results[idx] = res
                ordered_summary[idx] = row_sum
                resumed_skipped += 1
                continue
        pending_entries.append((idx, target, slug))

    cache_obj = None
    cache_stats = {"enabled": bool(cache_db and not no_cache), "fetch_hits": 0, "fetch_misses": 0, "label_hits": 0, "label_misses": 0}
    if cache_db and not no_cache:
        cache_obj = DanmakuCache(cache_db)

    errors = []
    try:
        pending_targets = [t for _, t, _ in pending_entries]
        pending_slugs = [s for _, _, s in pending_entries]
        fetched = (
            fetch_many(
                pending_targets,
                max_workers=max_workers,
                fetcher=fetcher,
                cache=cache_obj,
                cache_stats=cache_stats,
                slugs=pending_slugs,
            )
            if pending_entries
            else []
        )

        parsed = []
        for (orig_idx, _, _), (target, slug, title, raw_text, err) in zip(pending_entries, fetched):
            if err is not None:
                errors.append({"target": target, "error": err})
                continue
            try:
                fmt = detect_format(target) if os.path.isfile(target) else "xml"
                rows, metadata = load_corpus(
                    raw_text,
                    fmt=fmt,
                    col_map=col_map,
                    include_meta=include_meta,
                    bucket_sec=meta_bucket_sec,
                    primary_salt=meta_salt,
                    platform=platform,
                )
                parsed.append({
                    "orig_idx": orig_idx,
                    "target": target,
                    "slug": slug,
                    "title": title,
                    "rows": rows,
                    "metadata": metadata,
                })
            except Exception as e:
                errors.append({"target": target, "error": f"{type(e).__name__}: {e}"})

        # 单模跨视频合并推理：直接委托 labeler.label_texts_with_probs 执行语境哈希、去重与 SQLite 缓存
        if labeler is not None and parsed:
            import inspect

            use_ctx_mode = bool(
                (context_window and int(context_window) > 0)
                or (video_title and str(video_title).strip())
                or (genre and str(genre).strip())
                or context_bypass_fixed
            )
            all_texts = []
            all_ctxs = [] if use_ctx_mode else None
            for item in parsed:
                item_texts = [txt for _, txt in item["rows"]]
                all_texts.extend(item_texts)
                if use_ctx_mode:
                    item_ctxs = build_comment_contexts(
                        item["rows"],
                        video_title=(video_title if video_title is not None else item["title"]),
                        genre=genre or "",
                        context_window=int(context_window or 0),
                        bypass_fixed=bool(context_bypass_fixed),
                    )
                    if item_ctxs is None:
                        item_ctxs = [None] * len(item_texts)
                    all_ctxs.extend(item_ctxs)

            sig = inspect.signature(labeler.label_texts_with_probs)
            accepts_var_kw = any(p.kind == inspect.Parameter.VAR_KEYWORD for p in sig.parameters.values())
            extra_kw = {
                "progress": progress,
                "taxonomy": tax,
                "cache": cache_obj,
                "cache_stats": cache_stats,
            }
            if batch_size is not None:
                extra_kw["batch_size"] = int(batch_size)
            if all_ctxs is not None:
                extra_kw["contexts"] = all_ctxs
            if context_bypass_fixed:
                extra_kw["bypass_fixed"] = True
            call_kw = extra_kw if accepts_var_kw else {k: v for k, v in extra_kw.items() if k in sig.parameters}

            if "cache" in call_kw or "contexts" in call_kw:
                scored_all = labeler.label_texts_with_probs(all_texts, **call_kw)
            else:
                uniq_texts = list(dict.fromkeys(all_texts))
                scored_uniq = labeler.label_texts_with_probs(uniq_texts, **call_kw) if uniq_texts else []
                by_text = dict(zip(uniq_texts, scored_uniq))
                scored_all = [by_text[t] for t in all_texts]

            offset = 0
            for item in parsed:
                n_rows = len(item["rows"])
                item["scored"] = scored_all[offset:offset + n_rows]
                offset += n_rows

        for item in parsed:
            try:
                rows = item["rows"]
                if "scored" in item:
                    labeled = []
                    probs = []
                    for (t, txt), (lab, p_dict) in zip(rows, item["scored"]):
                        labeled.append((t, txt, lab))
                        probs.append(p_dict)
                else:
                    labeled = label_all(rows, taxonomy=tax)
                    probs = None

                png_name = f"curve_{item['slug']}.png"
                csv_name = f"labels_{item['slug']}.csv"
                png_path = os.path.join(out_dir, png_name)
                csv_path = os.path.join(out_dir, csv_name)

                actual_bin_sec, is_auto_bin = resolve_bin_sec(labeled, bin_sec=bin_sec)
                write_csv(csv_path, labeled, probs=probs, metadata=item["metadata"], taxonomy=tax)

                cal_result = None
                if calibrate_method:
                    from danmakucurve.analytics.calibrate import calibrate_bins, write_bin_stats_csv, write_calibrated_json

                    cal_result = calibrate_bins(
                        labeled,
                        probs=probs,
                        bin_sec=("auto" if is_auto_bin else actual_bin_sec),
                        relative_progress=relative_progress,
                        taxonomy=tax,
                        method=calibrate_method,
                        val_report=val_report,
                        ci_level=ci_level,
                        bootstrap_n=bootstrap_n,
                        seed=seed,
                        allow_degenerate=allow_degenerate,
                    )
                    write_bin_stats_csv(os.path.join(out_dir, f"bin_stats_{item['slug']}.csv"), cal_result)
                    write_calibrated_json(os.path.join(out_dir, f"calibrated_curve_{item['slug']}.json"), cal_result)

                plot(
                    labeled,
                    png_path,
                    title=f"《{item['title']}》{len(labeled)} 条弹幕（{used_backend}）",
                    bin_sec=actual_bin_sec,
                    show_neutral=show_neutral,
                    proportion=(proportion or cal_result is not None),
                    taxonomy=tax,
                    relative_progress=relative_progress,
                    auto_bin=is_auto_bin,
                    probs=probs,
                    calibrated_props=(cal_result["calibrated_series"] if cal_result is not None else None),
                    ci_bounds=(
                        (cal_result["ci_low_series"], cal_result["ci_high_series"])
                        if cal_result is not None
                        else None
                    ),
                )

                counts = Counter(lab for _, _, lab in labeled)
                starts, b_counts = bin_counts(labeled, bin_sec=actual_bin_sec, taxonomy=tax)
                peak_summary = summarize_peaks(
                    labeled,
                    bin_sec=("auto" if is_auto_bin else actual_bin_sec),
                    taxonomy=tax,
                    relative_progress=relative_progress,
                )
                totals = [sum(b_counts[l][i] for l in active_labels) for i in range(len(starts))]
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
                for lab in active_labels:
                    c = counts.get(lab, 0)
                    row_summary[f"{lab}数"] = c
                    row_summary[f"{lab}占比"] = f"{(c / total_n):.4f}" if total_n else "0.0000"
                row_summary["曲线文件"] = png_name
                row_summary["标注文件"] = csv_name

                ordered_summary[item["orig_idx"]] = row_summary
                ordered_results[item["orig_idx"]] = {
                    "target": item["target"],
                    "slug": item["slug"],
                    "title": item["title"],
                    "count": total_n,
                    "counts": dict(counts),
                    "png": png_path,
                    "csv": csv_path,
                    "peak_sec": peak_sec,
                    "peak_volume": peak_vol,
                    "sparsity": peak_summary["sparsity"],
                    "resumed": False,
                }
            except Exception as e:
                errors.append({"target": item["target"], "error": f"{type(e).__name__}: {e}"})
    finally:
        if cache_obj is not None:
            cache_obj.close()

    results = [ordered_results[i] for i in sorted(ordered_results)]
    summary_rows = [ordered_summary[i] for i in sorted(ordered_summary)]

    summary_csv = os.path.join(out_dir, "batch_summary.csv")
    fieldnames = ["视频", "标识", "弹幕数", "标注方式", "峰值秒", "峰值弹幕数"]
    for lab in active_labels:
        fieldnames.extend([f"{lab}数", f"{lab}占比"])
    fieldnames.extend(["曲线文件", "标注文件"])

    with open(summary_csv, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.DictWriter(f, fieldnames=fieldnames)
        w.writeheader()
        w.writerows(summary_rows)

    manifest_data = build_batch_manifest(
        targets=target_list,
        backend_name=used_backend,
        model_id=model_id or getattr(labeler, "model_name", None),
        taxonomy=tax,
        bin_sec=bin_sec,
        relative_progress=relative_progress,
        include_meta=include_meta,
        meta_bucket_sec=meta_bucket_sec,
        custom_salt_provided=bool(meta_salt),
        succeeded=len(results),
        failed=len(errors),
        resumed_skipped=resumed_skipped,
        cache_stats=cache_stats,
        warnings=warnings,
        elapsed_sec=time.perf_counter() - t0,
        outputs={"summary_csv": os.path.basename(summary_csv)},
        stage2=stage2_meta,
    )
    manifest_path = write_manifest(out_dir, manifest_data)

    return {
        "results": results,
        "errors": errors,
        "summary_csv": summary_csv,
        "manifest": manifest_path,
        "resumed_skipped": resumed_skipped,
        "warnings": warnings,
        "cache_stats": cache_stats,
    }
