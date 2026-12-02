# Design

## Context

DanmakuCurve v0.2.0 是一个扁平模块化 Python 项目（`danmaku.py`、`label.py`、`llm_label.py`、`curve.py`、`run.py`、`batch.py`、`app.py`、`validate.py`），当前依赖轻量（`matplotlib`、`requests`、`jieba`、`cnsenti`，可选 `gradio` 与 `torch`/`transformers`），通过 33 项离线 `pytest` 保证回归质量。变更动机与目标能力范围见 `proposal.md` 与 `specs/*/spec.md`。

本次设计需在不破坏现有轻量脚本风格、扁平模块导入习惯及 v0.2.0 默认中文 5 情绪 CLI/Python API 兼容性的前提下，引入四个正交模块层完成 v1.0 最小通用闭环。

## Goals / Non-Goals

**Goals:**
- 建立清晰、低耦合的新模块边界（`importers.py`、`taxonomy.py`、`cache.py`、`manifest.py`）并保持既有顶层模块公开函数签名向后兼容。
- 保证核心链路继续纯离线可测（`pytest tests` 无需联网或 GPU），并仅新增一个轻量纯 Python 依赖 `PyYAML`。
- 使 CLI（`run.py`）、批量引擎（`batch.py`）与网页端（`app.py`）共用同一套导入、标签体系、自适应分箱、摘要与清单逻辑，避免多端漂移。

**Non-Goals:**
- 不在 v1.0 引入重型框架或外部服务依赖（如 PostgreSQL、Redis、vLLM/SGLang、Celery）。
- 不在 v1.0 实现跨平台抓取器（YouTube/Twitch/Niconico API 抓取属于 Stage 3，但通用 CSV/JSONL 导入层可立即承接其导出文件）。
- 不在 v1.0 改动 `validate.py` 的核心信度算法，仅预留与 `taxonomy` 标签集合对齐的扩展点。

## Decisions

### 1. 统一语料导入层：`importers.py` 封装格式路由与统一记录结构
- **方案**：新增 `importers.py`，对外提供 `load_corpus(path_or_text, fmt=None, col_map=None, include_meta=False, bucket_sec=3600, primary_salt=None, secondary_salt=None)`，按扩展名或显式格式路由至 `danmaku.parse_xml(_with_metadata)`、`parse_csv`、`parse_jsonl`，统一返回排序后的 `(rows, metadata)`。
- **理由**：将 CSV/JSONL 解析、列名别名探测（`video_sec`/`sec`/`秒`/`timestamp` 等）、严格时间校验与统一脱敏（复用 `danmaku.bucket_timestamp` 与 `danmaku.anonymize_sender`）集中管理，避免在 `run.py`、`batch.py`、`app.py` 中重复写分支。
- **备选方案**：全部塞进 `danmaku.py`。放弃原因：`danmaku.py` 定位是 B 站抓取与 XML 解析，职责混杂会降低可读性。

### 2. 外部 YAML 标签体系：`taxonomy.py` + `taxonomies/*.yaml`
- **方案**：新增 `taxonomy.py` 定义不可变数据类 `Taxonomy`（包含 `name`、`labels`、`default_label`、`colors`、`system_prompt`、`priority`、`spam_pattern`、`fixed_rules`、`keyword_rules`、`use_dutir`、`config_hash`），并在包内放置 3 个内置模板：
  - `taxonomies/zh_danmaku_5.yaml`（默认，与现行 `label.py`/`llm_label.py` 完全等价）
  - `taxonomies/en_stream_emotions.yaml`
  - `taxonomies/classroom_feedback.yaml`
- **兼容设计**：`label.py` 的模块级常量 `LABELS`、`RULES`、`SPAM`、`LAUGH` 与 `label(text)`、`label_all(rows)` 保持默认行为不变，同时支持传入可选 `taxonomy=None` 参数；`LLMLabeler` 与 `curve.plot`/`bin_counts` 同样新增可选 `taxonomy=None` 参数，缺省即回退默认 5 情绪。
- **网页端零代码配置**：`app.py` 提供模板下拉 + `gr.Dataframe`（列：`标签名`、`说明`、`示例词`、`颜色`）供非技术用户编辑，后台实时组装为 `Taxonomy` 对象并可调用 `taxonomy.to_yaml()` 导出下载。
- **备选方案**：用 JSON 代替 YAML。放弃原因：YAML 支持注释、多行提示词（`|`）与正则书写，对研究者手改与版本控制更友好，且 `PyYAML` 极轻。

### 3. 自适应分箱、相对进度轴与白话摘要：扩展 `curve.py`
- **方案**：
  - 在 `curve.py` 新增 `recommend_bin_sec(duration)`（阈值：180s → 5s、900s → 15s、2700s → 30s、>2700s → 60s）。
  - 新增 `bin_relative_progress(labeled, n_bins=20, labels=None)`，将 `[0, max_t]` 映射到 20 个 `5%` 区间（`max_t == 0` 时全部落入第 0 桶），在 `plot(..., relative_progress=True)` 时切换横轴刻度为 `0%–100%`。
  - 新增 `assess_sparsity(counts, labels=None)` 返回结构化稀疏指标（`mean_per_bin`、`non_empty_ratio`、`warnings`），触发阈值：`mean_per_bin < 5` 或 `non_empty_ratio < 0.5`。
  - 新增 `summarize_peaks(labeled, bin_sec=..., taxonomy=..., top_k=3, max_quotes=3)` 生成结构化峰值列表与白话 Markdown 摘要（按非兜底情绪总量优先排序峰值桶，无非兜底情绪时回退总弹幕量），供 CLI 终端与网页端复用。
- **备选方案**：拆出独立 `summary.py`。放弃原因：峰值计算直接复用 `bin_counts` 与分箱边界，放在 `curve.py` 可减少循环依赖与重复分箱。

### 4. SQLite 缓存与 `--resume`：`cache.py` + `manifest.py`
- **方案**：
  - 新增 `cache.py` 使用标准库 `sqlite3`（WAL 模式，自动建表），包含两张表：
    1. `fetch_cache(bvid, page, fetched_date, title, xml_text, created_at)`，主键 `(bvid, page, fetched_date)`。
    2. `label_cache(backend_id, taxonomy_hash, text, label, probs_json, created_at)`，主键 `(backend_id, taxonomy_hash, text)`。
  - 在 `LLMLabeler.label_texts_with_probs` 与 `batch.py` 跨视频去重推理前先批量查 `label_cache`，仅对未命中文本调用模型，算完后事务写回。
  - `--resume` 在 `batch.py` 中通过检查目标输出目录内 `curve_<slug>.png`、`labels_<slug>.csv` 是否同时存在且非空来判定已完成项；已完成项直接从现有 CSV 读取统计信息重建 `batch_summary.csv`，无需重新抓取或推理。
  - 新增 `manifest.py` 负责构造并原子写出 `run_manifest.json`（先写临时文件再 `os.replace`），显式白名单过滤字段，严禁写入 `meta_salt` 或 `api_key`。
- **备选方案**：用 Parquet / DuckDB 做缓存。放弃原因：增加大体积二进制依赖，对 v1.0 10–100 视频规模过重；标准库 `sqlite3` 零依赖且支持并发读与事务写入。

## Risks / Trade-offs

- **[YAML 自定义标签首字 Token 冲突]** → 在 `LLMLabeler` 初始化或切换 taxonomy 时即刻检查首字 token 唯一性，报错中直接列出冲突标签对与改名建议，避免静默误标。
- **[SQLite 并发抓取多线程写入锁竞争]** → 开启 SQLite WAL 模式并设置 `timeout=30`，且 `fetch_many` 中通过线程锁或主线程批量写入缓存，避免 `database is locked`。
- **[`--resume` 遇到旧参数产物混用]** → 在 `run_manifest.json` 中记录 `taxonomy_hash`、`backend_id` 与分箱配置；`--resume` 若检测到输出目录已有旧 manifest 且 `taxonomy_hash` 不一致，输出醒目告警提示用户换目录或清理旧产物。
- **[Windows 打包与模板路径查找]** → 在 `pyproject.toml` 中通过 `package-data` / `data-files` 或独立包目录确保 `taxonomies/*.yaml` 在 `pip install -e .` 与源码直跑下都能通过相对路径稳定加载。

## Migration Plan

1. **向后兼容策略**：所有既有 CLI 参数（`--url`、`--xml`、`--batch`、`--bin <int>` 等）与默认输出文件名（`curve.png`、`labels.csv`、`batch_summary.csv`）保持不变；`--bin` 类型由 `int` 升级为接受整数或 `"auto"`（默认保持 `10` 以不破坏现有单测与脚本，同时提供 `--bin auto` 供长视频启用）。
2. **版本升级**：完成实现与测试后将 `pyproject.toml` 与 `CITATION.cff` 版本升级至 `1.0.0`。
3. **回滚方案**：若需回退某项新能力，由于默认路径保持向后兼容，可单独通过 `--no-cache` 绕过缓存或使用默认内置模板绕过自定义 YAML，不影响既有流水线。
