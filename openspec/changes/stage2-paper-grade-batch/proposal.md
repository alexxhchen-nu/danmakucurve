# Proposal

## Why

DanmakuCurve `v1.0.0` 已打通通用导入、外部 YAML 标签体系、自适应分箱、SQLite 缓存与 `run_manifest.json` 复现清单，适用于 10–100 个视频的中小规模研究；但面对计算社会科学论文级 100–2,000+ 视频跨垂类语料时（如 `docs/scaling-roadmap.md` 实测：3 分钟内样例密度为 `256.7–470.2` 条/分钟，而 20 分钟长视频 `BV1rU1XzJEAL` 降至 `17.8` 条/分钟且手工词表漏标率显著上升），现有 HuggingFace 逐批重算 `LLMLabeler`、单一硬投票占比聚合、无多垂类混淆矩阵的 `validate.py` 以及无语境单句提示词无法满足高吞吐推理、方法学偏差校准（RQ4）、置信区间报告与跨题材反讽消歧需求。因此，有必要规划 Stage 2（论文级批量）架构升级，在严格保持 `v1.0.0` 默认行为与 70 项离线测试完全向后兼容的前提下落地四项核心能力。

## What Changes

- **vLLM 前缀缓存高吞吐推理（`vllm-prefix-inference`）**：新增可选后端 `VLLMLabeler`（建议置于独立可选模块 `vllm_label.py` 并通过懒加载接入），复用当前标签体系的 `system_prompt` 作为自动前缀缓存（prefix caching）共享前缀，结合单 token `max_tokens=1` 与 `logprobs` 提取生成与 `LLMLabeler` 一致的 `(label, probs_dict)` 软概率输出；使用独立缓存命名空间 `backend_id = f"vllm:{model_name}"`，并在 `run.py` 增加 `--backend {rule,hf,vllm}` 与 `--vllm` 快捷开关（保持 `--llm` 作为 `hf` 兼容别名，拒绝冲突标志组合且在未安装 `vllm` 时给出明确安装报错）。
- **跨垂类双人盲标与多后端基准校验（`cross-genre-validation`）**：升级 `validate.py` 支持 `--taxonomy <name_or_yaml>`（默认 `zh_danmaku_5`）、跨题材时间分层抽样（`--stratify time`）、可选邻近弹幕语境列导出（仅显式传入 `--include-context` 时输出，默认保持 8 列表格盲标模板向后兼容）、按 `genre` 分层计算 Cohen's kappa 与 Krippendorff's alpha、导出 `taxonomy.labels` 顺序的硬标签与软概率混淆矩阵（`confusion_matrix_hard` / `confusion_matrix_soft`）以及多后端对比（规则、缓存预测列、HF `LLMLabeler`、`VLLMLabeler` 或 1 参数 `predictor(text)`），所有流程仅依赖合成固件或仓库内置 `data/sample_*.xml`，不内置任何虚构人工标注真值。
- **软概率比例校准与置信区间估计（`proportion-calibration`）**：新增 `calibrate.py`（仅使用 Python 标准库与 `numpy`，严禁引入 `scipy` 依赖），区分硬计数校准矩阵 `M_hard` 与软概率校准矩阵 `M_soft` / 温度缩放（`T > 0`），通过单形约束（simplex-constrained）最小二乘 / EM 求解器保证非空分段（`n > 0`）校准比例满足 `0 <= pi_k <= 1` 且求和为 `1.0`，同时保留空分段（`n == 0`）全 `0.0` 占比及固定置信区间哨兵值（JSON `None` / CSV `""`）；结合最小支持度与条件数检查防止退化矩阵静默失真，并支持基于非参数 bootstrap / 解析法的置信区间估计（`bin_stats.csv`、`calibrated_curve.json`）与 `curve.plot` 可选置信带（`fill_between`）渲染。
- **轻量视频语境提示（`context-aware-prompting`）**：引入轻量 `VideoContext` / `CommentContext` 契约（可选 `video_title`、`genre`、`prev_texts`、`next_texts`），在注入前执行换行折叠与聊天控制 token 剥离防注入清洗，按「先裁最远邻近弹幕、再截断标题与剩余邻近文本、最后保护目标弹幕」的确定性预算策略截断，并保持 `taxonomy.system_prompt` 静态前缀利于前缀缓存；默认关闭（`context_mode = off` / `context_window = 0`）以 100% 兼容 `v1.0.0`，启用后 `SPAM` 仍强制短路，`_fixed` 规则（如 `LAUGH`）默认保持短路且可通过 `--context-bypass-fixed` 显式放行，并以 `(backend_id, taxonomy_hash, context_hash, text)` 作为去重与 `DanmakuCache` 键实现严格缓存隔离。
- **可复现存储与自适应曲线扩展（`reproducible-pipeline`、`adaptive-curve-analysis`）**：在 `cache.py` 中保留 `v1.0.0` 的 `label_cache` 表结构并在同库新增 `label_cache_v2`（主键 `(backend_id, taxonomy_hash, context_hash, text)`，仅存储未校准原始模型概率；当 `context_hash == ""` 且新表未命中时只读回退查询旧 `label_cache`），在 `manifest.py` 记录 Stage 2 推理引擎、语境模式与校准溯源字段（继续经 `sanitize_manifest` 脱敏），并扩展 `curve.py` 支持软概率/校准比例与置信区间带绘制。

## Capabilities

### New Capabilities
- `vllm-prefix-inference`: 基于 `vLLM` 自动前缀缓存与单 token `logprobs` 的高吞吐批量软概率推理后端（`VLLMLabeler`）、可选依赖隔离、`vllm:<model_name>` 命名空间隔离与 CLI 后端选择契约。
- `cross-genre-validation`: `validate.py` 跨垂类多标签体系抽样、分层 IAA 信度、硬/软混淆矩阵导出与多后端离线评测框架。
- `proportion-calibration`: 基于标准库与 `numpy` 的硬/软混淆矩阵单形约束比例校准、温度缩放、退化护栏与 Bootstrap/解析置信区间计算与导出（`calibrate.py`）。
- `context-aware-prompting`: 面向反讽与跨领域俗语消歧的轻量视频语境（标题、题材、前后邻近弹幕）安全清洗、确定性预算截断、前缀缓存友好拼装与 `context_hash` 缓存隔离机制。

### Modified Capabilities
- `reproducible-pipeline`: 升级文本软概率缓存至支持 `context_hash` 与 `vllm:` 命名空间隔离的 `label_cache_v2`（含对 `v1.0.0` `label_cache` 的只读无迁移回退），并在 `run_manifest.json` 补充 Stage 2 推理、语境与校准溯源字段。
- `adaptive-curve-analysis`: 在保持既有硬计数及默认 `proportion=True` 曲线完全兼容的基础上，扩展 `curve.py` 支持软概率/校准后情绪比例聚合、空段哨兵一致化及置信区间阴影带（`fill_between`）绘制。

## Impact

- **受影响模块与文件**：新增可选模块 `vllm_label.py`（或于 `llm_label.py` 懒加载封装）与校准模块 `calibrate.py`；扩展 `validate.py`、`curve.py`、`cache.py`、`manifest.py`、`batch.py`、`run.py`、`pyproject.toml`（注册新模块及可选 `[project.optional-dependencies] vllm`、轻量数值依赖 `numpy`）。
- **向后兼容性**：全部 Stage 2 参数均为显式启用（`--backend rule` 为默认、`--context-window` 默认 `0`、校准与置信带默认关闭），保留 `LLMLabeler`、`sample_datasets`、`evaluate_annotations` 1 参数 `predictor(text)`、8 列表格盲标模板、`bin_counts`/`bin_proportions` 及 `v1.0.0` `label_cache` 的完全兼容。
- **非目标（Non-Goals）**：本次规划严格止步于 Stage 2 OpenSpec 规范设计，不修改当前 `v1.0.0` 任何 `*.py`、测试或依赖；Stage 3 能力（教师蒸馏轻量分类器、YouTube/Twitch/Niconico 实时 API 抓取器、Hugging Face Spaces 异步云端队列与 PyPI 正式发布）不在本次范围内。
