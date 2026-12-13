## ADDED Requirements

### Requirement: 通用字幕文件解析 (.srt / .vtt)
系统 SHALL 扩展 `importers.py` 的格式探测与导入契约（`.srt` 与 `.vtt`），将 SubRip（`.srt`）与 WebVTT（`.vtt`）字幕文本解析为按 `video_sec` 升序排列的标准 `(rows, None)` 语料序列：支持解析 `HH:MM:SS,mmm`、`HH:MM:SS.mmm` 与 `MM:SS.mmm` 起始时间戳为非负有限秒数，剥离 `WEBVTT` 文件头、`STYLE` / `REGION` / `NOTE` 元块、时间轴行后的定位参数以及内联 `<c>` / HTML 标签，并合并或折叠 YouTube 自动生成字幕中的连续滚动重复片段；若字幕文件无有效非空文本或全部时间戳非法，MUST 抛出明确的解析错误。

#### Scenario: 导入标准 SRT 字幕文件生成时间对齐语料
- **WHEN** 用户通过 `load_corpus`、`--input` CLI 或 Web Studio 上传包含有效序号、时间段（如 `00:01:05,200 --> 00:01:08,500`）与正文行的 `.srt` 文件
- **THEN** 系统将其解析为按 `video_sec` 升序排列的 `(65.2, text)` 记录序列，并支持直接进入类别发现、打分与分箱曲线流程

#### Scenario: 导入 WebVTT 自动字幕并清理标签与滚动重复
- **WHEN** 用户导入包含 `WEBVTT` 头、`Kind: captions`、`NOTE` 注释、`align:start` 定位后缀、`<00:00:02.500><c>...</c>` 内联时间标签及相邻重复缓冲行的 `.vtt` 文件
- **THEN** 系统剥离元数据、定位后缀与内联标签，去除相邻重复片段，仅保留干净可读的字幕文本与对应 `video_sec`

#### Scenario: 空字幕或缺少合法时间段时报错拒绝
- **WHEN** 用户导入仅包含 `WEBVTT` 头但无正文 cue、或所有时间段均为负值或格式损坏的 `.srt` / `.vtt` 文件
- **THEN** 系统抛出明确的 `ValueError` 解析错误而不返回空语料
