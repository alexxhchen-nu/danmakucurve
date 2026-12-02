# Tasks

## 1. 轻量蒸馏样例模型与零人工自动对标（distilled-student-classifier）

- [x] 1.1 新建 `distill.py`（纯 Python 标准库 + `numpy`）：实现确定性字符/词 n-gram 特征哈希、基于 KL 散度的多项逻辑回归蒸馏训练 `train_student_from_csv` / `train_student_from_cache`、零人工「学生 vs 教师」自动对比体检单 `compare_student_to_teacher`（一致率、KL 散度、曲线相关系数、Top 3 峰值重合度与 `green`/`yellow`/`red` 白话建议）、`.npz` 持久化与 `taxonomy_hash` 强校验、`StudentLabeler`（`backend_id = f"student:{model_sha256[:12]}"`）及独立 CLI；新增 `tests/test_distill.py` 验证离线训练收敛、零人工体检单、保存/加载一致性与标签体系不匹配拦截并运行 `.venv\Scripts\python.exe -m pytest tests/test_distill.py` 通过。
- [x] 1.2 在 `run.py`（扩展 `--backend {rule,hf,vllm,student}` 与 `--student-model <path>`）与 `batch.py` 接入 `StudentLabeler`，并在 `run_manifest.json` 记录学生模型摘要；在 `tests/test_distill.py` 补充 CLI 单视频与批量端到端离线测试并验证通过。

## 2. 跨平台语料适配器（cross-platform-adapters）

- [x] 2.1 新建 `adapters.py` 实现 `parse_youtube_chat`、`parse_twitch_chat` 与 `parse_niconico_chat`（XML + JSON），统一输出按 `video_sec` 升序排列的 `(rows, metadata)` 并复用 `danmaku.bucket_timestamp` 与 `danmaku.anonymize_sender` 实现原始用户标识零泄露；新增 `tests/test_adapters.py` 验证三大平台解析、时间单位换算与脱敏零泄露并运行 `.venv\Scripts\python.exe -m pytest tests/test_adapters.py` 通过。
- [x] 2.2 在 `importers.py`（支持 `platform="auto"` 与 `.json` 跨平台探测）、`run.py`（新增 `--platform {auto,bilibili,youtube,twitch,niconico}`）、`batch.py` 与 `app.py` 接入跨平台适配器；在 `tests/test_adapters.py` 与 `tests/test_importers.py` 补充端到端导入测试并运行通过。

## 3. 本地优先研究框架与个人 Google Colab 体验（local-framework-and-colab）

- [x] 3.1 在 `run.py` 新增高层 Python 框架函数 `analyze_corpus(...)`；扩展 `app.py` 支持 `.json` 跨平台上传与平台选择（保持本地运行架构、无公开共享服务器）；新增本地双击启动脚本 `launch_web.bat`（Windows）与 `launch_web.command`（macOS/Linux）；升级 `make_notebook.py` 并重建 `DanmakuCurve.ipynb`（支持个人 Google Colab 高精度表单模式及可选在个人 Colab 内一键启动 Gradio 图形界面）；在 `tests/test_web_app.py` 补充跨平台 JSON 上传、`analyze_corpus` API 与启动脚本检查并运行通过。

## 4. PyPI 标准化打包与 CI 发布流水线（pypi-release-packaging）

- [x] 4.1 完善 `pyproject.toml` PyPI 元数据（`authors`、`keywords`、`classifiers`、`[project.urls]`），注册 `distill` 与 `adapters` 模块及 `danmakucurve-distill` 脚本入口，新建 `.github/workflows/ci.yml` 与 OIDC Trusted Publishing `.github/workflows/publish-pypi.yml`（严禁硬编码令牌）；新增 `tests/test_packaging.py` 离线校验 `pyproject.toml`、`CITATION.cff`、`manifest.py` 版本一致性、全部入口点可导入性及 GitHub Actions YAML 合法性并运行通过。

## 5. 全量离线集成验证与文档同步

- [x] 5.1 运行全量离线测试 `.venv\Scripts\python.exe -m pytest tests` 并执行离线端到端冒烟（跨平台 Twitch/YouTube/Niconico 导入 + 零人工蒸馏样例训练与体检单 + `run.py --backend student`），确认全部新旧测试零回归。
- [x] 5.2 同步更新 `README.md`、`docs/scaling-roadmap.md`（标注 Stage 3 已落地状态）、`CITATION.cff`、`manifest.py` 与 `pyproject.toml` 版本号及 `DanmakuCurve.ipynb`，确认 `test_r5_docs_and_notebook_sync` 全量通过。

## Workflow follow-up

- 待所有 Stage 3 实现任务完成后，运行 `openspec validate stage3-community-scale-platform --strict` 并执行 `openspec archive` 将增量规格合并至 `openspec/specs/`。
