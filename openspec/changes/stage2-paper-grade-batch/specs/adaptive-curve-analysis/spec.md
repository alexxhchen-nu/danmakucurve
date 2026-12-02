# Spec Delta: adaptive-curve-analysis

## ADDED Requirements

### Requirement: 软概率聚合、校准比例曲线与置信区间带渲染
系统 SHALL 扩展 `curve.py`（包括 `plot`、`bin_proportions` 及新增校准/软概率分箱辅助接口），在保持既有硬计数模式与默认 `proportion=True` 行为 100% 向后兼容的前提下，支持基于软概率均值或校准后比例向量绘制情绪曲线，并在提供分箱置信上下界时通过阴影带（`fill_between`）直观呈现不确定性区间。对于采样数为零的空分段（`n == 0`），曲线比例 MUST 保持为 `0.0` 且不绘制虚假的置信区间填充或报错；当与 `calibrate.py` 联动导出时，空分段继续沿用固定哨兵（JSON `None` / CSV `""`）。

#### Scenario: 在曲线中绘制校准比例与 95% 置信区间带
- **WHEN** 用户在启用软概率或比例校准及置信区间估计后调用 `curve.plot`
- **THEN** 曲线主线展示各非兜底（或启用 `--show-neutral` 时的全部）情绪的校准比例，同时为每条曲线渲染半透明 `fill_between` 置信区间带并成功保存 PNG

#### Scenario: 存在空分箱时保持 0.0 占比且安全渲染置信带
- **WHEN** 某长视频中间存在无弹幕的空分段（`n == 0`）且启用置信区间带绘制
- **THEN** 该空分段比例保持 `0.0`，绘图过程不会因 `None` 哨兵值发生类型错误或生成负比例坐标

#### Scenario: 未开启校准与置信带时与 v1.0.0 完全一致
- **WHEN** 用户调用 `curve.plot` 或 `bin_proportions` 且未传入软概率/校准/置信区间参数
- **THEN** 分箱占比数值、柱状底图、图例及坐标轴标签与 `v1.0.0` 行为完全一致
