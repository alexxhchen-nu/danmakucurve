# DanmakuCurve 文档索引（Documentation Index）

本文档汇总 `docs/` 目录下全部使用指南、架构图、技术规范、计算社会科学方法论说明与版本发布日志。

## 1. 上手与部署指南（User & Deploy Guides）

- [tutorial.md](./tutorial.md)：零代码网页版、Colab GPU 笔记本、命令行（CLI）与 Python API 分角色入门教程。
- [web-deploy.md](./web-deploy.md)：前后端分离架构说明、Cloudflare Pages 静态托管与 Modal / Docker / 本机后端部署指南。

## 2. 设计规范与交互架构（Design & Architecture）

- [DESIGN.md](../DESIGN.md)：纯黑白极简外壳（Monochrome B&W Chrome）与 SPEED 高对比双模数据色板设计系统规范。
- [architecture.html](./architecture.html)：系统模块与全流程数据流交互式架构图。
- [dynamic-discovery-flow.html](./dynamic-discovery-flow.html)：两阶段句向量动态类别发现与原型打分交互式流程说明。
- [studio_preview.png](./studio_preview.png) / [example_curve.png](./example_curve.png)：Web Studio 桌面工作台与学术级输出曲线预览图。

## 3. 技术规范、路线图与 RFC（Specs, Roadmap & RFCs）

- [scaling-roadmap.md](./scaling-roadmap.md)：计算社会科学研究问题（RQ1 至 RQ7）、实测视频基线与通用研究架构演进路线。
- [specs/0001-dynamic-category-discovery.md](./specs/0001-dynamic-category-discovery.md)：FastEmbed ONNX 句向量、NMF 动态类别发现与保序余弦原型软概率规范（Status: Accepted）。
- [specs/0002-youtube-text-alignment-rfc.md](./specs/0002-youtube-text-alignment-rfc.md)：YouTube 非弹幕多维文本对齐、抓取风控双轨策略与 `v2.0` 架构决策 RFC（Status: Draft / RFC）。
- [openspec/specs/](../openspec/specs/)：12 项核心能力 OpenSpec 主规范目录（经 `openspec validate --all --strict` 校验）。

## 4. 计算社会科学方法论说明（CSS Methodology）

- [css-implications.md](./css-implications.md)：中文方法论分析、抽样偏差警示、词典领域偏移与学术研究延伸方向。
- [css-implications-en.md](./css-implications-en.md)：英文版计算社会科学方法论与局限性说明。

## 5. 发布日志与连续性工作日志（Releases & Worklog）

- [WORKLOG.md](./WORKLOG.md)：按时间倒序记录的全部里程碑、提交 SHA、测试验收结果与工程决策。
- 版本发布日志：`v1.0.0` 至 `v1.4.3` 双语发布说明位于 `docs/releases/`：
  - [v1.4.3.md](./releases/v1.4.3.md)（当前线上最新版：SPEED 高对比色板、Obsidian 签名图标与 `PromptComposer`）
  - [v1.4.2.md](./releases/v1.4.2.md) · [v1.4.1.md](./releases/v1.4.1.md) · [v1.4.0.md](./releases/v1.4.0.md)
  - [v1.3.0.md](./releases/v1.3.0.md) · [v1.2.0.md](./releases/v1.2.0.md) · [v1.1.2.md](./releases/v1.1.2.md) · [v1.1.1.md](./releases/v1.1.1.md) · [v1.1.0.md](./releases/v1.1.0.md) · [v1.0.0.md](./releases/v1.0.0.md)
