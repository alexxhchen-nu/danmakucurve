# Proposal

## Why

DanmakuCurve 当前（v0.2.0）仅原生支持 B 站弹幕 XML 与硬编码的中文 5 类情绪标签，且固定 5–10 秒分箱在 20 分钟级长视频和跨垂类题材上暴露出两类核心瓶颈：单段弹幕过稀（每段不足 2 条）以及手工词表跨领域漏标严重。为将其升级为面向任意领域计算社会科学研究者与非技术用户的 v1.0 通用研究工具，需要落地平台无关导入、外部可配标签体系、长视频自适应分析与可复现缓存闭环。

## What Changes

- 新增平台无关的时间对齐语料导入层，统一底层数据契约为 `(video_sec, text, optional send_time_bucket, optional sender_anon)`，在 B 站 XML 之外支持通用 CSV 与 JSONL 文件导入（兼容 CLI、批量模式与 Gradio 网页端）。
- 将情绪标签定义、提示词、配色与可选规则从代码抽离为外部 YAML 配置文件（taxonomy），内置多套即用模板（如中文弹幕五情绪、英文直播情绪、课堂互动反馈），并在 Gradio 网页端提供模板下拉与免手写 YAML 的简易自定义能力。
- 升级情绪曲线与摘要分析：支持按视频时长自动选择分箱秒数、可选 0%–100% 相对进度横轴、低密度稀疏度告警，以及每次分析自动生成的白话峰值摘要（Top 3 情绪峰值时间点、代表性弹幕原文与样本过稀提醒），并继续保证 CSV 为带 BOM 的 UTF-8（Excel 双击不乱码）。
- 引入研究级可复现与规模化基础：每次运行自动写出 `run_manifest.json`（记录工具版本、模型 ID、标签配置哈希、分箱参数、覆盖率与运行时间）；引入本地 SQLite 持久化缓存（原始抓取缓存与跨视频文本级软概率缓存）及 `--resume` 断点续跑能力。
- 保持现有 CLI 参数（`--url`、`--xml`、`--batch`、`--bin`、`--llm`、`--proportion`、`--show-neutral`、`--include-meta`）与默认中文五情绪输出向后兼容，不引入破坏性变更。

## Capabilities

### New Capabilities
- `corpus-import`: 平台无关的时间对齐语料导入契约，支持 B 站 XML 以及通用 CSV 与 JSONL 文件的解析、字段校验与匿名元数据保留。
- `taxonomy-config`: 外部 YAML 标签体系加载与校验、内置多题材模板、首字 token 唯一性检查，以及 Gradio 网页端免手写 YAML 的模板切换与轻量自定义配置。
- `adaptive-curve-analysis`: 按视频时长自适应分箱、0%–100% 相对进度横轴、低密度稀疏度告警，以及包含 Top 3 峰值与代表性原句的白话解读摘要。
- `reproducible-pipeline`: 自动生成实验复现清单 `run_manifest.json`，以及基于 SQLite 的原始抓取缓存、文本级软概率缓存与批量 `--resume` 断点续跑。

### Modified Capabilities
<!-- 当前仓库尚无既有 openspec/specs/ 规格文件，本次全部作为新能力建立基线。 -->

## Impact

- **受影响模块**：`danmaku.py`（或新增 `importers.py`）、`label.py`、`llm_label.py`、`curve.py`、`run.py`、`batch.py`、`app.py`、`pyproject.toml`，以及新增 `taxonomy.py`、`cache.py`、`manifest.py` 与 `taxonomies/*.yaml` 内置模板目录。
- **新增依赖**：核心依赖增加 `PyYAML` 用于解析与导出 YAML 标签配置；SQLite 缓存直接使用 Python 标准库 `sqlite3`，不增加额外重型数据库依赖。
- **测试与文档**：在 `tests/` 新增全离线单元测试覆盖四项新能力，并在 `README.md` 与 `docs/scaling-roadmap.md` 同步 v1.0 使用入口（Stage 2 vLLM 推理/人工校准与 Stage 3 跨平台适配器/PyPI 发布不在本次变更范围内）。
