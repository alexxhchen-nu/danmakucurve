# cross-platform-adapters Specification

## Purpose

提供面向 YouTube Live Chat、Twitch VOD Chat 与 Niconico 评论的跨平台语料解析适配器，将其导出文件统一映射至 DanmakuCurve 的时间对齐记录与双盐脱敏元数据契约，直接支撑跨平台集体情绪比较研究（RQ7）。

## Requirements

### Requirement: YouTube Live Chat 适配器
系统 SHALL 在 `adapters.py` 中实现 `parse_youtube_chat`，解析 `yt-dlp` 导出的 YouTube Live Chat 回放 JSONL/JSON（提取 `videoOffsetTimeMsec` 转为非负秒数、拼接 `runs` 文本、提取可选 `timestampUsec` 与 `authorExternalChannelId`），按 `video_sec` 升序返回标准 `(rows, metadata)` 契约。

#### Scenario: 解析 YouTube Live Chat JSONL 回放文件
- **WHEN** 用户导入包含 `replayChatItemAction` 与 `liveChatTextMessageRenderer` 的 YouTube Live Chat JSONL 文件
- **THEN** 系统正确将毫秒偏移换算为非负 `video_sec`、拼接消息文本并按时间升序输出

### Requirement: Twitch VOD Chat 适配器
系统 SHALL 在 `adapters.py` 中实现 `parse_twitch_chat`，解析 `TwitchDownloaderCLI` 或 Twitch GQL 导出的 JSON（提取 `content_offset_seconds`、`message.body`、可选 `created_at` 与 `commenter._id`），过滤空消息并按 `video_sec` 升序返回 `(rows, metadata)`。

#### Scenario: 解析 Twitch VOD Chat JSON 文件
- **WHEN** 用户导入包含 `comments` 数组的 Twitch VOD Chat JSON 文件
- **THEN** 系统提取所有有效非空评论的秒数与正文并按 `video_sec` 升序排列

### Requirement: Niconico 评论适配器
系统 SHALL 在 `adapters.py` 中实现 `parse_niconico_chat`，支持 Niconico 传统 XML（`<chat vpos="1250" date="..." user_id="...">text</chat>`，其中 `vpos` 为 1/100 秒厘秒单位）以及新版 JSON 线程导出格式（`vposMs` / `body` / `postedAt` / `userId`），按 `video_sec` 升序返回 `(rows, metadata)`。

#### Scenario: 解析 Niconico XML 与 JSON 评论
- **WHEN** 用户分别提供 Niconico XML（含 `vpos` 属性）与 Niconico JSON（含 `vposMs` 字段）文件
- **THEN** 系统将 `vpos / 100.0` 与 `vposMs / 1000.0` 准确换算为秒数并返回一致的 `(rows, metadata)` 结构

### Requirement: 跨平台脱敏一致性与统一导入路由
所有跨平台适配器在 `include_meta=True` 时 MUST 复用 `danmaku.bucket_timestamp` 与 `danmaku.anonymize_sender` 进行时间分桶与双盐 SHA-256 脱敏，绝不将原始频道 ID、用户 ID 或精确时间戳写入输出；`importers.load_corpus`、`run.py`（新增 `--platform {auto,bilibili,youtube,twitch,niconico}`）、`batch.py` 与 `app.py` SHALL 支持显式指定或自动探测跨平台文件，且 `detect_platform_from_text` MUST 能够区分 YouTube Live Chat 回放格式（`.live_chat.json`）与 YouTube 点播信息文件（`.info.json`，识别为 `youtube_info`）。

#### Scenario: 跨平台导入启用脱敏后原始用户标识零泄露
- **WHEN** 用户启用 `--include-meta` 导入包含真实频道 ID 或用户 ID 的 YouTube、Twitch 或 Niconico 导出文件
- **THEN** 输出 CSV 仅保留分桶后的 UTC 时间桶与 16 位脱敏哈希，不包含任何原始用户标识或原始精确时间戳

#### Scenario: CLI 与批量模式通过 --platform 导入跨平台语料
- **WHEN** 用户运行 `run.py --input chat.json --platform twitch --taxonomy en_stream_emotions`
- **THEN** 系统自动调用 Twitch 适配器解析、按英文直播标签体系标注并生成曲线 PNG、CSV 与 `run_manifest.json`

#### Scenario: 自动探测区分 YouTube 直播聊天回放与点播 info.json
- **WHEN** 系统分别接收包含 `replayChatItemAction` 的 `.live_chat.json` 与包含 `heatmap` / `extractor_key` / `comments` 的 `.info.json`
- **THEN** `detect_platform_from_text` 将前者识别为 `youtube`、将后者识别为 `youtube_info`，不混淆两类解析器

### Requirement: YouTube 点播信息文件 (.info.json) 适配器
系统 SHALL 在 `adapters.py` 中实现 `parse_youtube_info_json`，解析 `yt-dlp` 导出的 `.info.json` 文件，分离显式时间戳评论与普通评论，提取归一化 `heatmap` 与 `chapters` 元数据；启用 `include_meta=True` 时 MUST 复用 `bucket_timestamp` 与 `anonymize_sender` 脱敏，绝不泄露原始作者标识。

#### Scenario: 从 .info.json 提取带时间戳评论、普通评论、热力图与章节
- **WHEN** 用户提供包含 `comments`（含部分写有 `02:15` 的评论及普通评论）、`heatmap` 与 `chapters` 的 YouTube `.info.json` 文件
- **THEN** 系统准确分离出可锚定 `video_sec=135.0` 的时间戳评论记录与保留 `publishedAt`/`like_count` 的无时间戳评论，并完整保留 `heatmap` 区间数组与 `chapters` 列表

#### Scenario: 单视频总时长边界过滤超范围数字时间模式
- **WHEN** `.info.json` 标注视频总时长为 `duration=180`，某条评论包含超出视频长度的时间串 `99:59`
- **THEN** 系统不将其误判为第 5999 秒的时间戳评论，而是归入无时间戳评论集合

#### Scenario: 启用脱敏时零原始作者标识泄露
- **WHEN** 用户以 `include_meta=True` 解析包含 `author_id` 与 `author` 的 YouTube `.info.json`
- **THEN** 返回结构仅包含双盐 SHA-256 脱敏哈希与分桶 UTC 时间戳，不包含任何原始频道 ID 或昵称
