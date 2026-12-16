# 0002. YouTube 非弹幕多维文本对齐、抓取约束与 v2.0 架构演进 RFC

**Date**: 2026-12-13 (Updated: 2026-12-16)
**Status**: Implemented (v2.0 Architecture)

## Summary

本 RFC 系统梳理 DanmakuCurve 从“弹幕 / 直播聊天”拓展到 **普通 YouTube 点播视频文本（字幕转录、时间戳评论、普通评论与重播热力图）** 的研究方法论、2025 至 2026 年网络抓取工程约束、Python `v2.0` 模块重组蓝图，以及“留在当前仓库演进 `v2.0` vs 另起独立仓库”的决策矩阵。本文档仅做设计与架构决策沉淀，暂不修改既有运行代码与包版本（`v1.4.3`）。

---

## 1. 上下文与现有仓库脉络

回溯仓库既有文档与实现，当前架构已经为“非弹幕视频文本对齐时间轴”留出三处关键接口与方法论延续：

1. **现有 YouTube 能力边界（仅限直播回放）**：[adapters.py](../../adapters.py) 与 [cross-platform-adapters/spec.md](../../openspec/specs/cross-platform-adapters/spec.md) 当前仅实现 `parse_youtube_chat`，处理 `yt-dlp` 导出的 YouTube Live Chat JSONL（读取 `videoOffsetTimeMsec` 与 `liveChatTextMessageRenderer`）。这类输入本质仍属于与 B 站相同的同步弹幕流，尚不支持普通 YouTube 点播视频的字幕与评论区文本。
2. **既有研究设计早已指向字幕与叙事对齐**：[docs/css-implications.md](../css-implications.md) 明确提出将情绪曲线与视频字幕、音轨或镜头切换对齐，以观测不同叙事结构触发的群体情感转折；[docs/scaling-roadmap.md](../scaling-roadmap.md) 将底层输入契约标准化为 `(video_sec, text, optional send_time_bucket, optional sender_anon)`，并列出 **RQ7（跨平台集体情绪表达对比）** 与课堂转录等非弹幕场景。
3. **可复用的现成语义底座（v1.4.x 已交付）**：[0001-dynamic-category-discovery.md](./0001-dynamic-category-discovery.md) 已落地多语种 ONNX 句向量模型 `sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2`（`fastembed` 无 PyTorch 运行）、SQLite 向量缓存表 `embedding_cache`（`float16` 存储 + SHA-256 前缀键）、动态类别自动发现与保序余弦原型软概率打分，可直接服务于英日多语字幕与评论跨轨对齐。

---

## 2. YouTube 统一多轨文本模型（自动探测：直播回放 + 点播）

普通 YouTube 点播视频与**直播回放（Archived Livestream）/ 首映视频（Premiere）**并不需要割裂成两套工具。系统可统一采用 **「有啥用啥、按轨自动探测（Auto-Detect Multi-Track）」** 模型，将同步弹幕流、口播字幕与事后评论组织在同一坐标体系内：

| 轨道 / 信号层 | 数据形态与时间锚点 | 典型覆盖与粒度 | 在 DanmakuCurve 中的角色 |
|---|---|---|---|
| **Track 0: 直播回放 / 首映实时聊天（Live Chat Replay）** | `yt-dlp --write-subs --sub-langs live_chat --skip-download` 导出的 `.live_chat.json`（含 `videoOffsetTimeMsec` 与 `liveChatTextMessageRenderer`），已由 [adapters.py](../../adapters.py) 中 `parse_youtube_chat` 原生支持 | 直播与首映专属，通常高密度实时滚动 | **同步群体即时情绪轨**，与 B 站弹幕同构；注：正在进行中的直播须待下播归档后 `yt-dlp` 才可导出回放（实时流需外部 `chat-downloader` 持续监听），`v2.0` 优先覆盖已归档直播回放与首映 |
| **Layer 1: 视频字幕 / 口播转录（Transcript / Captions）** | 官方字幕或 ASR 生成，每段自带 `start`、`duration` 与 `text` | 100% 覆盖全片（通常每 2 至 6 秒一条） | **创作者刺激源轨（Stimulus Track）**，天然满足 `(video_sec, text)` 契约，可直接画出口播/叙事情绪曲线 |
| **Layer 2: 带时间戳评论（Timestamped Comments）** | 正文包含 `MM:SS`、`HH:MM:SS` 等时间锚点的评论，正则提取首个或全部时间戳换算为 `video_sec` | 通常占点播或回放后评论区的 5% 至 15% | **高精度异步时刻反应轨**，噪声远低于全量评论区，可结合点赞数 `likeCount` 做共鸣权重参考 |
| **Layer 3a: 无时间戳评论，按真实发布时间聚合（Wall-clock Timeline）** | 取评论发布时间 `publishedAt`，映射为“视频发布或直播结束后经过的小时 / 天数” | 占点播或回放后评论区的 85% 至 95% | **舆论生命周期与争议发酵曲线**，回答发布或下播后数天内受众评价如何转向（不再锚定视频播放秒数） |
| **Layer 3b: 无时间戳评论，语义锚定回视频时间轴（Semantic Alignment）** | 复用多语句向量对比编码器，将评论与 30 至 60 秒字幕切片计算余弦相似度 | 占点播或回放后评论区的 85% 至 95% | **潜在时间轴重映射**，结合拒绝阈值 `theta` 筛除全片泛评（例如 `"Great video!"`），把针对具体桥段的讨论自动钉回视频秒数 |
| **Layer 4: 章节与最常重播热力图（Chapters + Most Replayed Heatmap）** | `yt-dlp --write-info-json` 输出中的 `chapters` 与 `heatmap` 数组（含 `start_time`、`end_time`、`value`） | 约 100 个归一化热点区间（`0.0` 至 `1.0`） | **注意力密度底柱替代层**，在纯点播视频上替代 B 站总弹幕柱状图，或在直播回放中对照直播爆发点与回放重播峰值的重合度 |

### 同步直播即时情绪 vs 异步回放复盘对照（CSS 研究新切面）

在直播回放与首映视频上，把 **Track 0（同步实时聊天）** 与 **Layer 2 / Layer 3b（事后评论区）**、**Layer 4（`heatmap` 重播热力图）** 叠加到同一视频时间轴，可支持一组此前纯弹幕或纯评论各自无法回答的方法学比较：

1. **情绪即时爆发 vs 事后态度反转**：同一时间段（例如主播突发观点或争议瞬间），直播实时聊天呈现的即时兴奋或震惊，在回放后的时间戳评论与点赞高赞评论中是被进一步放大，还是出现了冷静批判与认知重估？
2. **注意力和谐与偏移验证**：对照 Track 0 的聊天刷屏峰、Layer 2 的时间戳打卡峰与 Layer 4 的 `heatmap` 重播峰值，可检验“直播时最多人刷屏的时刻”是否等于“回放观众反复拉条重看的时刻”。
3. **一条命令拉齐多轨本地数据包**：`yt-dlp` 把直播聊天视为一种字幕流，研究者在本地仅需单次命令即可零配额拉齐全部静态文本与热力资产：

```bash
yt-dlp --write-subs --write-auto-sub --sub-langs "live_chat,en.*,zh.*" --write-comments --write-info-json --skip-download --sleep-requests 1.0 "https://www.youtube.com/watch?v=VIDEO_ID"
```

### 语义对齐（Layer 3b）方法学要点

学术界处理无时间戳评论回挂（Social Media to Transcript Alignment）的核心难点有三项：

1. **文体与词汇鸿沟（Lexical Mismatch）**：评论多为情绪化短评或省略主语的感叹（如 `"Lol that part at the end was brutal"`），极少重复口播原词，因此词面匹配失效，必须依赖密集语义向量（当前仓库的 `paraphrase-multilingual-MiniLM-L12-v2` 可零额外依赖直接复用）或可选重排器。
2. **全片泛评拒识（Global-vs-Local Rejection）**：评论区大量赞美或打卡指向整部视频而非某一秒。算法上须设置相似度阈值 `theta` 与次高分间隔（margin）门控，低于阈值的评论归入“全片总评”桶，避免强行误配污染时间曲线。
3. **线程上下文展开（Thread Flattening）**：子回复常依赖母评论语义（如 `"Agreed!"`）。语义对齐前应拼接母评论摘要或仅对齐顶层评论，并在测试中独立报告对齐召回率与置信分布。

---

## 3. 2025 至 2026 年 YouTube 数据抓取工程约束与双轨策略

调研实测表明，直接从 Modal、AWS、GCP 等公有云机房 IP 调用非官方通道存在硬性封锁风险：

- **机房 IP 强风控**：`youtube-transcript-api`（底层走 Innertube）与无代理 `yt-dlp` 在云端节点高频请求时，极易触发 `HTTP 429`、`IpBlocked`、`RequestBlocked` 或 `"Sign in to confirm you're not a bot"` 校验墙。
- **官方 API 配额与能力边界**：YouTube Data API v3 免费额度为每日 **10,000 配额单位**：
  - `commentThreads.list` 每次请求仅消耗 **1 单位**（最多返回 100 条顶层评论），对研究级评论抓取极度划算且**不受机房 IP 封锁**；
  - 但官方 API **不提供**“最常重播热力图（`heatmap`）”，且 `captions.download` 单次消耗 **200 单位**并强制视频所有者 OAuth 权限，无法直接下载任意公开视频字幕。

### 推荐双轨接入方案

1. **云端安全轨（Cloud-Safe Track，适配 Studio / Modal）**：
   - 在 `BackendModal` 增设可选 **YouTube Data API v3 Key**（支持用户自带免费 Key，仅内存透传不落盘），安全抓取全量或千条级评论区（自动解析时间戳评论 `Layer 2` 与发布时间流 `Layer 3a`）。
   - 若部署需要服务端无浏览器直拉字幕，须避免高频并发，或由客户端本地辅助提取后上传至后端打分。
2. **本地零配额与文件导入轨（Local / File Import Track，适配 CLI / 本机后端 / Studio 上传）**：
   - 本机（住宅 IP）运行 `danmakucurve` 或用户自行执行 `yt-dlp --write-subs --write-auto-sub --sub-langs "live_chat,en.*,zh.*" --write-comments --write-info-json --skip-download --sleep-requests 1.0`（可选 `--cookies-from-browser`）即可零 API 配额同时拿齐 **直播回放聊天 + 字幕 + 评论 + 热力图**（正在直播的实时流如需即时采集，可由外部 `chat-downloader` 导出后再导入）。
   - 拓展 `importers.py` 与 Studio 拖放框，原生支持直接拖入 `.srt` / `.vtt` 字幕文件、`.live_chat.json` 与 `yt-dlp` 导出的 `.info.json`（含 `comments`、`heatmap` 与 `chapters`），让云端静态版在完全不触发外网风控的前提下跑通全流程。

---

## 4. Python `v2.0` 与前端代码组织重构蓝图

### 4.1 为什么 `v1.4.x` 保留根目录平铺 `.py` 文件

当前 [tests/test_packaging.py](../../tests/test_packaging.py) 强制断言 `pyproject.toml` 中的 `tool.setuptools.py-modules`（20 个模块名）必须在仓库根目录以 `<name>.py` 存在，且 [make_notebook.py](../../make_notebook.py) 通过平铺 `MODULES` 列表将其 base64 编码打入 `DanmakuCurve.ipynb`。因此 `v1.4.x` 补丁期应保持根目录模块名稳定，确保 PyPI 入口、Colab 笔记本与 154 项测试零破坏。

### 4.2 `v2.0` 目标模块分层（`src/danmakucurve/`）

待启动 `v2.0` 主版本迭代时，推荐将根目录 20 个 `.py` 文件收敛为标准 `src` 布局，并视需要保留薄重导出层：

| 子包 | 收纳的现有模块 | v2.0 新增职责 |
|---|---|---|
| `sources/` | `danmaku.py`, `importers.py`, `adapters.py` | 新增 `youtube_api.py`、`subtitles.py`（`.srt`/`.vtt`）、`heatmap.py`（`yt-dlp .info.json`） |
| `nlp/` | `taxonomy.py`, `discover.py`, `label.py`, `llm_label.py`, `vllm_label.py`, `distill.py` | 复用 `discover.py` 句向量实现 `transcript_align.py`（评论回挂字幕时间轴与拒识阈值） |
| `analytics/` | `curve.py`, `calibrate.py`, `validate.py` | 支持多轨对比（刺激源字幕轨 vs 受众评论轨 vs 重播热力底柱）与发布时间轴模式 |
| `runtime/` | `cache.py`, `manifest.py`, `batch.py`, `run.py` | `manifest.py` 记录对齐模式与信号覆盖率；扩展多模态输入表结构 |
| `interfaces/` | `api.py`, `app.py`, `modal_app.py` | 按 `/health`、`/discover`、`/analyze`、`/youtube` 拆分路由；精简独立脚本打包 |

同时建议在前端 `web/src/` 完成本轮 `App.tsx` 布局拆解后，下一阶段继续拆解 `web/src/components/BackendModal.tsx`（当前 1,232 行），把“YouTube API Key / 抓取设置”作为独立面板接入。

---

## 5. 架构决策矩阵：留在当前仓库 vs 另起新仓

| 评估维度 | 方案 A：留在当前仓库升级为 `DanmakuCurve v2.0` | 方案 B：另开独立仓库（如 `TextCurve` / `TubePulse`） |
|---|---|---|
| **研发速度与复用度** | **高**：直接复用 154 项测试、FastEmbed 向量缓存、ECharts 工作台、PyPI OIDC 与 Modal 部署流水线 | **中低**：需复制前端组件、API 与 CI 链路，或先把 `danmakucurve` 抽成上游库 |
| **品牌与用户心智** | 产品名含 `"Danmaku"`，需在副标题/文档中明确拓宽为“视频时间轴文本曲线（弹幕 / 字幕 / 评论）” | 名字完全脱离弹幕字面限制，适合向纯社媒评论/播客/论坛等非时间轴产品扩展 |
| **学术与社区延续** | 直接延续现有 PyPI 下载量、GitHub Star 与 `CITATION.cff` 版本引用谱系 | 需从零积累 Star 与新包引用，但在跨学科泛化叙事上边界更干净 |
| **适用核心场景** | 核心研究单位仍然是 **“一条视频的时间轴”**（字幕 + 时间戳/语义对齐评论 + 热力图与 B 站同台比较） | 核心研究单位转为 **“评论区舆论生态 / 回复树辩论 / 发布日历舆情”**，脱离播放进度条 |

### 决策结论与准入条件

- **若优先落地“视频时间轴多轨对比（直播聊天回放 + 字幕刺激源 + 事后评论 + 热力图）”**：推荐 **留在当前仓库以 `v2.0` 推进**。由于 YouTube 直播回放与首映同时具备同步弹幕流（Track 0）和异步评论区（Layers 2–3b），把两类轨道放在同一时间轴做叠图对照，既保全了 B 站/YouTube Live Chat/Twitch/Niconico 弹幕研究老本行，又自然生长出点播与直播双轨研究能力，且可 100% 复用现有曲线分箱、语义对齐原型与 Studio 工作台。
- **若明确转向“脱离视频进度条的纯社媒评论 / 舆论生态分析”**：推荐 **另起新仓库**，通过 `pip install danmakucurve` 复用底层语义发现、校准软概率与双盐脱敏模块。

---

## 6. 拍板前需确认的 3 个开放问题

1. **产品边界优先项**：下一个主要版本优先支持 **「双轨对齐视频播放时间轴（字幕 + 时间戳/语义对齐评论 + 热力图）」**，还是转向 **「评论区舆论发布时间轴（按 `publishedAt` 与点赞加权）」**？
2. **YouTube 数据抓取默认入口**：在线版 Studio 默认只接受 **本地导出的 `.srt` / `.vtt` / `.info.json` 上传 + 用户自带 YouTube Data API Key**，还是需要配套独立住宅代理服务？
3. **版本策略**：重构 `src/danmakucurve/` 目录时，是否保留根目录薄兼容垫片（维持 `from danmaku import ...`）并同步更新 `make_notebook.py` 与 `tests/test_packaging.py`？

---

## 7. 实施决议与落地状态（2026-12-16）

上述三项开放问题已全部拍板并完成代码落地：

1. **视频时间轴多轨 + 壁钟兜底全覆盖**：已在 [youtube_tracks.py](../../src/danmakucurve/sources/youtube_tracks.py) 与 [api.py](../../src/danmakucurve/interfaces/api.py) 同时实现 Track 0（`.live_chat.json`）、Layer 1（字幕）、Layer 2（时间戳评论）、Layer 3a（`publishedAt` 壁钟时间轴 0%–100% 兜底）、Layer 3b（语义对齐）与 Layer 4（`heatmap` 与 `chapters` 叠加）。
2. **双轨抓取入口**：默认免 Key 抓取（`yt-dlp` + `youtube-transcript-api`）+ 本地 `.srt` / `.vtt` / `.info.json` / `.live_chat.json` 上传 + 可选内存透传或服务端托管 YouTube Data API v3 Key。
3. **`src/danmakucurve/` 模块重构与零破坏兼容**：全部 19 个核心模块已迁入 `src/danmakucurve/{sources,nlp,analytics,runtime,interfaces}/`，统一由 [\_paths.py](../../src/danmakucurve/_paths.py) 解析包内资产目录；根目录保留薄模块别名垫片（`sys.modules[__name__] = _impl`），并同步更新 `pyproject.toml`、`make_notebook.py`、`DanmakuCurve.ipynb`、`Dockerfile`、`modal_app.py` 与 `tests/test_packaging.py`。
