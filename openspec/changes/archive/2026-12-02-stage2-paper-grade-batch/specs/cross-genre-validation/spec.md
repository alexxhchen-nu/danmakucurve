# cross-genre-validation Specification

## Purpose

升级 `validate.py` 为支持多标签体系、跨垂类时间分层抽样、分垂类标注者间信度（IAA）、硬/软混淆矩阵导出及多后端离线基准对比的验证套件，为论文方法学评估（RQ4）与下游比例校准提供标准化黄金验证集与结构化报告，且不依赖或虚构任何外部未提供数据集。

## ADDED Requirements

### Requirement: validate.py 多标签体系支持
`validate.py` 的全部核心函数（`sample_datasets`、`export_annotation_template`、`cohen_kappa`、`krippendorff_alpha`、`per_class_metrics`、`evaluate_annotations`）及 CLI 子命令（`sample` 与 `evaluate`）SHALL 支持通过 `--taxonomy <name_or_yaml>`（Python API 可选 `taxonomy=None`）切换至任意内置或自定义 YAML 标签体系，缺省保持 `zh_danmaku_5`。

#### Scenario: 使用自定义英文标签体系执行评估
- **WHEN** 用户在 `validate.py evaluate` 传入 `--taxonomy en_stream_emotions` 评测对应英文标注 CSV
- **THEN** 系统按 `en_stream_emotions` 的标签列表校验人工标注与模型预测并生成完整分标签指标

### Requirement: 保留 v1.0.0 抽样模板与单参数回调向后兼容
`validate.py` MUST 完全保持 v1.0.0 向后兼容：保留 `sample_datasets(inputs, ...)` 对 `str`、`PathLike`、`(path, genre)`、`(path, video_id, genre)` 与 `dict` 五种输入格式的支持；未传 `--include-context` 时默认继续导出 8 列盲标模板；`evaluate_annotations` 继续兼容单参数 `predictor(text) -> label` 回调。

#### Scenario: 兼容 v1.0.0 单参数回调与 8 列盲标模板
- **WHEN** 调用 `sample_datasets` 传入混合格式的 `(path, genre)` 与 `dict` 列表并执行默认 `export_annotation_template`，或向 `evaluate_annotations` 传入单参数 `lambda text: "无感"`
- **THEN** 输出模板严格保持 `["sample_id", "video_id", "genre", "sec", "text", "annotator_1", "annotator_2", "adjudicated"]` 8 列结构且 `evaluate_annotations` 正常完成评估不报错

### Requirement: 跨垂类时间分层抽样与可选语境列导出
`validate.py sample` SHALL 支持多输入源配合 `--genres` 垂类标注、可选 `--titles`（或从语料元数据提取视频标题）、时间分层抽样 `--stratify {uniform,time}` 以及可选 `--include-context`（配合 `--context-window <N>` 导出 `video_title`、`prev_texts`、`next_texts` 列）。无论是否导出语境列，盲标列 `annotator_1`、`annotator_2`、`adjudicated` MUST 始终保持严格留空。

#### Scenario: 按时间分段跨垂类分层抽样
- **WHEN** 用户对多部不同垂类的视频运行 `validate.py sample --stratify time --n-per-video 60`
- **THEN** 每个视频从早期、中期、晚期时间分段均匀抽样，保留 `video_id`、`genre` 与精确时间戳 `sec`

#### Scenario: 显式启用语境列导出时保持人工标注列留空
- **WHEN** 用户运行 `validate.py sample --include-context --context-window 2`
- **THEN** 导出的 CSV 在原 8 列基础上附加 `video_title`、`prev_texts` 与 `next_texts` 列，且 `annotator_1`、`annotator_2`、`adjudicated` 仍全部为空字符串

### Requirement: 按垂类分层计算 IAA 与分类指标
当人工标注 CSV 包含 `genre` 列时，`validate.py evaluate` SHALL 在返回整体信度与指标的同时，按 `genre` 分组计算 `by_genre[genre]` 子报告，覆盖分组 `cohen_kappa`、`krippendorff_alpha`、`accuracy`、`macro_f1`、`per_class` 与分组混淆矩阵。

#### Scenario: 多垂类标注 CSV 输出整体与分垂类 IAA 及分类指标
- **WHEN** 人工双标 CSV 包含至少两个不同 `genre`（如 `meme` 与 `food`）且已完成 `annotator_1`/`annotator_2`/`adjudicated`
- **THEN** `evaluate_annotations` 返回整体指标及按 `genre` 索引的 `by_genre` 子报告

### Requirement: 导出对齐标签顺序的硬标签与软概率混淆矩阵
`validate.py evaluate` SHALL 按 `taxonomy.labels` 顺序导出整数硬标签混淆矩阵 `confusion_matrix_hard`（带 `matrix_axis: "gold_by_pred"` 元数据）；当 CSV 含 `prob_<label>`/`概率_<label>` 列或预测器返回 `(label, probs_dict)` 时，额外导出 `confusion_matrix_soft`、NLL、Brier 分数与 ECE。

#### Scenario: 含软概率预测时导出软混淆矩阵与概率校准指标
- **WHEN** 评估过程中预测器返回 `(label, probs_dict)` 或 CSV 指定 `--prob-prefix 概率_`
- **THEN** 评估报告同时包含 `confusion_matrix_hard`、`confusion_matrix_soft`、NLL、Brier 分数与 ECE 指标，且可直接经 `--json-out` 导出供 `calibrate.py` 使用

### Requirement: 多后端离线对比基准与零虚构数据规范
`validate.py evaluate` SHALL 支持在同一份已裁决黄金标注集上评测内置规则词表、预计算 CSV 预测列（`--pred-col` 与 `--prob-prefix`）、`LLMLabeler`、`VLLMLabeler` 或任意可插拔 `predictor`，并通过 `--json-out` 导出自包含验证报告 JSON。系统与测试 MUST 仅基于合成固件或仓库自带 `data/sample_*.xml` 运行，绝不虚构或捆绑伪造的人工双标真值。

#### Scenario: 从预计算预测列离线评测并导出给校准器
- **WHEN** 用户对包含 `adjudicated` 与模型输出列 `pred_llm`、`概率_<label>` 的 CSV 运行 `validate.py evaluate --pred-col pred_llm --prob-prefix 概率_ --json-out val_report.json`
- **THEN** 系统完全离线完成评估，生成包含 `labels`、`confusion_matrix_hard`、`confusion_matrix_soft` 与校验样本支持度的 `val_report.json`

#### Scenario: 不存在虚构地面真值文件依赖
- **WHEN** 在全新克隆的仓库环境中离线运行 `validate.py` 相关测试与模板导出
- **THEN** 所有抽样与评测验证均基于 `data/sample_*.xml` 或测试内构造的合成样本完成，不依赖任何外部私有数据集
