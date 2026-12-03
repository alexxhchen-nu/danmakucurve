# HANDOFF.md — Live Session Handoff

- **Last Updated**: `2026-12-02T17:33:00-06:00`
- **Branch / Sync**: `main` synced with `origin/main` (decoupled Studio Web UI + collapsible sidebar + Cloudflare Pages & Colab GPU deploy guide shipped)
- **Latest Live Release**: `v1.1.2` (tag `v1.1.2` @ `2a2d704`)
  - PyPI: https://pypi.org/project/danmakucurve/1.1.2/
  - GitHub Release: https://github.com/alexxhchen-nu/danmakucurve/releases/tag/v1.1.2
  - User Tutorial: `docs/tutorial.md` (bilingual, verified with `oil-tone` lint)
- **Verification Baseline**:
  - Offline tests: **133 / 133 passed** (`.venv\Scripts\python.exe -m pytest tests -v`)
  - Frontend build: `web/` (`tsc -b && vite build`) passing cleanly; `oil-motion-effect` desktop audit `✗ = 0`; `impeccable detect` 0 errors
  - OpenSpec: **12 / 12 main specs passed** (`openspec validate --all --strict`)
  - GitHub Actions CI: Python 3.10, 3.11, 3.12 passing; PyPI OIDC Trusted Publisher (`pypi` environment) verified live across `v1.1.0`, `v1.1.1`, `v1.1.2`

## 1. What Is Complete & Shipped

- **v1.0.0 (`32535b6`)**: General research toolkit — platform-agnostic importers, external YAML taxonomies (`zh_danmaku_5`, `en_stream_emotions`, `classroom_feedback`), adaptive binning, peak summaries, `run_manifest.json`, SQLite WAL cache, resumable batch, Gradio web UI.
- **Stage 2 (`672238e`)**: Context-aware prompting (`label_cache_v2`), vLLM prefix-cached backend, upgraded cross-genre `validate.py`, pure stdlib+numpy simplex/temperature calibration + Bootstrap/Wilson CI bands, interactive `docs/architecture.html`.
- **v1.1.0 (`ede5f68` / `cb7f0f2`)**: Local-first framework (`run.analyze_corpus`, `launch_web.bat`, `launch_web.command`), cross-platform adapters (YouTube/Twitch/Niconico), zero-labor distilled CPU sample model + traffic-light scorecard (`distill.py`), personal Colab Gradio launcher, PyPI OIDC publishing.
- **v1.1.1 (`29e2480`)**: Full-repo 18-finding audit fixed in parallel via Swarm (+29 regression tests), cross-OS LF normalization in `make_notebook.py`.
- **v1.1.2 (`2a2d704`)**: Bundled `data/*.xml` into PyPI wheel (fixed `uvx` Web UI sample-not-found error), added bilingual (`简体中文` / `English`) and Simple vs Developer/Researcher modes to `app.py`, added `docs/tutorial.md` and two-track `README.md`.
- **Decoupled Modern Web UI (`api.py` + `web/`)**: Added CORS-enabled FastAPI backend (`api.py`, `danmakucurve-api`, `tests/test_api.py`) and independent React 19 + TypeScript + Vite + Tailwind v4 + ECharts Studio frontend (`web/`). Styled with Cal Sans + Inter/Noto Sans SC, warm alabaster/coral/espresso light & dark themes, physics spring motion (`oil-motion-effect` audit `✗ = 0`), full bilingual label sync (`localizeLabel`), collapsible 330px ↔ 56px icon-rail sidebar (`[` shortcut + `ResizeObserver` live ECharts expansion), interactive ECharts curve + peak cards + comment explorer, and client-side UTF-8 BOM CSV / PNG / Manifest export.

## 2. Next Up (Active Backlog)

1. **Zero-Config Static Demo / Browser Mode**: Let `https://danmakucurve-studio.pages.dev` work immediately without backend setup (Tier A: pre-computed sample JSONs; Tier B: + in-browser XML/CSV rule scoring).
2. **Dynamic / Flexible Category Discovery (Future Tech)**: Two-stage taxonomy pipeline — first automatically detect/propose candidate emotion or topic categories from a video's comments, then present the suggested list for user confirmation/editing before scoring.
3. **ECharts Lazy Chunking**: Split ECharts into an async chunk so cold first-load frames stay under 50ms.
4. **Interactive Hover Popover for Emotion Templates**: Expand the current lightweight hover tooltip on emotion pills into a richer "Learn more" popover when needed.

## 3. Known Environment & Operational Quirks

- **Windows local Python**: `.venv\Scripts\python.exe` (Python 3.14.9, `PyYAML`, `numpy`, `pytest`; no `vllm`, no `scipy`, no `playwright`).
- **Windows CRLF vs Linux LF**: `make_notebook.py` normalizes `\r\n` to `\n` before base64 encoding; always rebuild `DanmakuCurve.ipynb` via `make_notebook.py` before committing module changes.
- **GitHub tag trigger**: Force-updating an existing remote tag does NOT re-trigger `publish-pypi.yml`; if a tag must be moved before PyPI upload, delete and re-create the remote tag (`git push origin :refs/tags/vX.Y.Z && git push origin vX.Y.Z`).
- **Quick user smoke test**:
  ```bash
  uvx --from "danmakucurve[web]==1.1.2" danmakucurve-web
  uvx --from "danmakucurve==1.1.2" danmakucurve --help
  ```
