# DanmakuCurve 使用教程 / User Tutorial

🌏 [简体中文](#简体中文) · 🌍 [English](#english)

---

<a id="简体中文"></a>
## 简体中文

DanmakuCurve 用来把视频弹幕或直播评论按时间画成情绪曲线，帮助你观察观众在哪些片段最开心、惊讶、感动或不满。它支持 B 站、YouTube、Twitch、Niconico 的导出文件，也支持你自己整理的 CSV 表格。请只用来分析娱乐、生活、动物、课堂或直播互动等非政治内容。

### 先选适合你的版本

不同背景的读者不需要从同一套工具开始，你可以按自己的习惯直接选下面两条路之一：

| 适合人群 | 推荐入口 | 需要写代码吗 | 适合做什么 |
|---|---|---|---|
| 非技术用户、人文社科同学、内容创作者 | Google Colab 笔记本，或本地图形网页界面 | 不需要 | 零配置出图、看峰值摘要、下载 Excel 表格 |
| 开发者、计算社会科学研究者 | 命令行 `danmakucurve` 或 Python 接口 | 需要 | 批量处理数十个视频、比例校准、人工评测、蒸馏轻量模型 |

---

### 一、非技术用户教程（零代码）

如果你不想配置 Python 环境，直接用浏览器里的 Google Colab 是最省事的办法；如果你希望所有数据都留在自己电脑里，可以用本地网页版。

#### 方式 A：在 Google Colab 里运行（免费显卡，精度最高）

Google Colab 是 Google 提供的免费网页运行环境，可以借用云端显卡运行 Qwen 大模型来标注弹幕，不需要在自己电脑上安装软件。

1. 从仓库下载 [`DanmakuCurve.ipynb`](../DanmakuCurve.ipynb)，打开 [Google Colab](https://colab.research.google.com/)，点击菜单「文件 → 上传笔记本」把它传上去。
2. 点击顶部菜单「代码执行程序 → 更改运行时类型」，硬件加速器选「T4 GPU」并保存。这一步只需要设一次。
3. 在第 ① 格里选一个内置样例视频，或者把「视频预设」改成「自定义链接」并粘贴你想分析的 B 站链接。
4. 点击顶部菜单「代码执行程序 → 全部运行」。首次运行会弹出安全提示，点击「仍然运行」即可。
5. 等待大约 1 到 2 分钟，页面最下方会显示情绪曲线图，同时浏览器会自动下载图片（`curve.png`）和标注表格（`labels.csv`）。如果你更习惯点按钮操作，可以把第 ④ 格的 `启动网页界面` 勾选为 `True`，在你的个人 Colab 会话里弹出图形界面。

#### 方式 B：在自己电脑上打开网页界面

如果你想把数据完全留在本地，只需在终端运行下面任意一行命令，几秒钟后浏览器访问 `http://127.0.0.1:7860` 就能看到图形界面：

```bash
# 推荐：装了 uv 的电脑直接一行启动，无需克隆仓库
uvx --from "danmakucurve[web]" danmakucurve-web
```

如果你已经下载了本仓库，也可以直接双击项目根目录的 `launch_web.bat`（Windows）或 `launch_web.command`（macOS）启动。

打开网页后，界面默认停留在「简单模式（非技术用户）」，跟着页面上的 3 步就能出第一张图：

1. **先跑一次内置样例**：保持「内置样例」选中，直接点蓝色的「生成情绪曲线」。右侧会立即显示曲线图、情绪占比表、高点摘要和前 25 条弹幕的标注预览。
2. **换成自己的数据**：点选「B 站链接」粘贴视频网址或 BV 号；或者点选「上传文件」，拖入 B 站 / Niconico 的 XML、YouTube / Twitch 聊天记录 JSON，或带时间和文本列的 CSV 文件。
3. **下载结果**：点击右侧的「下载曲线图片（PNG）」和「下载标注表格（CSV）」。导出的 CSV 带 UTF-8 BOM 编码，用 Excel 直接双击打开不会乱码。
4. **切换语言或进阶参数**：页面顶部随时可以在「简体中文」和「English」之间切换；如果想调整时间分段、自定义情绪分类或启用本地 Qwen 模型，把顶部的界面模式切到「完整模式（开发者与研究者）」即可。

#### 怎么看懂生成的曲线与表格

- **横轴**是视频播放时间（秒，或开启相对进度后的 0%–100%）。
- **浅紫色柱子**表示每一小段里的弹幕总条数，柱子越高说明观众互动越密集。
- **彩色折线**表示每种情绪的占比或条数变化。右侧的「统计摘要与情绪高点」会自动挑出互动最集中的 3 个时间段，并附上代表性原句，方便你回看视频定位原因。

---

### 二、开发者与研究者教程

如果你要做批量分析、跨垂类人工评测或论文级比例校准，建议直接通过 `pip` 或 `uv` 安装命令行与 Python 接口。

#### 1. 安装

```bash
# 核心包（含命令行、规则词表、跨平台适配器、校准与蒸馏）
pip install danmakucurve

# 需要本地网页界面时
pip install "danmakucurve[web]"

# 需要本地 Qwen 模型推理时（需显卡）
pip install "danmakucurve[llm]"
```

使用 `uv` 的用户也可以用 `uv tool install "danmakucurve[web]"` 把四个命令（`danmakucurve`、`danmakucurve-web`、`danmakucurve-validate`、`danmakucurve-distill`）安装到独立环境里，避免和本地其他项目冲突。

#### 2. 常用命令行工作流

```bash
# 单视频分析，自动按时长推荐分段，并导出峰值摘要
danmakucurve --input data/sample_BV1JjZsYHEHE.xml --bin auto --summary-out output/summary.md

# 分析英文 YouTube 或 Twitch 聊天记录
danmakucurve --input chat.live_chat.json --platform auto --taxonomy en_stream_emotions --bin auto

# 批量分析多个文件并支持断点续跑
danmakucurve --batch video1.xml video2.xml --proportion --show-neutral --resume

# 在本地 GPU 上用 Qwen 大模型计算软概率（精度最高）
danmakucurve --input video1.xml --llm --proportion --show-neutral
```

每次运行都会在输出目录生成 `run_manifest.json`，记录版本号、输入文件哈希、分类体系哈希、参数与缓存命中情况，方便论文复现。清单会自动过滤盐值和密钥，不写入原始发送者标识。

#### 3. 在 Python 代码里直接调用

```python
from run import analyze_corpus

result = analyze_corpus(
    "data/sample_BV1JjZsYHEHE.xml",
    taxonomy="zh_danmaku_5",
    bin_sec="auto",
    proportion=True,
    out_dir="output/demo",
)
print(result["png"], result["csv"], result["manifest"])
```

#### 4. 论文级评测、比例校准与轻量蒸馏

- **跨垂类盲标与一致性检验**：用 `danmakucurve-validate sample` 按时间分层抽样生成盲标表格，人工标注后用 `danmakucurve-validate evaluate --json-out val.json` 计算 Cohen's kappa、Krippendorff's alpha、宏平均 F1、混淆矩阵以及校准温度。
- **比例校准与置信区间**：拿到验证报告 `val.json` 后，在主命令加上 `--calibrate soft_matrix --val-report val.json`（或 `--calibrate temperature`），即可输出带置信区间误差带的校准曲线。
- **零人工蒸馏轻量示例模型**：当你已经用大模型跑完一批语料后，可以用 `danmakucurve-distill train --from-csv output/labels.csv --out student.npz --report-out compare.md` 蒸馏出一个纯 CPU 运行的轻量分类器，并自动生成学生与老师对比的绿/黄/红灯质检报告，判断是否适合在无显卡机器上做初筛。

### 常见问题排查

- **B 站链接抓取失败**：部分校园网或海外网络无法直连 B 站公开弹幕接口，且接口单视频上限约为 1000 到 1200 条。可以先用浏览器插件把弹幕 XML 保存到本地，再通过「上传文件」或 `--input` 导入。
- **没有显卡怎么办**：本地默认使用词表规则，在普通笔记本上几秒就能出图；需要论文级高精度标注时，建议用前面介绍的 Google Colab 免费 T4 GPU。

---

<a id="english"></a>
## English

DanmakuCurve turns time-aligned video danmaku or livestream chat into an emotion curve, showing when viewers feel joy, surprise, moved, or anger. It supports Bilibili, YouTube, Twitch, Niconico exports, and plain CSV tables. Please use it only on non-political content such as entertainment, daily life, animals, or lectures.

### Pick the version that fits you

| Audience | Recommended Entry | Coding Required | Best For |
|---|---|---|---|
| Non-developers, social science students, creators | Google Colab notebook or local Web UI | No | Quick charts, peak summaries, Excel-ready CSV tables |
| Developers and CSS researchers | CLI `danmakucurve` or Python API | Yes | Resumable batch runs, proportion calibration, IAA validation, distillation |

---

### 1. Non-Developer Guide (No Code)

If you do not want to install anything on your computer, Google Colab is the easiest starting point. If you prefer to keep every file on your own machine, use the local Web UI.

#### Option A: Run in Google Colab (Free GPU, Highest Accuracy)

Google Colab runs in your browser and provides a free GPU so the Qwen language model can score comments accurately without local setup.

1. Download [`DanmakuCurve.ipynb`](../DanmakuCurve.ipynb), open [Google Colab](https://colab.research.google.com/), and choose **File → Upload notebook**.
2. Open **Runtime → Change runtime type**, select **T4 GPU**, and click **Save** (you only need to do this once).
3. In cell ①, pick a built-in sample video or switch to a custom Bilibili URL.
4. Click **Runtime → Run all**. Accept the first-run warning if prompted.
5. Within 1 to 2 minutes, the emotion curve appears at the bottom and your browser downloads both the chart (`curve.png`) and the labeled table (`labels.csv`). If you prefer clicking controls, check `启动网页界面` in cell ④ to launch the Gradio interface inside your personal Colab session.

#### Option B: Launch the Local Web UI

To run everything on your own computer, run this single command in a terminal and open `http://127.0.0.1:7860` in your browser:

```bash
uvx --from "danmakucurve[web]" danmakucurve-web
```

If you downloaded this repository, you can also double-click `launch_web.bat` on Windows or `launch_web.command` on macOS.

The interface opens in **Simple Mode (Non-Developers)** by default, and you can switch the top language bar to **English** right away:

1. **Run a sample first**: Keep **Sample video** selected and click **Generate Emotion Curve** to preview a chart, summary table, and peak highlights in a few seconds.
2. **Use your own data**: Switch to **Bilibili link** to paste a URL/BV ID, or **Upload file** to drop a Bilibili/Niconico XML, YouTube/Twitch JSON chat export, or a CSV table.
3. **Download outputs**: Save the PNG chart and the CSV file on the right. The CSV includes a UTF-8 BOM so Microsoft Excel opens Chinese and English text cleanly.
4. **Unlock advanced controls**: Switch the top mode selector to **Developer & Researcher Mode** whenever you want custom time bins, custom label tables, YAML export, anonymized metadata, or local Qwen GPU inference.

#### Reading Your Chart

- The **horizontal axis** shows video time in seconds (or 0%–100% relative progress).
- **Light purple bars** show total comments in each time slice, highlighting moments of heavy audience activity.
- **Colored lines** track each emotion over time. The **Summary & Peak Moments** panel lists the top 3 peak windows with representative comments so you can jump straight to those timestamps in the video.

---

### 2. Developer & Researcher Guide

#### 1. Installation

```bash
# Core package (CLI, rules, cross-platform adapters, calibration, distillation)
pip install danmakucurve

# With local Gradio Web UI
pip install "danmakucurve[web]"

# With local Qwen LLM inference (GPU recommended)
pip install "danmakucurve[llm]"
```

With `uv`, run `uv tool install "danmakucurve[web]"` to install all four commands (`danmakucurve`, `danmakucurve-web`, `danmakucurve-validate`, `danmakucurve-distill`) into an isolated environment.

#### 2. Everyday CLI Workflows

```bash
# Single file with duration-adaptive binning and Markdown peak summary
danmakucurve --input data/sample_BV1JjZsYHEHE.xml --bin auto --summary-out output/summary.md

# YouTube or Twitch chat export with English emotion template
danmakucurve --input chat.live_chat.json --platform auto --taxonomy en_stream_emotions --bin auto

# Resumable batch run across multiple videos
danmakucurve --batch video1.xml video2.xml --proportion --show-neutral --resume

# High-accuracy local Qwen soft-probability scoring on GPU
danmakucurve --input video1.xml --llm --proportion --show-neutral
```

Every run writes a `run_manifest.json` file recording tool version, input hash, taxonomy hash, parameters, and cache statistics while stripping secrets and raw sender IDs.

#### 3. Python API

```python
from run import analyze_corpus

result = analyze_corpus(
    "data/sample_BV1JjZsYHEHE.xml",
    taxonomy="zh_danmaku_5",
    bin_sec="auto",
    proportion=True,
    out_dir="output/demo",
)
print(result["png"], result["csv"], result["manifest"])
```

#### 4. Validation, Proportion Calibration & Distilled Sample Model

- **Validation (`danmakucurve-validate`)**: Draw time-stratified samples with `sample`, annotate them, and run `evaluate --json-out val.json` to obtain Cohen's kappa, Krippendorff's alpha, macro-F1, confusion matrices, and fitted calibration temperature.
- **Calibration**: Pass `--calibrate soft_matrix --val-report val.json` (or `--calibrate temperature`) to `danmakucurve` to plot calibrated proportions with bootstrap or Wilson confidence bands.
- **Zero-labor distilled student (`danmakucurve-distill`)**: Distill a fast CPU classifier directly from LLM soft-probability outputs (`--from-csv` or `--from-cache`) and review the automated green/yellow/red teacher-vs-student scorecard before using it for exploratory screening.

### Troubleshooting

- **Bilibili fetch fails**: Some networks block direct access to Bilibili's public danmaku endpoint, which is also capped around 1,000–1,200 comments per video. Save the XML locally and use **Upload file** or `--input`.
- **No local GPU**: Local runs default to the fast rule/lexicon backend. For publication-grade LLM scoring without a local GPU, use the free T4 GPU in Google Colab.
