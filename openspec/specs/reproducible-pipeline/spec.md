# reproducible-pipeline Specification

## Purpose

提供期刊级可复现清单输出与本地持久化缓存续跑机制，确保每次研究运行参数完整可追溯，同时在批量分析与重试场景下避免重复抓取和重复 GPU 推理。

## Requirements

### Requirement: 自动生成实验复现清单 run_manifest.json
每次单视频或批量运行完成后，系统 SHALL 在输出目录自动写出结构化的 `run_manifest.json`，记录工具版本号、运行 UTC 时间戳、输入源摘要（文件哈希或视频标识）、标注后端与模型 ID、标签体系名称与配置哈希、实际分箱参数（是否自适应/相对进度及最终桶宽）、总条数与有效覆盖率、稀疏度告警列表以及执行耗时。

#### Scenario: 单视频运行生成完整清单
- **WHEN** 用户通过 CLI 或网页端完成一次单视频分析
- **THEN** 输出目录中生成合法的 JSON 文件 `run_manifest.json`，且包含版本、模型/后端、标签配置哈希、分箱参数、样本统计与运行耗时字段

#### Scenario: 批量运行生成批量清单
- **WHEN** 用户运行 `--batch` 完成多视频分析
- **THEN** 批量输出目录中生成 `run_manifest.json`，汇总整批配置、成功与失败条目数及缓存命中统计

#### Scenario: 清单绝不泄露敏感凭据或原始用户标识
- **WHEN** 运行过程中使用了元数据主盐（`--meta-salt`）或 API 密钥
- **THEN** `run_manifest.json` 仅记录布尔状态（如是否启用元数据脱敏），绝不写入任何盐值、API 密钥或原始发送者标识

### Requirement: SQLite 原始抓取与文本软概率缓存
系统 SHALL 提供可选的本地 SQLite 缓存数据库（默认路径如 `.danmakucurve_cache.sqlite`，支持通过 `--cache-db` 指定路径或 `--no-cache` 禁用）：
1. 原始抓取缓存按 `(bvid, page, fetched_date)` 缓存 B 站视频标题与原始 XML。
2. 文本级标注缓存按 `(backend_id, taxonomy_hash, text)` 缓存标注标签与完整软概率分布。

#### Scenario: 跨视频重复文本命中缓存跳过重复推理
- **WHEN** 两次运行（或同一批次的多个视频）使用相同模型与相同标签体系处理包含重复文本的语料
- **THEN** 已缓存的文本直接从 SQLite 读取标签与软概率，不再触发重复模型推理，且结果与未命中缓存时数值一致

#### Scenario: 更换标签体系或模型自动隔离缓存
- **WHEN** 用户修改了 YAML 标签配置（导致 `taxonomy_hash` 变化）或更换了模型 ID
- **THEN** 系统不会误用旧缓存，而是重新计算并写入新的缓存键

#### Scenario: 禁用缓存强制重算
- **WHEN** 用户传入 `--no-cache`
- **THEN** 系统跳过缓存读写，直接执行抓取与标注

### Requirement: 批量任务断点续跑 --resume
系统 SHALL 在批量模式下支持 `--resume` 参数：当批量任务中途因网络错误、中断或部分视频失败而停止后，重新运行同一目标清单与输出目录时，自动跳过已成功产出完整结果（曲线 PNG、标注 CSV 且有效）的视频，仅补跑未完成或上次失败的视频，并重新生成完整的 `batch_summary.csv` 与 `run_manifest.json`。

#### Scenario: 中断后续跑跳过已完成视频
- **WHEN** 批量清单包含 3 个视频，首轮已有 2 个视频成功生成输出、第 3 个失败，用户加 `--resume` 重新执行
- **THEN** 系统跳过前 2 个已完成视频的抓取与重算，仅处理第 3 个视频，并输出包含全部 3 个视频的 `batch_summary.csv`

#### Scenario: 已有结果损坏或残缺时自动重跑
- **WHEN** 启用 `--resume` 时某个视频对应的 PNG 或 CSV 缺失
- **THEN** 系统将其视为未完成并重新执行该视频的分析流程
