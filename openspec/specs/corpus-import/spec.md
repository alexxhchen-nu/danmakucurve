# corpus-import Specification

## Purpose

提供平台无关的时间对齐语料导入契约，使研究者除 B 站弹幕 XML 之外，还能直接导入通用 CSV 与 JSONL 时间轴文本语料，同时保持一致的字段校验与匿名元数据脱敏保证。

## Requirements

### Requirement: 平台无关时间对齐数据契约
系统 SHALL 将所有输入源解析为统一的时间对齐记录序列，每条记录包含必需的视频秒数（非负有限数值）与非空文本，以及可选的发送时间桶与匿名发送者标识，并按视频秒数升序排列。

#### Scenario: 从不同格式导入产生一致结构
- **WHEN** 用户分别提供同一份语料的 B 站 XML、CSV 或 JSONL 文件
- **THEN** 系统解析出的记录均按视频秒数升序排列，且可直接进入后续标注、分箱与绘图流程

#### Scenario: 忽略空文本或空白行
- **WHEN** 输入文件中包含空文本或仅含空白字符的记录
- **THEN** 系统跳过这些无效记录而不中断解析；若过滤后无任何有效记录，则抛出明确的空语料错误

### Requirement: 通用 CSV 时间轴语料导入
系统 SHALL 支持通过命令行（`--input` 或自动识别 `.csv`）、批量清单与网页端上传方式导入 UTF-8 / UTF-8-BOM 编码的 CSV 文件，默认识别标准列名 `video_sec`（或 `sec`、`秒`、`timestamp`）与 `text`（或 `弹幕`、`content`），并允许显式指定列名映射。

#### Scenario: 使用标准列名导入 CSV
- **WHEN** 用户传入包含 `video_sec,text` 两列的 CSV 文件
- **THEN** 系统成功解析每一行的时间与文本并生成情绪曲线与标注 CSV

#### Scenario: 使用自定义列名导入 CSV
- **WHEN** 用户传入列名为 `time_s` 与 `utterance` 的 CSV 文件并通过列名映射参数指定对应关系
- **THEN** 系统按指定列名正确提取时间与文本

#### Scenario: CSV 缺少必需列或时间非法
- **WHEN** CSV 文件缺少时间列或文本列，或某行时间值为负数、NaN 或不可解析字符串
- **THEN** 系统拒绝静默丢弃并抛出包含具体列名或行号的清晰错误提示

### Requirement: 通用 JSONL 时间轴语料导入
系统 SHALL 支持导入每行为一个 JSON 对象的 JSONL 文件（`.jsonl` / `.ndjson`），支持与 CSV 一致的默认字段名与可选字段映射。

#### Scenario: 导入标准 JSONL 文件
- **WHEN** 用户提供每行包含 `{"video_sec": 12.5, "text": "great point"}` 的 JSONL 文件
- **THEN** 系统成功解析全部有效记录并按 `video_sec` 排序输出

#### Scenario: JSONL 包含格式错误的行
- **WHEN** JSONL 文件中某一行不是合法 JSON 对象
- **THEN** 系统抛出包含出错行号的解析错误

### Requirement: 通用导入的元数据脱敏一致性
当启用元数据保留（`--include-meta` 或网页端对应开关）且 CSV/JSONL 中包含原始发送时间（`send_time` / `timestamp_utc`）或发送者标识（`sender_id` / `user_id`）时，系统 SHALL 应用与 B 站 XML 相同的发送时间分桶（`bucket_sec > 1`）与双盐 SHA-256 脱敏，绝不将原始时间戳或原始用户标识写入输出文件。

#### Scenario: CSV 包含原始用户 ID 与发送时间戳
- **WHEN** 用户启用 `--include-meta` 导入包含 `send_time` 与 `sender_id` 列的 CSV
- **THEN** 输出 CSV 仅包含分桶后的 UTC 时间桶与 16 位脱敏哈希，不包含任何原始 `send_time` 或 `sender_id`

#### Scenario: 向后兼容既有 B 站输入参数
- **WHEN** 用户继续使用 `--url`、`--xml` 或 `--batch` 传入 B 站链接与 XML 文件
- **THEN** 既有命令行为与输出格式保持完全兼容
