# HANDOFF.md — Live Session Handoff

- **Last Updated**: `2026-12-12T19:30:00-06:00`
- **Branch / Sync**: `main` (release `v1.4.2` @ `c7e65aa`, tag `v1.4.2`)
- **Latest Live Release**: `v1.4.2` (tag `v1.4.2` @ `c7e65aa`)
  - Online Studio: https://danmakucurve-studio.pages.dev
  - Default Live Cloud Backend (Modal): https://alexxhchen-nu--danmakucurve-api-danmakuapiservice-serve.us-east.modal.run
  - PyPI: https://pypi.org/project/danmakucurve/1.4.2/
  - GitHub Release: https://github.com/alexxhchen-nu/danmakucurve/releases/tag/v1.4.2
  - User Tutorial & Specs: `docs/tutorial.md`, `docs/web-deploy.md`, `DESIGN.md`, `docs/specs/0001-dynamic-category-discovery.md`, `docs/dynamic-discovery-flow.html`
- **Verification Baseline**:
  - Offline tests: **154 / 154 passed** (`.venv\Scripts\python.exe -m pytest tests -q`)
  - Design Spec Lint: `npx @google/design.md lint DESIGN.md` **passed (exit 0)**
  - Frontend build & audit: `web/` (`tsc -b && vite build` on Vite `8.4.2` / TS `7.0.2`) zero errors (`index.js` `138.74 kB` gzip + async `echarts.js` `195.16 kB` gzip); `npm audit --omit=dev` **0 vulnerabilities** (`echarts` `6.1.0`); Lighthouse **Accessibility 100 / Best Practices 100 / SEO 100 / Agentic Browsing 100** on both Desktop (`1440x900`) and Mobile (`390x844`, `0` undersized `<48x48` controls)
  - OpenSpec: **12 / 12 main specs passed** (`openspec validate --all --strict`)
  - GitHub Actions CI: Python 3.10, 3.11, 3.12 passing (`49051080614`); PyPI OIDC Trusted Publisher (`pypi` environment) verified live across `v1.1.0`, `v1.1.1`, `v1.1.2`, `v1.2.0`, `v1.3.0`, `v1.4.0`, `v1.4.1`, `v1.4.2` (`49051181594`)

## 1. What Is Complete & Shipped

- **v1.4.2 (`c7e65aa`, tag `v1.4.2`)**: Bundled and released all post-`v1.4.1` updates to PyPI (`1.4.2`, wheel + sdist via OIDC) and GitHub Releases (`docs/releases/v1.4.2.md`), synced 3-way version + `web/package.json` + `web/package-lock.json`, rebuilt `DanmakuCurve.ipynb`, and verified wheel packaging (`taxonomies/*.yaml` + `data/*.xml`).

- **Zero-Scroll Editing Desk & Modal Category Config Popup (`web/`)**: Converted `DiscoveryReviewCard` into a centered modal dialog (sticky header/footer, Escape & backdrop-click close, shared across both auto-discovered and manual `__custom__` editing so configuring emotions never pushes the timeline downward); relocated full `PeakCards` into a 3rd tab (`高光` / `Peaks`) inside the sticky right inspector rail (plus `Flame` quick-open icon in the collapsed `56px` rail), added a 1-line Peak Quick-Jump Strip above `EmotionChart`, and locked desktop (`xl+`) workspace height so the timeline stays fixed with zero vertical page scroll on `1366x768` (`scrollH === 768`) and `1440x900` (`scrollH === 900`).
- **Live Modal Cloud Backend & FastEmbed Fix (`dd6018e`)**: Fixed `modal_app.py` memory-snapshot embedder key (`"BAAI/bge-small-zh-v1.5"` -> `"zh"`) with AST regression test in `tests/test_discover.py`; updated multilingual FastEmbed spec from dropped `intfloat/multilingual-e5-small` to `sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2` across `discover.py`, `modal_app.py`, `Dockerfile`, `README.md`, and `DanmakuCurve.ipynb`; deployed `danmakucurve-api` to Modal (`https://alexxhchen-nu--danmakucurve-api-danmakuapiservice-serve.us-east.modal.run`), verified `/api/health`, `/api/presets`, CORS, `semantic` `/api/discover`, and live Bilibili `BV1614y197xJ` (`1200` comments), and wired it as `DEFAULT_PUBLIC_API_BASE` in `web/src/apiClient.ts`.
- **Analysis Results Editing Desk (`efdb668` + `f04fc46`)**: Redesigned `web/` results workspace (Mobbin Explore -> Variation C, referencing Mixpanel, Steep, and Vimeo) with a compact Desk Header (inline metrics + clickable peak button + unified `Export` menu for PNG/CSV/JSON), relocated `EmotionDonutCard` + docked `CommentInspector` into a sticky right-hand two-tab rail (`弹幕原文` | `情绪构成`), symmetric `[` / `]` collapsible 56px desktop icon rails + mobile compact collapse bars, auto-expansion on peak click, refreshed `docs/studio_preview.png`, and bilingual Open-Source & Research Acknowledgments in `README.md`.
- **v1.4.1 (`bd4c9cd`)**: Enabled Private Network Access CORS (`allow_private_network=True` via `inspect.signature` + outer HTTP fallback) and `test_private_network_access_preflight` (`bd0a37d`); shipped redesigned `BackendModal.tsx` with left category rail, provider dropdown, top-right Save, collapsible custom headers (`29f8217`), local port auto-probe (`8000` -> `8765` -> `8766`), bilingual diagnostics, and 1-click `uvx` launch box; recorded Starlette PNA CORS solution under `.compound-engineering/artifacts/solutions/integration-issues/`.

- **v1.0.0 (`32535b6`)**: General research toolkit — platform-agnostic importers, external YAML taxonomies (`zh_danmaku_5`, `en_stream_emotions`, `classroom_feedback`), adaptive binning, peak summaries, `run_manifest.json`, SQLite WAL cache, resumable batch, Gradio web UI.
- **Stage 2 (`672238e`)**: Context-aware prompting (`label_cache_v2`), vLLM prefix-cached backend, upgraded cross-genre `validate.py`, pure stdlib+numpy simplex/temperature calibration + Bootstrap/Wilson CI bands, interactive `docs/architecture.html`.
- **v1.1.0 (`ede5f68` / `cb7f0f2`)**: Local-first framework (`run.analyze_corpus`, `launch_web.bat`, `launch_web.command`), cross-platform adapters (YouTube/Twitch/Niconico), zero-labor distilled CPU sample model + traffic-light scorecard (`distill.py`), personal Colab Gradio launcher, PyPI OIDC publishing.
- **v1.1.1 (`29e2480`)**: Full-repo 18-finding audit fixed in parallel via Swarm (+29 regression tests), cross-OS LF normalization in `make_notebook.py`.
- **v1.1.2 (`2a2d704`)**: Bundled `data/*.xml` into PyPI wheel (fixed `uvx` Web UI sample-not-found error), added bilingual (`简体中文` / `English`) and Simple vs Developer/Researcher modes to `app.py`, added `docs/tutorial.md` and two-track `README.md`.
- **Decoupled Modern Web UI (`api.py` + `web/`)**: Live at https://danmakucurve-studio.pages.dev (auto-deploying from `main` via Cloudflare Pages). Includes CORS-enabled FastAPI backend (`api.py`, `danmakucurve-api`, 9 API tests in `tests/test_api.py`), OpenAI-compatible external LLM API + live `/api/external/models` refresh, zero-config pre-computed static sample demos (`web/public/demo/*.json`), Cal Sans + Inter/Noto Sans SC signature DanmakuCurve violet (`#7C3AED`) light & obsidian-violet dark themes, `oil-motion-effect` spring physics (`✗ = 0`), collapsible 330px ↔ 56px icon-rail sidebar, unified interchangeable Emotion Donut / Single-Line Stacked Bar sidebar card with categorization methodology disclosure, loading status bar, titled 2x PNG export, UTF-8 BOM CSV / Manifest export, and refreshed `README.md` with restored iconic purple ASCII banner + `docs/studio_preview.png` (`f7fbb89`).

- **Two-Stage Semantic Dynamic Category Auto-Discovery & Colab GPU Tunnel (`docs/specs/0001-dynamic-category-discovery.md`)**:
  - **Python & Colab Core (`discover.py` + `cache.py` + `run.py` + `api.py`)**: Stage 1 supports open-source `fastembed` ONNX embeddings (`BAAI/bge-small-zh-v1.5` for Chinese, `sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2` for English/Japanese/multilingual, auto-enabling `CUDAExecutionProvider` on Google Colab GPU) + `jieba` + deterministic contextual keyword NMF (`scikit-learn` / pure-NumPy NNDSVD fallback), gracefully degrading to `<50ms` rule discovery when `fastembed` is absent (`engine="auto"`). Stage 2 (`score_corpus_semantic`, `backend="semantic"`) reuses cached vectors in SQLite `embedding_cache` (`float16` prefix-isolated SHA-256 keys, 450-row chunking) to compute order-preserving calibrated cosine prototype soft probabilities (`sum == 1.0`, `argmax == label`), plus CSV formula-injection escaping.
  - **Pure Thin-Client Studio UI + Modal Serverless & Colab GPU (`web/` + `modal_app.py` + `Dockerfile` + `DanmakuCurve.ipynb`)**: Removed browser-side `@huggingface/transformers` bloat so `web/` stays a pure, fast visualization shell (`450 kB` gzip). Unified the UI into a single clean mode (removing the artificial Simple/Researcher toggle), keeping the initial sidebar clean with a collapsed plain-language `更多分析设置` drawer (`/oil-tone`), post-chart 1-click `按本视频弹幕自动细分`, and a 3-way pipeline comparison inside `EmotionDonutCard`. Added `modal_app.py` (`@modal.asgi_app()` + `enable_memory_snapshot=True` pre-warming `jieba` and `fastembed` ONNX) and a standard `Dockerfile` alongside Colab Cell ⑤ GPU tunnel.

## 2. Next Up (Active Backlog)

1. **All v1.4.x Studio + Modal + PyPI Smoke Milestones Complete**: Live Studio (`https://danmakucurve-studio.pages.dev`) now connects by default to Modal (`https://alexxhchen-nu--danmakucurve-api-danmakuapiservice-serve.us-east.modal.run`). Optional next step: attach a Modal GPU (`MODAL_GPU=T4 modal deploy modal_app.py`) if server-side Qwen2.5 inference is desired without user API keys.

## 3. Known Environment & Operational Quirks

- **Windows local Python**: `.venv\Scripts\python.exe` (Python 3.14.9, `PyYAML`, `numpy`, `pytest`; no `vllm`, no `scipy`, no `playwright`).
- **Windows CRLF vs Linux LF**: `make_notebook.py` normalizes `\r\n` to `\n` before base64 encoding; always rebuild `DanmakuCurve.ipynb` via `make_notebook.py` before committing module changes.
- **GitHub tag trigger**: Force-updating an existing remote tag does NOT re-trigger `publish-pypi.yml`; if a tag must be moved before PyPI upload, delete and re-create the remote tag (`git push origin :refs/tags/vX.Y.Z && git push origin vX.Y.Z`).
- **Quick user smoke test**:
  ```bash
  uvx --from "danmakucurve[web]==1.1.2" danmakucurve-web
  uvx --from "danmakucurve==1.1.2" danmakucurve --help
  ```
