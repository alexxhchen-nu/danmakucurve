# Design

## Context

DanmakuCurve `v1.0.0` 采用扁平模块化架构（`danmaku.py`、`importers.py`、`taxonomy.py`、`label.py`、`llm_label.py`、`curve.py`、`cache.py`、`manifest.py`、`validate.py`、`batch.py`、`run.py`、`app.py`），当前通过 70 项纯离线 `pytest` 保证回归质量。变更动机、实测密度落差（`<3 min` 样例 `256.7–470.2` 条/分钟 vs `20 min` 视频 `BV1rU1XzJEAL` `17.8` 条/分钟）与 RQ1–RQ4 方法学需求见 `proposal.md` 与 `docs/scaling-roadmap.md`。

Stage 2 需将吞吐、跨垂类验证、比例校准与语境消歧能力叠加在现有扁平结构之上，同时保证：未安装 `vllm` 的环境（如 Windows/macOS 本地开发机及离线 CI）与未启用 Stage 2 参数的既有调用路径保持 100% 兼容。

## Goals / Non-Goals

**Goals:**
- 新增高吞吐 `VLLMLabeler` 后端并与 `LLMLabeler` 共享统一打分与首字校验契约，通过 `vllm:<model_name>` 命名空间严格隔离缓存。
- 在不引入 `scipy` 等重型科学计算包的前提下，仅用 Python 标准库 + `numpy` 实现统计严谨的比例校准、温度缩放与 Bootstrap/解析置信区间（`calibrate.py`）。
- 为 `DanmakuCache` 提供向后兼容的无迁移表升级路径（保留 `label_cache` 并新增 `label_cache_v2`）。
- 通过轻量 `VideoContext` 语境注入与确定性清洗/截断保护，改善反讽与领域俗语消歧，同时维持静态 `system_prompt` 前缀缓存命中率。
- 升级 `validate.py` 输出分垂类 IAA 与硬/软混淆矩阵，直接为 `calibrate.py` 与论文方法学分析提供离线可测数据契约。

**Non-Goals:**
- 不引入 `scipy`、数据库服务或分布式任务队列。
- 不修改或删除 `v1.0.0` 默认行为（`--backend rule`、`--context-window 0`、无校准硬计数曲线、8 列盲标模板、1 参数 `predictor(text)`）。
- 不在本阶段实现 Stage 3 的教师蒸馏轻量模型、YouTube/Twitch/Niconico 实时 API 抓取器、HF Spaces 异步队列或 PyPI 发布。

## Decisions

### 1. vLLM 推理后端与可选依赖隔离：`vllm_label.py` + 命名空间 `vllm:<model_name>`
- **方案**：
  - 新增独立可选模块 `vllm_label.py`（并在 `llm_label.py` 提供共享辅助工具：`_fixed`、`_resolve_taxonomy`、`validate_first_tokens`、统一软概率 log-sum-exp softmax 辅助函数以及 `VideoContext` 拼装接口），仅在实例化 `VLLMLabeler` 或显式选择 `--backend vllm` / `--vllm` 时才执行 `import vllm`。
  - `VLLMLabeler` 暴露与 `LLMLabeler` 一致的 `label_texts_with_probs(texts, batch_size=..., progress=..., taxonomy=..., cache=..., cache_stats=..., contexts=...)` 与 `label_texts(...)` 方法。
  - `backend_id` 约定：HuggingFace `LLMLabeler` 保持 `backend_id = model_name`（向后兼容 `v1.0.0` 缓存），`VLLMLabeler` 强制使用 `backend_id = f"vllm:{model_name}"`。
  - 推理参数：`enable_prefix_caching=True`（若当前 vLLM 版本 `LLM(...)` 构造参数不支持则安全降级或显式记录），`SamplingParams(max_tokens=1, temperature=0.0, logprobs=top_k)` 并优先传入 `allowed_token_ids=first_ids`（若引擎版本不支持则设置足额 `logprobs` 并对返回 dict 校验 `first_ids` 完整性；若任一 `fid` 缺失则抛出 `RuntimeError`）。对提取出的 `first_ids` logprobs 转 `float32`，校验 `math.isfinite` 后执行 log-sum-exp softmax。
  - CLI 选择规则：`run.py` 新增 `--backend {rule,hf,vllm}`（默认 `rule`）与 `--vllm`（布尔快捷开关），保留 `--llm`（兼容别名）。解析后立即校验冲突：同时出现 `--llm` 与 `--vllm`，或 `--llm` 与显式 `--backend rule`/`vllm`，或 `--vllm` 与显式 `--backend rule`/`hf` 均直接报错退出。
- **备选方案**：将 `VLLMLabeler` 直接写进 `llm_label.py` 并把 `vllm` 加入核心依赖。放弃原因：`vllm` 依赖特定 Linux/CUDA 环境，在 Windows/macOS 及轻量 CI 中无法安装；拆出独立模块 + `[project.optional-dependencies] vllm` 可确保核心包零风险导入且单元测试易于 mock。

### 2. SQLite 缓存无损演进：`cache.py` 新增 `label_cache_v2` 与只读回退
- **方案**：
  - 保留 `v1.0.0` `label_cache(backend_id, taxonomy_hash, text, label, probs_json, created_at)` 不做任何 `ALTER TABLE`（SQLite 不支持直接 `ALTER TABLE ... DROP/ADD PRIMARY KEY`）。
  - 在 `DanmakuCache._init_tables` 中新增 `label_cache_v2`：
    ```sql
    CREATE TABLE IF NOT EXISTS label_cache_v2 (
        backend_id TEXT NOT NULL,
        taxonomy_hash TEXT NOT NULL,
        context_hash TEXT NOT NULL,
        text TEXT NOT NULL,
        label TEXT NOT NULL,
        probs_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (backend_id, taxonomy_hash, context_hash, text)
    )
    ```
  - 查询契约 `get_labels_bulk(backend_id, taxonomy_hash, items, context_hash="")`（支持旧 3 参文本列表调用与新的 `(context_hash, text)` 对列表）：先批量查 `label_cache_v2`；仅当条目 `context_hash == ""` 且在新表未命中时，对旧 `label_cache` 执行只读回退查询，保证老用户既有的 `.danmakucurve_cache.sqlite` 继续命中。
  - 写入契约 `put_labels_bulk(...)` 统一写入 `label_cache_v2`，且严格只存储**未校准的**原始模型标签与软概率（校准作为后处理步骤在聚合阶段执行，避免验证集更新导致推理缓存失效）。
- **备选方案**：在启动时重建表并拷贝全量 `label_cache` 行。放弃原因：面对论文级百万条已有缓存时首次迁移耗时且存在中断锁库风险；只读回退 + 增量写入新表零风险且完全可逆。

### 3. 轻量视频语境提示：`VideoContext` 清洗、确定性截断与缓存隔离
- **方案**：
  - 定义不可变数据类 `VideoContext`（视频级：`video_title`、`genre`）与 `CommentContext`（弹幕级：`prev_texts: tuple[str, ...]`、`next_texts: tuple[str, ...]`、`video_title`、`genre`）。在 `run.py` / `batch.py` / `validate.py` 中，仅当用户显式开启 `--context-window > 0`、`--video-title` 或 `--genre` 时构造语境（默认 `context_mode = "off"`、`context_window = 0`）。
  - **防注入清洗**：将所有注入字段的 `\r`、`\n`、`\t` 折叠为空格，正则剥离常见控制 token（`<|im_start|>`, `<|im_end|>`, `<|endoftext|>`, `<|system|>`, `<|user|>`, `<|assistant|>` 等）。
  - **确定性预算与截断顺序**：配置 `max_title_chars`（默认 80）、`max_neighbor_chars`（默认 60）、`max_context_tokens`（或按安全字符-token 换算并校验不超出模型 `max_model_len` 减去 `system_prompt` + 目标弹幕 + 输出预留）。发生溢出时按固定顺序裁切：(1) 由外向内成对丢弃距目标最远的 `prev_texts[0]` / `next_texts[-1]`；(2) 按比例截断剩余邻近句与 `video_title`；(3) 目标弹幕文本置于最后受保护，仅当自身单独超限时截断。
  - **前缀缓存布局**：`messages[0]` 永远为静态 `{"role": "system", "content": sys_prompt}`；`messages[1]` 在 `user` 角色中按顺序拼接 `[视频信息] ...` -> `[前文弹幕] ...` -> `[后文弹幕] ...` -> `弹幕：{text}`。无语境时严格退化为 `弹幕：{text}`，保持 `v1.0.0` 逐字节等价。
  - **`_fixed` 规则语义与 `context_hash`**：`SPAM` 始终短路；`LAUGH` / `fixed_rules` 默认仍短路，传入 `--context-bypass-fixed` 时跳过非刷屏 `_fixed` 规则。`context_hash` 在关闭态为 `""`；开启态为 canonical JSON `{prompt_template_version, video_title, genre, prev_texts, next_texts, bypass_fixed}` 的 SHA-256 摘要，并作为 `(backend_id, taxonomy_hash, context_hash, text)` 去重键参与 `batch.py` 与 `DanmakuCache`。
- **备选方案**：将视频标题与题材拼入 `system_prompt`。放弃原因：会导致跨视频推理完全无法复用 `vLLM` 自动前缀缓存，丧失阶段 2 最核心的吞吐收益。

### 4. 跨垂类验证与硬/软混淆矩阵：`validate.py` 扩展
- **方案**：
  - 保留 `sample_datasets(inputs, n_per_video=50, seed=42, stratify="uniform", include_context=False, context_window=0, titles=None)` 兼容全部旧参数与五种 `inputs` 形式。`stratify="time"` 将单视频记录按时间等分 `k` 段并在各段内确定性无放回抽样。
  - `export_annotation_template` 默认保持 8 列 `["sample_id", "video_id", "genre", "sec", "text", "annotator_1", "annotator_2", "adjudicated"]`；仅当 `include_context=True` 或样本包含上下文且显式请求时附加 `video_title`、`prev_texts`、`next_texts`，盲标列永远为空。
  - `evaluate_annotations(csv_path, predictor=None, gold_col=None, taxonomy=None, pred_col=None, prob_prefix=None, include_context=False)` 支持 `--taxonomy`、单参 `predictor(text)` 自动嗅探/回退及多参/概率返回适配，计算并导出：
    - 整体及按 `genre` 分组的 `by_genre[genre]`（`cohen_kappa`、`krippendorff_alpha`、`accuracy`、`macro_f1`、`per_class`、`confusion_matrix_hard`）。
    - `matrix_axis: "gold_by_pred"` 的 `confusion_matrix_hard`（`K x K` 整数矩阵，行列均按 `taxonomy.labels` 顺序）。
    - 含软概率时额外计算 `confusion_matrix_soft`（按黄金类别平均预测概率分布）、`nll`、`brier_score`、`ece`（默认 10 等宽置信度桶）。
    - 可选温度缩放拟合接口（在验证集软概率/logits 上通过一维网格 + 黄金分割/牛顿法在纯 `numpy` 下最小化 NLL 求最优 `T > 0`）。
- **备选方案**：要求外部脚本手动解析 CSV 后再调校准器。放弃原因：将规范化矩阵、样本支持度与概率指标统一在 `validate.py --json-out` 输出，可确保 `calibrate.py` 直接消费一致且可复现的验证契约。

### 5. 比例校准、单形求解与置信区间：`calibrate.py` 与 `curve.py`
- **方案**：
  - 新增 `calibrate.py`（仅依赖 Python stdlib + `numpy`）：
    - **矩阵构造与类型隔离**：从验证报告构造列归一化 `M_hard[j, k] = cm_hard[k, j] / sum_j cm_hard[k, j]` 或 `M_soft[j, k]`（明确校验校准模式 `method in {"hard_matrix", "soft_matrix", "temperature", "soft_avg"}` 与输入类型一致，严禁 `M_hard` 与未阈值化软概率均值静默混用）。
    - **支持度与条件数护栏**：校准前检查 `n_evaluated >= min_support`（默认 `30`，可配置）、所有标签 `support > 0` 且 `np.linalg.cond(M) <= max_cond`（默认 `1e4`）；不满足时抛出带详细诊断信息的 `ValueError`（仅在显式 `allow_degenerate=True` 时记录告警并回退未校准比例）。
    - **单形约束求解器（纯 `numpy`）**：使用投影梯度法（Projected Gradient Descent，步长由 `1 / L` 其中 $L = \|M^T M\|_2$ 确定，配合 Duchi et al. 欧几里得单形投影 `O(K log K)`）或乘法更新 EM 求解 $\min_{\pi \ge 0, \sum \pi_k = 1} \| M \pi - \hat{p} \|_2^2$，收敛容差 `1e-9`，确保非空箱输出严格满足 `0 <= pi_k <= 1` 且 `sum(pi) == 1.0`。
    - **空分箱边界哨兵**：当某分箱 `n == 0` 时，跳过校准求解，所有标签比例置为 `0.0`，`ci_low` / `ci_high` 在 `calibrated_curve.json` 中为 `None`，在 `bin_stats.csv` 中为空字符串 `""`。
    - **置信区间**：使用固定 `np.random.default_rng(seed)` 对每个非空箱内样本执行多项式/观测重采样 bootstrap（可选同时对验证集混淆矩阵按行多项式重采样以传播校准误差），对 `0 < n < 5` 的稀疏箱同时支持 Wilson/Dirichlet 解析区间并标注 `is_sparse=True`。
  - **曲线集成**：扩展 `curve.py` 增加软概率分箱聚合与 `plot(..., probs=..., ci_bounds=..., calibrated_props=...)`，使用 `ax.fill_between` 绘制半透明置信区间带，遇到 `None` 哨兵或空箱自动跳过填充或保持 `0.0` 基线。
- **备选方案**：引入 `scipy.optimize.lsq_linear` 或 `nnls`。放弃原因：项目核心目标保持轻量，`scipy` 安装体积大且在部分精简环境缺失；标准库 + `numpy` 即可在毫秒级精确求解 `K <= 20` 的单形二次规划。

### 6. 清单扩展：`manifest.py`
- **方案**：在 `build_single_manifest` 与 `build_batch_manifest` 增加可选 Stage 2 字典块 `stage2`（包含 `inference_engine`、`prefix_caching_enabled`、`batch_size`、`context_mode`、`context_window`、`context_bypass_fixed`、`genre`、`calibration_method`、`validation_report_sha256`、`ci_level`、`bootstrap_n`、`seed`），所有字段继续经 `sanitize_manifest` 过滤敏感键名。未启用 Stage 2 时保持字段关闭标识或向后兼容结构，现有单测断言不受影响。

## Risks / Trade-offs

- **[vLLM 在 Windows/macOS 或无 CUDA 环境下不可用]** → 将 `vllm` 设为可选 extra 并通过 `vllm_label.py` 懒加载；未安装时导入核心模块与跑 HF/规则/离线单测完全正常，仅在显式请求 `--backend vllm` / `--vllm` 时抛出带安装说明的清晰异常。
- **[vLLM `logprobs` top-K 截断导致部分标签首字 token 缺失]** → 优先启用 `allowed_token_ids=first_ids`（或请求足够大的 `logprobs` 并检查所有 `first_ids` 均存在于输出 logprob 字典）；若仍有缺失立即显式报错而非静默补零或均分。
- **[启用语境窗口后跨视频相同文本不再命中同一缓存，导致缓存体积膨胀与命中率下降]** → 默认关闭语境模式（`context_window=0`、`context_hash=""`）以维持 `v1.0.0` 高命中率；仅对非空白且经归一化裁剪后的有效语境生成 `context_hash`，并在 `run_manifest.json` 报告命中/未命中统计供研究者权衡。
- **[小验证集或零支持度类别导致混淆矩阵校准放大噪声]** → 通过 `min_support`、`support > 0` 与 `cond(M)` 护栏拦截退化矩阵，并通过 bootstrap（含验证集不确定性传播）把校准矩阵本身的估计方差反映到最终置信区间宽度中。
- **[大批量 vLLM/HF 推理在显存受限 GPU 上 OOM]** → 将 `batch_size` 作为可控参数暴露至 CLI（`--batch-size`）与 `run_manifest.json`，允许按显存大小分块提交，同时跨视频预先去重减少总体请求数。

## Migration Plan

1. **零破坏存储演进**：用户升级至 Stage 2 后首次访问既有 `.danmakucurve_cache.sqlite` 时，`DanmakuCache` 自动新建 `label_cache_v2`，保留 `label_cache` 原封不动；无语境查询命中旧表无缝复用，新计算结果写入 `label_cache_v2`。
2. **向后兼容默认参数**：`run.py` 默认 `--backend rule`、`--context-window 0`、不开启校准与置信带；既有 `--llm`、`--bin`、`--taxonomy`、`--resume` 命令行为完全保持不变。
3. **回退策略**：如遇 `vLLM` 或校准配置问题，用户可随时切回 `--backend hf` / `--backend rule`、传 `--no-cache` 绕过缓存或省略校准参数恢复 `v1.0.0` 输出。
4. **交付节奏**：先完成本 OpenSpec 变更规划评审；后续进入实现阶段时按「基础设施与缓存 (`cache.py`, `manifest.py`) → 推理与语境 (`llm_label.py`, `vllm_label.py`) → 验证与校准 (`validate.py`, `calibrate.py`, `curve.py`) → CLI/批量集成 (`batch.py`, `run.py`, `pyproject.toml`) → 离线单测与文档」顺序推进，全部测试须通过纯离线 mock 运行且不破坏现有 70 项基准测试。
