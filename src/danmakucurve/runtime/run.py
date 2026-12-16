"""DanmakuCurve：一个 B 站视频的弹幕 -> 情绪曲线 PNG。

用法：
  python run.py --url https://www.bilibili.com/video/BV1614y197xJ
  python run.py --xml data/sample_BV1614y197xJ.xml
可选：--bin 10（每段秒数） --out output/curve.png --csv output/labels.csv
      --llm（使用本地小模型并导出 5 类概率） --proportion（情绪占比视图） --show-neutral（显示无感基线）
      --include-meta（导出分桶发送时间与双盐脱敏发送者） --meta-bucket-sec 3600 --meta-salt <salt>
"""
import argparse
import inspect
import os
import time
from collections import Counter

from danmakucurve.runtime.cache import DEFAULT_CACHE_DB, DanmakuCache
from danmakucurve.sources.danmaku import bvid_from_url, fetch_xml
from danmakucurve.sources.importers import detect_format, load_corpus
from danmakucurve.nlp.label import label_all, write_csv
from danmakucurve.analytics.curve import plot, resolve_bin_sec, summarize_peaks
from danmakucurve.runtime.manifest import build_single_manifest, sha256_file, sha256_text, write_manifest
from danmakucurve.nlp.taxonomy import load_taxonomy

from danmakucurve._paths import get_project_root
HERE = get_project_root()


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


def _resolve_backend(a):
    """校验 --backend / --llm / --vllm / --student-model 互斥冲突并返回规范后端名 ('rule' | 'hf' | 'vllm' | 'student')。"""
    if a.llm and a.vllm:
        raise ValueError("参数冲突：--llm 与 --vllm 不能同时指定，请二选一或使用 --backend")
    if a.llm and a.backend is not None and a.backend != "hf":
        raise ValueError(f"参数冲突：--llm 与 --backend {a.backend} 矛盾")
    if a.vllm and a.backend is not None and a.backend != "vllm":
        raise ValueError(f"参数冲突：--vllm 与 --backend {a.backend} 矛盾")
    if a.vllm or a.backend == "vllm":
        return "vllm"
    if a.llm or a.backend == "hf":
        return "hf"
    if a.backend == "student":
        if not getattr(a, "student_model", None):
            raise ValueError("使用 --backend student 时必须通过 --student-model 指定 .npz 学生模型路径")
        return "student"
    if a.backend == "semantic":
        return "semantic"
    return "rule"


def _make_labeler(backend_kind, model_name=None, taxonomy=None, student_model=None):
    from danmakucurve.nlp.llm_label import DEFAULT_MODEL

    if backend_kind == "student":
        from danmakucurve.nlp.distill import StudentLabeler

        labeler = StudentLabeler(student_model, taxonomy=taxonomy)
        return labeler, f"student:{labeler.model_sha256[:12]}", labeler.backend_id
    chosen_model = model_name or DEFAULT_MODEL
    if backend_kind == "vllm":
        from danmakucurve.nlp.vllm_label import VLLMLabeler

        labeler = VLLMLabeler(model_name=chosen_model, taxonomy=taxonomy)
        return labeler, f"vllm:{chosen_model.split('/')[-1]}+规则", chosen_model
    if backend_kind == "hf":
        from danmakucurve.nlp.llm_label import LLMLabeler

        labeler = LLMLabeler(model_name=chosen_model, taxonomy=taxonomy) if (model_name or taxonomy is not None) else LLMLabeler()
        actual_model = getattr(labeler, "model_name", chosen_model)
        return labeler, actual_model.split("/")[-1] + "+规则", actual_model
    return None, "规则+词表", None


def main(argv=None):
    ap = argparse.ArgumentParser()
    src = ap.add_mutually_exclusive_group(required=True)
    src.add_argument("--url", help="B 站视频链接或 BV 号")
    src.add_argument("--xml", help="已保存的弹幕 XML 文件")
    src.add_argument("--input", help="平台无关语料文件（支持 .xml / .csv / .jsonl / .ndjson / .json / .srt / .vtt / .info.json）")
    src.add_argument("--batch", nargs="+", help="多视频批量模式：多个链接/BV 号/XML/CSV/JSONL/JSON 路径，或单个 .txt 清单文件")
    ap.add_argument("--extra-input", nargs="+", default=None, help="可选：同场视频附加轨道文件（如 .srt/.vtt/.info.json/.live_chat.json）")
    ap.add_argument("--align-comments", action="store_true", help="将无时间戳评论通过句向量对齐至字幕时间窗口（自动隔离泛评）")
    ap.add_argument("--backdrop-mode", choices=["count", "heatmap"], default="count", help="底层参考柱模式：count（条数，默认）或 heatmap（YouTube 重播热度）")
    ap.add_argument("--platform", choices=["auto", "bilibili", "youtube", "youtube_info", "twitch", "niconico"], default="auto", help="输入语料来源平台（默认 auto 自动探测）")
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
    ap.add_argument("--llm", action="store_true", help="使用本地 HuggingFace Qwen 模型标注并在 CSV 中导出软概率（--backend hf 兼容别名）")
    ap.add_argument("--vllm", action="store_true", help="使用 vLLM 前缀缓存推理后端标注并导出软概率（--backend vllm 快捷开关）")
    ap.add_argument("--backend", choices=["rule", "semantic", "hf", "vllm", "student"], default=None, help="标注后端：rule（词表，默认）、semantic（FastEmbed 句向量原型软概率）、hf（HuggingFace）、vllm（vLLM 前缀缓存）、student（轻量蒸馏样例模型）")
    ap.add_argument("--student-model", default=None, help="配合 --backend student 使用的 .npz 学生模型路径")
    ap.add_argument("--model", default=None, help="可选：HF 或 vLLM 使用的模型 ID（默认 Qwen/Qwen2.5-1.5B-Instruct）")
    ap.add_argument("--batch-size", type=int, default=None, help="HF/vLLM 批量推理分块大小")
    ap.add_argument("--context-window", type=int, default=0, help="轻量语境前后邻近弹幕窗口大小（默认 0 关闭）")
    ap.add_argument("--video-title", default=None, help="可选：注入语境提示的视频标题")
    ap.add_argument("--genre", default=None, help="可选：注入语境提示与清单记录的视频题材标签")
    ap.add_argument("--context-bypass-fixed", action="store_true", help="启用语境时跳过非刷屏固定规则（SPAM 仍强制短路）")
    ap.add_argument("--proportion", action="store_true", help="纵轴显示各情绪占总弹幕比例")
    ap.add_argument("--show-neutral", action="store_true", help="在情绪曲线中显示无感基线")
    ap.add_argument("--include-meta", action="store_true", help="在 CSV 中保留时间分桶与双盐脱敏发送者哈希")
    ap.add_argument("--meta-bucket-sec", type=int, default=3600, help="发送时间分桶秒数（必须 > 1，默认 3600）")
    ap.add_argument("--meta-salt", default=None, help="可选主盐（省略时每轮生成临时随机盐）")
    ap.add_argument("--taxonomy", default=None, help="标签体系：内置模板名（zh_danmaku_5 / en_stream_emotions / classroom_feedback）或自定义 YAML 路径")
    ap.add_argument("--discover-taxonomy", action="store_true", help="启用两阶段动态类别自动探测：先从当前语料自动探测候选分类再打分")
    ap.add_argument("--discover-engine", choices=["auto", "semantic", "rule"], default="auto", help="阶段 1 类别探测引擎：auto（优先句向量 NMF，未装依赖回退规则）、semantic、rule")
    ap.add_argument("--discover-max-categories", type=int, default=5, help="自动探测分类总数上限（含兜底类，默认 5，范围 2–10）")
    ap.add_argument("--discover-out", default=None, help="可选：将自动探测生成的分类体系导出为 YAML 文件")
    ap.add_argument("--discover-only", action="store_true", help="仅执行阶段 1 类别探测并输出候选列表/YAML，不继续执行阶段 2 打分与绘图")
    ap.add_argument("--lang", choices=["auto", "zh", "en"], default="auto", help="语料语种路由（默认 auto 自动识别中文与多语）")
    ap.add_argument("--cache-db", default=DEFAULT_CACHE_DB, help="本地 SQLite 缓存数据库路径（默认 .danmakucurve_cache.sqlite）")
    ap.add_argument("--no-cache", action="store_true", help="禁用 SQLite 抓取与标注缓存，强制重算")
    ap.add_argument("--resume", action="store_true", help="批量模式断点续跑：跳过已有完整 PNG/CSV 的条目，仅补跑未完成项")
    ap.add_argument("--calibrate", choices=["hard_matrix", "soft_matrix", "temperature", "soft_avg"], default=None, help="可选：启用比例校准与置信区间估计")
    ap.add_argument("--val-report", default=None, help="validate.py evaluate --json-out 导出的验证报告 JSON 路径")
    ap.add_argument("--ci-level", type=float, default=0.95, help="置信区间水平（默认 0.95）")
    ap.add_argument("--bootstrap-n", type=int, default=200, help="Bootstrap 重采样次数（0 表示 Wilson 解析区间，默认 200）")
    ap.add_argument("--seed", type=int, default=42, help="校准与 Bootstrap 随机种子（默认 42）")
    ap.add_argument("--allow-degenerate", action="store_true", help="验证矩阵退化时告警并回退未校准比例（默认严格报错）")
    a = ap.parse_args(argv)

    t0 = time.perf_counter()
    try:
        backend_kind = _resolve_backend(a)
    except ValueError as e:
        raise SystemExit(str(e))

    col_map = _build_col_map(a)
    tax = load_taxonomy(a.taxonomy) if a.taxonomy else load_taxonomy("zh_danmaku_5")
    active_labels = list(tax.labels)

    context_mode = "off"
    if a.context_window > 0 or a.video_title or a.genre:
        context_mode = "window" if a.context_window > 0 else "metadata"

    if a.batch:
        from danmakucurve.runtime.batch import run_batch

        labeler, backend_name, model_id = _make_labeler(
            backend_kind, model_name=a.model, taxonomy=tax, student_model=a.student_model
        )
        val_rep_batch = None
        val_sha_batch = None
        if a.calibrate and a.val_report:
            import json
            val_sha_batch = sha256_file(a.val_report)
            with open(a.val_report, encoding="utf-8-sig") as f:
                val_rep_batch = json.load(f)

        stage2_meta = {
            "inference_engine": backend_kind,
            "prefix_caching_enabled": bool(getattr(labeler, "prefix_caching_enabled", False)),
            "batch_size": a.batch_size,
            "context_mode": context_mode,
            "context_window": int(a.context_window or 0),
            "context_bypass_fixed": bool(a.context_bypass_fixed),
            "genre": a.genre,
            "calibration_method": a.calibrate,
            "validation_report_sha256": val_sha_batch,
            "ci_level": a.ci_level if a.calibrate else None,
            "bootstrap_n": a.bootstrap_n if a.calibrate else None,
            "seed": a.seed if a.calibrate else None,
        }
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
            platform=a.platform,
            taxonomy=tax,
            labeler=labeler,
            backend_name=backend_name if labeler is not None else None,
            model_id=model_id,
            max_workers=a.workers,
            cache_db=(None if a.no_cache else a.cache_db),
            no_cache=a.no_cache,
            resume=a.resume,
            batch_size=a.batch_size,
            context_window=a.context_window,
            video_title=a.video_title,
            genre=a.genre,
            context_bypass_fixed=a.context_bypass_fixed,
            stage2_meta=stage2_meta,
            calibrate_method=a.calibrate,
            val_report=val_rep_batch,
            ci_level=a.ci_level,
            bootstrap_n=a.bootstrap_n,
            seed=a.seed,
            allow_degenerate=a.allow_degenerate,
        )
        print(f"批量完成：成功 {len(report['results'])} 个，失败 {len(report['errors'])} 个")
        print(f"汇总表: {report['summary_csv']}")
        print(f"清单: {report['manifest']}")
        for err in report["errors"]:
            print(f"  失败 {err['target']}: {err['error']}")
        return report

    cache_obj = None if a.no_cache else DanmakuCache(a.cache_db)
    cache_stats = {"enabled": not a.no_cache, "fetch_hit": False, "label_hits": 0, "label_misses": 0}
    track_bundle = None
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
            use_multitrack = bool(a.extra_input) or a.platform == "youtube_info" or str(src_path).lower().endswith(".info.json")
            if use_multitrack:
                from danmakucurve.sources.youtube_tracks import align_comments_to_transcript, assemble_youtube_tracks

                src_list = [src_path] + list(a.extra_input or [])
                track_bundle = assemble_youtube_tracks(
                    src_list,
                    include_meta=a.include_meta,
                    bucket_sec=a.meta_bucket_sec,
                    primary_salt=a.meta_salt,
                )
                if a.align_comments and track_bundle.transcript and track_bundle.untimestamped_comments:
                    aligned, unaligned, rep = align_comments_to_transcript(
                        track_bundle.untimestamped_comments,
                        track_bundle.transcript,
                        lang=a.lang,
                        cache=cache_obj,
                    )
                    track_bundle.aligned_comments = aligned
                    track_bundle.unaligned_global = unaligned
                    track_bundle.alignment_report = rep
                p_name, rows, s_name, _ = track_bundle.resolve_tracks()
                track_bundle.primary_track_name = p_name
                track_bundle.secondary_track_name = s_name
                if track_bundle.title:
                    title = track_bundle.title
                metadata = None
                if not rows:
                    raise SystemExit("多轨数据包中没有可用的时间对齐记录。")
            else:
                rows, metadata = load_corpus(
                    src_path,
                    fmt=input_fmt,
                    col_map=col_map,
                    include_meta=a.include_meta,
                    bucket_sec=a.meta_bucket_sec,
                    primary_salt=a.meta_salt,
                    platform=a.platform,
                )

        if a.discover_taxonomy:
            from danmakucurve.nlp.discover import discover_taxonomy
            from danmakucurve.nlp.taxonomy import parse_taxonomy_yaml

            try:
                disc_res = discover_taxonomy(
                    rows,
                    title=(a.title or a.video_title or title),
                    max_categories=a.discover_max_categories,
                    engine=a.discover_engine,
                    lang=a.lang,
                    cache=cache_obj,
                )
            except RuntimeError as exc:
                raise SystemExit(str(exc))
            if a.discover_out:
                disc_parent = os.path.dirname(os.path.abspath(a.discover_out))
                if disc_parent:
                    os.makedirs(disc_parent, exist_ok=True)
                with open(a.discover_out, "w", encoding="utf-8") as f:
                    f.write(disc_res["yaml"])
            print(f"阶段 1 自动探测完成（引擎: {disc_res['engine']}，共 {len(disc_res['categories'])} 类）：")
            for cat in disc_res["categories"]:
                ex_str = "、".join(cat["examples"][:4]) if cat["examples"] else "兜底"
                print(f"  - {cat['label']} ({cat['estimated_hits']} 条): {cat['description']} [{ex_str}]")
            if a.discover_only:
                return disc_res
            tax = parse_taxonomy_yaml(disc_res["yaml"])
            active_labels = list(tax.labels)

        probs = None
        model_id = None
        prefix_caching_enabled = False
        if backend_kind == "semantic":
            from danmakucurve.nlp.discover import SEMANTIC_MODEL_SPECS, detect_semantic_lang, score_corpus_semantic

            sem_lang = detect_semantic_lang([str(r[1]) for r in rows], lang=a.lang)
            model_id = SEMANTIC_MODEL_SPECS[sem_lang]["model_id"]
            try:
                scored_sem = score_corpus_semantic(
                    rows, taxonomy=tax, cache=cache_obj, lang=sem_lang
                )
            except (ImportError, OSError, RuntimeError) as exc:
                raise SystemExit(f"语义打分引擎未就绪: {exc}")
            labeled = [(t, txt, lab) for t, txt, lab, _ in scored_sem]
            probs = [p for _, _, _, p in scored_sem]
            backend_desc = f"semantic:{model_id.split('/')[-1]}"
        elif backend_kind in ("hf", "vllm", "student"):
            from danmakucurve.nlp.llm_label import build_comment_contexts, label_all_llm

            labeler, backend_desc, model_id = _make_labeler(
                backend_kind, model_name=a.model, taxonomy=tax, student_model=a.student_model
            )
            prefix_caching_enabled = bool(getattr(labeler, "prefix_caching_enabled", False))
            ctxs = build_comment_contexts(
                rows,
                video_title=(a.video_title if a.video_title is not None else (title if a.context_window > 0 or a.genre else "")),
                genre=a.genre or "",
                context_window=a.context_window,
                bypass_fixed=a.context_bypass_fixed,
            )
            extra_kw = {"taxonomy": tax, "cache": cache_obj, "cache_stats": cache_stats}
            if a.batch_size is not None:
                extra_kw["batch_size"] = a.batch_size
            if ctxs is not None:
                extra_kw["contexts"] = ctxs
            if a.context_bypass_fixed:
                extra_kw["bypass_fixed"] = True
            sig = inspect.signature(labeler.label_texts_with_probs)
            accepts_var_kw = any(p.kind == inspect.Parameter.VAR_KEYWORD for p in sig.parameters.values())
            filtered_kw = extra_kw if accepts_var_kw else {k: v for k, v in extra_kw.items() if k in sig.parameters}
            scored = label_all_llm(rows, labeler, return_probs=True, **filtered_kw)
            labeled = [(t, txt, lab) for t, txt, lab, _ in scored]
            probs = [p for _, _, _, p in scored]
        else:
            labeled = label_all(rows, taxonomy=tax)
            backend_desc = "规则+词表"
    finally:
        if cache_obj is not None:
            cache_obj.close()

    actual_bin_sec, is_auto_bin = resolve_bin_sec(labeled, bin_sec=a.bin)
    write_csv(a.csv, labeled, probs=probs, metadata=metadata, taxonomy=tax)

    cal_result = None
    val_report_sha256 = None
    extra_outputs = {}
    if a.calibrate:
        import json
        from danmakucurve.analytics.calibrate import calibrate_bins, write_bin_stats_csv, write_calibrated_json

        val_rep = None
        if a.val_report:
            val_report_sha256 = sha256_file(a.val_report)
            with open(a.val_report, encoding="utf-8-sig") as f:
                val_rep = json.load(f)
        cal_result = calibrate_bins(
            labeled,
            probs=probs,
            bin_sec=("auto" if is_auto_bin else actual_bin_sec),
            relative_progress=a.relative_progress,
            taxonomy=tax,
            method=a.calibrate,
            val_report=val_rep,
            ci_level=a.ci_level,
            bootstrap_n=a.bootstrap_n,
            seed=a.seed,
            allow_degenerate=a.allow_degenerate,
        )
        out_parent = os.path.dirname(os.path.abspath(a.out)) or HERE
        bin_stats_path = write_bin_stats_csv(os.path.join(out_parent, "bin_stats.csv"), cal_result)
        cal_json_path = write_calibrated_json(os.path.join(out_parent, "calibrated_curve.json"), cal_result)
        extra_outputs["bin_stats_csv"] = os.path.basename(bin_stats_path)
        extra_outputs["calibrated_curve_json"] = os.path.basename(cal_json_path)

    plot(
        labeled,
        a.out,
        title=a.title or title,
        bin_sec=actual_bin_sec,
        show_neutral=a.show_neutral,
        proportion=(a.proportion or cal_result is not None),
        taxonomy=tax,
        relative_progress=a.relative_progress,
        auto_bin=is_auto_bin,
        probs=probs,
        calibrated_props=(cal_result["calibrated_series"] if cal_result is not None else None),
        ci_bounds=(
            (cal_result["ci_low_series"], cal_result["ci_high_series"])
            if cal_result is not None
            else None
        ),
        heatmap=(track_bundle.heatmap if track_bundle is not None else None),
        chapters=(track_bundle.chapters if track_bundle is not None else None),
        backdrop_mode=a.backdrop_mode,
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
        outputs={"png": os.path.basename(a.out), "csv": os.path.basename(a.csv), **extra_outputs},
        stage2={
            "inference_engine": backend_kind,
            "prefix_caching_enabled": prefix_caching_enabled,
            "batch_size": a.batch_size,
            "context_mode": context_mode,
            "context_window": int(a.context_window or 0),
            "context_bypass_fixed": bool(a.context_bypass_fixed),
            "genre": a.genre,
            "calibration_method": a.calibrate,
            "validation_report_sha256": val_report_sha256,
            "ci_level": a.ci_level if a.calibrate else None,
            "bootstrap_n": a.bootstrap_n if a.calibrate else None,
            "seed": a.seed if a.calibrate else None,
        },
        multitrack=(track_bundle.to_summary_dict() if track_bundle is not None else None),
    )
    manifest_path = write_manifest(manifest_dir, manifest_data)

    print(f"{len(labeled)} 条弹幕 | " + " ".join(f"{l} {c[l]}" for l in active_labels))
    print(peak_summary["markdown"])
    print(f"图: {a.out}\n表: {a.csv}\n清单: {manifest_path}")
    return labeled


def analyze_corpus(
    input_path,
    out_dir,
    platform="auto",
    taxonomy=None,
    backend="rule",
    model=None,
    student_model=None,
    bin_sec="auto",
    relative_progress=False,
    proportion=True,
    show_neutral=True,
    include_meta=False,
    no_cache=True,
):
    """本地 Python 研究框架高层入口：一行完成解析、标注、画图、摘要与清单输出。"""
    os.makedirs(out_dir, exist_ok=True)
    out_png = os.path.join(out_dir, "curve.png")
    out_csv = os.path.join(out_dir, "labels.csv")
    argv = [
        "--input", str(input_path),
        "--platform", str(platform),
        "--backend", str(backend),
        "--bin", str(bin_sec),
        "--out", out_png,
        "--csv", out_csv,
    ]
    if taxonomy:
        argv.extend(["--taxonomy", str(taxonomy)])
    if model:
        argv.extend(["--model", str(model)])
    if student_model:
        argv.extend(["--student-model", str(student_model)])
    if relative_progress:
        argv.append("--relative-progress")
    if proportion:
        argv.append("--proportion")
    if show_neutral:
        argv.append("--show-neutral")
    if include_meta:
        argv.append("--include-meta")
    if no_cache:
        argv.append("--no-cache")

    labeled = main(argv)
    return {
        "labeled": labeled,
        "count": len(labeled),
        "png": out_png,
        "csv": out_csv,
        "manifest": os.path.join(out_dir, "run_manifest.json"),
    }


if __name__ == "__main__":
    main()
