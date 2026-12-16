"""把本文件夹的代码打包成一个 Colab notebook：DanmakuCurve.ipynb。
改了 danmaku.py / label.py / curve.py / llm_label.py 之后，重新跑一次：python make_notebook.py
"""
import base64
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
WORKDIR = "/content/danmakucurve"
MODULES = [
    "danmaku.py",
    "importers.py",
    "adapters.py",
    "taxonomy.py",
    "discover.py",
    "label.py",
    "llm_label.py",
    "vllm_label.py",
    "distill.py",
    "curve.py",
    "calibrate.py",
    "cache.py",
    "manifest.py",
    "run.py",
    "batch.py",
    "validate.py",
    "app.py",
    "api.py",
    "youtube_tracks.py",
]


def _list_package_files():
    pkg_dir = os.path.join(HERE, "src", "danmakucurve")
    if not os.path.isdir(pkg_dir):
        return []
    out = []
    for root, _dirs, files in os.walk(pkg_dir):
        for fn in files:
            if fn.endswith(".py"):
                rel = os.path.relpath(os.path.join(root, fn), HERE).replace("\\", "/")
                out.append(rel)
    return sorted(out)


def _list_taxonomy_files():
    tax_dir = os.path.join(HERE, "taxonomies")
    if not os.path.isdir(tax_dir):
        return []
    return [
        f"taxonomies/{fn}"
        for fn in sorted(os.listdir(tax_dir))
        if fn.endswith(".yaml")
    ]


def _list_sample_data_files():
    data_dir = os.path.join(HERE, "data")
    if not os.path.isdir(data_dir):
        return []
    return [
        f"data/{fn}"
        for fn in sorted(os.listdir(data_dir))
        if fn.endswith(".xml")
    ]


def md(text):
    return {"cell_type": "markdown", "metadata": {}, "source": text.strip("\n").splitlines(True)}


def code(text, form=True):
    meta = {"cellView": "form"} if form else {}
    return {"cell_type": "code", "metadata": meta, "execution_count": None, "outputs": [],
            "source": text.strip("\n").splitlines(True)}


INTRO = """
# DanmakuCurve：视频弹幕动态分类与情绪曲线（Colab GPU 版）

贴一个 B 站视频链接，支持 **两阶段动态类别自动探测（BGE / E5 多语句向量聚类）** 或 **固定五情绪模板**，按视频时间画成高分辨率曲线并导出 CSV / YAML。

**怎么用（3 步）**
1. 菜单 **代码执行程序 → 更改运行时类型**，选 **T4 GPU**，保存（只要设一次）。
2. 在下面 ① 里选择视频与分类模式（推荐「自动探测本视频专属分类」）。
3. 菜单 **代码执行程序 → 全部运行**。图会显示在下方，PNG / CSV / 专属分类 YAML 会自动保存。

💡 **想配合现代交互式 Web Studio 使用？** 运行完 ② 后，在最底部 **⑤** 勾选开启云端 GPU 隧道，把生成的 `trycloudflare.com` 链接粘进网页端即可零配置调用当前 Colab T4 算力！
请只用来分析不涉及政治的视频（娱乐、萌宠、科普、生活、课堂等）。
"""

SETTINGS = """
#@title ① 选视频与参数
视频预设 = "萌宠手工 · 给猫做房子 (BV1614y197xJ)"  #@param ["批量对比 · 全部 3 个内置样例", "鬼畜 · 哈基米：我无怨无悔 (BV1JjZsYHEHE)", "萌宠手工 · 给猫做房子 (BV1614y197xJ)", "自然动物 · 在山上放一盆水 (BV1YNZvYzELw)", "自定义链接（单条或多条用逗号分隔）"]
视频链接 = "https://www.bilibili.com/video/BV1614y197xJ"  #@param {type:"string"}
分类模式 = "自动探测本视频专属分类（推荐）"  #@param ["自动探测本视频专属分类（推荐）", "固定五情绪（开心/惊讶/感动/愤怒/无感）"]
探测分类数 = 5  #@param {type:"slider", min:4, max:7, step:1}
每段秒数 = 5  #@param {type:"integer"}
标注方式 = "句向量语义原型（免费，推荐配合自动探测）"  #@param ["句向量语义原型（免费，推荐配合自动探测）", "小模型（免费，需 GPU）", "词表（最快）", "API（需要 key）"]
模型 = "自动（按当前 GPU 选稳妥模型）"  #@param ["自动（按当前 GPU 选稳妥模型）", "Qwen/Qwen2.5-7B-Instruct", "Qwen/Qwen2.5-14B-Instruct", "Qwen/Qwen2.5-1.5B-Instruct", "Qwen/Qwen2.5-32B-Instruct", "Qwen/Qwen2.5-0.5B-Instruct"]
纵轴模式 = "情绪占比"  #@param ["情绪占比", "弹幕条数"]
显示无感基线 = False  #@param {type:"boolean"}
"""

API = """
#@title （可选）API 设置：只有 ① 里选了「API」才会用
# key 不要写在这里。点左边栏的钥匙图标（密钥 / Secrets），新建一个叫 LLM_API_KEY 的密钥，把 key 填进去，并打开"笔记本访问权限"。
API地址 = "https://api.together.xyz/v1"  #@param ["https://api.together.xyz/v1", "https://api.z.ai/api/paas/v4"]
API模型 = "Qwen/Qwen2.5-7B-Instruct-Turbo"  #@param {type:"string"}
"""

RUN = """
#@title ③ 跑起来
import collections
import os
import sys

sys.path.insert(0, os.path.join(WORKDIR, "src"))
sys.path.insert(0, WORKDIR)
from IPython.display import Image, display

from batch import parse_targets, run_batch
from curve import plot
from danmaku import bvid_from_url, fetch_xml, parse_xml
from label import LABELS, label_all, write_csv


def _get_gpu_labeler():
    import gc
    import torch

    if not torch.cuda.is_available():
        print("现在没有 GPU，先用词表。想用小模型：代码执行程序 → 更改运行时类型 → T4/L4/A100 GPU，再全部运行。")
        return None, "词表"

    from llm_label import LLMLabeler
    props = torch.cuda.get_device_properties(0)
    vram_gb = props.total_memory / (1024 ** 3)
    ram_msg = ""
    if hasattr(os, "sysconf") and "SC_PHYS_PAGES" in os.sysconf_names:
        ram_gb = os.sysconf("SC_PHYS_PAGES") * os.sysconf("SC_PAGE_SIZE") / (1024 ** 3)
        ram_msg = f"，系统内存 {ram_gb:.1f} GB"
    print(f"当前 GPU：{props.name}（显存 {vram_gb:.1f} GB{ram_msg}）")

    _MIN_VRAM = {
        "Qwen/Qwen2.5-0.5B-Instruct": 2,
        "Qwen/Qwen2.5-1.5B-Instruct": 4,
        "Qwen/Qwen2.5-7B-Instruct": 17,
        "Qwen/Qwen2.5-14B-Instruct": 32,
        "Qwen/Qwen2.5-32B-Instruct": 68,
    }
    def _pick_safe(gb):
        if gb >= 36:
            return "Qwen/Qwen2.5-14B-Instruct"
        if gb >= 20:
            return "Qwen/Qwen2.5-7B-Instruct"
        return "Qwen/Qwen2.5-1.5B-Instruct"

    实选模型 = _pick_safe(vram_gb) if 模型.startswith("自动") else 模型
    need_gb = _MIN_VRAM.get(实选模型, 0)
    if need_gb and vram_gb < need_gb:
        降级 = _pick_safe(vram_gb)
        print(f"显存约 {vram_gb:.1f} GB，装不下 {实选模型}（约需 {need_gb} GB），自动改用 {降级}。")
        实选模型 = 降级

    _cache = globals().setdefault("_LABELER_CACHE", {})
    if 实选模型 in _cache:
        print("复用已加载模型：", 实选模型)
        labeler = _cache[实选模型]
    else:
        if _cache:
            _cache.clear()
            gc.collect()
            torch.cuda.empty_cache()
        print(f"下载并加载模型 {实选模型}（低内存直载 GPU）……")
        labeler = LLMLabeler(实选模型)
        _cache[实选模型] = labeler
    return labeler, 实选模型.split("/")[-1] + "+笑类词表"


if 视频预设.startswith("批量对比"):
    目标列表 = ["BV1JjZsYHEHE", "BV1614y197xJ", "BV1YNZvYzELw"]
elif 视频预设.startswith("自定义"):
    目标列表 = parse_targets(视频链接) or [视频链接]
else:
    目标列表 = [视频预设]

if len(目标列表) > 1:
    print(f"批量模式：共 {len(目标列表)} 个视频（并发抓取 + 单模跨视频去重批量推理）")
    labeler, 用了 = (None, "词表")
    if 标注方式.startswith("小模型"):
        try:
            labeler, 用了 = _get_gpu_labeler()
        except Exception as e:
            print(f"\\n小模型出错（{type(e).__name__}: {e}），改用词表。")
            labeler, 用了 = (None, "词表")
    report = run_batch(
        目标列表,
        out_dir="batch_output",
        bin_sec=每段秒数,
        proportion=(纵轴模式 == "情绪占比"),
        show_neutral=显示无感基线,
        labeler=labeler,
        backend_name=用了,
        max_workers=3,
        progress=lambda a, b: print(f"\\r跨视频批量标注 {a}/{b}", end=""),
    )
    print()
    print(f"批量完成：成功 {len(report['results'])} 个，失败 {len(report['errors'])} 个")
    for err in report["errors"]:
        print(f"  失败 {err['target']}: {err['error']}")
    for r in report["results"]:
        print(f"\\n《{r['title']}》{r['count']} 条 | 峰值 {r['peak_sec']}s（{r['peak_volume']} 条）")
        display(Image(r["png"]))
    print("汇总表已保存：", report["summary_csv"])
    try:
        from google.colab import files
        files.download(report["summary_csv"])
    except Exception:
        pass
else:
    目标链接 = 目标列表[0]
    try:
        bv = bvid_from_url(目标链接)
    except ValueError:
        bv = "video"

    # 1. 抓弹幕；抓不到就让你上传 XML
    try:
        标题, xml_text = fetch_xml(目标链接)
        print("抓到了：", 标题)
    except Exception as e:
        print(f"直接抓不到弹幕（{type(e).__name__}: {e}）")
        print("可以手动存一份弹幕 XML 再上传：")
        print(f"  1) 浏览器打开 https://api.bilibili.com/x/player/pagelist?bvid={bv} ，找到 cid 后面的数字")
        print("  2) 打开 https://api.bilibili.com/x/v1/dm/list.so?oid=那个数字 ，另存为 .xml")
        print("  3) 点下面的「选择文件」上传")
        from google.colab import files
        up = files.upload()
        name = next(iter(up))
        xml_text, 标题 = up[name].decode("utf-8"), os.path.splitext(name)[0]

    rows = parse_xml(xml_text)
    print(len(rows), "条弹幕")

    from cache import DanmakuCache
    from discover import (
        SEMANTIC_MODEL_SPECS,
        detect_semantic_lang,
        discover_taxonomy,
        score_corpus_semantic,
    )
    from taxonomy import load_taxonomy

    cache = DanmakuCache(os.path.join(WORKDIR, ".danmakucurve_cache.sqlite"))
    active_tax = None
    yaml_path = None
    if 分类模式.startswith("自动探测"):
        print(f"阶段 1：正在为《{标题}》自动探测专属分类（目标 {探测分类数} 类）……")
        disc = discover_taxonomy(
            rows,
            title=标题,
            max_categories=int(探测分类数),
            engine="auto",
            cache=cache,
        )
        from taxonomy import parse_taxonomy_yaml
        active_tax = parse_taxonomy_yaml(disc["yaml"])
        yaml_path = f"taxonomy_{bv}.yaml"
        with open(yaml_path, "w", encoding="utf-8") as yf:
            yf.write(disc["yaml"])
        print(f"探测完成（引擎：{disc['engine']} {disc.get('embedding_model') or ''}）：")
        for cat in disc["categories"]:
            pct_str = f"{cat['estimated_ratio'] * 100:.1f}%"
            quote_str = f" | 例：「{cat['sample_quotes'][0]}」" if cat.get("sample_quotes") else ""
            print(f"  - {cat['label']}（预估 {cat['estimated_hits']} 条 · {pct_str}）：{cat['description']}{quote_str}")

    def _run_semantic_scoring(target_tax):
        lang_key = detect_semantic_lang([txt for _, txt in rows], lang="auto")
        sem_model = SEMANTIC_MODEL_SPECS[lang_key]["model_id"]
        scored_rows = score_corpus_semantic(rows, taxonomy=target_tax, cache=cache, lang=lang_key)
        lab_rows = [(t, txt, lab) for t, txt, lab, _ in scored_rows]
        prob_rows = [p for _, _, _, p in scored_rows]
        return lab_rows, prob_rows, f"句向量({sem_model.split('/')[-1]})"

    # 2. 标情绪 / 动态分类打分
    用了 = "词表"
    probs = None
    if 标注方式.startswith("句向量"):
        try:
            tax_for_sem = active_tax if active_tax is not None else load_taxonomy("zh_danmaku_5")
            labeled, probs, 用了 = _run_semantic_scoring(tax_for_sem)
        except Exception as e:
            print(f"句向量打分回退至规则词表（{type(e).__name__}: {e}）")
            labeled = label_all(rows, taxonomy=active_tax)
    elif 标注方式.startswith("小模型"):
        try:
            labeler, 用了 = _get_gpu_labeler()
            if labeler is not None:
                from llm_label import label_all_llm
                scored = label_all_llm(
                    rows,
                    labeler,
                    taxonomy=active_tax,
                    return_probs=True,
                    progress=lambda a, b: print(f"\\r标注 {a}/{b}", end=""),
                )
                labeled = [(t, txt, lab) for t, txt, lab, _ in scored]
                probs = [p for _, _, _, p in scored]
                print()
            else:
                labeled = label_all(rows, taxonomy=active_tax)
        except Exception as e:
            print(f"\\n小模型切换句向量/词表兜底（{type(e).__name__}: {e}）")
            try:
                tax_for_sem = active_tax if active_tax is not None else load_taxonomy("zh_danmaku_5")
                labeled, probs, 用了 = _run_semantic_scoring(tax_for_sem)
            except Exception:
                labeled = label_all(rows, taxonomy=active_tax)
                用了 = "词表"
    elif 标注方式.startswith("API"):
        from google.colab import userdata
        from llm_label import label_all_api
        try:
            key = userdata.get("LLM_API_KEY")
        except Exception:
            raise SystemExit("没找到密钥 LLM_API_KEY。左边栏钥匙图标里新建它，并打开笔记本访问权限。")
        if active_tax is not None:
            print("自定义/动态分类下使用句向量或词表高速打分：")
            try:
                labeled, probs, 用了 = _run_semantic_scoring(active_tax)
            except Exception:
                labeled = label_all(rows, taxonomy=active_tax)
                用了 = "词表"
        else:
            labeled = label_all_api(rows, key, API地址, API模型)
            用了 = API模型
    else:
        labeled = label_all(rows, taxonomy=active_tax)

    # 3. 对比词表、画图、存文件
    词表 = collections.Counter(l for _, _, l in label_all(rows, taxonomy=active_tax))
    这次 = collections.Counter(l for _, _, l in labeled)
    active_labels = list(active_tax.labels) if active_tax is not None else LABELS
    print(f"各分类条数（{用了} / 词表基线）：")
    for lab in active_labels:
        print(f"  {lab}: {这次[lab]} / {词表[lab]}")

    png, csv_path = f"curve_{bv}.png", f"labels_{bv}.csv"
    write_csv(csv_path, labeled, probs=probs, taxonomy=active_tax)
    plot(
        labeled,
        png,
        title=f"《{标题}》{len(rows)} 条弹幕（{用了}）",
        bin_sec=每段秒数,
        show_neutral=显示无感基线,
        proportion=(纵轴模式 == "情绪占比"),
        taxonomy=active_tax,
        probs=probs,
    )
    display(Image(png))
    try:
        from google.colab import files
        files.download(png)
        files.download(csv_path)
        if yaml_path:
            files.download(yaml_path)
    except Exception:
        print("已保存：", png, csv_path, yaml_path or "")
"""


WEB_UI = """
#@title ④（可选）在个人 Colab 中一键弹出 Gradio 图形界面
启动网页界面 = False  #@param {type:"boolean"}
if 启动网页界面:
    import subprocess, sys
    subprocess.check_call([sys.executable, "-m", "pip", "-q", "install", "gradio>=4.0"])
    if WORKDIR not in sys.path:
        sys.path.insert(0, WORKDIR)
    src_dir = os.path.join(WORKDIR, "src")
    if src_dir not in sys.path:
        sys.path.insert(0, src_dir)
    import app
    app.build_app().launch(share=True)
"""


STUDIO_TUNNEL = """
#@title ⑤（推荐）开启 Web Studio 云端 GPU 隧道（把生成的链接粘进网页端右上角「连接引擎」）
启动Studio云端引擎 = False  #@param {type:"boolean"}
if 启动Studio云端引擎:
    import os, re, subprocess, sys, time, urllib.request
    subprocess.check_call([sys.executable, "-m", "pip", "-q", "install", "fastapi>=0.110", "uvicorn>=0.27", "python-multipart>=0.0.9"])
    cf_bin = "/usr/local/bin/cloudflared"
    if not os.path.exists(cf_bin):
        urllib.request.urlretrieve(
            "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64",
            cf_bin,
        )
        os.chmod(cf_bin, 0o755)
    env = os.environ.copy()
    src_dir = os.path.join(WORKDIR, "src")
    prev_pp = env.get("PYTHONPATH", "")
    env["PYTHONPATH"] = os.pathsep.join(p for p in (src_dir, WORKDIR, prev_pp) if p)
    subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "danmakucurve.interfaces.api:app", "--host", "127.0.0.1", "--port", "8000"],
        cwd=WORKDIR,
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    time.sleep(2.0)
    tun = subprocess.Popen(
        [cf_bin, "tunnel", "--url", "http://127.0.0.1:8000", "--no-autoupdate"],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    public_url = None
    deadline = time.time() + 25
    while time.time() < deadline and tun.stdout is not None:
        line = tun.stdout.readline()
        if not line:
            break
        m = re.search(r"https://[a-zA-Z0-9-]+\\.trycloudflare\\.com", line)
        if m:
            public_url = m.group(0)
            break
    if public_url:
        print("✅ Colab GPU 云端引擎已就绪！")
        print("👉 复制下方地址，粘贴到 Web Studio 右上角「演示模式 · 连接引擎」弹窗中：")
        print(public_url)
        try:
            while True:
                time.sleep(60)
        except KeyboardInterrupt:
            tun.terminate()
    else:
        print("未能获取 Cloudflare 隧道地址，请重试运行本单元格。")
"""


def setup_cell():
    lines = [
        "#@title ② 准备环境（不用改，约 1 分钟）",
        "!pip -q install jieba cnsenti PyYAML numpy scikit-learn fastembed",
        "!nvidia-smi >/dev/null 2>&1 && pip -q install onnxruntime-gpu || true",
        "!apt-get -qq install -y fonts-noto-cjk > /dev/null",
        "import base64",
        "import os",
        f'WORKDIR = "{WORKDIR}"',
        "os.makedirs(WORKDIR, exist_ok=True)",
        "",
        "def _write_bundled(rel_path, b64_data):",
        "    dst = os.path.join(WORKDIR, rel_path)",
        "    os.makedirs(os.path.dirname(dst), exist_ok=True)",
        "    with open(dst, 'wb') as f:",
        "        f.write(base64.b64decode(b64_data))",
        "",
    ]
    for rel_path in list(MODULES) + _list_package_files() + _list_taxonomy_files() + _list_sample_data_files():
        raw = open(os.path.join(HERE, rel_path), "rb").read().replace(b"\r\n", b"\n")
        b64 = base64.b64encode(raw).decode("ascii")
        lines.append(f"_write_bundled({rel_path!r}, {b64!r})")
    lines.append('print("准备好了")')
    return code("\n".join(lines))


def build(path=os.path.join(HERE, "DanmakuCurve.ipynb")):
    nb = {
        "nbformat": 4, "nbformat_minor": 0,
        "metadata": {
            "colab": {"provenance": [], "gpuType": "T4"},
            "accelerator": "GPU",
            "kernelspec": {"name": "python3", "display_name": "Python 3"},
            "language_info": {"name": "python"},
        },
        "cells": [
            md(INTRO),
            code(SETTINGS),
            setup_cell(),
            code(API),
            code(RUN),
            code(WEB_UI),
            code(STUDIO_TUNNEL),
        ],
    }
    with open(path, "w", encoding="utf-8") as f:
        json.dump(nb, f, ensure_ascii=False, indent=1)
    return path


if __name__ == "__main__":
    print(build())
