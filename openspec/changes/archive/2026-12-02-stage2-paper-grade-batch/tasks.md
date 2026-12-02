# Tasks

## 1. 依赖配置与缓存/清单基础设施（reproducible-pipeline）

- [x] 1.1 更新 `pyproject.toml` 与 `requirements.txt`：将 `numpy` 纳入核心依赖（用于 `calibrate.py` 无 `scipy` 数值求解），新增可选依赖组 `[project.optional-dependencies] vllm = ["vllm>=0.6"]` 保持 `vllm` 严格隔离，并在 `[tool.setuptools] py-modules` 注册 `vllm_label` 与 `calibrate`；运行 `.venv\Scripts\python.exe -c "import numpy; import run, batch, llm_label"` 验证无 `vllm` 环境可正常导入。
- [x] 1.2 扩展 `cache.py` 在 `DanmakuCache` 中保留现有 `label_cache` 不做 `ALTER TABLE`，新增 `label_cache_v2` 表（`PRIMARY KEY (backend_id, taxonomy_hash, context_hash, text)`），实现新表优先查询、无语境（`context_hash == ""`）未命中时只读回退旧 `label_cache`、以及统一写回 `label_cache_v2`（仅存未校准原始模型概率）；在 `tests/test_cache.py` 新增离线单测覆盖 `v1.0.0` 旧库只读回退、`context_hash` 隔离与 `vllm:<model>` 命名空间隔离，并运行 `.venv\Scripts\python.exe -m pytest tests/test_cache.py` 通过。
- [x] 1.3 扩展 `manifest.py` 在 `build_single_manifest` 与 `build_batch_manifest` 中记录 Stage 2 溯源信息（`inference_engine`、`prefix_caching_enabled`、`batch_size`、`context_mode`、`context_window`、`context_bypass_fixed`、`genre`、`calibration_method`、`validation_report_sha256`、`ci_level`、`bootstrap_n`、`seed`），确保全部新增字段经 `sanitize_manifest` 过滤敏感键名；在 `tests/test_manifest.py` 补充 Stage 2 清单字段与脱敏校验单测并运行 `.venv\Scripts\python.exe -m pytest tests/test_manifest.py` 通过。

## 2. 轻量视频语境提示与防注入清洗（context-aware-prompting）

- [x] 2.1 在 `llm_label.py`（或共享语境模块）定义 `VideoContext` / `CommentContext` 数据契约、防提示词注入清洗函数（折叠 `\r`/`\n`/`\t` 并剥离 `<|im_start|>`、`<|im_end|>`、`<|endoftext|>`、`<|system|>`、`<|user|>`、`<|assistant|>` 等聊天控制 token）、确定性长度预算与裁剪器（按最外层邻近弹幕 -> 剩余邻近文本与标题 -> 最后保护目标弹幕的顺序截断）、静态 `system_prompt` 前缀消息布局及确定性 `context_hash`（默认关闭态为 `""`），并支持 `--context-bypass-fixed`（`SPAM` 始终短路，`LAUGH`/`fixed_rules` 默认短路、显式放行时纳入 `context_hash`）；新增 `tests/test_context_prompt.py` 离线单测验证清洗防注入、截断顺序、`v1.0.0` 提示词退化等价性、`_fixed` 规则与 `context_hash` 隔离并运行 `.venv\Scripts\python.exe -m pytest tests/test_context_prompt.py` 通过。
- [x] 2.2 更新 `LLMLabeler.label_texts_with_probs` 与 `batch.py` 跨视频去重逻辑：支持可选 `contexts` 参数，开启语境时以 `(backend_id, taxonomy_hash, context_hash, text)` 联合键去重与查写 `DanmakuCache`，默认关闭态保持 `v1.0.0` `label_texts_with_probs(texts)` 签名与行为不变；在 `tests/test_context_prompt.py` 与 `tests/test_batch.py` 补充 mock 模型跨视频语境去重与缓存隔离测试并运行通过。

## 3. vLLM 前缀缓存推理后端（vllm-prefix-inference）

- [x] 3.1 新建 `vllm_label.py` 实现 `VLLMLabeler`（懒加载 `import vllm`，缺失时抛出明确 `pip install` 引导错误且不静默回退），复用 `validate_first_tokens`、`taxonomy.system_prompt` 前缀缓存（`enable_prefix_caching=True`）、`max_tokens=1` / `temperature=0` 单 token `logprobs` 提取（支持 `allowed_token_ids` 与缺失 `first_ids` 显式报错）、`float32` + `math.isfinite` 校验及数值稳定 log-sum-exp softmax，并使用隔离命名空间 `backend_id = f"vllm:{model_name}"`；新增 `tests/test_vllm_label.py` 通过注入 mock `vllm` 模块离线测试前缀参数、logprobs 提取、缺失 token 报错、NaN/Inf 拦截、未安装 `vllm` 报错与 `vllm:` 缓存隔离并运行 `.venv\Scripts\python.exe -m pytest tests/test_vllm_label.py` 通过。
- [x] 3.2 在 `run.py` 与 `batch.py` 接入 `--backend {rule,hf,vllm}`（默认 `rule`）、`--vllm` 快捷开关、`--batch-size`、`--context-window`、`--video-title`、`--genre` 与 `--context-bypass-fixed`，实现冲突后端参数（如 `--llm --vllm`、`--vllm --backend hf`）快速失败校验，并在 `batch.py` 保持与 `VLLMLabeler` 跨视频大批量去重与写入 `DanmakuCache`；在 `tests/test_pipeline.py` 与 `tests/test_batch.py` 使用 mock `VLLMLabeler` 验证 CLI 参数互斥校验、无 `vllm` 报错及端到端批量出图出表并运行通过。

## 4. 跨垂类双人验证与混淆矩阵套件（cross-genre-validation）

- [x] 4.1 升级 `validate.py` 支持 `--taxonomy <name_or_yaml>`（默认 `zh_danmaku_5`）、`--stratify {uniform,time}` 时间分层抽样、可选 `--titles` 与 `--include-context` / `--context-window`（导出 `video_title`/`prev_texts`/`next_texts` 列，默认不传时严格保持 8 列盲标模板），并保留 `sample_datasets` 五种输入格式与 `annotator_1`/`annotator_2`/`adjudicated` 严格留空；在 `tests/test_validate.py` 基于 `data/sample_*.xml` 与合成语料验证分层抽样、语境列开关与 8 列向后兼容并运行 `.venv\Scripts\python.exe -m pytest tests/test_validate.py` 通过。
- [x] 4.2 升级 `validate.py evaluate`：保持单参数 `predictor(text)` 向后兼容，新增按 `genre` 分组的 `by_genre` IAA（Cohen's kappa / Krippendorff's alpha）与分类指标、严格按 `taxonomy.labels` 顺序的 `confusion_matrix_hard`（带 `matrix_axis: "gold_by_pred"` 元数据）、含概率列/软概率预测器时的 `confusion_matrix_soft` 与 NLL/Brier/ECE 指标，并支持 `--pred-col` / `--prob-prefix` / `--backend` 多后端对比及 `--json-out` 导出；在 `tests/test_validate.py` 使用纯合成多垂类标注固件验证全量指标与 JSON 输出并运行通过（不引入任何虚构真值数据）。

## 5. 软概率比例校准、置信区间与曲线渲染（proportion-calibration & adaptive-curve-analysis）

- [x] 5.1 新建 `calibrate.py`（仅使用 Python 标准库 + `numpy`，严禁依赖 `scipy`）：实现 `M_hard` 与 `M_soft` 混淆矩阵构造及类型隔离校验、纯 `numpy` 温度缩放拟合（`T > 0`）、最小支持度/零支持类别/条件数退化护栏、单形约束投影梯度/EM 求解器（保证非空分段满足 `0 <= pi_k <= 1` 且求和为 `1.0`）、可复现 `--seed` Bootstrap（含可选验证集不确定性传播）与 Wilson/Dirichlet 解析置信区间、空分段（`n == 0`）全 `0.0` 占比与固定哨兵值（JSON `None` / CSV `""`），以及 `bin_stats.csv`（UTF-8 with BOM）与 `calibrated_curve.json` 导出；新增 `tests/test_calibrate.py` 覆盖单形约束、矩阵类型不匹配报错、零支持度拦截、空箱哨兵值与确定性 Bootstrap 验证并运行 `.venv\Scripts\python.exe -m pytest tests/test_calibrate.py` 通过。
- [x] 5.2 扩展 `curve.py` 支持软概率分箱聚合、接收 `calibrate.py` 校准比例与置信区间边界在 `curve.plot` 中渲染 `fill_between` 半透明置信带（安全处理空分段 `0.0` 与 `None` 哨兵），并在 `run.py`（如 `--calibrate`、`--val-report`、`--ci-level`、`--bootstrap-n`、`--seed`）与 `batch.py` 接入校准统计导出与曲线渲染；在 `tests/test_adaptive_curve.py` 与 `tests/test_calibrate.py` 验证默认 `plot`/`bin_proportions` 向后兼容、空箱渲染安全及带置信带 PNG 输出并运行通过。

## 6. 全量离线集成回归与文档同步

- [x] 6.1 运行全量离线测试套件 `.venv\Scripts\python.exe -m pytest tests`，确认 Stage 2 全部新增单元测试与既有 `v1.0.0` 70 项基准测试在无 GPU、无网络、无 `vllm` 环境下全量通过；并使用 `data/sample_BV1JjZsYHEHE.xml` 与 `data/sample_BV1YNZvYzELw.xml` 执行从 `validate.py sample` -> 合成评测报告 -> `run.py`（mock LLM 软概率 + 校准 + 置信区间 + 语境选项）的离线冒烟检查，核验 `run_manifest.json`、`bin_stats.csv` 与 `calibrated_curve.json`。
- [x] 6.2 同步更新 `README.md`、`docs/scaling-roadmap.md`（标注 Stage 2 已落地状态与 CLI/Python 示例）及 `DanmakuCurve.ipynb` / `make_notebook.py`（新增可选 `vLLM` 加速与校准单元说明），确认文档示例中的离线命令可直接执行无报错。

## Workflow follow-up

- 待所有 Stage 2 实现任务、代码审查与离线测试验收完成后，运行 `openspec validate stage2-paper-grade-batch --strict` 并执行 `openspec archive stage2-paper-grade-batch` 将增量规格合并至 `openspec/specs/`。
- 归档后运行 `openspec validate --all --strict` 与 `.venv\Scripts\python.exe -m pytest tests` 验证最终基线状态。
