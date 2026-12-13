# youtube-multitrack-overlay Specification

## Purpose

为 YouTube 直播回放、首映与普通点播视频提供多轨文本自动探测、评论与字幕语义对齐、重播热力图与章节叠加以及同步与异步受众曲线对比能力，并在 2025 至 2026 年机房 IP 风控边界下保持离线文件导入与云端自带 Key 的双轨可用性。

## Requirements

### Requirement: 自动探测 YouTube 多轨数据包组合
系统 SHALL 支持将单个或同场视频的多个本地文件（例如 `.live_chat.json`、`.srt` / `.vtt` 字幕与 `.info.json`）自动装配为统一的多轨结构，分别标记同步直播聊天轨（`live_chat`）、口播字幕轨（`transcript`）、时间戳评论轨（`timestamped_comments`）、无时间戳评论（`untimestamped_comments`）、重播热力图（`heatmap`）与章节（`chapters`）；既有单文件单轨分析路径（B 站 XML、CSV、JSONL、单一 `.live_chat.json`）MUST 保持 100% 向后兼容。

#### Scenario: 同场直播回放多文件自动装配
- **WHEN** 用户同时提供一场已归档 YouTube 直播或首映的 `.live_chat.json`、`.vtt` 字幕与 `.info.json`
- **THEN** 系统自动识别各轨道角色，保留主轨用于情绪曲线标注，同时保留可用对比轨与热力图、章节元数据

#### Scenario: 单文件传统输入不触发多余处理
- **WHEN** 用户继续上传单份 B 站 XML 或标准 CSV 语料
- **THEN** 系统按既有单轨管线执行，输出结构与既有 `AnalyzeResponse` 完全兼容

### Requirement: 无时间戳评论向字幕时间窗口的语义对齐与泛评拒识
当同时存在口播字幕与无时间戳评论并启用语义对齐时，系统 SHALL 复用现有 ONNX 句向量基础设施与 SQLite `embedding_cache`，将字幕按固定时间窗口（默认 30 至 60 秒）聚合为片段向量，并计算每条无时间戳评论与各片段的余弦相似度；系统 MUST 同时应用最低相似度阈值 `theta` 与首二名分差间隔（margin）门控，将低于阈值的全片泛评（例如 `"Great video!"`）隔离至 `unaligned_global`，并在分析结果及 `run_manifest.json` 中如实报告对齐条数与覆盖率。

#### Scenario: 评论语义命中特定字幕片段并钉回视频秒数
- **WHEN** 一条不含显式时间戳的评论讨论了视频中仅在 `04:00` 附近字幕段落出现的特定观点，且余弦相似度及领先分差均达到阈值
- **THEN** 系统将其对齐至对应字幕时间窗口的起始或中心秒数并纳入对齐评论轨参与分箱曲线绘制

#### Scenario: 全片泛评被拒识门控拦截而不污染时间曲线
- **WHEN** 一条无时间戳评论内容为泛泛夸奖（如 `"Best channel on YouTube!"`），与所有字幕局部片段的相似度低于 `theta` 或不具备显著窗口区分度
- **THEN** 系统将其归入 `unaligned_global` 列表而非强行映射到任意播放秒数，且在清单中准确记录未对齐占比

### Requirement: 重播热力图注意力底柱与章节边界标注
当输入数据包含 YouTube `heatmap` 归一化区间（`[0.0, 1.0]`）或 `chapters` 列表时，系统 SHALL 支持在情绪曲线与 Web Studio `EmotionChart` 中将 `heatmap` 作为可选注意力密度底柱（在纯点播缺少全时段弹幕时替代或切换对比原始条数底柱），并在时间轴顶部或标记线渲染对应章节名称与边界位置（若启用 0%–100% 相对进度轴，章节与热力图坐标 MUST 同步映射）。

#### Scenario: 在时间轴叠加 Most Replayed 热力图与章节线
- **WHEN** 用户分析包含 `heatmap` 与 `chapters` 的 YouTube `.info.json` 并在界面开启热力图或章节显示
- **THEN** 图表底层柱状或背景切换展示归一化重播热度，并在每个章节起始秒数展示对应章节标记，无前端控制台报错

#### Scenario: 相对进度模式下同步映射热力图与章节坐标
- **WHEN** 用户对包含 `heatmap` 与 `chapters` 的分析结果勾选 `0%–100%` 相对进度模式
- **THEN** 章节边界与热力图区间按总时长换算为对应百分比进度位置，不错位或越界

### Requirement: 同步即时情绪与异步回放反应的同轴双轨对比
系统 SHALL 在 `/api/analyze`、CLI（`run.py`）与 Web Studio 中支持可选的次级对比轨道（例如主轨为直播实时聊天 `live_chat`，对比轨为事后时间戳/语义对齐评论 `comments`，或主轨为字幕 `transcript` 对比评论 `comments`），输出按同一分箱网格对齐的次级情绪汇总与代表句数据，并允许前端一键切换显示、隐藏或并排比较两条轨道曲线；未传入多轨参数时响应结构 MUST 完全向后兼容。

#### Scenario: 直播聊天与事后评论同轴对比渲染
- **WHEN** 用户上传同一场 YouTube 直播回放的 `.live_chat.json` 与 `.info.json` 并选择「叠加对比事后评论」
- **THEN** 后端按同一时间分箱网格同时计算主轨与对比轨的情绪序列及峰值摘要，Web Studio 可在主图上切换/叠加显示两条轨道曲线

#### Scenario: 无对比轨时向后兼容既有一切接口与 UI
- **WHEN** 请求仅含单一语料源且未传多轨参数
- **THEN** `/api/analyze` 返回既定字段，既有前端工作台、导出 CSV 与 `run_manifest.json` 均保持原有表现

### Requirement: 云端安全的 YouTube Data API v3 评论补充接入
针对无法在云端机房 IP 直接跑通 `yt-dlp` 的在线场景，系统 SHALL 支持用户主动传入自带的 `youtube_api_key` 调用官方 YouTube Data API v3 `commentThreads.list` 接口拉取公开视频评论，并严格限制目标主机为 `www.googleapis.com`（防 SSRF）、设置最大拉取条数上限防止配额耗尽、仅在单次请求内存中临时使用 Key，绝不将 `youtube_api_key` 写入本地缓存、`run_manifest.json`、CSV 或任何日志输出。

#### Scenario: 通过用户自带 YouTube API Key 安全抓取评论区
- **WHEN** 用户在后端配置弹窗填入合法 YouTube Data API v3 Key 并提交公开 YouTube 视频链接请求评论抓取
- **THEN** 后端仅向 `https://www.googleapis.com/youtube/v3/commentThreads` 发起分页请求并解析时间戳与普通评论，且响应与生成的 `run_manifest.json` 中绝不包含任何密钥原文

#### Scenario: 拒绝向非白名单主机透传 YouTube API 凭据
- **WHEN** 请求尝试覆盖或诱导后端向非 `www.googleapis.com` 地址发送带 `youtube_api_key` 的请求
- **THEN** 系统立即拒绝并返回 HTTP `400` 安全校验错误
