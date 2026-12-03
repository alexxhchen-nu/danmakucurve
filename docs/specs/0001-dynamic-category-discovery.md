# 0001. 采用 FastEmbed 句向量与加权关键词 NMF 构建两阶段动态类别发现与零样本原型打分

**Date**: 2026-12-02
**Status**: Accepted

## Summary

本规范将 DanmakuCurve 的动态类别自动探测从手工词表启发式升级为基于开源句向量与矩阵分解的真实语义管线。阶段 1 在 Python 侧使用轻量 ONNX 句向量库 FastEmbed 搭配结巴分词与 scikit-learn 非负矩阵分解（NMF，一种零样本丢弃率的短文本主题提炼算法）自动归纳视频专属分类；阶段 2 直接复用同一组句向量计算弹幕与人工确认后分类原型的校准余弦软概率，同时在纯静态网页端通过 Transformers.js Web Worker 与浏览器原生分词器提供同构能力。整套方案彻底免装沉重的 PyTorch 与 Numba 编译链，并将新增依赖收敛在可选安装组内。

## Context

DanmakuCurve 现有的 `discover.py` 与前端 `clientCustomScore.ts` 依赖预置的 11 组固定反应词面加高频名词统计来做动态分类探测。这套启发式方案虽然离线速度快，但面对跨垂类长视频、隐喻玩梗、专业学科讲座或多语种混合直播弹幕时，无法理解字面不重合但语义高度一致的表达（例如同一美食视频里的「深夜放毒」「狂咽口水」「减脂期破戒」），且用户在阶段 2 修改分类说明或补充新概念后，纯子串匹配无法泛化到同义弹幕。

与此同时，本仓库在 `AGENTS.md` 中确立了严格的双轨工程约束：Python 基础包必须保持轻量且兼容 Python 3.10 至 3.14 无 GPU 的普通电脑，Colab 与命令行需维持同环境同种子可复现，而部署在 Cloudflare Pages 的纯静态前端在未连接 Python 后端时仍需对用户上传的自有语料提供真实可用的分析体验。若直接照搬重型主题模型全家桶，会拖入数 GB 的 PyTorch 与在 Python 3.14 易编译失败的 Numba；若不升级为真语义向量架构，动态分类将停留在表层关键词过滤。

## Requirements

**User stories**:
- 作为计算社会科学研究者，我希望系统能用成熟的开源语义向量与矩阵分解自动从陌生视频弹幕中提炼零丢弃率的候选分类与代表原句，以便跨垂类发现真实受众讨论维度。
- 作为零代码网页用户，我希望在浏览器里微调候选分类名称、说明与示例词后，无需连接远程服务器也能按语义相似度重算整条情绪曲线与校准软概率。
- 作为开源工具维护者，我希望新增语义模型依赖做到零 PyTorch 零 Numba，以可选安装组提供并在未安装或运行库缺失时平滑回退至现有规则探测，确保基础安装体积与现有 144 项离线测试不受影响。

**Acceptance criteria**:
- **AC-1**: 当安装了 `danmakucurve[discover]` 可选依赖时，`discover_taxonomy(engine="auto")` 默认使用 `fastembed` 加载白名单句向量模型（中文语料选 `BAAI/bge-small-zh-v1.5`，英文、日文假名或多语语料选 `intfloat/multilingual-e5-small`），结合 `jieba` 加多语词元切分器与 `scikit-learn` 加权语义关键词 `NMF(random_state=42)` 提取 `max_categories - 1` 个候选分类加 1 个兜底类，零噪点丢弃率且输出经 `yaml.safe_dump` 转义的合法 YAML。
- **AC-2**: 当运行环境未安装 `fastembed` 或 `scikit-learn`，或首次初始化底层 ONNX 运行库抛出 `ImportError`、`OSError`、`RuntimeError` 时，`engine="auto"` 不崩溃，自动回退至现有离线词面加词性名词聚类引擎并在返回字典 `engine` 字段如实标记 `"rule"`；当用户显式指定 `engine="semantic"` 而环境缺失依赖时，CLI 返回非零退出码、API 返回 HTTP `503` 并给出明确安装指引。
- **AC-3**: 阶段 2 新增句向量原型打分器（`backend="semantic"`），按语种模板拼接每个确认分类的 `label`、`description` 与 `examples` 生成原型向量，按模型专属标定阈值与温度计算余弦软概率，严格保证每条弹幕 `sum(probs) == 1.0` 且 `argmax(probs) == label`，导出格式与 `write_csv` 及 `calibrate.py` 完全兼容。
- **AC-4**: 本地 SQLite 缓存 `.danmakucurve_cache.sqlite` 新增 `embedding_cache` 表，对经 `NFKC` 规范化并拼接了模型专属前缀（如 E5 的 `query: ` 或 `passage: `）的字符串计算 SHA-256，按 `(model_id, text_sha256)` 缓存 `float16` 向量块（SQL 批量查询每批上限 450 条，读出后重做 L2 单位归一化）；二次重跑同一视频或微调分类重算时，弹幕向量 100% 命中缓存。
- **AC-5**: 纯静态前端 Studio 在未连接 Python 后端且用户触发语义探测或上传自有文件时，通过独立 Web Worker 按需懒加载 `@huggingface/transformers`（探测到 WebGPU 可用时优先加载 `dtype: "fp16"`，会话失败或无 WebGPU 时自动回退 WASM `dtype: "q8"`，按多文件已下载字节与总字节加权回报进度，切换模型或销毁时调用 `await pipe.dispose()`），使用浏览器原生 `Intl.Segmenter` 分词配合确定性球面 KMeans++ 与类间词频逆文档频率完成阶段 1 提词及阶段 2 原型重算。
- **AC-6**: 安全边界保持不变，模型 ID 严格限定在内置白名单，外部 OpenAI 接口经 SSRF 校验，XML 拦截 `<!DOCTYPE` 与 `<!ENTITY`，CSV 导出对以 `=`、`+`、`-`、`@` 开头的危险公式前缀做安全转义，API 密钥绝不落盘或混入响应体。

## Options considered

### Option 1: FastEmbed ONNX 句向量加自建轻量语义关键词 NMF 配合 Transformers.js 浏览器 Worker

Python 侧使用 `fastembed`（ONNX Runtime）生成句向量，搭配 `jieba` 与 `scikit-learn` 的 `CountVectorizer` 加 `NMF` 构建约 45 行加权语义关键词矩阵分解（复现 KeyNMF 核心数学逻辑，完全不引入 `turftopic` 附带的 PyTorch 与 Numba 依赖）；阶段 2 直接复用同一句向量空间做分模型标定的余弦原型软概率打分；前端静态站用 `@huggingface/transformers` Web Worker 加浏览器原生 `Intl.Segmenter` 运行同构管线（basis: `qdrant/fastembed` 轻量 CPU 推理与 installed skill `transformers-js`）。

**Pros**:
- 彻底零 PyTorch、零 Numba、零 C++ 编译链，完美兼容 Windows 与 Linux 的 Python 3.10 至 3.14 环境。
- 矩阵分解对短弹幕零丢弃，且阶段 1 缓存的句向量直接复用于阶段 2，微调分类词后毫秒级重算软概率。
- 前后端算法结构对称，浏览器端利用原生 `Intl.Segmenter` 零额外分词包体积即可支持中英日切词。

**Cons**:
- Python ONNX `fp32` 与浏览器端 `fp16`/`q8` 存在细微量化浮点差异，跨端保持流程与趋势同构而非逐位浮点完全一致。
- 首次启用语义模式需联网下载一次模型权重（Python 侧约 95MB，浏览器量化侧约 45MB 至 90MB）。

### Option 2: 直接引入 Turftopic 或 BERTopic 高层包

直接将 `turftopic` 或 `bertopic` 写入依赖，调用现成高层类完成主题建模（basis: `x-tabdeveloping/turftopic` 与 `MaartenGr/BERTopic`）。

**Pros**:
- Python 侧调用代码最少，内置现成主题对象封装。

**Cons**:
- 经独立模型交叉核查，`turftopic>=0.7` 与 `bertopic` 均在核心依赖中强制拉取 `sentence-transformers`（即完整 PyTorch）与 `umap-learn`（即 `numba` 与 `llvmlite`），不仅使安装包膨胀至数 GB，且在 Python 3.14 上极易因 `llvmlite` 缺少预编译轮子而安装失败。

### Option 3: GLiClass 多语零样本分类器配外部大模型概念归纳

阶段 1 抽样调用外部大模型归纳分类，阶段 2 用 `knowledgator/gliclass-multilang-mini` 零样本分类器打分。

**Pros**:
- 复杂反讽句式判别能力强，概念命名自然。

**Cons**:
- 阶段 1 必须配置外部 API Key 或本地大显卡，失去免费离线开箱即用能力，且同样强依赖 PyTorch。

## Decision

**Chosen option**: Option 1: FastEmbed ONNX 句向量加自建轻量语义关键词 NMF 配合 Transformers.js 浏览器 Worker

采用 `fastembed` 搭配 `scikit-learn`（`CountVectorizer` + `NMF`）与 `jieba` 实现无 PyTorch 的两阶段语义类别发现与校准余弦原型打分，并在前端通过 `@huggingface/transformers` Web Worker 加 `Intl.Segmenter` 提供免后端浏览器语义引擎，新增 Python 依赖置于 `danmakucurve[discover]`。

**Implementation skills**: `transformers-js` (`huggingface/skills`, `.agents/skills/transformers-js/`) · `hf-cli` (`huggingface/skills`, `.agents/skills/hf-cli/`) · `vitest` (`local`, `.gemini/config/skills/vitest/`)

## Rationale

独立交叉审计揭示了一个关键工程事实：主流高层主题模型库（包括 `bertopic` 与 `turftopic`）均硬编码依赖 `sentence-transformers` 和 `umap-learn`，一旦引入就会把数 GB 的 PyTorch 和阻塞 Python 3.14 安装的 Numba 带进仓库，直接违背 `AGENTS.md` 本地优先与跨平台稳健运行约束。而 KeyNMF 的核心数学本质仅是文档句向量与候选词句向量的非负余弦权重矩阵做标准 `scikit-learn` NMF 分解，用 45 行确定性代码即可干净实现。

在阶段 2 打分与前端设计上，针对多语 E5 句向量空间的各向异性基线偏高问题，本方案放弃跨模型一刀切阈值，改为按白名单模型分别标定 `(theta, tau)` 参数并严格遵循 E5 的 `query: ` / `passage: ` 非对称前缀规范，配合上限受控的逻辑斯谛残差门控，从数学上消除「硬分类命中有效类但软概率最高值却落在兜底类」的倒挂缺陷。

## Feature design

**Data model sketch**:
1. 白名单模型配置常量表 `SEMANTIC_MODEL_SPECS`（前后端共用语义参数，禁止外部传入非白名单模型路径）：
   - `zh`: Python `model_id = "BAAI/bge-small-zh-v1.5"`, Browser `onnx_id = "Xenova/bge-small-zh-v1.5"`, `dim = 512`, `pooling = "cls"`, `query_prefix = ""`, `passage_prefix = ""`, `theta = 0.38`, `tau = 0.06`。
   - `multilingual`: Python `model_id = "intfloat/multilingual-e5-small"`, Browser `onnx_id = "Xenova/multilingual-e5-small"`, `dim = 384`, `pooling = "mean"`, `query_prefix = "query: "`, `passage_prefix = "passage: "`, `theta = 0.79`, `tau = 0.03`。
2. SQLite 持久化表 `embedding_cache`（位于 `.danmakucurve_cache.sqlite`，WAL 模式）：
   - `model_id` (`TEXT NOT NULL`): 白名单模型标识
   - `text_sha256` (`TEXT NOT NULL`): 对 `f"{role_prefix}{unicodedata.normalize('NFKC', text).strip()}"` 计算的 SHA-256 摘要（确保 `query: ` 与 `passage: ` 永不碰撞）
   - `dim` (`INTEGER NOT NULL`): 向量维度（`512` 或 `384`）
   - `vec_f16` (`BLOB NOT NULL`): L2 单位归一化后的 `float16` 字节块；读出还原为 `float32` 后执行一次 `v / max(np.linalg.norm(v), 1e-12)` 消除半精度舍入漂移
   - `created_at` (`TEXT NOT NULL`): UTC ISO8601 时间戳
   - 主键：`PRIMARY KEY (model_id, text_sha256)`；单次 SQL `IN` 批量查询分块上限为 `450` 条；默认最多保留 `200,000` 行，超出时按 `created_at` 淘汰最旧 10% 记录防无限膨胀；`--no-cache` 仅本轮跳过读写缓存，不清空既有库表。
3. 共享刷屏与停用词单一事实来源：
   - Python 定义在 `discover.py` 导出常量 `SHARED_SPAM_REGEX` 与 `ZH_STOPWORDS` / `EN_STOPWORDS`，并通过离线测试断言与 `web/src/utils/danmakuLexicon.ts` 中的词表及正则保持同步。
4. 候选分类返回结构 `DiscoveredCategory`：
   - `label` (`str`), `description` (`str`), `examples` (`list[str]`), `prototype_text` (`str`), `color` (`str`), `is_default` (`bool`), `estimated_hits` (`int`), `estimated_ratio` (`float`), `sample_quotes` (`list[str]`, 去重且不含刷屏的最多 3 条真实原句)。

**State transitions**:
前端两阶段状态机：`preset_default` -> `discovering`（展示模型加载字节进度或后端探测进度） -> `review_pending`（展示候选分类卡片，可改名、改说明、改关键词、增删行、导出 YAML） -> `confirmed_scoring`（按确认后的分类计算余弦原型软概率并刷新曲线） -> 可随时点微调重回 `review_pending` 或点重置回 `preset_default`。

**API surface**:
| Endpoint / CLI | Method | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| `/api/discover` | POST | `source_type` (`sample`/`bilibili`/`upload`), `sample_id`/`url`/`file`, `max_categories` (2..10, 默认 5), `engine` (`auto`/`semantic`/`rule`/`openai`, 默认 `auto`), `lang` (`auto`/`zh`/`en`, 默认 `auto`), `api_base_url`/`api_key`/`model_name`（仅 `openai` 使用）, `title` | `engine`（实际执行引擎）, `embedding_model`（`semantic` 时返回白名单 ID，否则 `null`）, `lang`, `categories[]`, `yaml`, `elapsed_sec` | 无（`api_key` 仅内存使用） | `400` 参数非法或空语料, `413` 超 20MB, `502` 外部 API 错误, `503` 显式请求 `semantic` 但未装依赖 |
| `/api/analyze` | POST | 既有入参 + `backend` 支持 `rule`/`semantic`/`openai`/`hf`/`vllm`, `lang` (`auto`/`zh`/`en`) | 既有 `AnalyzeResponse`（`backend="semantic"` 时 `comments[].probs` 含校准软概率，`manifest` 记录 `embedding_model`） | 同上 | `400`, `413`, `502`, `503` |
| `run.py` CLI | CLI | `--discover-taxonomy`（布尔开关）, `--discover-engine auto\|semantic\|rule`, `--discover-max-categories` (2..10), `--discover-only`（布尔开关）, `--discover-out <path>`, `--backend rule\|semantic\|hf\|vllm\|student`, `--lang auto\|zh\|en` | 阶段 1 摘要、可选 YAML、曲线 PNG、带 `概率_<label>` 的安全转义 CSV 与 `run_manifest.json` | 本地进程 | 非零退出码 |

**Value sourcing**:
| Action | Value produced / displayed | Source |
|---|---|---|
| 语种探测与白名单模型路由 | `resolved_lang`, `spec` | 取前 300 条非刷屏弹幕经 `NFKC` 归一后统计：若日文平片假名 `[\u3040-\u30ff]` 占非空白字符比例 `>= 0.05` 或汉字 `[\u4e00-\u9fff]` 占字母数字汉字总和 `< 0.15`，则路由至 `multilingual`（E5），否则路由至 `zh`（BGE）；阶段 2 若收到同轮传入的 `lang` 则直接沿用，否则对当前语料执行同一确定性函数 |
| 阶段 1 语义关键词 NMF 提词与小样本降级 | `examples`, `label`, `description` | 先剔除命中 `SHARED_SPAM_REGEX`、纯数字与纯标点弹幕；用 `CountVectorizer(min_df=2 if N>=10 else 1, max_df=0.85, token_pattern=None, tokenizer=...)` 提取候选词，计算文档句向量与词句向量的非负余弦相关性矩阵并执行 `NMF(n_components=k, init="nndsvd", random_state=42)`，其中 `k = min(max_categories - 1, len(vocab) // 2)`（若非刷屏唯一弹幕 `< 6` 或 `k < 1` 则自动回退 `rule`）；每簇取权重最高前 6 词为 `examples`，前 2 个不重叠核心词拼成 `label`（跨簇重名或首字冲突时追加序号或前缀去重），`description` 按语种模板填充（中文：`围绕「{top3}」聚合的受众语义讨论`，英文：`Viewer comments centered on {top3}`） |
| 原型文本构造与兜底分类定义 | `prototype_text`, `default_label` | 中文兜底类固定为 `其他`（说明：`日常打卡、中性陈述或未归入以上维度的弹幕`），非中文固定为 `Other`（说明：`Neutral remarks or comments outside active categories`），配色 `#94a3b8`；非兜底类中文模板为 `f"{label}：{description}。代表表达：{', '.join(examples)}"`，非中文模板为 `f"{label}: {description}. Examples: {', '.join(examples)}"` |
| 阶段 2 保序余弦软概率公式 | `label`, `probs` | 1) 命中刷屏正则时 `label = default_label` 且 `probs` 为兜底类 `1.0` 的独热字典；2) 非刷屏弹幕计算与各非兜底原型的余弦值 `sims`，记最大值为 `m`、基础分布 `p_act = softmax(sims / tau)`：若 `m < theta`，判 `label = default_label`，令 `p_def = max(0.60, 1 / (1 + exp((m - theta) / tau)))`，各有效类分得 `(1 - p_def) * p_act`；若 `m >= theta`，判 `label = argmax(sims)`，令 `raw_def = 1 / (1 + exp((m - theta) / tau))`，截断 `p_def = min(raw_def, 0.40 * max(p_act))`，各有效类取 `(1 - p_def)` 乘以 `p_act` 后整体归一化至总和 `1.0`，严格确保 `argmax(probs) == label` |
| 浏览器 Worker 聚类与下载进度 | `categories`, `workerProgress` | Worker 内用 `Intl.Segmenter` 切词，对 L2 归一化弹幕向量运行固定种子（`seed=42`）球面 KMeans++ 聚类，再用类间 c-TF-IDF 取每簇前 6 词生成与后端同结构的候选表；模型下载监听多文件 `loaded` 与 `total` 字节映射表，计算 `sum(loaded) / max(sum(total), 1)` 百分比传回主线程 |

**Key invariants**:
- 三处版本号（`pyproject.toml`、`CITATION.cff`、`manifest.py`）与 `DanmakuCurve.ipynb` 打包列表严格同步，打包模块内禁止出现三单引号。
- 进程内 FastEmbed 模型实例通过全局 `threading.Lock` 单例字典缓存，FastAPI 语义接口使用同步路由函数（由 Starlette 线程池执行）避免阻塞异步事件循环；透传 `os.environ.get("FASTEMBED_CACHE_PATH") or os.environ.get("HF_HOME")` 作为 `cache_dir`。
- 确定性边界声明：在相同操作系统、相同 Python 与依赖版本及固定随机种子下结果严格可复现；浏览器量化推理与 Python ONNX 之间保持算法流程与宏观分布同构，不承诺跨运行时逐位浮点等价。
- 浏览器 Worker 在切换语种模型或销毁时必须调用 `await pipe.dispose()` 释放显存与 WASM 内存。

**Security model**:
XML 输入拦截 `<!DOCTYPE` 与 `<!ENTITY`；上传文件限制 20MB；外部 API Base URL 强制 HTTPS（`localhost` 除外）并拦截私有与链路本地地址；语义模型仅从 `SEMANTIC_MODEL_SPECS` 常量字典按键选取，绝不接受客户端传入任意 Hugging Face 仓库字符串；CSV 导出（含 Python `write_csv` 与前端 `downloadCsv`）对以 `=`、`+`、`-`、`@` 开头的文本或标签前置单引号防护电子表格公式注入；YAML 导出统一经安全序列化。

**Configuration required**:
- `FASTEMBED_CACHE_PATH` 或 `HF_HOME`（可选环境变量）：指定本地 FastEmbed 模型权重下载缓存目录。

**Critical test scenarios**:
- Happy path & probability invariant: 使用确定性模拟嵌入器测试 `discover_taxonomy(engine="semantic")` 与 `score_with_prototypes`，断言零样本丢失、各语种 `prototype_text` 模板正确、且对高相似、低相似及刷屏三类弹幕均满足 `math.isclose(sum(probs.values()), 1.0)` 与 `max(probs, key=probs.get) == label`，验证 **AC-1** 与 **AC-3**。
- Graceful fallback vs explicit error: 模拟 `fastembed` 抛出 `ImportError` 与 `OSError`，验证 `engine="auto"` 平滑回退 `rule`，而显式 `engine="semantic"` 在 API 返回 `503`、在 CLI 明确报错退出，验证 **AC-2**。
- Prefix-isolated SQLite cache & chunking: 验证 E5 `query: ` 与 `passage: ` 相同正文生成不同 `text_sha256`、超过 500 条唯一弹幕分块读写不触发 SQLite 变量上限、二次运行零次调用底层嵌入器，验证 **AC-4**。
- Security & sanitization: 验证日文假名语料路由至多语模型、CSV 导出转义 `=CMD()` 危险前缀、SSRF 与 XXE 拦截生效、前端构建将 Worker 独立分块，验证 **AC-5** 与 **AC-6**。

## Build plan

采用端到端追踪弹（Tracer Bullet）切片策略，分 5 步推进：

1. 更新 `pyproject.toml` 新增 `discover = ["fastembed>=0.3", "scikit-learn>=1.3", "jieba"]` 可选依赖组，在 `cache.py` 中实现带 `NFKC` 前缀哈希、450 条分块读写、L2 重归一化与容量上限淘汰的 `embedding_cache` 表及单元测试，satisfies **AC-4**。
2. 升级 `discover.py` 与 `label.py`，实现 `SEMANTIC_MODEL_SPECS` 白名单路由、线程安全 `FastEmbed` 单例加载、加权语义关键词 `NMF` 阶段 1 提炼、异常降级分支、阶段 2 保序逻辑斯谛门控余弦软概率打分器以及 CSV 公式防注入转义，satisfies **AC-1**, **AC-2**, **AC-3**, **AC-6**。
3. 在 `run.py` 与 `api.py` 中接入 `--discover-engine`、`--backend semantic`、`--lang` 及 `/api/discover`、`/api/analyze` 的线程池语义执行、`503` 缺失依赖响应与 `run_manifest.json` 的 `embedding_model` 记录，补齐 API 测试，satisfies **AC-1**, **AC-2**, **AC-3**, **AC-6**。
4. 在 `web/` 安装 `@huggingface/transformers`，创建同步停用词模块 `danmakuLexicon.ts` 与独立语义 Web Worker（`WebGPU fp16` / `WASM q8` 自适应、`Intl.Segmenter`、球面 KMeans++ + c-TF-IDF、字节加权进度回调与 `pipe.dispose()`），接入 `App.tsx` 与 `DiscoveryReviewCard.tsx` 并加固前端 CSV 导出防注入，satisfies **AC-5**, **AC-6**。
5. 运行 `make_notebook.py` 重建 `DanmakuCurve.ipynb`，运行全量 `pytest`、`openspec validate --all --strict` 与前端 `tsc -b && vite build` 完整通过，satisfies **AC-1**, **AC-2**, **AC-5**。

## Consequences

**Positive**:
- 彻底砍掉 `turftopic` 附带的 PyTorch 与 Numba 包袱，Python 3.10 至 3.14 纯 CPU 环境均可轻量安装并跑通真语义矩阵分解与原型软概率。
- 修复了软概率残差倒挂与 E5 各向异性阈值失灵两大数学隐患，下游 `calibrate.py` 与峰值统计直接获得自洽概率分布。
- 纯静态 Cloudflare Pages 站点借由原生 `Intl.Segmenter` 与 `Transformers.js` Worker 实现零后端本地文件真语义探测。

**Negative / tradeoffs**:
- 首次开启语义模式需等待一次模型权重下载（约 45MB 至 95MB），弱网环境下需依赖进度条反馈或手动切回离线规则模式。
- 球面 KMeans++（浏览器端）与加权关键词 NMF（Python 端）虽同属句向量主题提取，但在极端边缘弹幕上提取的次要关键词顺序可能略有差异。

**Neutral**:
- `embedding_cache` 设 20 万条自动淘汰上限后，本地缓存库最大增量稳定控制在约 200MB 以内。

## Migration plan

**Strategy**: strangler
**Phases**:
1. 保留现有 `rule` 引擎代码原封不动作为内置兜底，将默认探测策略设为 `engine="auto"`（有 `fastembed` + `scikit-learn` 时走 `semantic`，无依赖或运行库异常时自动走 `rule`）。
2. 前端内置样例默认秒开静态快照，当用户点击浏览器端语义深度探测或无后端上传自有文件时按需启动 Web Worker。
**Rollback**: 命令行指定 `--discover-engine rule` 或前端切换回离线规则引擎即可零成本旁路新增语义模块；数据库 `embedding_cache` 为独立表，回滚代码无需迁移旧表。
**Risks**: 未配置跨源隔离响应头时，部分浏览器 WASM 仅以单线程运行，上千条弹幕编码约需 3 至 8 秒，必须放在 Web Worker 内并实时推送进度条防止界面假死。

## Follow-up

- [ ] `transformers-js` 与 `hf-cli` 技能约定尚未写入仓库上下文文档；后续可在 `web/AGENTS.md` 补充 Worker 生命周期与 `pipe.dispose()` 规范。
- [ ] 后续版本可在研究者模式评估接入 Jev 决策模型（`Choice` 与 `Noul` 原语）作为可选付费云端高精度判别后端。
- [ ] 将首屏 ECharts 图表库与新增语义 Worker 一并做异步分块拆包，进一步压缩冷启动体积。

## References

**Project sources**:
- `AGENTS.md`：仓库分层地图、三处版本同步、Notebook LF 确定性打包与 XML/SSRF 安全红线。
- `cache.py`：SQLite WAL 并发锁与批量分块查询模式。
- `.agents/skills/transformers-js/SKILL.md`：浏览器端 `pipeline` 量化加载与 `pipe.dispose()` 内存释放规范。

**Practices & standards**:
- Strangler Fig Pattern（绞杀者迁移模式）：新语义引擎与旧规则引擎并存，按环境能力自动切换并支持零成本回退。
- Contextual Keyword NMF（上下文关键词非负矩阵分解）：利用文档与词表句向量余弦矩阵做非负分解，实现短文本零丢数主题提炼。

**Links**:
- FastEmbed GitHub 仓库: https://github.com/qdrant/fastembed
- BERTopic GitHub 仓库: https://github.com/MaartenGr/BERTopic
- Turftopic GitHub 仓库: https://github.com/x-tabdeveloping/turftopic
- Hugging Face Agent Skills 官方仓库: https://github.com/huggingface/skills
- Transformers.js GitHub 仓库: https://github.com/huggingface/transformers.js
