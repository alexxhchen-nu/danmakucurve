"""DanmakuCurve：一个 B 站视频的弹幕 -> 情绪曲线 PNG。

用法：
  python run.py --url https://www.bilibili.com/video/BV1614y197xJ
  python run.py --xml data/sample_BV1614y197xJ.xml
可选：--bin 10（每段秒数） --out output/curve.png --csv output/labels.csv
      --llm（使用本地小模型并导出 5 类概率） --proportion（情绪占比视图） --show-neutral（显示无感基线）
      --include-meta（导出分桶发送时间与双盐脱敏发送者） --meta-bucket-sec 3600 --meta-salt <salt>
"""
import argparse
import os
import time
from collections import Counter

from cache import DEFAULT_CACHE_DB, DanmakuCache
from danmaku import bvid_from_url, fetch_xml
from importers import detect_format, load_corpus
from label import LABELS, label_all, write_csv
from curve import plot, resolve_bin_sec, summarize_peaks
from manifest import build_single_manifest, sha256_file, sha256_text, write_manifest
from taxonomy import load_taxonomy

HERE = os.path.dirname(os.path.abspath(__file__))


def _build_col_map(a):
    col_map = {}
    if getattr(a, "time_col", None):
        col_map["video_sec"] = a.time_col
    if getattr(a, "text_col", None):
        col_map["text"] = a.text_col
    if getattr(a, "send_time_col", None):
        col_map["send_time"] = a.send_time_col
    if getattr(a, "sender_col", None):
        col_map["sender_id"] = a.sender_col
    return col_map or None


def main(argv=None):
    ap = argparse.ArgumentParser()
    src = ap.add_mutually_exclusive_group(required=True)
    src.add_argument("--url", help="B 站视频链接或 BV 号")
    src.add_argument("--xml", help="已保存的弹幕 XML 文件")
    src.add_argument("--input", help="平台无关语料文件（支持 .xml / .csv / .jsonl / .ndjson）")
    src.add_argument("--batch", nargs="+", help="多视频批量模式：多个链接/BV 号/XML/CSV/JSONL 路径，或单个 .txt 清单文件")
    ap.add_argument("--time-col", default=None, help="自定义 CSV/JSONL 时间列名（默认自动探测 video_sec/sec/秒/timestamp）")
    ap.add_argument("--text-col", default=None, help="自定义 CSV/JSONL 文本列名（默认自动探测 text/弹幕/content）")
    ap.add_argument("--send-time-col", default=None, help="自定义发送时间列名（配合 --include-meta 使用）")
    ap.add_argument("--sender-col", default=None, help="自定义发送者标识列名（配合 --include-meta 使用）")
    ap.add_argument("--bin", default="10", help="每段秒数（正数或 auto 按视频时长自适应，默认 10）")
    ap.add_argument("--relative-progress", action="store_true", help="使用 0%%–100%% 相对进度横轴（默认 20 段，每段 5%%）")
    ap.add_argument("--summary-out", default=None, help="可选：将白话峰值摘要保存为 Markdown 文件")
    ap.add_argument("--out", default=os.path.join(HERE, "output", "curve.png"))
    ap.add_argument("--csv", default=os.path.join(HERE, "output", "labels.csv"))
    ap.add_argument("--out-dir", default=os.path.join(HERE, "output", "batch"), help="批量模式输出目录")
    ap.add_argument("--workers", type=int, default=3, help="批量模式并发抓取线程数（默认 3）")
    ap.add_argument("--title", default="")
    ap.add_argument("--llm", action="store_true", help="使用本地 Qwen 模型标注并在 CSV 中导出 5 类概率")
    ap.add_argument("--proportion", action="store_true", help="纵轴显示各情绪占总弹幕比例")
    ap.add_argument("--show-neutral", action="store_true", help="在情绪曲线中显示无感基线")
    ap.add_argument("--include-meta", action="store_true", help="在 CSV 中保留时间分桶与双盐脱敏发送者哈希")
    ap.add_argument("--meta-bucket-sec", type=int, default=3600, help="发送时间分桶秒数（必须 > 1，默认 3600）")
    ap.add_argument("--meta-salt", default=None, help="可选主盐（省略时每轮生成临时随机盐）")
    ap.add_argument("--taxonomy", default=None, help="标签体系：内置模板名（zh_danmaku_5 / en_stream_emotions / classroom_feedback）或自定义 YAML 路径")
    ap.add_argument("--cache-db", default=DEFAULT_CACHE_DB, help="本地 SQLite 缓存数据库路径（默认 .danmakucurve_cache.sqlite）")
    ap.add_argument("--no-cache", action="store_true", help="禁用 SQLite 抓取与标注缓存，强制重算")
    ap.add_argument("--resume", action="store_true", help="批量模式断点续跑：跳过已有完整 PNG/CSV 的条目，仅补跑未完成项")
    a = ap.parse_args(argv)

    t0 = time.perf_counter()
    col_map = _build_col_map(a)
    tax = load_taxonomy(a.taxonomy) if a.taxonomy else load_taxonomy("zh_danmaku_5")
    active_labels = list(tax.labels)

    if a.batch:
        from batch import run_batch

        labeler = None
        backend_name = None
        model_id = None
        if a.llm:
            from llm_label import DEFAULT_MODEL, LLMLabeler

            labeler = LLMLabeler(taxonomy=tax)
            backend_name = DEFAULT_MODEL.split("/")[-1] + "+规则"
            model_id = DEFAULT_MODEL
        report = run_batch(
            a.batch,
            out_dir=a.out_dir,
            bin_sec=a.bin,
            relative_progress=a.relative_progress,
            proportion=a.proportion,
            show_neutral=a.show_neutral,
            include_meta=a.include_meta,
            meta_bucket_sec=a.meta_bucket_sec,
            meta_salt=a.meta_salt,
            col_map=col_map,
            taxonomy=tax if a.taxonomy else None,
            labeler=labeler,
            backend_name=backend_name,
            model_id=model_id,
            max_workers=a.workers,
            cache_db=(None if a.no_cache else a.cache_db),
            no_cache=a.no_cache,
            resume=a.resume,
        )
        print(f"批量完成：成功 {len(report['results'])} 个，失败 {len(report['errors'])} 个")
        print(f"汇总表: {report['summary_csv']}")
        print(f"清单: {report['manifest']}")
        for err in report["errors"]:
            print(f"  失败 {err['target']}: {err['error']}")
        return report

    cache_obj = None if a.no_cache else DanmakuCache(a.cache_db)
    cache_stats = {"enabled": not a.no_cache, "fetch_hit": False, "label_hits": 0, "label_misses": 0}
    try:
        if a.url:
            bvid = None
            raw_text = None
            title = None
            try:
                bvid = bvid_from_url(a.url)
            except ValueError:
                bvid = None
            if cache_obj is not None and bvid:
                hit = cache_obj.get_fetch(bvid)
                if hit is not None:
                    title, raw_text = hit
                    cache_stats["fetch_hit"] = True
            if raw_text is None:
                try:
                    title, raw_text = fetch_xml(a.url)
                except Exception as e:  # 网络被挡、B 站报错等
                    raise SystemExit(f"抓不到弹幕（{type(e).__name__}: {e}）。"
                                     f"可以先把弹幕 XML 存下来，再用 --xml 文件 来跑。")
                if cache_obj is not None and bvid:
                    cache_obj.put_fetch(bvid, title, raw_text)
            input_source = a.url
            input_fmt = "xml"
            input_digest = sha256_text(raw_text)
            rows, metadata = load_corpus(
                raw_text,
                fmt="xml",
                include_meta=a.include_meta,
                bucket_sec=a.meta_bucket_sec,
                primary_salt=a.meta_salt,
            )
        else:
            src_path = a.input or a.xml
            title = os.path.basename(src_path)
            input_source = src_path
            input_fmt = "xml" if a.xml else detect_format(src_path)
            input_digest = sha256_file(src_path) if os.path.isfile(src_path) else None
            rows, metadata = load_corpus(
                src_path,
                fmt=input_fmt,
                col_map=col_map,
                include_meta=a.include_meta,
                bucket_sec=a.meta_bucket_sec,
                primary_salt=a.meta_salt,
            )

        probs = None
        model_id = None
        if a.llm:
            from llm_label import DEFAULT_MODEL, LLMLabeler, label_all_llm

            labeler = LLMLabeler(taxonomy=tax) if a.taxonomy else LLMLabeler()
            model_id = getattr(labeler, "model_name", DEFAULT_MODEL)
            backend_desc = model_id.split("/")[-1] + "+规则"
            try:
                scored = label_all_llm(rows, labeler, return_probs=True, cache=cache_obj, cache_stats=cache_stats)
            except TypeError:
                scored = label_all_llm(rows, labeler, return_probs=True)
            labeled = [(t, txt, lab) for t, txt, lab, _ in scored]
            probs = [p for _, _, _, p in scored]
        else:
            labeled = label_all(rows, taxonomy=tax if a.taxonomy else None)
            backend_desc = "规则+词表"
    finally:
        if cache_obj is not None:
            cache_obj.close()

    actual_bin_sec, is_auto_bin = resolve_bin_sec(labeled, bin_sec=a.bin)
    write_csv(a.csv, labeled, probs=probs, metadata=metadata, taxonomy=tax)
    plot(
        labeled,
        a.out,
        title=a.title or title,
        bin_sec=actual_bin_sec,
        show_neutral=a.show_neutral,
        proportion=a.proportion,
        taxonomy=tax,
        relative_progress=a.relative_progress,
        auto_bin=is_auto_bin,
    )
    peak_summary = summarize_peaks(
        labeled,
        bin_sec=("auto" if is_auto_bin else actual_bin_sec),
        taxonomy=tax,
        relative_progress=a.relative_progress,
    )
    if a.summary_out:
        parent = os.path.dirname(os.path.abspath(a.summary_out))
        if parent:
            os.makedirs(parent, exist_ok=True)
        with open(a.summary_out, "w", encoding="utf-8") as f:
            f.write(peak_summary["markdown"] + "\n")

    c = Counter(lab for _, _, lab in labeled)
    manifest_dir = os.path.dirname(os.path.abspath(a.out)) or HERE
    manifest_data = build_single_manifest(
        input_source=input_source,
        input_format=input_fmt,
        input_sha256=input_digest,
        backend_name=backend_desc,
        model_id=model_id,
        taxonomy=tax,
        bin_sec=actual_bin_sec,
        auto_bin=is_auto_bin,
        relative_progress=a.relative_progress,
        include_meta=a.include_meta,
        meta_bucket_sec=a.meta_bucket_sec,
        custom_salt_provided=bool(a.meta_salt),
        total_records=len(labeled),
        label_counts=dict(c),
        duration_sec=peak_summary["duration_sec"],
        sparsity=peak_summary["sparsity"],
        cache_stats=cache_stats,
        elapsed_sec=time.perf_counter() - t0,
        outputs={"png": os.path.basename(a.out), "csv": os.path.basename(a.csv)},
    )
    manifest_path = write_manifest(manifest_dir, manifest_data)

    print(f"{len(labeled)} 条弹幕 | " + " ".join(f"{l} {c[l]}" for l in active_labels))
    print(peak_summary["markdown"])
    print(f"图: {a.out}\n表: {a.csv}\n清单: {manifest_path}")
    return labeled


if __name__ == "__main__":
    main()
