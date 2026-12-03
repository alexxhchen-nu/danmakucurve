<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/banner-dark.svg">
  <img src="docs/banner-light.svg" alt="DanmakuCurve · 弹幕 → 情绪曲线 · danmaku → emotion curve" width="640">
</picture>

<br/>

**💬 → 📈 Turn one video's danmaku or live chat into a time-aligned emotion curve.**<br>
**💬 → 📈 把视频弹幕与直播评论变成时间对齐的情绪曲线与可复现研究数据。**

<br/>

[![Online Studio](https://img.shields.io/badge/Live_Studio-danmakucurve--studio.pages.dev-7C3AED?style=for-the-badge&logo=cloudflarepages&logoColor=white)](https://danmakucurve-studio.pages.dev)
[![PyPI](https://img.shields.io/pypi/v/danmakucurve?style=for-the-badge&color=7C3AED&logo=pypi&logoColor=white)](https://pypi.org/project/danmakucurve/)
[![CI](https://img.shields.io/github/actions/workflow/status/alexxhchen-nu/danmakucurve/ci.yml?style=for-the-badge&label=CI&color=5B21B6)](https://github.com/alexxhchen-nu/danmakucurve/actions)
[![License](https://img.shields.io/badge/license-MIT-514B66?style=for-the-badge)](LICENSE)

<p>
  <a href="https://danmakucurve-studio.pages.dev"><strong>Try Online Studio (Zero Config)</strong></a> ·
  <a href="#-english">English</a> ·
  <a href="#-简体中文">简体中文</a> ·
  <a href="docs/tutorial.md">User Tutorial</a> ·
  <a href="docs/web-deploy.md">Cloudflare &amp; Colab Deploy</a>
</p>

</div>

---

## Live Preview & Real Output

<p align="center">
  <img src="docs/studio_preview.png" alt="DanmakuCurve Studio Web UI with warm coral theme, built-in samples, and bilingual mode" width="100%">
</p>

<details>
<summary><strong>View sample emotion curve output (BV1JjZsYHEHE · 360 comments · 5s bins)</strong></summary>
<br/>
<img src="docs/example_curve.png" alt="Example emotion curve for BV1JjZsYHEHE showing Joy, Surprise, Moved, Anger curves over total comment bars" width="100%">
<p><sub>46-second meme remix (<code>BV1JjZsYHEHE</code>, 360 comments), 5-second bins, laugh rules + Qwen2.5-1.5B soft probabilities. Background bars show total comment volume per bin.</sub></p>
</details>

---

## 🌍 English

**DanmakuCurve** turns time-stamped video danmaku and livestream chat (Bilibili, YouTube Live, Twitch, Niconico, CSV/JSONL) into time-aligned emotion curves, peak-moment takeaways, and reproducible research exports (`PNG`, Excel-ready UTF-8 BOM `CSV`, and `run_manifest.json`).

### 1. Three Ways to Use

| Track | Best For | Start in 30 Seconds |
|---|---|---|
| **Online Studio** | Non-developers, quick exploration, zero install | Open **[danmakucurve-studio.pages.dev](https://danmakucurve-studio.pages.dev)** — click any built-in sample immediately with zero backend setup |
| **Local / Colab Engine** | Your own Bilibili URLs, local files, Qwen GPU or External LLM API | Run `uvx --from "danmakucurve[api]" danmakucurve-api --port 8000` (or launch free Colab T4 GPU via [docs/web-deploy.md](docs/web-deploy.md)) |
| **CLI & Python** | Batch studies, proportion calibration, cross-genre validation | `uvx danmakucurve --help` or `pip install danmakucurve` |

> Need a step-by-step walkthrough? Read the bilingual **[User Tutorial (`docs/tutorial.md`)](docs/tutorial.md#english)** covering both Non-Developer and Researcher tracks.

### 2. CLI & Python Quick Start

```bash
# Zero-install CLI via uvx, or install permanently via pip
uvx danmakucurve --help
pip install danmakucurve

# Analyze a bundled sample, Bilibili URL, or platform-agnostic CSV/JSONL
danmakucurve --xml data/sample_BV1614y197xJ.xml --bin auto
danmakucurve --url https://www.bilibili.com/video/BV1JjZsYHEHE --bin 5
danmakucurve --input comments.csv --taxonomy en_stream_emotions --relative-progress

# Multi-video batch with SQLite cache and checkpoint resume
danmakucurve --batch data/sample_BV1JjZsYHEHE.xml data/sample_BV1614y197xJ.xml --proportion --show-neutral --resume
```

Key research outputs written automatically:
- `output/curve.png` — high-DPI time-aligned curve (count or proportion, optional neutral baseline and Bootstrap/Wilson CI bands).
- `output/labels.csv` — UTF-8 with BOM (opens cleanly in Excel), including 5-class soft probabilities when scored by Qwen.
- `output/run_manifest.json` — reproducible run metadata (version, taxonomy hash, backend, binning, sparsity audit; secrets and raw sender IDs strictly excluded).

```python
from danmaku import parse_xml
from llm_label import LLMLabeler, label_all_llm
from curve import plot

rows = parse_xml(open("data/sample_BV1JjZsYHEHE.xml", encoding="utf-8").read())
labeled = label_all_llm(rows, LLMLabeler())  # Qwen/Qwen2.5-1.5B-Instruct
plot(labeled, "curve.png", bin_sec=5, proportion=True, show_neutral=True)
```

<details>
<summary><strong>Cross-genre validation, Gradio UI &amp; offline tests</strong></summary>

```bash
# Cross-genre human annotation sampling & IAA evaluation (Cohen's kappa / Krippendorff's alpha)
danmakucurve-validate sample --inputs data/sample_BV1614y197xJ.xml data/sample_BV1JjZsYHEHE.xml --genres house meme --n-per-video 50 --out output/annotation_template.csv
danmakucurve-validate evaluate --csv output/annotation_completed.csv

# Classic Gradio Web UI (or double-click launch_web.bat / launch_web.command)
uvx --from "danmakucurve[web]" danmakucurve-web

# Full offline test suite (136 tests)
pytest tests -v
```

</details>

### 3. How It Works

```mermaid
flowchart LR
    A["Bilibili / YouTube / Twitch / CSV"] --> B["Platform Importer"]
    B --> C{"Scoring Engine"}
    C -->|"Default (ms)"| R["Rules + Lexicon"]
    C -->|"Local / Colab GPU"| Q["Qwen2.5 Soft Probs"]
    C -->|"BYOK API"| O["OpenAI-Compat LLM"]
    R --> D["Adaptive Binning & Peaks"]
    Q --> D
    O --> D
    D --> E["Interactive Studio / PNG / CSV / Manifest"]

    classDef accent fill:#7c3aed,stroke:#5b21b6,color:#ffffff
    classDef soft fill:#ede9fe,stroke:#7c3aed,color:#2e1065
    class A,E accent
    class B,C,R,Q,O,D soft
```

| Label | Color | Typical Signals |
|---|---|---|
| **Joy** 开心 | `#7C3AED` | 哈哈哈, 笑死, 没绷住, 可爱, LMAO, hype |
| **Surprise** 惊讶 | `#0891B2` | 卧槽, 居然, 离谱, 牛, NO WAY, plot twist |
| **Moved** 感动 | `#DB2777` | 泪目, 破防, 暖心, 谢谢, wholesome |
| **Anger** 愤怒 | `#D97706` | 恶心, 退钱, 无语, rigged, frustration |
| **Neutral** 无感 | `#94A3B8` | factual remarks, questions, template spam, ads |

### 4. Scope & Known Limitations

- **Non-political scope**: Intended strictly for non-political videos (entertainment, daily life, pets, nature, lectures, livestreams).
- **Sarcasm & context**: Rule mode misses irony and cross-genre idioms; use Qwen LLM (`--llm` / `--context-window`) or an external OpenAI-compatible model for higher accuracy.
- **Public Bilibili endpoint**: Returns ~1,000–1,200 comments per part without login; save XML locally and use `--xml` if your network cannot reach Bilibili.
- **Methodology & roadmap**: [CSS Implications](docs/css-implications-en.md) · [Scaling Roadmap](docs/scaling-roadmap.md)

---

## 🌏 简体中文

**DanmakuCurve** 把视频弹幕与直播评论（支持 B 站、YouTube Live、Twitch、Niconico 与 CSV/JSONL）转换成时间对齐的情绪曲线、白话峰值解读与可复现研究数据（高清带标题 `PNG`、Excel 即开 UTF-8 BOM `CSV` 与 `run_manifest.json`）。

### 1. 三种上手方式

| 方式 | 适合人群 | 30 秒上手 |
|---|---|---|
| **在线 Studio 工作台** | 非技术用户、快速体验、零安装 | 直接打开 **[danmakucurve-studio.pages.dev](https://danmakucurve-studio.pages.dev)**，零配置点内置样例秒看交互曲线 |
| **连接本机 / Colab 引擎** | 分析自己的 B 站链接、本地文件、跑 Qwen 或外部大模型 | 本机运行 `uvx --from "danmakucurve[api]" danmakucurve-api --port 8000`，或按 [部署手册](docs/web-deploy.md) 一键启动免费 Colab T4 GPU |
| **命令行与 Python** | 论文级批量分析、比例校准、跨垂类验证 | `uvx danmakucurve --help` 或 `pip install danmakucurve` |

> 第一次使用？推荐先看双语分步 **[使用教程（`docs/tutorial.md`）](docs/tutorial.md#简体中文)**，已区分「非技术用户版」与「开发者与研究者版」。

### 2. 命令行快速开始

```bash
# 零安装直接运行，或通过 pip 安装
uvx danmakucurve --help
pip install danmakucurve

# 分析内置样例、B 站视频链接或任意 CSV / JSONL 表格
danmakucurve --xml data/sample_BV1614y197xJ.xml --bin auto
danmakucurve --url https://www.bilibili.com/video/BV1JjZsYHEHE --bin 5
danmakucurve --input comments.csv --taxonomy classroom_feedback --relative-progress

# 多视频批量分析 + SQLite 缓存 + 断点续跑
danmakucurve --batch data/sample_BV1JjZsYHEHE.xml data/sample_BV1614y197xJ.xml --proportion --show-neutral --resume
```

- 默认采用「规则 + 词表」毫秒级离线运行；加 `--llm` 启用本地 Qwen 软概率标注，加 `--vllm` 启用前缀缓存批量推理，或在网页研究者模式填入 DeepSeek / Gemini / OpenAI / OpenRouter 等任意 OpenAI 兼容接口（API Key 仅存内存，绝不落盘）。
- 本地完整离线测试：`pytest tests -v`（136 项全过）。

### 3. 适用范围与已知局限

- **非政治研究范围**：请仅用于娱乐、生活、萌宠、自然、科普、课堂与常规直播等非政治内容。
- **反讽与语境限制**：纯规则模式对反话和跨垂类梗图易误判，建议在研究者模式切换 Qwen 或外部大模型；详见 [计算社会科学启示](docs/css-implications.md) 与 [演进路线](docs/scaling-roadmap.md)。
- **内置样例数据**：`data/` 目录收录 3 个公开非政治视频的脱敏弹幕（仅含时间戳与文本，不含任何用户 ID）。

---

## 📁 Files / 文件

| Module | Responsibility |
|---|---|
| `web/` & `api.py` | Decoupled React + Vite + ECharts Studio UI & CORS FastAPI backend (`danmakucurve-api`) |
| `danmaku.py`, `importers.py`, `adapters.py` | Bilibili/Niconico XML, YouTube/Twitch JSON, generic CSV/JSONL loaders |
| `taxonomy.py`, `taxonomies/` | External YAML taxonomy loader & built-in templates |
| `label.py`, `llm_label.py`, `vllm_label.py`, `distill.py` | Rule/lexicon baseline, Qwen HF/vLLM soft-prob scoring, optional CPU student distillation |
| `curve.py`, `calibrate.py`, `validate.py` | Adaptive/relative binning, peak summaries, simplex/temperature calibration, IAA & cross-genre eval |
| `run.py`, `batch.py`, `cache.py`, `manifest.py`, `app.py` | CLI, resumable batch runner, SQLite WAL cache, `run_manifest.json`, classic Gradio UI |
| `DanmakuCurve.ipynb`, `make_notebook.py` | Self-contained Google Colab GPU notebook & deterministic generator |
| `CITATION.cff`, `docs/` | Academic citation metadata, bilingual tutorial, Cloudflare/Colab deploy guide, CSS methodology |

## License

[MIT](LICENSE)
