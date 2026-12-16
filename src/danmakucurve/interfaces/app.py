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

from danmakucurve.analytics.curve import plot, resolve_bin_sec, summarize_peaks
from danmakucurve.sources.danmaku import fetch_xml
from danmakucurve.sources.importers import detect_format, load_corpus
from danmakucurve.nlp.label import LABELS, label_all, write_csv
from danmakucurve.runtime.manifest import build_single_manifest, sha256_text, write_manifest
from danmakucurve.nlp.taxonomy import build_taxonomy_from_rows, load_taxonomy

from danmakucurve._paths import get_project_root
HERE = get_project_root()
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

TAXONOMY_PRESETS_EN = {
    "Chinese Danmaku 5 Emotions (default)": "zh_danmaku_5",
    "English Stream Emotions": "en_stream_emotions",
    "Classroom Feedback": "classroom_feedback",
    "Custom taxonomy (table below)": "__custom__",
}

UI_COPY = {
    "zh": {
        "header": (
            "# 💬 → 📈 DanmakuCurve · 弹幕情绪曲线\n"
            "把视频弹幕或直播评论按时间整理成情绪变化曲线，用来观察观众在哪些片段最开心、惊讶、感动或不满。"
            "支持 B 站、YouTube、Twitch、Niconico 以及常见 CSV 表格，请仅用于娱乐、生活、动物、课堂等非政治内容。"
        ),
        "guide_title": "📖 3 步快速上手（第一次用先看这里）",
        "guide_md": (
            "1. **先用内置样例试跑一次**：保持「内置样例」不变，直接点击下方蓝色的「生成情绪曲线」，几秒钟就能在右侧看到示例曲线和文字统计。\n"
            "2. **换成自己的数据**：选「B 站链接」贴入视频网址或 BV 号，或者选「上传文件」拖入 B 站 / Niconico 的 XML、YouTube / Twitch 聊天记录 JSON，以及自己整理的 CSV 表格。\n"
            "3. **下载结果**：右侧会同时给出曲线图片（PNG）和带标注的表格（CSV，Excel 可直接打开）。如果需要调分段秒数、切 Qwen 大模型或自定义标签，在上方切到「完整模式（开发者与研究者）」即可。"
        ),
        "source_label": "第一步：选择数据来源",
        "source_choices": ["内置样例", "B 站链接", "上传文件（XML / CSV / JSONL）"],
        "preset_label": "选择一个内置样例视频（无需联网）",
        "url_label": "粘贴 B 站视频链接或 BV 号",
        "file_label": "上传弹幕或评论文件（支持 XML、CSV、JSONL、YouTube / Twitch JSON）",
        "tax_label": "第二步：选择情绪分类模板",
        "run_btn": "生成情绪曲线",
        "img_label": "情绪变化曲线",
        "summary_label": "统计摘要与情绪高点",
        "png_label": "下载曲线图片（PNG）",
        "csv_label": "下载标注表格（CSV）",
        "preview_label": "前 25 条标注结果预览",
    },
    "en": {
        "header": (
            "# 💬 → 📈 DanmakuCurve · Time-Aligned Emotion Curves\n"
            "Turn video danmaku or livestream chat into a timeline of audience emotions to see when viewers feel joy, surprise, moved, or anger. "
            "Works with Bilibili, YouTube, Twitch, Niconico, and CSV files. Use only for non-political videos such as entertainment, daily life, animals, or lectures."
        ),
        "guide_title": "📖 3-Step Quick Guide (Start Here)",
        "guide_md": (
            "1. **Try a built-in sample first**: Keep **Sample video** selected and click **Generate Emotion Curve** below to see an example curve and summary in seconds.\n"
            "2. **Use your own data**: Pick **Bilibili link** to paste a video URL or BV ID, or pick **Upload file** to drop a Bilibili/Niconico XML, YouTube/Twitch chat JSON, or a CSV table.\n"
            "3. **Download results**: Grab the chart PNG and the labeled CSV table (opens cleanly in Excel) on the right. Need custom bins, Qwen LLM scoring, or custom labels? Switch to **Developer & Researcher Mode** at the top."
        ),
        "source_label": "Step 1: Choose your data source",
        "source_choices": ["Sample video", "Bilibili link", "Upload file (XML / CSV / JSON)"],
        "preset_label": "Pick a built-in sample video (works offline)",
        "url_label": "Paste a Bilibili video URL or BV ID",
        "file_label": "Upload chat or danmaku file (XML, CSV, JSONL, YouTube / Twitch JSON)",
        "tax_label": "Step 2: Choose an emotion template",
        "run_btn": "Generate Emotion Curve",
        "img_label": "Emotion Curve",
        "summary_label": "Summary & Peak Moments",
        "png_label": "Download Chart (PNG)",
        "csv_label": "Download Labels (CSV)",
        "preview_label": "First 25 Labeled Comments",
    },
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
    if taxonomy_choice in TAXONOMY_PRESETS_EN:
        return TAXONOMY_PRESETS_EN[taxonomy_choice]
    if taxonomy_choice in _ALLOWED_TAXONOMY_IDS:
        return taxonomy_choice
    raise ValueError(
        f"不支持的标签体系选项: {taxonomy_choice!r}（仅允许内置模板或自定义模式）"
    )


def _normalize_source_mode(source_mode):
    mapping = {
        "内置样例": "sample",
        "Sample video": "sample",
        "B 站链接": "url",
        "Bilibili link": "url",
        "上传 XML": "upload",
        "上传文件": "upload",
        "上传文件（XML / CSV / JSONL）": "upload",
        "Upload file (XML / CSV / JSON)": "upload",
        "Upload file": "upload",
    }
    if source_mode in mapping:
        return mapping[source_mode]
    raise ValueError(f"未知输入来源: {source_mode}")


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
    from danmakucurve.nlp.llm_label import LLMLabeler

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
            tax.colors.get(lab, "#71717a"),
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


def _format_summary(title, total, counts, backend_desc, include_meta, labels=None, lang="zh"):
    active_labels = list(labels) if labels is not None else LABELS
    if lang == "en":
        lines = [
            f"### {title}",
            f"- Total comments: **{total}** | Method: `{backend_desc}`"
            + (" | Anonymized metadata included" if include_meta else ""),
            "",
            "| Label | Count | Share |",
            "|---|---:|---:|",
        ]
    else:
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
    lang="zh",
):
    """核心分析入口，与 Gradio 解耦以便离线单元测试。

    返回 (png_path, csv_path, summary_markdown, preview_rows)。
    """
    if not auto_bin:
        if isinstance(bin_sec, bool) or not isinstance(bin_sec, (int, float)) or bin_sec <= 0:
            raise ValueError(f"分段秒数必须大于 0，当前为: {bin_sec!r}")
        bin_sec = int(bin_sec) if float(bin_sec).is_integer() else float(bin_sec)

    norm_mode = _normalize_source_mode(source_mode)
    if norm_mode == "sample":
        preset_key = preset_name or next(iter(SAMPLE_PRESETS))
        if preset_key not in SAMPLE_PRESETS:
            raise ValueError(f"未知样例预设: {preset_key}")
        xml_path = SAMPLE_PRESETS[preset_key]
        if not os.path.isfile(xml_path):
            raise ValueError(
                f"找不到内置样例文件: {xml_path}。请升级 danmakucurve 到最新版，或改用「B 站链接」/「上传文件」。"
            )
        with open(xml_path, encoding="utf-8-sig") as f:
            raw_text = f.read()
        fmt = "xml"
        title = preset_key
    elif norm_mode == "url":
        target = (url_or_bvid or "").strip()
        if not target:
            raise ValueError("请输入 B 站视频链接或 BV 号")
        title, raw_text = fetch_xml(target)
        fmt = "xml"
    else:
        raw_text, title, fmt = _read_uploaded_input(xml_file)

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
        from danmakucurve.nlp.llm_label import label_all_llm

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
        _format_summary(
            title,
            len(labeled),
            counts,
            backend_desc,
            bool(include_meta),
            labels=active_labels,
            lang=lang,
        )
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

    zh = UI_COPY["zh"]
    with gr.Blocks(title="DanmakuCurve · 弹幕情绪曲线") as demo:
        header_md = gr.Markdown(zh["header"])
        with gr.Row():
            lang_switch = gr.Radio(
                choices=["简体中文", "English"],
                value="简体中文",
                label="语言 / Language",
            )
            mode_switch = gr.Radio(
                choices=["简单模式（非技术用户）", "完整模式（开发者与研究者）"],
                value="简单模式（非技术用户）",
                label="界面模式 / Interface Mode",
            )
        with gr.Accordion(zh["guide_title"], open=True) as guide_acc:
            guide_md = gr.Markdown(zh["guide_md"])

        with gr.Row():
            with gr.Column(scale=1):
                source_mode = gr.Radio(
                    choices=zh["source_choices"],
                    value=zh["source_choices"][0],
                    label=zh["source_label"],
                )
                preset_name = gr.Dropdown(
                    choices=list(SAMPLE_PRESETS.keys()),
                    value=next(iter(SAMPLE_PRESETS)),
                    label=zh["preset_label"],
                    visible=True,
                )
                url_or_bvid = gr.Textbox(
                    placeholder="https://www.bilibili.com/video/BV1JjZsYHEHE",
                    label=zh["url_label"],
                    visible=False,
                )
                xml_file = gr.File(
                    file_types=[".xml", ".csv", ".jsonl", ".ndjson", ".json"],
                    label=zh["file_label"],
                    visible=False,
                )
                taxonomy_choice = gr.Dropdown(
                    choices=list(TAXONOMY_PRESETS.keys()),
                    value="中文弹幕五情绪（默认）",
                    label=zh["tax_label"],
                )
                run_btn = gr.Button(zh["run_btn"], variant="primary")

                with gr.Group(visible=False) as advanced_group:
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
                    bin_sec = gr.Slider(
                        minimum=2,
                        maximum=60,
                        value=5,
                        step=1,
                        label="时间分段（秒，未开自动分段时生效）",
                    )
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

            with gr.Column(scale=2):
                out_img = gr.Image(type="filepath", label=zh["img_label"])
                out_summary = gr.Markdown(label=zh["summary_label"])
                with gr.Row():
                    out_png_file = gr.File(label=zh["png_label"])
                    out_csv_file = gr.File(label=zh["csv_label"])
                out_preview = gr.Dataframe(
                    headers=["秒", "弹幕", "情绪"],
                    label=zh["preview_label"],
                    interactive=False,
                )

        def _on_source_change(src):
            norm = _normalize_source_mode(src)
            return (
                gr.update(visible=(norm == "sample")),
                gr.update(visible=(norm == "url")),
                gr.update(visible=(norm == "upload")),
            )

        def _on_mode_change(mode_val):
            is_dev = ("完整" in str(mode_val)) or ("Developer" in str(mode_val))
            return gr.update(visible=is_dev)

        def _on_lang_change(lang_val):
            code = "en" if lang_val == "English" else "zh"
            c = UI_COPY[code]
            tax_choices = list(TAXONOMY_PRESETS_EN.keys()) if code == "en" else list(TAXONOMY_PRESETS.keys())
            mode_choices = (
                ["Simple Mode (Non-Developers)", "Developer & Researcher Mode (Full Controls)"]
                if code == "en"
                else ["简单模式（非技术用户）", "完整模式（开发者与研究者）"]
            )
            return (
                gr.update(value=c["header"]),
                gr.update(label=c["guide_title"]),
                gr.update(value=c["guide_md"]),
                gr.update(choices=mode_choices, value=mode_choices[0]),
                gr.update(choices=c["source_choices"], value=c["source_choices"][0], label=c["source_label"]),
                gr.update(label=c["preset_label"], visible=True),
                gr.update(label=c["url_label"], visible=False),
                gr.update(label=c["file_label"], visible=False),
                gr.update(choices=tax_choices, value=tax_choices[0], label=c["tax_label"]),
                gr.update(value=c["run_btn"]),
                gr.update(label=c["img_label"]),
                gr.update(label=c["png_label"]),
                gr.update(label=c["csv_label"]),
                gr.update(label=c["preview_label"]),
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
            lang_val,
        ):
            code = "en" if lang_val == "English" else "zh"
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
                lang=code,
            )
            return png_path, summary_md, png_path, csv_path, preview

        source_mode.change(
            fn=_on_source_change,
            inputs=[source_mode],
            outputs=[preset_name, url_or_bvid, xml_file],
        )
        mode_switch.change(
            fn=_on_mode_change,
            inputs=[mode_switch],
            outputs=[advanced_group],
        )
        lang_switch.change(
            fn=_on_lang_change,
            inputs=[lang_switch],
            outputs=[
                header_md,
                guide_acc,
                guide_md,
                mode_switch,
                source_mode,
                preset_name,
                url_or_bvid,
                xml_file,
                taxonomy_choice,
                run_btn,
                out_img,
                out_png_file,
                out_csv_file,
                out_preview,
            ],
        )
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
                lang_switch,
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
