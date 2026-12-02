# distilled-student-classifier Specification

## Purpose

在保持高精度大模型为默认主路的前提下，提供零人工标注成本的纯 NumPy 轻量学生蒸馏样例模型与自动化「学生 vs 教师」对比体检单，使研究者可快速在普通 CPU 上试跑样例或评估是否适合万级批量提速。

## ADDED Requirements

### Requirement: 零人工标注的纯 NumPy 软概率蒸馏训练
系统 SHALL 在 `distill.py` 中仅使用 Python 标准库与 `numpy`（不依赖 `torch` 或 `scikit-learn`），直接从教师大模型导出的含 `概率_<label>` 列 CSV 或 SQLite `label_cache_v2` 软概率记录中提取字符/词 n-gram 哈希特征，通过最小化 KL 散度训练 L2 正则化多项逻辑回归轻量学生模型，无需任何额外人工标注。

#### Scenario: 从教师软概率 CSV 自动蒸馏轻量样例模型
- **WHEN** 用户提供含 `弹幕` 与全部 `taxonomy.labels` 对应 `概率_<label>` 列的教师 CSV 并运行蒸馏
- **THEN** 系统按确定性 `--seed` 自动划分训练/留出集、在纯 CPU 上完成训练并保存便携 `.npz` 学生模型

#### Scenario: 缺失必需概率列或空数据集时拒绝训练
- **WHEN** 输入 CSV 缺少当前标签体系任一 `概率_<label>` 列或有效样本数为 0
- **THEN** 系统抛出明确的 `ValueError` 指出缺失列名或空训练集原因

### Requirement: 零人工「学生 vs 教师」自动对比体检单
`distill.py` SHALL 在留出验证集（或指定教师预测文件）上自动生成「学生 vs 教师」对比体检报告（`compare_student_to_teacher`），无需人工标注即可计算逐条硬标签一致率、宏平均 F1、平均 KL 散度、时间分箱曲线皮尔逊相关系数、Top 3 峰值重合数，以及面向非技术用户的红绿灯建议（`green` / `yellow` / `red`）与白话 Markdown 摘要。

#### Scenario: 自动输出学生与教师对比体检单与红绿灯评级
- **WHEN** 蒸馏训练完成或用户运行 `compare_student_to_teacher` 对比学生模型与教师软概率
- **THEN** 系统输出包含一致率、KL 散度、曲线相关系数、峰值重合度与 `green`/`yellow`/`red` 建议等级的结构化报告与白话摘要

### Requirement: 便携模型持久化与标签体系哈希强校验
学生模型产物（`.npz`）MUST 内嵌元信息（`taxonomy_name`、`taxonomy_hash`、`labels`、`feature_dim`、`teacher_backend_id`、`n_train_samples`、`model_sha256`、`benchmark_summary`）。加载 `StudentLabeler` 时若传入的 `taxonomy.config_hash` 与模型记录不一致，MUST 抛出明确错误拒绝静默错配。

#### Scenario: 保存与重新加载学生模型保持预测一致且单形有效
- **WHEN** 用户将学生模型保存至 `.npz` 后重新加载并推理相同文本
- **THEN** 输出的 `(label, probs_dict)` 数值一致，且每条概率非负求和为 `1.0 ± 1e-6`

#### Scenario: 标签体系不匹配时拒绝加载学生模型
- **WHEN** 用户用 `en_stream_emotions` 加载基于 `zh_danmaku_5` 蒸馏的学生模型
- **THEN** `StudentLabeler` 检测到 `taxonomy_hash` 冲突并抛出清晰异常

### Requirement: StudentLabeler 统一契约与 CLI/批量集成
`StudentLabeler` SHALL 实现与 `LLMLabeler` 一致的 `label_texts_with_probs(texts, batch_size=..., progress=..., taxonomy=..., cache=..., cache_stats=...)` 接口，使用隔离命名空间 `backend_id = f"student:{model_sha256[:12]}"`，并在 `run.py` 与 `batch.py` 中支持 `--backend student --student-model <path>`，同时在 `run_manifest.json` 记录学生模型摘要。

#### Scenario: 通过 CLI 使用轻量学生模型离线端到端生成曲线与清单
- **WHEN** 用户运行 `run.py --xml data/sample_BV1JjZsYHEHE.xml --backend student --student-model student.npz`
- **THEN** 系统在无 GPU 环境下导出带 `概率_<label>` 列的标注 CSV、曲线 PNG 与记录 `student:` 后端的 `run_manifest.json`
