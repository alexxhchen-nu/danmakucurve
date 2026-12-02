# proportion-calibration Specification

## Purpose

基于 Python 标准库与 `numpy`（不引入 `scipy` 依赖）实现时间分箱级别的软概率聚合、硬/软混淆矩阵比例校准、温度缩放及 Bootstrap / 解析置信区间估计，消除规则或模型系统性误标偏差并量化跨垂类与稀疏时间段的统计不确定性。

## ADDED Requirements

### Requirement: 硬计数 M_hard 与软概率 M_soft 校准矩阵严格隔离
`calibrate.py` MUST 严格区分硬投票转移矩阵 `M_hard[j, k] = P(hard_pred = j | gold = k)` 与软概率转移矩阵 `M_soft[j, k] = E[p_j | gold = k]`（列和均为 `1.0`），绝不将 `M_hard` 静默应用于未阈值化软概率均值向量（反之亦然），矩阵类型与输入不匹配时 MUST 报错拒绝。

#### Scenario: 矩阵类型与分箱输入不匹配时拒绝静默混用
- **WHEN** 用户传入验证集硬混淆矩阵 `M_hard` 并尝试对未阈值化的分箱软概率平均向量执行默认校准
- **THEN** `calibrate.py` 检测到校准方法与输入数据类型冲突并抛出清晰异常，避免统计学语义错配

### Requirement: 纯 NumPy 单形约束比例校准求解
对于非空分箱（`n > 0`），`calibrate.py` MUST 仅使用 Python 标准库与 `numpy`（严禁依赖 `scipy`）求解单形约束最小二乘 / EM 问题 $\min_{\pi \ge 0, \sum \pi_k = 1} \| M \pi - \hat{p} \|_2^2$，确保校准后比例向量满足 $0.0 \le \hat{\pi}_k \le 1.0$ 且总和为 `1.0 ± 1e-6`。

#### Scenario: 非空分箱经 M_hard 校准后满足概率单形约束
- **WHEN** 某非空分箱（`n > 0`）存在由已知系统性误标产生的观察占比向量，即使无约束矩阵求逆会产生负分量
- **THEN** `calibrate.py` 使用仅基于 `numpy` 的单形约束求解器输出校准比例向量 $\hat{\pi}$，满足所有分量在 `[0.0, 1.0]` 内且总和为 `1.0 ± 1e-6`

### Requirement: 温度缩放校准与概率重整
针对软概率输出，`calibrate.py` SHALL 支持标量温度缩放（在验证集 NLL 上纯 `numpy` 拟合 `T > 0`），对原始概率或对数概率执行温度重标定并保证输出单形有效，再进行分箱聚合或配合 `M_soft` 校准。

#### Scenario: 温度缩放 T > 0 在保持单形有效的同时降低验证集 NLL
- **WHEN** 用户在过度自信的软概率验证集上拟合温度参数 `T > 0` 并应用于目标语料
- **THEN** 拟合得到的 `T > 0` 使验证集 NLL 不高于未校准基线，且缩放后每条记录概率总和仍为 `1.0 ± 1e-6`

### Requirement: 空分段边界哨兵与向后兼容契约
对于空分段（`n == 0`），系统 MUST 保留 `v1.0.0` `bin_proportions` 语义：所有类别占比严格为 `0.0`（不得归一化为 `1.0`），置信区间上下界采用固定哨兵（`calibrated_curve.json` 中为 `None`，`bin_stats.csv` 中为空字符串 `""`）；未启用校准或概率聚合时，`bin_counts` 与 `bin_proportions` 数值 MUST 与 `v1.0.0` 完全一致。

#### Scenario: 空分段保留 0.0 占比与固定 CI 哨兵值
- **WHEN** 时间分箱序列中存在 `n == 0` 的空时间段并导出 `calibrated_curve.json` 与 `bin_stats.csv`
- **THEN** 该空分段在两个文件中的各类比例均为 `0.0`，JSON 中的 `ci_low`/`ci_high` 为 `null`，CSV 中对应置信区间列为空字符串 `""`

### Requirement: 校准支持度与病态矩阵护栏
在拟合或应用混淆矩阵校准前，`calibrate.py` MUST 校验验证集中无零支持度类别（`support > 0`）、评估总样本达到可配最小阈值（`n_evaluated >= min_support`）且列归一化混淆矩阵条件数受控（`cond(M) <= max_cond`）；不满足条件时 MUST 拒绝静默产出不可靠校准，除非显式开启退化降级并写入告警与清单。

#### Scenario: 某个类别在验证集零支持度时拦截校准
- **WHEN** 传入的验证报告中存在某标签 `support == 0`（导致混淆矩阵对应列全零/奇异）
- **THEN** `calibrate.py` 拒绝执行反演校准并抛出指出零支持度标签名称的清晰异常

#### Scenario: 验证集总样本过少时触发最小支持度护栏
- **WHEN** 传入的验证集总样本数少于 `min_support`
- **THEN** `calibrate.py` 拦截默认校准并返回可操作的最小样本量提示

### Requirement: 置信区间估计与结构化统计导出
`calibrate.py` SHALL 为每个非空分箱及整部视频计算置信区间（可配 `--ci-level` 默认 `0.95`、`--bootstrap-n` 与确定性 `--seed`），支持分箱多项式/聚类 bootstrap（含可选验证集重采样不确定性传播）及小样本（`0 < n < 5`）Wilson/Dirichlet 解析区间，并导出 UTF-8 with BOM 的 `bin_stats.csv` 与 `calibrated_curve.json`。

#### Scenario: 固定随机种子下 Bootstrap 置信区间完全可复现
- **WHEN** 使用相同输入、相同 `--bootstrap-n` 与 `--seed 42` 连续运行两次校准与置信区间计算
- **THEN** 两次输出的每个分箱校准比例与 `ci_low`/`ci_high` 数值完全一致，且 `0.0 <= ci_low <= prop <= ci_high <= 1.0`

#### Scenario: 导出含中文列名 BOM 的 bin_stats.csv 与 calibrated_curve.json
- **WHEN** 完成一次单视频软概率校准与置信区间导出
- **THEN** `bin_stats.csv` 以 UTF-8 BOM 开头并包含每个分箱各标签的占比及上下界列，`calibrated_curve.json` 包含完整元信息与逐箱统计数组
