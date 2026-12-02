# vllm-prefix-inference Specification

## Purpose

提供基于 vLLM 自动前缀缓存（prefix caching）与单 token `logprobs` 提取的高吞吐批量情绪打分后端，面向 100–2,000+ 视频论文级语料复用现有标签体系与 `(label, probs_dict)` 软概率契约，同时保持可选依赖隔离与严格的缓存命名空间边界。

## ADDED Requirements

### Requirement: VLLMLabeler 共享评分契约与规则短路
系统 SHALL 提供 `VLLMLabeler` 后端，实现与 `LLMLabeler.label_texts_with_probs(texts, batch_size=..., progress=..., taxonomy=..., cache=..., cache_stats=..., contexts=...)` 一致的接口，按 `taxonomy.labels` 顺序返回 `[(label, {lab: prob, ...})]`；推理前 MUST 执行相同规则优先 `_fixed` 短路、文本去重及 `validate_first_tokens` 首字冲突校验。

#### Scenario: VLLMLabeler 输出结构与键顺序对齐标签体系
- **WHEN** 用户使用 `VLLMLabeler` 配合任意合法 `taxonomy`（如内置 `zh_danmaku_5` 或自定义 YAML）标注弹幕列表
- **THEN** 返回结果中每条记录均包含预测标签与按 `taxonomy.labels` 顺序排列的完整软概率字典，且命中 `SPAM` 或 `_fixed` 规则的文本直接短路为对应 one-hot 概率

#### Scenario: 标签首字 Token 冲突在 vLLM 后端同样拒绝静默误标
- **WHEN** `taxonomy` 中任意两个标签在 `VLLMLabeler` 分词器下映射到相同的首字 token
- **THEN** `validate_first_tokens` 在发起任何 vLLM 批量生成之前即刻失败并列出冲突标签对

### Requirement: vLLM 与 HuggingFace 后端缓存命名空间隔离
HuggingFace `LLMLabeler` MUST 保持 `backend_id = model_name` 不变以确保与 v1.0.0 SQLite 缓存兼容，而 `VLLMLabeler` MUST 使用独立命名空间 `backend_id = f"vllm:{model_name}"`，防止不同推理引擎生成的分布互相污染。

#### Scenario: vLLM 与 HuggingFace 后端缓存键严格隔离
- **WHEN** 同一模型名同时被 HuggingFace `LLMLabeler` 与 `VLLMLabeler` 调用并写入同一 SQLite 缓存
- **THEN** 前者使用 `backend_id = model_name`，后者使用 `backend_id = f"vllm:{model_name}"`，两者的缓存记录互不覆盖或误读

### Requirement: 前缀缓存复用与单 Token Logprobs 概率提取
`VLLMLabeler` MUST 将当前 `taxonomy.system_prompt` 作为共享静态聊天前缀，并在引擎支持时开启 `enable_prefix_caching=True`；推理 MUST 设置 `max_tokens=1`、`temperature=0` 并请求覆盖全部 `first_ids` 的 `logprobs`（优先使用 `allowed_token_ids`）。若任一目标首字 token 的对数概率缺失，MUST 显式抛出错误，绝不静默丢弃或回退均分。

#### Scenario: 批量共享系统提示词前缀并生成单 Token Logprobs
- **WHEN** `VLLMLabeler` 对去重后的大批次弹幕发起推理
- **THEN** 请求共用静态 `taxonomy.system_prompt` 前缀、设置 `max_tokens=1` 与 `temperature=0`，并从首位置输出恢复全部 `first_ids` 对应的对数概率

#### Scenario: 缺失目标标签 Logprob 时显式报错
- **WHEN** vLLM 返回的 `logprobs` 中缺少当前标签体系内任一标签对应的 `first_ids` token
- **THEN** 系统抛出明确的运行时错误提示缺失的标签与 token ID，而不以零概率或均匀概率静默补齐

### Requirement: 数值安全与单形归一化校验
`VLLMLabeler` MUST 将提取到的 `first_ids` 对数概率转换为 `float32`，校验所有值满足 `math.isfinite`，随后仅在 `first_ids` 子集上执行数值稳定的 log-sum-exp softmax 归一化（满足概率非负且 `sum == 1.0 ± 1e-6`）。若遇到 `NaN` 或 `Inf`，MUST 抛出 `ValueError` 并阻止脏数据落盘。

#### Scenario: 稳定归一化满足概率和为 1
- **WHEN** `VLLMLabeler` 提取出一组有限但量级较大的负对数概率
- **THEN** 经 log-sum-exp softmax 计算后的各标签概率均在 `[0.0, 1.0]` 内，总和满足 `1.0 ± 1e-6`，且预测标签为概率最大项

#### Scenario: 遇到 NaN 或 Inf 对数概率时拒绝落盘
- **WHEN** 模型输出的 `logprobs` 中包含 `NaN` 或 `Inf`
- **THEN** 系统抛出 `ValueError`，不将异常概率写入 `DanmakuCache` 或结果 CSV

### Requirement: vLLM 可选依赖隔离
`vllm` MUST 保持为可选附加依赖（`pyproject.toml` `[project.optional-dependencies] vllm`）。在未安装 `vllm` 的环境（包括 Windows/macOS 与离线 CI）导入 `run.py`、`batch.py`、`llm_label.py`、`app.py` 及运行现有规则/HF 流程与离线测试 MUST 全部成功；选中 vLLM 但缺少 `vllm` 包时 MUST 报错退出，绝不静默回退至规则打分。

#### Scenario: 未安装 vllm 时核心模块与离线测试不受影响
- **WHEN** 运行环境中未安装 `vllm` 包
- **THEN** 导入 `run.py`、`batch.py`、`llm_label.py` 及运行现有规则/HF 流程与离线单元测试均不触发 `ImportError`

#### Scenario: 选中 vLLM 但未安装依赖时拒绝静默降级
- **WHEN** 用户传入 `--backend vllm` 或 `--vllm` 且环境缺少 `vllm` 包
- **THEN** 系统抛出包含 `pip install` 指引的可操作错误并中止运行，不回退到 `规则+词表` 模式

### Requirement: CLI 后端选择与冲突参数校验
`run.py` SHALL 支持 `--backend {rule,hf,vllm}`（默认 `rule`），同时保留 `--llm`（`hf` 兼容别名）与新增 `--vllm`（`vllm` 快捷开关）。若出现互斥或冲突组合（如 `--llm` 与 `--vllm` 同传，或 `--llm`/`--vllm` 与不一致的 `--backend` 同传），CLI MUST 立即返回清晰参数错误并退出。

#### Scenario: CLI 冲突后端参数立即报错
- **WHEN** 用户同时传入 `--llm --vllm` 或 `--vllm --backend hf`
- **THEN** `run.py` 立即返回清晰的命令行参数冲突错误并退出，不启动抓取或推理

### Requirement: 批量跨视频去重与大批量缓存回写
在 `batch.py` 批量流水线中，系统 SHALL 先跨所有待处理视频合并并对 `(context_hash, text)` 键去重，查表跳过 `DanmakuCache` 已命中条目，仅将未命中项按大批量送入 `VLLMLabeler` 推理，并在完成后以事务方式批量写回 `DanmakuCache`。

#### Scenario: 跨多视频重复文本仅送入 vLLM 一次
- **WHEN** 批量清单包含多个存在重复弹幕的视频且启用 `--backend vllm`
- **THEN** 跨视频合并去重后的未命中条目仅向 `VLLMLabeler` 提交一次，推理完成后批量写回 SQLite 缓存并正确映射回每个视频的标注 CSV
