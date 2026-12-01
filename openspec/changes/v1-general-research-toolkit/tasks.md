# Tasks

## 1. 依赖与打包基础

- [ ] 1.1 在 `pyproject.toml` 与 `requirements.txt` 中新增 `PyYAML` 依赖，并在 `pyproject.toml` 注册新增模块（`importers`、`taxonomy`、`cache`、`manifest`）与内置 `taxonomies/*.yaml` 资源路径；运行 `.venv/bin/python -c "import yaml"` 与可编辑安装检查验证环境就绪。

## 2. 平台无关语料导入（corpus-import）

- [ ] 2.1 新建 `importers.py` 实现 `parse_csv`、`parse_jsonl` 与统一路由入口 `load_corpus`，支持默认列名别名探测、自定义列名映射、非负有限时间校验、空文本过滤，以及复用 `danmaku.bucket_timestamp` 与 `danmaku.anonymize_sender` 的元数据脱敏；新增 `tests/test_importers.py` 验证 XML/CSV/JSONL 契约一致性、非法时间报错与原始用户标识零泄露并运行 `pytest tests/test_importers.py` 通过。
- [ ] 2.2 在 `run.py`（新增 `--input`、列名映射参数，保持 `--url`/`--xml` 兼容）、`batch.py`（支持清单内混排 `.csv`/`.jsonl`/`.xml`/URL）与 `app.py`（支持上传 `.csv`/`.jsonl`/`.xml`）接入 `load_corpus`；补充端到端离线导入测试并验证 `pytest tests/test_importers.py tests/test_web_app.py tests/test_batch.py` 全量通过。

## 3. 外部 YAML 标签体系（taxonomy-config）

- [ ] 3.1 新建 `taxonomy.py` 实现 `Taxonomy` 数据模型、YAML 解析与必填/正则/默认标签校验、规范化 SHA-256 `config_hash` 计算及 `to_yaml()` 序列化，并新增三套内置模板：`taxonomies/zh_danmaku_5.yaml`、`taxonomies/en_stream_emotions.yaml`、`taxonomies/classroom_feedback.yaml`；新增 `tests/test_taxonomy.py` 验证三套模板加载、非法 YAML 报错与配置哈希确定性并通过 `pytest tests/test_taxonomy.py`。
- [ ] 3.2 改造 `label.py`、`llm_label.py` 与 `curve.py` 支持可选 `taxonomy` 参数（缺省保持默认中文五情绪向后兼容），在 `LLMLabeler` 中增强首字 token 冲突报错以明确列出冲突标签对，且 `write_csv` 按当前 taxonomy 标签顺序导出 `概率_<label>` 列；在 `tests/test_taxonomy.py` 补充词表、mock LLM 首字冲突与 CSV 概率列测试并验证通过。
- [ ] 3.3 在 `run.py`（新增 `--taxonomy` 参数）、`batch.py` 与 `app.py`（新增内置模板下拉、简易表格自定义分类与一键导出 YAML 文件按钮）接入 `taxonomy`；在 `tests/test_web_app.py` 验证模板切换、表单自定义分类与 YAML 导出并通过 `pytest tests/test_web_app.py`。

## 4. 自适应分箱与白话峰值摘要（adaptive-curve-analysis）

- [ ] 4.1 在 `curve.py` 新增 `recommend_bin_sec(duration)`（180s/900s/2700s 阶梯阈值）、`bin_relative_progress(labeled, n_bins=20)`（含零时长安全处理）、`assess_sparsity(...)`（平均每段 `< 5` 或非空分段占比 `< 50%` 告警）与 `summarize_peaks(...)`（Top 3 峰值时间点、主导情绪、最多 3 条代表性原句与白话 Markdown 摘要）；新增 `tests/test_adaptive_curve.py` 覆盖长短视频分箱、零时长相对进度、稀疏告警与峰值摘要并验证 `pytest tests/test_adaptive_curve.py` 通过。
- [ ] 4.2 更新 `curve.plot` 支持 `relative_progress=True`（0%–100% 横轴）与自适应分箱标注，并在 `run.py`（`--bin auto`、`--relative-progress`、终端白话摘要输出）、`batch.py` 与 `app.py`（自动分段开关、相对进度开关、白话峰值摘要展示区）接入；验证所有输出 CSV 保持 UTF-8 BOM 编码且 `pytest tests/test_adaptive_curve.py tests/test_web_app.py tests/test_pipeline.py` 通过。

## 5. 可复现清单、SQLite 缓存与断点续跑（reproducible-pipeline）

- [ ] 5.1 新建 `manifest.py` 实现 `run_manifest.json` 构造与原子写出（记录版本、UTC 时间、输入摘要、后端/模型 ID、taxonomy 名称与哈希、实际分箱参数、覆盖率、稀疏告警与耗时，显式过滤盐值与 API 密钥）；新增 `tests/test_manifest.py` 验证单视频/批量清单结构完整且不含敏感字段并运行通过。
- [ ] 5.2 新建 `cache.py` 基于标准库 `sqlite3`（WAL 模式）实现 `fetch_cache(bvid, page, fetched_date)` 与 `label_cache(backend_id, taxonomy_hash, text)` 读写接口，并在 `run.py`、`batch.py` 与 `llm_label.py` 接入 `--cache-db` 与 `--no-cache`；新增 `tests/test_cache.py` 验证重复文本命中缓存跳过推理、切换 `taxonomy_hash`/模型隔离缓存及 `--no-cache` 绕过逻辑并运行通过。
- [ ] 5.3 在 `batch.py` 与 `run.py` 实现 `--resume` 断点续跑：跳过已产出完整 PNG/CSV 的视频、重跑残缺或失败项、检测旧 manifest `taxonomy_hash` 不一致并告警，最后合并重建完整 `batch_summary.csv` 与 `run_manifest.json`；在 `tests/test_batch.py` 补充中断续跑与残缺重跑测试并运行 `pytest tests/test_batch.py` 通过。

## 6. 端到端集成验证与文档同步

- [ ] 6.1 运行全量离线测试 `.venv/bin/python -m pytest tests` 并执行至少一次 CLI 端到端冒烟命令（使用 `data/sample_BV1JjZsYHEHE.xml` 配合 `--bin auto`、自定义 CSV 导入与 `run_manifest.json` 校验），确认无回归且所有新产物符合规格。
- [ ] 6.2 更新 `README.md`、`docs/scaling-roadmap.md`、`pyproject.toml`（版本升至 `1.0.0`）与 `CITATION.cff`，并验证文档中列出的 v1.0 示例命令均可离线直接运行。

## Workflow follow-up

- 待所有实现任务与评审完成后，执行 `openspec archive` 归档 `v1-general-research-toolkit` 并将增量规格合并至 `openspec/specs/`。
