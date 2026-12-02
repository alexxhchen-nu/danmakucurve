# pypi-release-packaging Specification

## Purpose

完善 DanmakuCurve 面向 PyPI 正式发布（`pip install danmakucurve`）的打包元数据、资源完整性校验以及基于 GitHub Actions OIDC Trusted Publishing 的自动化测试与发布工作流，确保任何环境均可一键安装并运行全部 CLI 与内置模板。

## ADDED Requirements

### Requirement: 完整的 PyPI 元数据与模块资源注册
`pyproject.toml` SHALL 包含符合 PyPI 规范的完整项目元数据（`version`、`description`、`readme`、`license`、`authors`、`keywords`、`classifiers`、`[project.urls]`），并在 `[tool.setuptools]` 中完整注册所有 Stage 3 新增模块（`distill`、`adapters`）及 `taxonomies/*.yaml` 包数据。

#### Scenario: 校验 pyproject.toml 包含完整 PyPI 元数据与新模块
- **WHEN** 使用 `tomllib` 解析 `pyproject.toml`
- **THEN** 元数据包含 `authors`、`keywords`、`classifiers`、`urls` 以及注册好的 `distill`、`adapters` 模块与 `taxonomies/*.yaml` 包数据

### Requirement: 本地打包完整性验证脚本
系统 SHALL 提供纯离线可运行的包结构校验检查（验证所有声明的 `py-modules` 文件存在、内置 `taxonomies/*.yaml` 资源可加载、所有 `project.scripts` 入口点可导入且版本与 `CITATION.cff` / `manifest.py` 一致）。

#### Scenario: 离线打包校验验证全部入口点与版本一致性
- **WHEN** 运行离线包完整性测试或校验脚本
- **THEN** 所有声明的模块、脚本入口点（`danmakucurve`、`danmakucurve-validate`、`danmakucurve-web`）与内置 YAML 模板均校验通过，且版本号与 `CITATION.cff`、`manifest.py` 保持一致

### Requirement: GitHub Actions CI 与 OIDC PyPI 发布工作流
仓库 SHALL 提供 `.github/workflows/ci.yml`（在 push 与 PR 时自动运行离线 `pytest tests`）与 `.github/workflows/publish-pypi.yml`（仅在推送 `v*` 标签时通过 GitHub OIDC Trusted Publishing 构建 sdist/wheel 并发布至 PyPI），严禁在工作流或代码中硬编码任何 PyPI API token。

#### Scenario: CI 与 PyPI 发布工作流语法合法且不含硬编码凭据
- **WHEN** 使用 `PyYAML` 解析 `.github/workflows/ci.yml` 与 `.github/workflows/publish-pypi.yml`
- **THEN** 两个工作流均为合法 YAML，发布工作流使用 `id-token: write` OIDC 权限且仅在 `v*` 标签触发，不包含任何硬编码密钥
