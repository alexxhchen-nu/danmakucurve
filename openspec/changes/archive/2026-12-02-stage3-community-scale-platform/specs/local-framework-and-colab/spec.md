# local-framework-and-colab Specification

## Purpose

将 DanmakuCurve 定位为「本地服务器 / 个人电脑优先 + 个人 Google Colab 零安装云端显卡」的高精度研究框架，不部署公开共享多租户服务器，通过本地一键启动器、Python 高层调用接口与升级版 Colab 笔记本同时服务非技术研究者与科研团队。

## ADDED Requirements

### Requirement: 个人 Google Colab 高精度一站式体验
`make_notebook.py` 生成的 `DanmakuCurve.ipynb` SHALL 支持个人 Google Colab 免费 GPU 会话下的最高精度运行：涵盖跨平台文件上传（XML/CSV/JSONL/JSON）、内置标签模板选择、高精度 Qwen 软概率标注（以及可选轻量学生样例模式）、白话峰值摘要、自动打包下载结果，并提供可选单元格在用户自己的 Colab 实例内一键启动 Gradio 图形界面，所有数据仅留在用户个人会话中。

#### Scenario: 重建 Colab 笔记本包含最新模块与图形界面启动选项
- **WHEN** 运行 `python make_notebook.py` 生成 `DanmakuCurve.ipynb`
- **THEN** 生成的笔记本合法且与仓库源码同步，包含表单模式与个人 Colab 内启 Gradio 图形界面的可选单元，且通过 `test_r5_docs_and_notebook_sync`

### Requirement: 本地一键启动脚本与离线图形工作台
仓库 SHALL 提供 Windows（`launch_web.bat`）与 macOS/Linux（`launch_web.command`）本地双击启动脚本，供非技术研究者在本地电脑或实验室服务器一键打开 `app.py` 网页工作台；`app.py` SHALL 支持上传 `.xml`/`.csv`/`.jsonl`/`.json`（含跨平台导出），支持选择平台模式与轻量学生样例模型，并输出 `curve.png`、`labels.csv`（UTF-8 BOM）与 `run_manifest.json`。

#### Scenario: 本地网页端支持跨平台 JSON 文件上传并产出完整复现文件
- **WHEN** 用户在本地 `app.py` 上传一份 Twitch 或 Niconico JSON 导出文件并点击分析
- **THEN** `analyze_danmaku` 正确解析并生成 `curve.png`、`labels.csv` 与 `run_manifest.json`，无需任何公开云端服务

### Requirement: 简洁的本地 Python 框架高层入口
系统 SHALL 在 `run.py`（或框架入口函数 `analyze_corpus(...)`）提供可直接在 Python 脚本与 Notebook 中调用的高层分析函数，支持传入文件路径/平台/标签体系/后端/校准参数并返回结构化结果字典（含 `labeled`、`probs`、`peak_summary`、`png`、`csv`、`manifest`），使研究者可零样板代码将 DanmakuCurve 嵌入自有研究流水线。

#### Scenario: 通过 Python 高层函数离线一键完成分析并返回结构化结果
- **WHEN** 研究者在 Python 脚本中调用高层分析函数传入样例 XML 或跨平台 JSON 路径
- **THEN** 函数完成解析、标注、绘图、白话摘要与清单写出，并返回包含全部产物路径与统计信息的字典
