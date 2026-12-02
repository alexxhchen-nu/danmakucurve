# Proposal

## Why

DanmakuCurve 已完成 `v1.0.0`（平台无关导入、YAML 标签体系、自适应分箱与 SQLite 缓存）与 Stage 2（vLLM 前缀缓存、跨垂类验证、比例校准与轻量语境提示）。进入 Stage 3，目标是让计算社会科学研究者与非技术用户以**最低人工成本**用上**最高精度**的跨平台情绪曲线分析：默认走本地服务器或个人 Google Colab GPU 上的高精度大模型主路，同时提供零人工标注即可自动对标老师模型的轻量蒸馏样例模型，以及一键可安装的本地研究框架与标准化 PyPI 分发包（不维护公开共享服务器，数据全程留在用户本机或个人 Colab 会话中）。

## What Changes

- **轻量蒸馏样例模型与零人工自动对标（`distilled-student-classifier`）**：新增 `distill.py`（纯 Python 标准库 + `numpy`），将高精度大模型作为默认主路，同时支持从教师软概率 CSV 或 `label_cache_v2` 零人工标注自动蒸馏轻量 CPU 样例模型（`student_model.npz`），并在留出集上自动生成「学生 vs 教师」零人工对比体检单（逐条一致率、KL 散度、时间曲线相关系数、Top 3 峰值重合度与红绿灯建议），提供统一 `StudentLabeler` 与 `--backend student --student-model <path>` 入口。
- **跨平台语料适配器（`cross-platform-adapters`）**：新增 `adapters.py`，支持 YouTube Live Chat（`yt-dlp` JSON/JSONL）、Twitch VOD Chat（`TwitchDownloaderCLI` JSON）与 Niconico 评论（XML `vpos` 与 JSON 线程格式）一键导入，统一输出 `(video_sec, text, send_time_bucket, sender_anon)` 并复用双盐 SHA-256 脱敏，接入 `importers.py`、`run.py`（`--platform`）、`batch.py` 与 `app.py`。
- **本地优先研究框架与个人 Google Colab 体验（`local-framework-and-colab`）**：不部署公开共享网页服务器；改为提供干净的高层 Python 框架入口（`danmakucurve` 顶层便捷 API）、Windows/macOS 本地网页端一键双击启动脚本（`launch_web.bat` / `launch_web.command`），并将个人 Google Colab 笔记本（`make_notebook.py` / `DanmakuCurve.ipynb`）升级为支持跨平台上传、高精度 Qwen/vLLM 表单运行与「在个人 Colab 中一键弹出 Gradio 图形界面」的零安装方案。
- **PyPI 标准化打包与 CI 发布流水线（`pypi-release-packaging`）**：完善 `pyproject.toml` PyPI 元数据与 Stage 3 模块注册，提供离线包完整性测试及 `.github/workflows/ci.yml` + OIDC Trusted Publishing `.github/workflows/publish-pypi.yml`（严禁硬编码令牌）。

## Capabilities

### New Capabilities
- `distilled-student-classifier`: 零人工标注的纯 NumPy 教师-学生软概率蒸馏样例模型、自动化「学生 vs 教师」曲线与一致率体检单、`StudentLabeler` 推理接口与 CLI/批量集成（`distill.py`）。
- `cross-platform-adapters`: YouTube Live Chat、Twitch VOD Chat 与 Niconico 评论格式适配器、自动格式探测与统一双盐脱敏契约（`adapters.py`）。
- `local-framework-and-colab`: 本地优先的高层 Python 框架 API、本地 Gradio 双击启动器（无公开共享服务器）与个人 Google Colab 全功能高精度笔记本（含一键 Colab 内启 Gradio 图形界面）。
- `pypi-release-packaging`: PyPI 规范打包元数据、本地包完整性离线测试及基于 OIDC 的 GitHub Actions CI/发布工作流。

### Modified Capabilities
<!-- Stage 3 保持既有 8 项主规格与 88 项离线 pytest 100% 向后兼容。 -->

## Impact

- **受影响模块与文件**：新增 `distill.py`、`adapters.py`、`launch_web.bat`、`launch_web.command`、`.github/workflows/ci.yml`、`.github/workflows/publish-pypi.yml`；扩展 `importers.py`、`run.py`、`batch.py`、`app.py`、`make_notebook.py`、`DanmakuCurve.ipynb`、`pyproject.toml`、`README.md` 与 `docs/scaling-roadmap.md`。
- **依赖与隐私边界**：零新增重型依赖，全部核心测试纯离线运行；拒绝公开共享托管，所有语料仅在用户本地服务器或个人 Google Colab 会话中处理。
