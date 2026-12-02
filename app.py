"""DanmakuCurve 轻量网页界面（Gradio）。

支持三种输入：内置样例 XML（离线可用）、B 站视频链接/BV 号、上传本地弹幕 XML。
启动方式：
  pip install -e ".[web]"
  python app.py
"""
import argparse
from collections import Counter
import os
import re
import shutil
import tempfile
import threading

from curve import plot, resolve_bin_sec, summarize_peaks
from danmaku import fetch_xml
from importers import detect_format, load_corpus
from label import LABELS, label_all, write_csv
from manifest import build_single_manifest, sha256_text, write_manifest
from taxonomy import build_taxonomy_from_rows, load_taxonomy

HERE = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(HERE, "data")

SAMPLE_PRESETS = {
    "鬼畜 · 哈基米：我无怨无悔 (BV1JjZsYHEHE)": os.path.join(DATA_DIR, "sample_BV1JjZsYHEHE.xml"),
    "萌宠手工 · 给猫做房子 (BV1614y197xJ)": os.path.join(DATA_DIR, "sample_BV1614y197xJ.xml"),
    "自然动物 · 在山上放一盆水 (BV1YNZvYzELw)": os.path.join(DATA_DIR, "sample_BV1YNZvYzELw.xml"),
}

TAXONOMY_PRESETS = {
    "中文弹幕五情绪（默认）": "zh_danmaku_5",
    "英文直播情绪（en_stream_emotions）": "en_stream_emotions",
    "课堂互动反馈（classroom_feedback）": "classroom_feedback",
    "自定义分类（使用下方表格）": "__custom__",
}

MODEL_CHOICES = [
    "Qwen/Qwen2.5-1.5B-Instruct",
    "Qwen/Qwen2.5-7B-Instruct",
    "Qwen/Qwen2.5-14B-Instruct",
    "Qwen/Qwen2.5-0.5B-Instruct",
]

_ALLOWED_TAXONOMY_IDS = frozenset(TAXONOMY_PRESETS.values())

_LABELER_CACHE = {}
_LABELER_CACHE_LOCK = threading.Lock()

_MAX_TEMP_DIRS = 20
_TEMP_DIRS = []
_TEMP_DIRS_LOCK = threading.Lock()


def _make_temp_dir(prefix="danmakucurve_"):
    """创建临时输出目录并仅保留最近 _MAX_TEMP_DIRS 个，自动清理旧目录。"""
    new_dir = tempfile.mkdtemp(prefix=prefix)
    evicted = []
    with _TEMP_DIRS_LOCK:
        _TEMP_DIRS.append(new_dir)
        while len(_TEMP_DIRS) > _MAX_TEMP_DIRS:
            evicted.append(_TEMP_DIRS.pop(0))
    for old_dir in evicted:
        shutil.rmtree(old_dir, ignore_errors=True)
    return new_dir


def _resolve_taxonomy_key(taxonomy_choice):
    if not taxonomy_choice:
        return "zh_danmaku_5"
    if taxonomy_choice in TAXONOMY_PRESETS:
        return TAXONOMY_PRESETS[taxonomy_choice]
    if taxonomy_choice in _ALLOWED_TAXONOMY_IDS:
        return taxonomy_choice
    raise ValueError(
        f"不支持的标签体系选项: {taxonomy_choice!r}（仅允许内置模板或自定义模式）"
    )


def _sanitize_filename_stem(name, default="custom_taxonomy"):
    cleaned = re.sub(r"[^0-9A-Za-z_-]+", "_", str(name or "")).strip("_-")
    return cleaned or default


def _read_uploaded_input(uploaded_file):
    """兼容文件路径字符串、bytes 或带 .name 属性的文件对象，支持 XML/CSV/JSONL。"""
    if uploaded_file is None:
        raise ValueError("请先上传一个语料文件（.xml / .csv / .jsonl）")
    if isinstance(uploaded_file, (bytes, bytearray)):
        text = uploaded_file.decode("utf-8-sig")
        return text, "uploaded", detect_format(text)
    path = uploaded_file.name if hasattr(uploaded_file, "name") else str(uploaded_file)
    if not path or not os.path.isfile(path):
        raise ValueError(f"找不到上传的语料文件: {path}")
    with open(path, encoding="utf-8-sig") as f:
        return f.read(), os.path.basename(path), detect_format(path)


def _get_cached_labeler(model_name):
    from llm_label import LLMLabeler

    with _LABELER_CACHE_LOCK:
        if model_name not in _LABELER_CACHE:
            _LABELER_CACHE.clear()
            _LABELER_CACHE[model_name] = LLMLabeler(model_name)
        return _LABELER_CACHE[model_name]


def taxonomy_to_table_rows(taxonomy_choice=None):
    """把内置标签模板转为网页端可编辑表格行 [[标签名, 说明, 示例词, 颜色], ...]。"""
    key = _resolve_taxonomy_key(taxonomy_choice)
    if key == "__custom__":
        try:
            import gradio as gr
            return gr.update()
        except ImportError:
            return {"__type__": "update"}
    tax = load_taxonomy(key)
    return [
        [
            lab,
            tax.descriptions.get(lab, ""),
            ", ".join(tax.examples.get(lab, ())),
            tax.colors.get(lab, "#a1a1aa"),
        ]
        for lab in tax.labels
    ]


def _normalize_table_rows(custom_rows):
    if custom_rows is None:
        return []
    if hasattr(custom_rows, "values"):
        return custom_rows.values.tolist()
    return list(custom_rows)


def resolve_web_taxonomy(taxonomy_choice=None, custom_rows=None, custom_name="custom_taxonomy"):
    """解析网页端选择的标签体系（仅支持内置模板或简易表格自定义）。"""
    mapped = _resolve_taxonomy_key(taxonomy_choice)
    if mapped == "__custom__":
        return build_taxonomy_from_rows(custom_name, _normalize_table_rows(custom_rows))
    return load_taxonomy(mapped)


def export_taxonomy_yaml(taxonomy_choice=None, custom_rows=None, custom_name="custom_taxonomy", out_dir=None):
    """将当前网页端标签体系导出为标准 YAML 文件，返回文件路径。"""
    tax = resolve_web_taxonomy(taxonomy_choice, custom_rows=custom_rows, custom_name=custom_name)
    work_dir = out_dir or _make_temp_dir(prefix="danmakucurve_tax_")
    os.makedirs(work_dir, exist_ok=True)
    safe_name = _sanitize_filename_stem(tax.name)
    yaml_path = os.path.join(work_dir, f"{safe_name}.yaml")
    with open(yaml_path, "w", encoding="utf-8") as f:
        f.write(tax.to_yaml())
    return yaml_path


def _format_summary(title, total, counts, backend_desc, include_meta, labels=None):
    active_labels = list(labels) if labels is not None else LABELS
    lines = [
        f"### {title}",
        f"- 弹幕总数：**{total}** 条 | 标注方式：`{backend_desc}`"
        + (" | 已包含脱敏元数据" if include_meta else ""),
        "",
        "| 情绪 | 条数 | 占比 |",
        "|---|---:|---:|",
    ]
    for lab in active_labels:
        c = counts.get(lab, 0)
        pct = (c / total * 100.0) if total else 0.0
        lines.append(f"| {lab} | {c} | {pct:.1f}% |")
    return "\n".join(lines)


def analyze_danmaku(
    source_mode="内置样例",
    preset_name=None,
    url_or_bvid="",
    xml_file=None,
    bin_sec=5,
    proportion=True,
    show_neutral=True,
    include_meta=False,
    backend="词表（离线/最快）",
    model_name="Qwen/Qwen2.5-1.5B-Instruct",
    out_dir=None,
    col_map=None,
    taxonomy_name=None,
    custom_taxonomy_rows=None,
    auto_bin=False,
    relative_progress=False,
    platform="auto",
):
    """核心分析入口，与 Gradio 解耦以便离线单元测试。

    返回 (png_path, csv_path, summary_markdown, preview_rows)。
    """
    if not auto_bin:
        if isinstance(bin_sec, bool) or not isinstance(bin_sec, (int, float)) or bin_sec <= 0:
            raise ValueError(f"分段秒数必须大于 0，当前为: {bin_sec!r}")
        bin_sec = int(bin_sec) if float(bin_sec).is_integer() else float(bin_sec)

    if source_mode == "内置样例":
        preset_key = preset_name or next(iter(SAMPLE_PRESETS))
        if preset_key not in SAMPLE_PRESETS:
            raise ValueError(f"未知样例预设: {preset_key}")
        xml_path = SAMPLE_PRESETS[preset_key]
        if not os.path.isfile(xml_path):
            raise ValueError(f"找不到内置样例文件: {xml_path}")
        with open(xml_path, encoding="utf-8-sig") as f:
            raw_text = f.read()
        fmt = "xml"
        title = preset_key
    elif source_mode == "B 站链接":
        target = (url_or_bvid or "").strip()
        if not target:
            raise ValueError("请输入 B 站视频链接或 BV 号")
        title, raw_text = fetch_xml(target)
        fmt = "xml"
    elif source_mode in ("上传 XML", "上传文件", "上传文件（XML / CSV / JSONL）"):
        raw_text, title, fmt = _read_uploaded_input(xml_file)
    else:
        raise ValueError(f"未知输入来源: {source_mode}")

    rows, metadata = load_corpus(
        raw_text,
        fmt=fmt,
        col_map=col_map,
        include_meta=bool(include_meta),
        bucket_sec=3600,
        platform=platform,
    )

    tax = resolve_web_taxonomy(taxonomy_name, custom_rows=custom_taxonomy_rows)
    active_labels = list(tax.labels)

    probs = None
    if str(backend).startswith("Qwen"):
        from llm_label import label_all_llm

        labeler = _get_cached_labeler(model_name)
        scored = label_all_llm(rows, labeler, return_probs=True, taxonomy=tax)
        labeled = [(t, txt, lab) for t, txt, lab, _ in scored]
        probs = [p for _, _, _, p in scored]
        backend_desc = f"{model_name.split('/')[-1]}+规则"
    else:
        labeled = label_all(rows, taxonomy=tax)
        backend_desc = f"规则+词表（{tax.name}）" if tax.name != "zh_danmaku_5" else "规则+词表"

    work_dir = out_dir or _make_temp_dir(prefix="danmakucurve_")
    os.makedirs(work_dir, exist_ok=True)
    png_path = os.path.join(work_dir, "curve.png")
    csv_path = os.path.join(work_dir, "labels.csv")

    actual_bin_sec, is_auto_bin = resolve_bin_sec(
        labeled, bin_sec=("auto" if auto_bin else bin_sec)
    )
    write_csv(csv_path, labeled, probs=probs, metadata=metadata, taxonomy=tax)
    plot(
        labeled,
        png_path,
        title=f"{title}（{len(labeled)} 条 · {backend_desc}）",
        bin_sec=actual_bin_sec,
        show_neutral=bool(show_neutral),
        proportion=bool(proportion),
        taxonomy=tax,
        relative_progress=bool(relative_progress),
        auto_bin=is_auto_bin,
        probs=probs,
    )

    counts = Counter(lab for _, _, lab in labeled)
    peak_summary = summarize_peaks(
        labeled,
        bin_sec=("auto" if is_auto_bin else actual_bin_sec),
        taxonomy=tax,
        relative_progress=bool(relative_progress),
    )
    write_manifest(
        work_dir,
        build_single_manifest(
            input_source=title,
            input_format=fmt,
            input_sha256=sha256_text(raw_text),
            backend_name=backend_desc,
            model_id=(model_name if str(backend).startswith("Qwen") else None),
            taxonomy=tax,
            bin_sec=actual_bin_sec,
            auto_bin=is_auto_bin,
            relative_progress=bool(relative_progress),
            include_meta=bool(include_meta),
            meta_bucket_sec=3600,
            custom_salt_provided=False,
            total_records=len(labeled),
            label_counts=dict(counts),
            duration_sec=peak_summary["duration_sec"],
            sparsity=peak_summary["sparsity"],
            outputs={"png": "curve.png", "csv": "labels.csv"},
        ),
    )
    summary_md = (
        _format_summary(title, len(labeled), counts, backend_desc, bool(include_meta), labels=active_labels)
        + "\n\n"
        + peak_summary["markdown"]
    )
    preview_rows = [[f"{t:.1f}", txt, lab] for t, txt, lab in labeled[:25]]
    return png_path, csv_path, summary_md, preview_rows


def build_app():
    """构建 Gradio Blocks 界面；需要安装 gradio（pip install -e '.[web]'）。"""
    try:
        import gradio as gr
    except ImportError as e:
        raise RuntimeError("未安装 gradio。请先运行：pip install -e \".[web]\"") from e

    with gr.Blocks(title="DanmakuCurve · 弹幕情绪曲线") as demo:
        gr.Markdown(
            "# 💬 → 📈 DanmakuCurve · 弹幕情绪曲线\n"
            "把 B 站视频弹幕标成 5 种情绪（开心 / 惊讶 / 感动 / 愤怒 / 无感），按视频时间画成情绪曲线。"
            "仅用于娱乐、生活、动物、鬼畜等非政治视频。"
        )
        with gr.Row():
            with gr.Column(scale=1):
                source_mode = gr.Radio(
                    choices=["内置样例", "B 站链接", "上传文件（XML / CSV / JSONL）"],
                    value="内置样例",
                    label="数据来源",
                )
                preset_name = gr.Dropdown(
                    choices=list(SAMPLE_PRESETS.keys()),
                    value=next(iter(SAMPLE_PRESETS)),
                    label="内置样例视频（离线可直接体验）",
                )
                url_or_bvid = gr.Textbox(
                    placeholder="https://www.bilibili.com/video/BV1JjZsYHEHE",
                    label="B 站视频链接或 BV 号（选择「B 站链接」时使用）",
                )
                xml_file = gr.File(
                    file_types=[".xml", ".csv", ".jsonl", ".ndjson", ".json"],
                    label="上传语料文件（支持 B 站/Niconico XML、CSV、JSONL、YouTube/Twitch JSON）",
                )
                taxonomy_choice = gr.Dropdown(
                    choices=list(TAXONOMY_PRESETS.keys()),
                    value="中文弹幕五情绪（默认）",
                    label="标签体系模板",
                )
                with gr.Accordion("自定义分类（免写 YAML，支持一键导出）", open=False):
                    custom_tax_table = gr.Dataframe(
                        headers=["标签名", "说明", "示例词", "颜色"],
                        value=taxonomy_to_table_rows("zh_danmaku_5"),
                        interactive=True,
                        label="选择「自定义分类（使用下方表格）」时生效",
                    )
                    with gr.Row():
                        export_yaml_btn = gr.Button("一键导出 YAML 配置")
                        export_yaml_file = gr.File(label="下载 YAML 配置")
                with gr.Row():
                    auto_bin = gr.Checkbox(value=False, label="自动分段（按时长推荐）")
                    relative_progress = gr.Checkbox(value=False, label="0%–100% 相对进度横轴")
                bin_sec = gr.Slider(minimum=2, maximum=60, value=5, step=1, label="时间分段（秒，未开自动分段时生效）")
                backend = gr.Radio(
                    choices=["词表（离线/最快）", "Qwen 小模型（需 GPU）"],
                    value="词表（离线/最快）",
                    label="标注方式",
                )
                model_name = gr.Dropdown(
                    choices=MODEL_CHOICES,
                    value=MODEL_CHOICES[0],
                    label="Qwen 模型（选择「Qwen 小模型」时使用）",
                )
                with gr.Row():
                    proportion = gr.Checkbox(value=True, label="情绪占比视图")
                    show_neutral = gr.Checkbox(value=True, label="显示无感基线")
                    include_meta = gr.Checkbox(value=False, label="导出脱敏元数据")
                run_btn = gr.Button("生成情绪曲线", variant="primary")

            with gr.Column(scale=2):
                out_img = gr.Image(type="filepath", label="情绪曲线")
                out_summary = gr.Markdown(label="情绪统计")
                with gr.Row():
                    out_png_file = gr.File(label="下载曲线 PNG")
                    out_csv_file = gr.File(label="下载标注 CSV")
                out_preview = gr.Dataframe(
                    headers=["秒", "弹幕", "情绪"],
                    label="前 25 条标注预览",
                    interactive=False,
                )

        def _on_run(
            src_mode,
            p_name,
            u_bvid,
            x_file,
            b_sec,
            prop,
            s_neu,
            inc_meta,
            bk,
            m_name,
            tax_choice,
            custom_rows,
            use_auto_bin,
            use_rel_prog,
        ):
            png_path, csv_path, summary_md, preview = analyze_danmaku(
                source_mode=src_mode,
                preset_name=p_name,
                url_or_bvid=u_bvid,
                xml_file=x_file,
                bin_sec=b_sec,
                proportion=prop,
                show_neutral=s_neu,
                include_meta=inc_meta,
                backend=bk,
                model_name=m_name,
                taxonomy_name=tax_choice,
                custom_taxonomy_rows=custom_rows,
                auto_bin=use_auto_bin,
                relative_progress=use_rel_prog,
            )
            return png_path, summary_md, png_path, csv_path, preview

        taxonomy_choice.change(
            fn=taxonomy_to_table_rows,
            inputs=[taxonomy_choice],
            outputs=[custom_tax_table],
        )
        export_yaml_btn.click(
            fn=export_taxonomy_yaml,
            inputs=[taxonomy_choice, custom_tax_table],
            outputs=[export_yaml_file],
        )

        run_btn.click(
            fn=_on_run,
            inputs=[
                source_mode,
                preset_name,
                url_or_bvid,
                xml_file,
                bin_sec,
                proportion,
                show_neutral,
                include_meta,
                backend,
                model_name,
                taxonomy_choice,
                custom_tax_table,
                auto_bin,
                relative_progress,
            ],
            outputs=[out_img, out_summary, out_png_file, out_csv_file, out_preview],
        )
    return demo


def main(argv=None):
    ap = argparse.ArgumentParser(description="启动 DanmakuCurve Gradio 网页界面")
    ap.add_argument("--host", default="127.0.0.1", help="监听地址，默认 127.0.0.1")
    ap.add_argument("--port", type=int, default=7860, help="监听端口，默认 7860")
    ap.add_argument("--share", action="store_true", help="开启 Gradio 公网临时链接")
    args = ap.parse_args(argv)
    build_app().launch(server_name=args.host, server_port=args.port, share=args.share)


if __name__ == "__main__":
    main()
