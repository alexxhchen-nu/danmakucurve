"""DanmakuCurve 轻量网页界面（Gradio）。

支持三种输入：内置样例 XML（离线可用）、B 站视频链接/BV 号、上传本地弹幕 XML。
启动方式：
  pip install -e ".[web]"
  python app.py
"""
import argparse
from collections import Counter
import os
import tempfile

from curve import plot
from danmaku import fetch_xml, parse_xml, parse_xml_with_metadata
from label import LABELS, label_all, write_csv

HERE = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(HERE, "data")

SAMPLE_PRESETS = {
    "鬼畜 · 哈基米：我无怨无悔 (BV1JjZsYHEHE)": os.path.join(DATA_DIR, "sample_BV1JjZsYHEHE.xml"),
    "萌宠手工 · 给猫做房子 (BV1614y197xJ)": os.path.join(DATA_DIR, "sample_BV1614y197xJ.xml"),
    "自然动物 · 在山上放一盆水 (BV1YNZvYzELw)": os.path.join(DATA_DIR, "sample_BV1YNZvYzELw.xml"),
}

MODEL_CHOICES = [
    "Qwen/Qwen2.5-1.5B-Instruct",
    "Qwen/Qwen2.5-7B-Instruct",
    "Qwen/Qwen2.5-14B-Instruct",
    "Qwen/Qwen2.5-0.5B-Instruct",
]

_LABELER_CACHE = {}


def _read_xml_input(xml_file):
    """兼容文件路径字符串、bytes 或带 .name 属性的文件对象。"""
    if xml_file is None:
        raise ValueError("请先上传一个弹幕 XML 文件")
    if isinstance(xml_file, (bytes, bytearray)):
        return xml_file.decode("utf-8"), "uploaded.xml"
    path = xml_file.name if hasattr(xml_file, "name") else str(xml_file)
    if not path or not os.path.isfile(path):
        raise ValueError(f"找不到上传的 XML 文件: {path}")
    with open(path, encoding="utf-8") as f:
        return f.read(), os.path.basename(path)


def _get_cached_labeler(model_name):
    from llm_label import LLMLabeler

    if model_name not in _LABELER_CACHE:
        _LABELER_CACHE.clear()
        _LABELER_CACHE[model_name] = LLMLabeler(model_name)
    return _LABELER_CACHE[model_name]


def _format_summary(title, total, counts, backend_desc, include_meta):
    lines = [
        f"### {title}",
        f"- 弹幕总数：**{total}** 条 | 标注方式：`{backend_desc}`"
        + (" | 已包含脱敏元数据" if include_meta else ""),
        "",
        "| 情绪 | 条数 | 占比 |",
        "|---|---:|---:|",
    ]
    for lab in LABELS:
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
):
    """核心分析入口，与 Gradio 解耦以便离线单元测试。

    返回 (png_path, csv_path, summary_markdown, preview_rows)。
    """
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
        with open(xml_path, encoding="utf-8") as f:
            xml_text = f.read()
        title = preset_key
    elif source_mode == "B 站链接":
        target = (url_or_bvid or "").strip()
        if not target:
            raise ValueError("请输入 B 站视频链接或 BV 号")
        title, xml_text = fetch_xml(target)
    elif source_mode == "上传 XML":
        xml_text, title = _read_xml_input(xml_file)
    else:
        raise ValueError(f"未知输入来源: {source_mode}")

    if include_meta:
        meta_rows = parse_xml_with_metadata(xml_text, bucket_sec=3600)
        rows = [(t, txt) for t, txt, _, _ in meta_rows]
    else:
        meta_rows = None
        rows = parse_xml(xml_text)

    if not rows:
        raise ValueError("XML 中没有解析到有效弹幕")

    probs = None
    if str(backend).startswith("Qwen"):
        from llm_label import label_all_llm

        labeler = _get_cached_labeler(model_name)
        scored = label_all_llm(rows, labeler, return_probs=True)
        labeled = [(t, txt, lab) for t, txt, lab, _ in scored]
        probs = [p for _, _, _, p in scored]
        backend_desc = f"{model_name.split('/')[-1]}+笑类词表"
    else:
        labeled = label_all(rows)
        backend_desc = "规则+词表"

    work_dir = out_dir or tempfile.mkdtemp(prefix="danmakucurve_")
    os.makedirs(work_dir, exist_ok=True)
    png_path = os.path.join(work_dir, "curve.png")
    csv_path = os.path.join(work_dir, "labels.csv")

    write_csv(csv_path, labeled, probs=probs, metadata=meta_rows)
    plot(
        labeled,
        png_path,
        title=f"{title}（{len(labeled)} 条 · {backend_desc}）",
        bin_sec=bin_sec,
        show_neutral=bool(show_neutral),
        proportion=bool(proportion),
    )

    counts = Counter(lab for _, _, lab in labeled)
    summary_md = _format_summary(title, len(labeled), counts, backend_desc, bool(include_meta))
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
                    choices=["内置样例", "B 站链接", "上传 XML"],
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
                    file_types=[".xml"],
                    label="上传弹幕 XML（选择「上传 XML」时使用）",
                )
                bin_sec = gr.Slider(minimum=2, maximum=60, value=5, step=1, label="时间分段（秒）")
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

        def _on_run(*args):
            png_path, csv_path, summary_md, preview = analyze_danmaku(*args)
            return png_path, summary_md, png_path, csv_path, preview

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
