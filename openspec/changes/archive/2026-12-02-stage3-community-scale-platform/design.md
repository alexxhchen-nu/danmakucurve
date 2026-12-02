# Design

## Context

DanmakuCurve 已具备 `v1.0.0` 与 Stage 2 完整能力（88 项离线 `pytest` 全绿）。Stage 3 明确采用**本地服务器 / 个人电脑优先 + 个人 Google Colab GPU** 的私有化架构（不维护公开共享服务器），以**最低人工成本**提供**最高精度**大模型主路，并附带零人工标注自动对标老师模型的轻量 CPU 蒸馏样例、跨平台语料适配器与正规 PyPI 打包流程。

## Goals / Non-Goals

**Goals:**
- 以高精度大模型（本地 GPU/服务器或个人 Google Colab）为默认推荐主路，零人工标注提供纯 NumPy 轻量学生蒸馏样例模型与自动化「学生 vs 教师」红绿灯体检单（`distill.py`）。
- 在 `adapters.py` 中解析 YouTube Live Chat、Twitch VOD Chat 与 Niconico 评论导出，统一双盐脱敏并接入全部入口。
- 升级 `make_notebook.py` / `DanmakuCurve.ipynb` 为个人 Colab 一站式高精度工具（支持表单与个人 Colab 内启 Gradio 图形界面），并提供本地 Windows/macOS 双击启动脚本与 Python 高层框架函数。
- 完善 `pyproject.toml` PyPI 元数据及 GitHub Actions CI + OIDC Trusted Publishing 发布工作流。

**Non-Goals:**
- 不部署或维护公开共享的 Hugging Face Spaces 多租户服务器。
- 不要求用户手工标注额外训练集才能体验轻量蒸馏或对比大小模型。
- 不引入 `scikit-learn`、`celery`、`redis` 等重型依赖。

## Decisions

### 1. 零人工蒸馏样例与自动对比体检单：`distill.py`
- **特征与训练**：纯标准库 + `numpy`，使用确定性 MD5 特征哈希（`feature_dim=4096`，char 1–3 gram + word 1–2 gram + L2 归一）与 KL 散度多项逻辑回归（固定 `--seed`）。
- **零人工自动对标 `compare_student_to_teacher`**：自动留出 20% 教师软概率样本（或指定教师对比集），计算：
  1. 逐条硬标签一致率（`agreement`）与宏平均 F1（`macro_f1`）；
  2. 平均 KL 散度（`mean_kl`）与平均概率绝对误差（`mean_abs_prob_err`）；
  3. 情绪曲线相关系数（`mean_curve_corr`）与 Top 3 峰值重合数（`peak_overlap_top3`）；
  4. 红绿灯评级：`green`（一致率 ≥ 0.85 且曲线相关 ≥ 0.85）、`yellow`（一致率 ≥ 0.70 或曲线相关 ≥ 0.70，建议配合 Stage 2 校准）、`red`（低于阈值，建议改用高精度大模型）。
- **模型持久化与接口**：`np.savez_compressed` 保存权重与 `meta_json`，`StudentLabeler` 校验 `taxonomy_hash` 并使用 `backend_id = f"student:{model_sha256[:12]}"`。

### 2. 跨平台适配器：`adapters.py`
- 统一返回 `(rows, metadata)` 并复用 `danmaku.bucket_timestamp` 与 `danmaku.anonymize_sender`：
  - `parse_youtube_chat`：`yt-dlp` Live Chat JSONL/JSON（`videoOffsetTimeMsec / 1000.0`、`runs` 文本拼接、`timestampUsec`、`authorExternalChannelId`）。
  - `parse_twitch_chat`：`TwitchDownloaderCLI` JSON（`content_offset_seconds`、`message.body`、`created_at`、`commenter._id`）。
  - `parse_niconico_chat`：Niconico XML（`vpos / 100.0`、`date`、`user_id`）与 JSON（`vposMs / 1000.0`、`body`、`postedAt`、`userId`）。
- 在 `importers.py` 中接入 `platform="auto"` 自动探测与显式 `--platform {auto,bilibili,youtube,twitch,niconico}`。

### 3. 本地优先框架 + 个人 Google Colab：`run.py` + `app.py` + `make_notebook.py` + `launch_web.*`
- 在 `run.py` 提供高层 Python API `analyze_corpus(...)` 供研究者在脚本/Notebook 中一行调用。
- 在 `app.py` 支持 `.json` 跨平台上传、`platform` 参数与学生样例模型选项，保持本地无共享服务器设计。
- 提供 `launch_web.bat`（Windows）与 `launch_web.command`（macOS/Linux）本地双击启动脚本。
- 更新 `make_notebook.py` 重建 `DanmakuCurve.ipynb`，包含个人 Colab 免费 GPU 高精度表单流程与一键在个人 Colab 内启动 Gradio 网页界面的可选单元。

### 4. PyPI 打包与 OIDC CI/发布：`pyproject.toml` + `.github/workflows/`
- 完善 `pyproject.toml` 元数据（`authors`、`keywords`、`classifiers`、`[project.urls]`），注册 `distill`、`adapters` 及 `danmakucurve-distill` 入口。
- 新增 `.github/workflows/ci.yml` 与 `.github/workflows/publish-pypi.yml`（OIDC Trusted Publishing，无硬编码 token）。

## Risks / Trade-offs

- **[轻量学生模型在复杂反讽上不如大模型]** → 明确将高精度大模型定为默认主路，轻量学生模型定位为样例/提速选项，并强制附带零人工「学生 vs 教师」红绿灯体检单防止误用。
- **[跨平台导出字段存在版本差异]** → `adapters.py` 兼容主流嵌套与扁平变体，遇非法格式抛出带平台名的清晰 `ValueError`。
