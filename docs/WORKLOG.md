# WORKLOG.md — Timestamped Engineering & Release Traceability Log

All timestamps are recorded in ISO-8601 (`YYYY-MM-DDTHH:MM:SS-06:00`) directly from git history and verified command output. Newest entries go at the top.

---

## `2026-12-16T06:55:00-06:00` — Patch Release `v2.0.2` (Focus-Only Compare Hints & Hardened `IndexedDB` Persistence)

- **Base Pushed Commits & Tier-1 Hardening (`v2.0.2`)**:
  - `801928d` & `dc9d858`: Simplified Multi-Video Compare row inputs in `StartHomeStage.tsx` (blank at rest, focus-only placeholder fade-in, hidden empty pills, tinted `B站` / `YouTube` badges upon input).
  - Hardened `IndexedDB` workspace persistence: added deterministic cross-session IDs (`buildDeterministicWorkspaceId`), `QuotaExceededError` oldest-half eviction + retry, and `BroadcastChannel` multi-tab sync in `workspaceStore.ts`; added 2-step **Clear All** footer in `RecentWorkspacesModal.tsx`; wired `300ms` debounced auto-save and cross-tab refresh in `App.tsx`.
  - `release: v2.0.2`: Bumped 3-way Python version (`pyproject.toml`, `CITATION.cff`, `src/danmakucurve/runtime/manifest.py`), `web/package.json`, `web/package-lock.json`, and `AGENTS.md` to `2.0.2`; authored bilingual `docs/releases/v2.0.2.md`; rebuilt `DanmakuCurve.ipynb`.
- **Verification**:
  - `.venv\Scripts\python.exe make_notebook.py` -> exit `0`.
  - `.venv\Scripts\python.exe -m pytest tests -q --tb=short --no-header` -> **186 passed**.
  - `mise x -- openspec validate --all --strict` -> **13 passed, 0 failed**.
  - `Set-Location web; mise x -- npm run build` (`tsc -b && vite build`) -> `0` errors.

---

## `2026-12-16T05:35:00-06:00` — Patch Release `v2.0.1` (Studio Demo Center, Browser History Navigation & `IndexedDB` Persistence)

- **Base Pushed Commits & Release Sync (`v2.0.1`)**:
  - `a5c7ce1`: Consolidated demos into `DemoModal.tsx` behind header `演示` / `Demo` button, added client-side offline batch demo aggregation (`buildOfflineBatchFromSnapshots`), and removed inline sample pickers across `StartHomeStage.tsx`, `LeftConfigSidebar.tsx`, and `EmotionChart.tsx`.
  - `1b1b565`: Added `workspaceStore.ts` (`danmakucurve_studio_v1` IndexedDB + `.dcurve.json` import/export), `RecentWorkspacesModal.tsx`, header `最近记录` button, browser `history.pushState`/`popstate` routing, refresh auto-restore, and the Unified Workspace Navigation Bar in `App.tsx`.
  - `release: v2.0.1`: Bumped 3-way Python version (`pyproject.toml`, `CITATION.cff`, `src/danmakucurve/runtime/manifest.py`), `web/package.json`, `web/package-lock.json`, and `AGENTS.md` to `2.0.1`; authored bilingual `docs/releases/v2.0.1.md`; rebuilt `DanmakuCurve.ipynb`.
- **Verification**:
  - `.venv\Scripts\python.exe make_notebook.py` -> exit `0`.
  - `.venv\Scripts\python.exe -m pytest tests -q --tb=short --no-header` -> **186 passed**.
  - `mise x -- openspec validate --all --strict` -> **13 passed, 0 failed**.
  - `Set-Location web; mise x -- npm run build` (`tsc -b && vite build`) -> `0` errors (`3284` modules).

---

## `2026-12-16T05:31:00-06:00` — Studio Demo Center, Browser History Navigation & `IndexedDB` Persistence (`a5c7ce1`, `1b1b565`)

- **Pushed Commits (`main`)**:
  - `a5c7ce1` (`feat(web): consolidate demos into Demo modal with offline batch support`):
    - Added `web/src/components/DemoModal.tsx` and header `演示` / `Demo` button (`web/src/components/StudioHeader.tsx`) consolidating Single, 2-Video Compare, and 3-Video Batch demos into one clean modal.
    - Added `buildOfflineBatchFromSnapshots` (`web/src/lib/batchUtils.ts`) + offline fallback in `executeBatchAnalyze` (`web/src/App.tsx`) loading `/demo/<sampleId>.json` when backend is disconnected or unreachable.
    - Removed inline sample pickers/pills from `StartHomeStage.tsx`, `LeftConfigSidebar.tsx`, and `EmotionChart.tsx`; set default `sourceType` to `"bilibili"`, fixed Compare Demo count to 2 videos, and standardized `演示` / `Demo` badges in `BatchCorpusWorkspace.tsx` and `studioHelpers.ts`.
  - `1b1b565` (`feat(web): add browser history navigation, IndexedDB persistence, and .dcurve.json snapshots`):
    - Created `web/src/lib/workspaceStore.ts` (`danmakucurve_studio_v1` IndexedDB persisting up to 12 workspaces + `.dcurve.json` export/import) and `web/src/components/RecentWorkspacesModal.tsx`.
    - Added `最近记录` / `Recent` trigger to `StudioHeader.tsx`, synced browser `history.pushState` / `popstate` hash routing (`#home`, `#single/<id>`, `#compare/<id>`, `#batch/<id>`), restored active or hash-targeted sessions on reload, and added a Unified Workspace Navigation Bar (`返回首页` / `返回批量语料` + breadcrumb + `最近记录` + `保存快照` + `演示`) in `web/src/App.tsx`.
- **Verification**:
  - `Set-Location web; mise x -- npm run build` (`tsc -b && vite build`) -> `0` errors (`3284` modules; `index.js` `157.81 kB` gzip).

---

## `2026-12-16T04:00:00-06:00` — Release `v2.0.0` (Modular `src/danmakucurve/` Architecture, Batch SSE Streaming, Failed Retry & Single-Video Drill-Down)

- **Changes & Release Sync (`v2.0.0`)**:
  - **Batch SSE Streaming & Failed Retry**: Added `capabilities.batch_stream = True` and `POST /api/batch/stream` (`src/danmakucurve/interfaces/api.py`), reading `UploadFile` targets prior to returning `StreamingResponse`, emitting `init`/`fetch`/`discover`/`score`/`aggregate` -> `complete`/`error` SSE events; added `runBatchAnalyzeStream` with automatic `404`/`405` fallback (`web/src/apiClient.ts`), live `已完成 done / total 条` progress UI (`AnalysisProgressStage.tsx`), `mergeBatchResults` (`web/src/lib/batchUtils.ts`), and 1-click `重试失败项` actions (`BatchCorpusWorkspace.tsx`, `App.tsx`).
  - **Batch-to-Single Editing Desk Drill-Down**: Added clickable succeeded rows (`onInspectVideo` -> `handleInspectBatchVideo`) in `BatchCorpusWorkspace.tsx` + `App.tsx` with `executeAnalyze({ url })` override, automatic corpus taxonomy preservation, and a top **Back to Batch Corpus** return bar (`handleBackToBatch`) while preserving batch state in memory.
  - **v2.0 `src/danmakucurve/` Layout & Zero-Breaking Shims**: Migrated all 19 core Python modules into `src/danmakucurve/{sources,nlp,analytics,runtime,interfaces}/` with shared `_paths.py` (`get_project_root()`), left thin `sys.modules[__name__] = _impl` compatibility shims at repo root, and updated `pyproject.toml`, `make_notebook.py`, `DanmakuCurve.ipynb`, `Dockerfile`, `modal_app.py`, `docs/specs/0002-youtube-text-alignment-rfc.md` (`Implemented`), and `AGENTS.md`.
  - **Release `v2.0.0`**: Bumped 3-way Python version (`pyproject.toml`, `CITATION.cff`, `manifest.py`) + `web/package.json` + `web/package-lock.json` + `AGENTS.md` to `2.0.0`, rebuilt `DanmakuCurve.ipynb`, and authored bilingual `docs/releases/v2.0.0.md`.
- **Verification**:
  - `.venv\Scripts\python.exe make_notebook.py` -> exit `0`.
  - `web/` `mise x -- npm run build` (`tsc -b && vite build`) -> `0` errors.
  - `.venv\Scripts\python.exe -m pytest tests -q --tb=short --no-header` -> **186 passed**.
  - `mise x -- openspec validate --all --strict` -> **13 passed, 0 failed**.
  - `uv build --wheel` -> verified `danmakucurve-2.0.0-py3-none-any.whl` containing `danmakucurve/{sources,nlp,analytics,runtime,interfaces}/`, root shims, `taxonomies/*.yaml`, and `data/*.xml`.

---

## `2026-12-14T11:00:00-06:00` — Release `v1.7.0` (Corpus Auto-Discovery, 300s Batch Resilience & Provider-Agnostic Studio)

- **Base Pushed Commits & Release**:
  - `5f73546`: Added corpus-level unified auto-discovery (`POST /api/discover/corpus`, `/api/batch` `taxonomy_id="__auto__"`), updated `README.md` + `docs/scaling-roadmap.md`, and captured 3 fresh `1440x900 @ 2x` Light-mode Studio preview PNGs.
  - `db08379`: Raised Modal timeout to `300s` (`270s` frontend batch abort timeout), tuned pooled discovery cap (`1200`), and used semantic discovery + fast rule scoring on `>4000`-comment default `__auto__` batches.
  - `964567d` & `2b72b1c`: Made header/sidebar backend badge provider-agnostic (`默认引擎` / `Default Engine` + multi-host detection), added 4-option quick switcher + universal Bearer/Modal Auth input in `BackendModal.tsx`, and added Docker/PaaS self-host guide in `docs/web-deploy.md`.
  - `release: v1.7.0`: Bumped 3-way Python version + `web/package.json` + `web/package-lock.json` + `AGENTS.md` to `1.7.0`, rebuilt `DanmakuCurve.ipynb`, authored bilingual `docs/releases/v1.7.0.md`, tagged `v1.7.0` -> PyPI `1.7.0` + GitHub Release `v1.7.0` + Modal `1.7.0`.
- **Verification**:
  - `.venv\Scripts\python.exe make_notebook.py` -> exit `0`.
  - `web/` `mise x -- npm run build` (`tsc -b && vite build`) -> `0` errors (`3280` modules).
  - `.venv\Scripts\python.exe -m pytest tests -q --tb=short --no-header` -> **183 passed**.
  - `mise x -- openspec validate --all --strict` -> **13 passed, 0 failed**.
  - Wheel `danmakucurve-1.7.0-py3-none-any.whl` verified containing `data/*.xml` and `taxonomies/*.yaml`.

---

## `2026-12-14T07:12:00-06:00` — Corpus-Level Auto-Discovery (`POST /api/discover/corpus`), Docs Sync & Fresh Studio Previews (Pushed & Live)

- **Changes (pushed to `main`, verified offline + Chrome CDP + live Modal)**:
  - **Backend (`api.py`, `DanmakuCurve.ipynb`)**: Added `capabilities.corpus_discover: true` to `/api/health`, fixed list `examples` handling in `_resolve_taxonomy`, added balanced `_pool_corpus_items` + `_taxonomy_from_discovered`, extracted shared `_collect_batch_targets`/`_fetch_batch_targets`, implemented `POST /api/discover/corpus`, and added `taxonomy_id="__auto__"` two-phase corpus discovery + `discovered_taxonomy` payload in `POST /api/batch`.
  - **Frontend (`web/`)**: Added `runDiscoverCorpus` (`apiClient.ts`), `corpus_discover` / `discovered_taxonomy` types (`types.ts`), shared corpus discovery in `executeAnalyze`, `handleRunMultiUrlFromStart`, and `executeBatchAnalyze` (`App.tsx`), localized `auto_discovered_corpus` badge + engine chip (`BatchCorpusWorkspace.tsx`), and multi/batch Auto-Detect tooltip (`StartHomeStage.tsx`).
  - **Docs & Previews**: Captured `1440x900 @ 2x` Light-mode screenshots using the 3 bundled non-political samples (`docs/studio_preview.png`, `docs/studio_compare_preview.png`, `docs/studio_batch_preview.png`), checked off Step 2 in `docs/scaling-roadmap.md`, and updated `README.md`.
- **Verification**:
  - `.venv\Scripts\python.exe make_notebook.py` -> exit `0`.
  - `web/` `mise x -- npm run build` (`tsc -b && vite build`) -> `0` errors (`3280` modules).
  - `.venv\Scripts\python.exe -m pytest tests -q --tb=short --no-header` -> **183 passed**.
  - `mise x -- openspec validate --all --strict` -> **13 passed, 0 failed**.

---

## `2026-12-14T03:35:00-06:00` — Patch Release `v1.6.1` (Bilibili `412` Resilience, Batch Pacing & Typography Unification)

- **Base Pushed Commits & Release**:
  - `4fe6f44`: Aligned Batch Corpus header into a crisp single row (`清空` / `填入 3 条示例`) and clarified `基础五情绪` (with 4-dot SPEED swatch) / `自定义` emotion labels (`StartHomeStage.tsx`, `LeftConfigSidebar.tsx`).
  - `7265ea5`: Hardened `danmaku.py` with `Chrome/131` headers, `412`/`429`/`503` retries, and `comment.bilibili.com/{cid}.xml` fallback; added 15-min `_BILI_XML_CACHE` + `Semaphore(2)` + `0.35s` batch pacing and friendly `412` translation in `api.py`; added zero-success chart empty-state in `BatchCorpusWorkspace.tsx`; verified live Modal `/api/batch` on 3 real Bilibili URLs (`n_succeeded=3`, `total_comments=3000`).
  - `1df7d49`: Unified `.font-display` on `Inter` + `Noto Sans SC` (`600` weight), reserved `.font-brand` (`Cal Sans`) exclusively for `DanmakuCurve` wordmarks, synced `CHART_FONT_FAMILY` across all ECharts instances and PNG exports, and localized `zh_danmaku_5` KPI badge.
  - `release: v1.6.1`: Bumped 3-way Python version + `web/package.json` + `web/package-lock.json` + `AGENTS.md` to `1.6.1`, rebuilt `DanmakuCurve.ipynb`, authored bilingual `docs/releases/v1.6.1.md`, tagged `v1.6.1` -> PyPI `1.6.1` + GitHub Release `v1.6.1` + Modal `1.6.1`.
- **Verification**:
  - `.venv\Scripts\python.exe -m pytest tests -q --tb=short --no-header` -> **180 passed**.
  - `openspec validate --all --strict` -> **13 passed, 0 failed**.
  - `web/` `mise x -- npm run build` (`tsc -b && vite build`) -> exit `0`; wheel `danmakucurve-1.6.1-py3-none-any.whl` verified containing `data/*.xml` and `taxonomies/*.yaml`.

---

## `2026-12-14T00:46:00-06:00` — Release `v1.6.0` (Batch Corpus Mode, UI Polish, PyPI OIDC & Modal `1.6.0`)

- **Base Pushed Commits & Release**:
  - `acea629`: Synced `Eye` / `EyeOff` icon and label toggle on `BatchCorpusWorkspace.tsx` individual background traces button.
  - `1d39231`: Removed redundant `#start-omnibox-hint` helper caption below `StartHomeStage.tsx` composer for zero vertical jump across all 3 modes.
  - `release: v1.6.0`: Bumped 3-way Python version (`pyproject.toml`, `CITATION.cff`, `manifest.py`), `web/package.json`, `web/package-lock.json`, and `AGENTS.md` to `1.6.0`; rebuilt `DanmakuCurve.ipynb`; authored bilingual `docs/releases/v1.6.0.md`; tagged `v1.6.0` -> PyPI `1.6.0` + GitHub Release `v1.6.0` + Modal `1.6.0`.
- **Verification**:
  - `.venv\Scripts\python.exe -m pytest tests -q --tb=short --no-header` -> **178 passed**.
  - `openspec validate --all --strict` -> **13 passed, 0 failed**.
  - `web/` `mise x -- npm run build` (`tsc -b && vite build`) -> exit `0`; wheel `danmakucurve-1.6.0-py3-none-any.whl` verified containing `data/*.xml` and `taxonomies/*.yaml`.

---

## `2026-12-14T00:31:30-06:00` — Live `v1.5.0` Release, `CompareWorkspace` Fix (`1eeabe9`), Option C Step 2 Batch Corpus Mode (`ce297bd`) & Modal `1.5.0` Sync

- **Base Pushed Commits & Release**:
  - `3b574f2` (`tag v1.5.0`): `CI` (`49225718776`) + `Publish to PyPI` (`49225843903`) -> PyPI `1.5.0` HTTP `200` + GitHub Release `https://github.com/alexxhchen-nu/danmakucurve/releases/tag/v1.5.0`.
  - `1eeabe9`: Eliminated `CompareWorkspace.tsx` hover chart rebuild jank and quote `line-clamp-2` padding bleed.
  - `ce297bd`: Option C Step 2 (10–100+ Batch Corpus Mode), `CI` (`49227009843`) green.
- **Files / Scope**: `api.py`, `tests/test_api.py`, `DanmakuCurve.ipynb`, `web/src/types.ts`, `web/src/apiClient.ts`, `web/src/lib/studioHelpers.ts`, `web/src/utils/export.ts`, `web/src/utils/zipExport.ts`, `web/src/components/BatchCorpusWorkspace.tsx`, `web/src/components/CompareWorkspace.tsx`, `web/src/components/StartHomeStage.tsx`, `web/src/App.tsx`, `HANDOFF.md`, `docs/WORKLOG.md`.
- **Key Changes & Decisions**:
  1. **`POST /api/batch` + Corpus Mean/IQR Engine (`api.py`)**: Added rate-limited batch endpoint accepting up to 100 deduplicated targets (sample IDs/BVIDs, Bilibili/YouTube URLs, multi-file uploads), concurrent fault-tolerant execution (`asyncio.Semaphore(4)`), and unified `0%–100%` progress statistics (`mean`, `std`, `p25`, `p75`).
  2. **Batch Corpus Workspace & Zero-Dependency ZIP (`web/`)**: Built Start Home 3rd tab (`批量语料 (10–100+)`), lazy `BatchCorpusWorkspace.tsx` (mean curve + shaded `P25–P75` IQR band + toggleable individual traces + filterable/sortable table), and pure-TS PKZIP Store exporter (`zipExport.ts` bundling `corpus_summary.csv`, `corpus_mean_curve.csv`, and `corpus_manifest.json`).
  3. **Live Modal Deploy & Connectivity Fix (`modal_app.py`)**: Cleared shell proxy env vars (`HTTP_PROXY`/`HTTPS_PROXY`/`ALL_PROXY`) blocking Modal `grpclib`, deployed with `$env:MODAL_SECRET_NAME="danmakucurve-youtube"`, and verified live `/api/health` (`200`, `version: "1.5.0"`, `batch: true`, `youtube_server_key: true`) + live `POST /api/batch` (`200`, `n_succeeded: 2`, `total_comments: 1560`, `0.125s`).
- **Verification**:
  - `.venv\Scripts\python.exe -m pytest tests -q --tb=short --no-header` -> **178 passed**.
  - `openspec validate --all --strict` -> **13 passed, 0 failed**.
  - `web/` `mise x -- npm run build` -> exit `0` (`690ms`).

---

## `2026-12-14T00:18:00-06:00` — Repo Cleanup (`a518772`), Multi-Video Compare Step 1 (`f3fb9c9..929588d`) & `v1.5.0` Release Prep

- **Base Pushed Commits**: `a518772..929588d` pushed to `origin/main` (plus `v1.5.0` version bump, release docs, and notebook sync).
- **Files / Scope**: `api.py`, `tests/test_api.py`, `pyproject.toml`, `CITATION.cff`, `manifest.py`, `AGENTS.md`, `README.md`, `HANDOFF.md`, `docs/WORKLOG.md`, `docs/scaling-roadmap.md`, `docs/releases/v1.5.0.md`, `.gitignore`, `DanmakuCurve.ipynb`, `web/package.json`, `web/package-lock.json`, `web/src/App.tsx`, `web/src/index.css`, `web/src/types.ts`, `web/src/i18n.ts`, `web/src/lib/compareUtils.ts`, `web/src/utils/export.ts`, `web/src/components/CompareWorkspace.tsx`, `web/src/components/StartHomeStage.tsx`, `web/src/components/LeftConfigSidebar.tsx`, `web/src/components/EmotionChart.tsx`, `web/src/components/RightInspectorRail.tsx`, `web/src/components/CommentInspector.tsx`.
- **Key Changes & Decisions**:
  1. **Repo Cleanup & Defensive YouTube Routing (`a518772`)**: Untracked `.agents/` and `.compound-engineering/` via `.gitignore`, added `_normalize_url_source_type` in `api.py` to prevent YouTube URLs from hitting the Bilibili parser, relaxed CI `youtube_keyless` assertion to support minimal CI environments without optional `[youtube]` extras, and refreshed `README.md` / SVG banners.
  2. **Multi-Video Cross-Platform Compare Mode (`f3fb9c9..929588d`)**: Implemented 2–5 video cross-platform overlay on unified `0%–100%` progress timeline (`CompareWorkspace.tsx`, `compareUtils.ts`), UTF-8 BOM formula-sanitized summary CSV (`downloadCompareCsv`), Start Home attached mode tabs with explicit A/B/C slots and 3-video sample pill, chart-toolbar `+ 对比` quick popover, symmetric A/B/C sidebar cards with soft `查看中` active state, Top Scope Switcher Bar (`全部对比` / `A` / `B` / `C`), compact `复制链接` button, and resolved flex/grid scroll locks across all side panels.
  3. **Release `v1.5.0` Sync**: Bumped version across `pyproject.toml`, `CITATION.cff`, `manifest.py`, `web/package.json`, and `web/package-lock.json`; wrote bilingual `docs/releases/v1.5.0.md`; updated `README.md` and `docs/scaling-roadmap.md`; rebuilt `DanmakuCurve.ipynb` via `make_notebook.py`.
- **Verification**:
  - Offline Python suite, strict OpenSpec validation, `web/` `tsc -b && vite build`, wheel package inspection, and GitHub Actions CI + PyPI OIDC publish (see `v1.5.0` release verification).

---

## `2026-12-13T19:45:00-06:00` — Studio Editing Desk Polish (`0fa9d90..42472a2`) & README/Theme Doc Sync

- **Base Pushed Commit**: `42472a2` pushed to `origin/main` (`0fa9d90..42472a2`), plus local README / SVG banner / continuity sync.
- **Files / Scope**: `web/src/App.tsx`, `web/src/index.css`, `web/src/components/DeskHeader.tsx`, `web/src/components/EmotionChart.tsx`, `web/src/components/LeftConfigSidebar.tsx`, `web/src/components/RightInspectorRail.tsx`, `web/src/components/AnalysisProgressStage.tsx`, `web/src/lib/chartModes.ts`, `README.md`, `docs/banner-light.svg`, `docs/banner-dark.svg`, `HANDOFF.md`, `docs/WORKLOG.md`.
- **Key Changes & Decisions**:
  1. **Frameless Editing Desk, KDE Hills & Directional Resizers (`0fa9d90..dab80b6`)**: Consolidated chart rendering on smooth KDE Hills, added right-side vertical chart-height slider (`220px–600px`), desktop horizontal inspector-width divider (`260px–520px`), matching dual-thumb horizontal time-range slider replacing ECharts' gray `dataZoom` bar, expandable `概览` diagnostic rows (`样本充足度`, `抓取通道`), and high-contrast bordered collapse toggles.
  2. **Sidebar Export, Legend Spacing, YouTube Routing & Title Cascade (`a040375..42472a2`)**: Switched legend to single-row scrollable mode eliminating axis-label overlap, relocated emphasized `导出` dropdown to `LeftConfigSidebar`, fixed `resolveUrlSource` so subsequent YouTube URLs typed in the sidebar route cleanly to `"youtube"`, and placed `.font-display`/`h1`/`p` inside `@layer components` / `@layer base` so `DeskHeader` wraps across 100% of available card width.
  3. **Docs & Theme Sync**: Updated `docs/banner-light.svg` / `docs/banner-dark.svg` and `README.md` badges/Mermaid/palette hexes from violet (`#7C3AED`) to Monochrome B&W (`#111111` / `#FAFAFA`) + SPEED Retro-Pop (`#F17B1E`, `#07A4F6`, `#32B39B`, `#F1280A`, `#71717A`), and refreshed `HANDOFF.md` & `docs/WORKLOG.md` ahead of Multi-Video Studio planning.
- **Verification**:
  - Frontend build: `web/` `mise x -- npm run build` (`tsc -b && vite build`) exited `0` (`3276` modules, `396ms`).
  - Offline Python suite & OpenSpec validation: re-verified post doc sync (see command summary in active session).

---

## `2026-12-13T06:40:55-06:00` — YouTube Data API v3 Metadata Enrichment & Modal Secret Hydration Fix (`danmakucurve-youtube` Live)

- **Base Pushed Commit**: `dac4793` pushed to `origin/main` (`842805a..dac4793`).
- **Files / Scope**: `youtube_tracks.py`, `api.py`, `modal_app.py`, `DanmakuCurve.ipynb`, `HANDOFF.md`, `docs/WORKLOG.md`.
- **Key Changes & Decisions**:
  1. **Video Title & ISO-8601 Duration Enrichment (`youtube_tracks.py`, `api.py`)**: Added `YOUTUBE_VIDEOS_URL` and `_parse_iso8601_duration` inside `fetch_youtube_api_comments` (when `session is None` and using the default comment endpoint) and merged `title` + `duration_sec` inside `_merge_api_key`, ensuring YouTube Data API v3 fallback preserves real titles and real playback durations (`69:36` instead of `01:40`).
  2. **Modal Secret & Container Hydration (`modal_app.py`)**: Created Modal Secret `danmakucurve-youtube` blindly from `$env:YOUTUBE_API_KEY` (`DANMAKUCURVE_YOUTUBE_API_KEY`) with zero plaintext output; baked `MODAL_SECRET_NAME`, `MODAL_GPU`, and `MODAL_REQUIRE_PROXY_AUTH` into `_img.env(...)` so remote container hydration evaluates top-level conditionals identically to local deploy (fixing `Function has 1 dependencies but container got 2 object ids`).
- **Verification**:
  - Offline targeted checks: `43 / 43` (`test_alignment.py`, `test_api.py`, `test_css_improvements.py`) and `11 / 11` (`test_discover.py`) passed.
  - Live Modal `/api/health`: HTTP `200` with `capabilities.youtube_server_key: true`.
  - Live Modal `POST /api/analyze` (`source_type=youtube`, `url=https://www.youtube.com/watch?v=4QO1Io4IrOE`, `backend=semantic`, no client API key): HTTP `200`, `duration_str: "69:36"`, `total: 299`, `n_bins: 20`, `peaks_count: 3`, `has_chapters: false`, `primary_track: "comments_wallclock"`, `KEY_LEAKED: False`.

---

## `2026-12-13T06:20:46-06:00` — Wall-Clock Chapter/Duration Fix, Context-Aware Labels & Error Normalization (Modal v11 Live)

- **Base Pushed Commit**: `842805a` pushed to `origin/main` (`d13351b..842805a`).
- **Files / Scope**: `api.py`, `youtube_tracks.py`, `web/src/lib/studioHelpers.ts`, `web/src/components/EmotionChart.tsx`, `web/src/components/DeskHeader.tsx`, `web/src/components/RightInspectorRail.tsx`, `web/src/components/CommentInspector.tsx`, `tests/test_api.py`, `tests/test_alignment.py`, `DanmakuCurve.ipynb`, `HANDOFF.md`, `docs/WORKLOG.md`.
- **Key Changes & Decisions**:
  1. **Wall-Clock Duration & Chapter/Heatmap Guard (`api.py`, `web/src/components/EmotionChart.tsx`)**: Split `bin_duration` (`100.0`) from `display_duration_sec` (preserving actual video length or `"0%–100%"` instead of `01:40`), skipped video-playback `heatmap`/`chapters` projection on `comments_wallclock` timelines (eliminating right-edge stacked labels at `95%–100%`), and deduplicated adjacent chapter labels (<2 bins apart) in `EmotionChart.tsx`.
  2. **Dynamic Context-Aware Terminology (`web/src/lib/studioHelpers.ts` & Desk components)**: Added `getContentUnitLabels` to switch labels cleanly across `字幕`, `评论`, and `弹幕`, plus a `按发布顺序 0%–100%` badge in `DeskHeader.tsx`.
  3. **Curly-Apostrophe Normalization (`youtube_tracks.py`)**: Normalized `\u2019` to `'` in `_summarize_keyless_error` so YouTube bot prompts consistently summarize cleanly.
- **Verification**:
  - Offline Python suite: **177 / 177 passed** (`41.96s`), plus **43 / 43** targeted `test_alignment.py` + `test_api.py` + `test_css_improvements.py` (`6.93s`) after curly-apostrophe fix.
  - Frontend build: `web/` `.\node_modules\.bin\tsc.cmd -b && .\node_modules\.bin\vite.cmd build` (`17.98s`, `index.js` `147.74 kB` gzip) -> **0 errors**.
  - Live Modal v11 `/api/health`: HTTP `200`, `capabilities.youtube_keyless: true`.

---

## `2026-12-13T05:49:50-06:00` — Wall-Clock Timeline Fallback for Untimestamped YouTube Comments & Concise Keyless Errors (Modal v9 Live)

- **Base Pushed Commit**: `d13351b` pushed to `origin/main` (`7f7a9c7..d13351b`).
- **Files / Scope**: `youtube_tracks.py`, `api.py`, `web/src/i18n.ts`, `tests/test_alignment.py`, `tests/test_api.py`, `DanmakuCurve.ipynb`, `HANDOFF.md`, `docs/WORKLOG.md`.
- **Key Changes & Decisions**:
  1. **Wall-Clock Timeline Fallback (`youtube_tracks.py`, `api.py`)**: Added `_parse_published_unix`, `TrackBundle.get_wallclock_comment_track()`, and `"comments_wallclock"` fallback in `TrackBundle.resolve_tracks()`. In `/api/analyze`, `comments_wallclock` forces `effective_relative_progress = True` over `duration_sec = 100.0` (20 percentage bins, `time_str` formatted as `<n>%`) and attaches a clear disclosure notice to `bundle.warnings`.
  2. **Concise Error Translation & Unified Sidebar Label (`youtube_tracks.py`, `web/src/i18n.ts`)**: Added `_summarize_keyless_error()` in `fetch_youtube_keyless()` to translate verbose `youtube-transcript-api` / `yt-dlp` exceptions into short Chinese explanations; renamed `tabBilibili` to `视频链接` / `Video URL` and updated URL placeholders for both Bilibili and YouTube.
- **Verification**:
  - Offline Python suite: **177 / 177 passed** (`26.12s`, `.venv\Scripts\python.exe -m pytest tests -q --tb=short --no-header`).
  - Frontend build: `web/` `.\node_modules\.bin\tsc.cmd -b && .\node_modules\.bin\vite.cmd build` (`13.61s`, `index.js` `147.14 kB` gzip) -> **0 errors**.
  - Live Modal v9 E2E (`POST /api/analyze`, `source_type=youtube`, `url=https://www.youtube.com/watch?v=4QO1Io4IrOE`, `backend=semantic`): HTTP `200`, `total: 299`, `relative_progress: true`, `n_bins: 20`, `peaks_count: 3`, `primary_track: "comments_wallclock"`.

---

## `2026-12-13T05:38:27-06:00` — Keyless YouTube (`yt-dlp` + `youtube-transcript-api`), 3-Step Preflight Checks, Loading State Fix & Modal v8 Cutover

- **Files / Scope**: `pyproject.toml`, `modal_app.py`, `youtube_tracks.py`, `api.py`, `DanmakuCurve.ipynb`, `tests/test_alignment.py`, `tests/test_api.py`, `web/src/types.ts`, `web/src/lib/studioHelpers.ts`, `web/src/App.tsx`, `web/src/components/StartHomeStage.tsx`, `web/src/components/LeftConfigSidebar.tsx`.
- **Key Changes & Decisions**:
  1. **Keyless YouTube Multi-Track Extraction**: Added `[youtube]` extra (`yt-dlp>=2025.1`, `youtube-transcript-api>=1.0`), bundled into Modal `BASE_PACKAGES`, and implemented `fetch_youtube_transcript_keyless` + `fetch_youtube_keyless` in `youtube_tracks.py`. Extended `/api/health` with `capabilities` (`multitrack`, `youtube_keyless`, `youtube_server_key`, `youtube_api`) and routed `/api/analyze` + `/api/discover` through `_resolve_youtube_bundle_async` (BYO key -> keyless -> optional `DANMAKUCURVE_YOUTUBE_API_KEY` server fallback -> actionable guidance).
  2. **Stuck-Spinner Fix & 3-Step Preflight Checklist**: Fixed `executeAnalyze` in `web/src/App.tsx` resetting `setDiscoverLoading(false)` instead of `setLoading(false)` on early return; added `evaluatePreflight(...)` (`source`, `service`, `mode`) across `StartHomeStage.tsx` and `LeftConfigSidebar.tsx` to validate backend readiness and provide 1-click remediation buttons before loading starts.
  3. **Modal Snapshot Freshness (`copy=True`)**: Added `copy=True` to `_img.add_local_dir(..., remote_path=REMOTE_APP_DIR, copy=True)` in `modal_app.py` so `@modal.enter(snap=True)` invalidates cleanly when local modules change; deployed v8 (`im-G4OwSPCLesg1x3ZT1T6KlA`) and stopped stale warm v6 container `ta-01M9QJQHY2FGG73Y98FG148Z3R`.
- **Verification**:
  - Live Modal `/api/health`: HTTP `200` returning `"capabilities": {"multitrack": true, "youtube_keyless": true, "youtube_server_key": false, "youtube_api": true}`.
  - Offline Python suite: **175 / 175 passed** (`19.50s`); post-`modal_app.py` targeted check (`test_api.py`, `test_packaging.py`, `test_css_improvements.py`): **39 / 39 passed** (`5.95s`).
  - Frontend build (`tsc.cmd -b && vite.cmd build`, `147.12 kB` gzip) + Headless Chrome CDP (`verify_multitrack_centered_home.mjs`) -> `ALL_CDP_CHECKS_PASSED`, `0` console/page errors.
  - OpenSpec strict validation: **13 / 13 passed**.

---

## `2026-12-13T05:21:00-06:00` — Archive OpenSpec `youtube-multitrack-text`, Lock Light-Only Studio & Push

- **OpenSpec Archive**: `openspec archive youtube-multitrack-text --yes` archived change to `openspec/changes/archive/2026-12-13-youtube-multitrack-text/`, updated `openspec/specs/corpus-import/spec.md` & `cross-platform-adapters/spec.md`, and created `openspec/specs/youtube-multitrack-overlay/spec.md` (**13 / 13** main specs valid under `openspec validate --all --strict`).
- **Light-Only Studio Lock**: Updated `web/index.html` (`theme-color: #f8f8f8`), `web/src/components/StudioHeader.tsx` (removed theme toggle button), and `web/src/App.tsx` (locked `dark = false` and cleared any legacy `localStorage.danmakucurve_theme` on mount).
- **Verification**:
  - Frontend build: `web/` `.\node_modules\.bin\tsc.cmd -b && .\node_modules\.bin\vite.cmd build` (`12.81s`, `index.js` `145.01 kB` gzip) -> **0 errors**.
  - Headless Chrome CDP (`verify_multitrack_centered_home.mjs` with pre-seeded `"dark"` preference): confirmed `hasDarkClass: false`, `hasThemeToggle: false`, `1440x900` (`heroCenterY: 463/450`, `scrollH: 900`), `1366x768` (`scrollH: 768`), Desk chart mount, `#modal-youtube-api-key` password input -> `ALL_CDP_CHECKS_PASSED`.
  - Full Python offline suite: **173 / 173 passed** (`21.72s`).
  - OpenSpec strict validation after archive: **13 / 13 passed** (`0 failed`).

---

## `2026-12-13T04:59:00-06:00` — Implement OpenSpec `youtube-multitrack-text` & Centered Start Home Layout

- **OpenSpec Change**: `youtube-multitrack-text` (`11 / 11` tasks implemented and strictly validated; ready for `openspec archive youtube-multitrack-text`).
- **Base Pushed Commit**: `d451689` pushed to `origin/main` (`30e482b..d451689`).
- **Files / Scope**:
  - Python core & packaging: `importers.py`, `adapters.py`, `youtube_tracks.py` (new), `curve.py`, `manifest.py`, `run.py`, `api.py`, `pyproject.toml`, `make_notebook.py`, `DanmakuCurve.ipynb`.
  - Tests: `tests/test_subtitles.py` (new, 11 tests), `tests/test_youtube_info.py` (new, 4 tests), `tests/test_alignment.py` (new, 3 tests), `tests/test_api.py` (+multi-track/SSRF integration test).
  - Web Studio (`web/`): `web/src/types.ts`, `web/src/apiClient.ts`, `web/src/i18n.ts`, `web/src/lib/studioHelpers.ts`, `web/src/components/StartHomeStage.tsx`, `web/src/components/LeftConfigSidebar.tsx`, `web/src/components/EmotionChart.tsx`, `web/src/components/BackendModal.tsx`, `web/src/App.tsx`.
- **Key Changes & Decisions**:
  1. Added `.srt`/`.vtt` subtitle parsing (stripping `WEBVTT` metadata, cue settings, inline `<c>` tags, and rolling caption overlaps) plus `.info.json` parsing (duration-bounded timestamp comments, untimestamped comments, normalized `[0.0, 1.0]` `heatmap`, `chapters`, and zero raw author ID leakage under `include_meta=True`).
  2. Added root module `youtube_tracks.py` (registered in `pyproject.toml` `py-modules` and `make_notebook.py`) providing `assemble_youtube_tracks`, dual-gate (`theta` + margin) `align_comments_to_transcript` reusing `discover.py` + `embedding_cache`, and SSRF-whitelisted `fetch_youtube_api_comments` (`https://www.googleapis.com/youtube/v3/...`, ephemeral key never persisted).
  3. Integrated multi-track bundles, `heatmap` projection, relative-progress chapter `markLine` coordinates, dashed `comparison_track` overlay, and backward-compatible `/api/analyze` + `run.py` flags.
  4. Simplified `StartHomeStage.tsx` per user visual feedback: removed the bottom 3-card sample gallery, vertically centered Hero + `PromptComposer` over `DanmakuFieldBackdrop`, retained 1 compact line of 3 quick-sample pills, and wired multi-file upload + session YouTube Data API v3 Key input across Web Studio.
- **Verification**:
  - Notebook rebuild: `.venv\Scripts\python.exe make_notebook.py` -> generated `DanmakuCurve.ipynb`.
  - Full Python offline suite: **173 / 173 passed** (`21.56s`, `.venv\Scripts\python.exe -m pytest tests -q --tb=short --no-header`).
  - Frontend build: `web/` `.\node_modules\.bin\tsc.cmd -b && .\node_modules\.bin\vite.cmd build` (`810ms`, `index.js` `145.39 kB` gzip, `EmotionChart.js` `4.30 kB` gzip, `echarts.js` `199.03 kB` gzip) -> **0 errors**.
  - Headless Chrome CDP (`verify_multitrack_centered_home.mjs`): verified `1440x900` (`heroCenterY: 463/450`, `scrollH: 900`, `backdropVariant: "danmaku-speed"`, `legacyCardCount: 0`, `quickPillCount: 3`, `multiAttr: true`), `1366x768` (`scrollH: 768`, `scrollW: 1366`), Desk transition + ECharts mount, and password-masked memory-only `#modal-youtube-api-key` -> `ALL_CDP_CHECKS_PASSED`, `0` console/page errors.
  - OpenSpec strict validation: **13 / 13 passed** (`openspec validate --all --strict`).

---

## `2026-12-13T02:33:00-06:00` — Interactive Start Home `DanmakuFieldBackdrop` (Preset 1B SPEED + 1A/2A Variants)

- **Files / Scope**: `web/src/components/ui/DanmakuFieldBackdrop.tsx`, `web/src/components/StartHomeStage.tsx`, `web/src/App.tsx`, `HANDOFF.md`, `docs/WORKLOG.md`.
- **Key Changes & Decisions**:
  1. Built zero-dependency high-DPI HTML5 Canvas 2D component `DanmakuFieldBackdrop` supporting three typed variants (`"danmaku-speed"` 1B default, `"danmaku-mono"` 1A, `"ascii-mono"` 2A) with bilingual non-political danmaku/timestamp tokens, smooth cursor wave repulsion + ambient bottom-right corner breathing wave, SPEED retro-pop wave-crest tinting, center radial vignette mask, `prefers-reduced-motion` static frame fallback, and `visibilitychange` pausing.
  2. Mounted full-bleed behind `StartHomeStage.tsx` (`z-0`, content at `z-10`) with `<main className="flex-1 w-full flex flex-col">` in `App.tsx`, ensuring automatic unmount and zero CPU usage once entering the Editing Desk.
- **Verification**:
  - Frontend build: `web/` `.\node_modules\.bin\tsc.cmd -b && .\node_modules\.bin\vite.cmd build` (`index.js` `145.17 kB` gzip, `+2.27 kB`) -> **0 errors**.
  - Offline Python suite: **154 / 154 passed** (`pytest tests -q --tb=short --no-header`).
  - Headless Chrome CDP (`verify_prompt_composer.mjs`, `verify_flexoki_palette.mjs`, and backdrop mount/unmount check): `HOME_BACKDROP` (`mounted: true`, `variant: "danmaku-speed"`, `cw: 1440`, `ch: 843`, `scrollW: 1440`), `DESK_BACKDROP` (`mountedOnDesk: false`), `1440x900` & `1366x768` zero scroll overflow, `0` console/page errors, plus visual inspection of Light & Dark Start Home screenshots.

---

## `2026-12-13T01:05:00-06:00` — Frontend Studio Modularization, Docs Index & YouTube Multi-Track Text RFC

- **Commits**: `8aeaa5c` (`refactor(web): split App.tsx into modular studio components and add YouTube text RFC`) + Track 0 RFC expansion (`docs(rfc): add YouTube live chat replay and dual-track comparison to RFC 0002`), pushed to `origin/main`.
- **Files / Scope**: `web/src/lib/studioHelpers.ts`, `web/src/components/StudioHeader.tsx`, `web/src/components/LeftConfigSidebar.tsx`, `web/src/components/DeskHeader.tsx`, `web/src/components/RightInspectorRail.tsx`, `web/src/App.tsx`, `docs/specs/0002-youtube-text-alignment-rfc.md`, `docs/README.md`, `docs/scaling-roadmap.md`, `HANDOFF.md`, `docs/WORKLOG.md`.
- **Key Changes & Decisions**:
  1. **Zero-Regression `App.tsx` Modularization**: Extracted pure Studio helpers/constants (`DEFAULT_CUSTOM_ROWS`, `TAXONOMY_DISPLAY`, `providerShortName`, `cleanSampleTitle`, `buildSourceKey`, `buildConfigKey`) into `web/src/lib/studioHelpers.ts` and split `App.tsx` (2,475 -> 1,203 lines) into four cohesive layout components (`StudioHeader`, `LeftConfigSidebar`, `DeskHeader`, `RightInspectorRail`), preserving all CSS classes, `data-testid` hooks, refs, and keyboard shortcuts. Root `.py` modules remain untouched during `v1.4.x` to preserve `tests/test_packaging.py` and `make_notebook.py` compatibility.
  2. **YouTube Unified Multi-Track RFC (Livestreams/Premieres + VOD Text)**: Authored and expanded `docs/specs/0002-youtube-text-alignment-rfc.md` (`Draft / RFC`) covering unified Auto-Detect Multi-Track architecture (Track 0 `.live_chat.json` Live Chat Replay + Layers 1–4 Transcript, Timestamped Comments, Untimestamped Wall-clock vs Semantic Alignment, and `heatmap`/Chapters), Synchronous Live Affect vs Asynchronous Post-Stream Reflection comparative CSS research, 2025–2026 datacenter IP-block constraints and dual-track ingestion (YouTube Data API v3 BYO key + local one-command `yt-dlp` / `.live_chat.json` / `.srt` / `.vtt` / `.info.json` upload), the `v2.0` `src/danmakucurve/` packaging blueprint, and an In-Place `v2.0` vs New Repo decision matrix favoring `DanmakuCurve v2.0`.
  3. **Docs Index & Roadmap Consolidation**: Added `docs/README.md` indexing all guides, design/architecture docs, specs, CSS methodology notes, and releases (`v1.0.0`–`v1.4.3`), and refreshed `docs/scaling-roadmap.md` to the `v1.4.3` baseline with a Section 6 pointer to RFC `0002`.
- **Verification**:
  - Frontend build: `web/` `.\node_modules\.bin\tsc.cmd -b && .\node_modules\.bin\vite.cmd build` (`index.js` `142.90 kB` gzip + `echarts.js` `195.16 kB` gzip) -> **0 errors**.
  - Offline suite & OpenSpec: **154 / 154 passed** (`pytest tests -q --tb=short --no-header`), **12 / 12 passed** (`openspec validate --all --strict`).
  - Headless Chrome CDP (`verify_prompt_composer.mjs` & `verify_flexoki_palette.mjs` against freshly built `web/dist`): confirmed `1440x900` (`scrollH: 900`) and `1366x768` (`scrollH: 768`) zero scroll overflow, `PromptComposer` focus/paste/clear in Light & Dark modes, Desk tabs (`comments` / `peaks` / `breakdown`), sidebar & modal controls, `/favicon.svg?v=4` HTTP `200`, and `0` console/page errors.

---

## `2026-12-13T00:16:00-06:00` — Release `v1.4.3` (PyPI OIDC, GitHub Release, Cloudflare Pages & Modal Sync)

- **Commits / Tag**: `fe16d52` (`chore(release): prepare DanmakuCurve v1.4.3`), annotated tag `v1.4.3` (encompassing `279fb85`, `a399c8e`, `d6269be`, `56c172f`, `b4c7120`, `6dfed0d`, `fe16d52`).
- **Release & Deployment Links**:
  - PyPI (`1.4.3` wheel + sdist): https://pypi.org/project/danmakucurve/1.4.3/
  - GitHub Release: https://github.com/alexxhchen-nu/danmakucurve/releases/tag/v1.4.3
  - GitHub Actions CI (`fe16d52`, Python 3.10 / 3.11 / 3.12): `49075479120` (success)
  - PyPI OIDC Trusted Publisher (`v1.4.3`): `49075583852` (success)
  - Modal Cloud Backend: https://alexxhchen-nu--danmakucurve-api-danmakuapiservice-serve.us-east.modal.run (`/api/health` -> `version: "1.4.3"`)
  - Online Studio (Cloudflare Pages): https://danmakucurve-studio.pages.dev
- **Verification**:
  - Offline suite & OpenSpec: **154 / 154 passed** (`pytest tests -q --tb=short --no-header`), **12 / 12 passed** (`openspec validate --all --strict`).
  - Frontend build: `web/` `.\node_modules\.bin\tsc.cmd -b && .\node_modules\.bin\vite.cmd build` (`index.js` `142.08 kB` gzip + `echarts.js` `195.16 kB` gzip) -> **0 errors**.
  - Wheel inspection (`danmakucurve-1.4.3-py3-none-any.whl`): confirmed `taxonomies/*.yaml` (3) and `data/*.xml` (3) bundled.
  - PyPI JSON `https://pypi.org/pypi/danmakucurve/1.4.3/json` -> HTTP `200` (`['bdist_wheel', 'sdist']`); Modal `/api/health` -> HTTP `200` (`version: '1.4.3'`), `/api/presets` -> HTTP `200` (`{'开心': '#f17b1e', '惊讶': '#07a4f6', '感动': '#32b39b', '愤怒': '#f1280a', '无感': '#71717a'}`).

---

## `2026-12-13T00:08:00-06:00` — Composable Start `PromptComposer` (`InputGroup` / `PromptInput` Upgrade)

- **Files / Scope**: `web/src/index.css`, `web/src/components/ui/PromptComposer.tsx`, `web/src/components/StartHomeStage.tsx`, `HANDOFF.md`, `docs/WORKLOG.md`.
- **Key Changes & Decisions**:
  1. Wrapped `:focus-visible` inside `@layer base` in `web/src/index.css` so Tailwind v4 utility overrides (`focus-visible:outline-none`) apply cleanly inside composite controls while preserving default keyboard focus rings on standalone controls.
  2. Created zero-dependency composable primitives in `web/src/components/ui/PromptComposer.tsx` (`PromptComposer`, `PromptComposerAttachmentCard`, `PromptComposerTextarea`, `PromptComposerToolbar`) following the shadcn/ui `InputGroup` + `PromptInput` architecture with `data-slot` container focus rings (`has-[[data-slot=prompt-composer-control]:focus-visible]`), borderless auto-growing `<textarea rows={1}>` (`autoComplete="off"`, `autoCorrect="off"`, `autoCapitalize="none"`, `spellCheck={false}`, `isComposing` IME guard, and inline clear button), eliminating both the sharp inner focus rectangle and Chrome's URL autofill history popup over the toolbar.
  3. Refactored `StartHomeStage.tsx` to use `PromptComposer`, moving the empty-state helper hint neatly below the card and rounding toolbar action pills (`rounded-full`, `role="toolbar"`) while preserving `start-omnibox-input`, `start-ready-strip`, and `start-analyze-btn`.
- **Verification**:
  - Frontend build: `web/` `.\node_modules\.bin\tsc.cmd -b && .\node_modules\.bin\vite.cmd build` (`index.js` `142.08 kB` gzip + `echarts.js` `195.16 kB` gzip) -> **0 errors**.
  - Offline suite: **154 / 154 passed** (`pytest tests -q --tb=short --no-header`).
  - Headless Chrome CDP (`verify_prompt_composer.mjs` & `verify_flexoki_palette.mjs`): real pointer click on `#start-omnibox-input` reports `inputOutlineStyle: "none"`, Light container `borderColor: rgb(17,17,17)` + 4px outer ring, Dark container `borderColor: rgb(250,250,250)`, helper hint below form (`hintBelowForm: true`), long Bilibili URL paste stays on Start Home with `start-ready-strip` & enabled `start-analyze-btn`, clear button resets cleanly, `1440x900` & `1366x768` zero scroll overflow, `0` console/page errors.

---

## `2026-12-12T23:56:00-06:00` — SPEED Retro-Pop High-Contrast Dual-Mode Palette & Brand Emblem Sync

- **Files / Scope**: `web/src/lib/palette.ts`, `web/src/components/CommentInspector.tsx`, `web/public/favicon.svg`, `web/index.html`, `web/src/components/BrandMark.tsx`, `web/src/components/BrandIdentIntro.tsx`, `web/src/App.tsx`, `web/src/defaultPresets.ts`, `web/src/utils/browserDirectAi.ts`, `web/public/demo/*.json`, `taxonomy.py`, `curve.py`, `taxonomies/*.yaml`, `DanmakuCurve.ipynb`, `DESIGN.md`, `docs/studio_preview.png`, `HANDOFF.md`, `docs/WORKLOG.md`.
- **Key Changes & Decisions**:
  1. Adopted the user's SPEED retro-pop swatch family across the full stack (`#f17b1e` Retro Nectarine, `#07a4f6` Fresh Blue, `#32b39b` Turquoise, `#f1280a` Rage Red, `#eab814` Pot of Gold, `#e52484` Pop Magenta, `#6b47ff` Pop Indigo, `#1fb355` Signal Green, `#71717a` Zinc, plus `#e1e8ee` cool gray bar in `curve.py`), paired with bright Dark Studio twins (`#ff9138`, `#33b8ff`, `#5ce0c6`, `#ff5238`, `#f5c428`) while preserving Monochrome B&W UI chrome.
  2. Added `resolveBadgeTextColor()` in `web/src/lib/palette.ts` and wired it into `CommentInspector.tsx` so Light Studio tinted comment pills preserve vibrant `#22` washes while rendering WCAG AA (`>= 5.01:1`) text inks.
  3. Updated `web/public/favicon.svg?v=4`, `<BrandMark />`, and `BrandIdentIntro` to feature the `#f1280a -> #f17b1e -> #f5c428 -> #07a4f6` primary wave with `#5ce0c6` turquoise harmony and Pot of Gold peak beacon, and rebuilt `DanmakuCurve.ipynb` via `make_notebook.py`.
- **Verification**:
  - Offline suite & OpenSpec: **154 / 154 passed** (`pytest tests -q`), **12 / 12 passed** (`openspec validate --all --strict`).
  - Frontend build: `web/` `.\node_modules\.bin\tsc.cmd -b && .\node_modules\.bin\vite.cmd build` (`index.js` `141.01 kB` gzip + `echarts.js` `195.16 kB` gzip, `dist/favicon.svg` present) -> **0 errors**.
  - Headless Chrome CDP (`1440x900` & `1366x768`): `/favicon.svg?v=4` HTTP `200`; `BrandMark` rendered; Start Home waveforms `["#f1280a","#07a4f6","#f17b1e","#32b39b"]`; Light Joy pill `rgb(9,9,11)` on `rgb(241,123,30)`; Dark Joy pill `rgb(9,9,11)` on `rgb(255,145,56)`; Dark Peak badges `rgb(9,9,11)` on `rgb(51,184,255)` & `rgb(92,224,198)`; `0` scroll overflow and `0` console/page errors.

---

## `2026-12-12T23:26:00-06:00` — High-Saturation Dual-Mode Contrast Palette & Website BrandMark / Favicon

- **Files / Scope**: `web/public/favicon.svg`, `web/index.html`, `web/src/components/BrandMark.tsx`, `web/src/components/BrandIdentIntro.tsx`, `web/src/lib/palette.ts`, `web/src/defaultPresets.ts`, `web/public/demo/*.json`, `web/src/utils/browserDirectAi.ts`, `web/src/utils/export.ts`, `web/src/App.tsx`, `taxonomies/*.yaml`, `taxonomy.py`, `curve.py`, `api.py`, `app.py`, `DanmakuCurve.ipynb`, `DESIGN.md`, `docs/studio_preview.png`, `HANDOFF.md`, `docs/WORKLOG.md`.
- **Key Changes & Decisions**:
  1. Upgraded all data visualization series from muted print inks to a high-saturation dual-mode monochrome-contrast palette (`#c24d00` Tangerine / `#007d8a` Electric Cyan-Teal / `#0052e5` Electric Cobalt / `#d41145` Signal Crimson / `#71717a` Crisp Zinc in Light Studio, YAML, and Matplotlib; auto-resolved to `#ff9914` / `#00e5d1` / `#4fa3ff` / `#ff4d79` / `#a1a1aa` in Dark Studio) while keeping WCAG luminance-adapted badge text (`getContrastInk`).
  2. Replaced the generic Lucide `<Activity />` icon and inline monochrome data-URI favicon with a dedicated obsidian multi-wave emblem (`web/public/favicon.svg?v=3` + `web/src/components/BrandMark.tsx`) synced with `BrandIdentIntro`.
- **Verification**:
  - Offline suite & OpenSpec: **154 / 154 passed** (`pytest tests -q`), **12 / 12 passed** (`openspec validate --all --strict`).
  - Frontend build: `web/` `.\node_modules\.bin\tsc.cmd -b && .\node_modules\.bin\vite.cmd build` (`index.js` `140.87 kB` gzip + `echarts.js` `195.16 kB` gzip, `dist/favicon.svg` present) -> **0 errors**.
  - Headless Chrome CDP (`1440x900` & `1366x768`): `/favicon.svg?v=3` HTTP `200`; `BrandMark` rendered; Start Home waveforms `#d41145`/`#007d8a`/`#c24d00`/`#0052e5`; Light Joy pill `rgb(255,255,255)` on `rgb(194,77,0)`; Dark Joy pill `rgb(9,9,11)` on `rgb(255,153,20)`; Dark Peak badges `rgb(9,9,11)` on `rgb(0,229,209)` & `rgb(79,163,255)`; `0` scroll overflow and `0` console/page errors.

---

## `2026-12-12T23:01:00-06:00` — Flexoki Dual-Mode Print Ink Data-Viz Palette (`agy-ANKS`)

- **Files / Scope**: `taxonomies/zh_danmaku_5.yaml`, `taxonomies/en_stream_emotions.yaml`, `taxonomies/classroom_feedback.yaml`, `taxonomy.py`, `curve.py`, `api.py`, `app.py`, `DanmakuCurve.ipynb`, `web/src/lib/palette.ts`, `web/src/defaultPresets.ts`, `web/public/demo/*.json`, `web/src/utils/browserDirectAi.ts`, `web/src/utils/clientCustomScore.ts`, `web/src/utils/export.ts`, `web/src/components/EmotionChart.tsx`, `web/src/components/PeakCards.tsx`, `web/src/components/CommentInspector.tsx`, `web/src/components/EmotionDonutCard.tsx`, `web/src/components/DiscoveryReviewCard.tsx`, `web/src/components/StartHomeStage.tsx`, `web/src/components/BrandIdentIntro.tsx`, `web/src/App.tsx`, `DESIGN.md`, `docs/studio_preview.png`, `HANDOFF.md`, `docs/WORKLOG.md`.
- **Key Changes & Decisions**:
  1. Preserved the Monochrome Black & White UI chrome (`#f8f8f8`/`#ffffff`/`#09090b`/`#121215`/`#fafafa`) and upgraded all data visualization series from Tailwind violet/neon (`#7c3aed`/`#0891b2`/`#db2777`/`#d97706`) to the `agy-ANKS` Flexoki Dual-Mode Print Ink system (`#8e6a00` Ochre, `#1d7870` Teal, `#205ea6` Cobalt, `#af3029` Crimson, `#878580` Neutral in light/YAML/Matplotlib; auto-mapped to Dark 400 `#d0a215`, `#3aa99f`, `#4e92cc`, `#da594e`, `#9f9d96` in Dark Studio). Also neutralized Matplotlib `BAR` (`#ede9fe` -> `#e4e4e7`).
  2. Added `web/src/lib/palette.ts` (`resolveSeriesColor`, `getContrastInk`) so solid colored peak badges, active emotion filter pills, and ECharts peak pins compute WCAG luminance ink (`#09090b` vs `#ffffff`) while keeping custom user-picked colors untouched.
  3. Updated `BrandIdentIntro` light streaks & wave gradients, all 6 static `web/public/demo/*.json` snapshots, `DanmakuCurve.ipynb` (`make_notebook.py`), `DESIGN.md`, and `docs/studio_preview.png`.
- **Verification**:
  - Offline suite & OpenSpec: **154 / 154 passed** (`pytest tests -q`), **12 / 12 passed** (`openspec validate --all --strict`, including `test_r5_docs_and_notebook_sync`).
  - Frontend build: `web/` `.\node_modules\.bin\tsc.cmd -b && .\node_modules\.bin\vite.cmd build` (`vite v8.4.2`, `index.js` `140.44 kB` gzip + `echarts.js` `195.16 kB` gzip) -> **0 errors**.
  - Headless Chrome CDP Flexoki & Contrast Audit (`1440x900` & `1366x768`): `0` legacy `#7c3aed` occurrences; Light Joy pill `rgb(255, 255, 255)` on `rgb(142, 106, 0)`; Dark Joy pill `rgb(9, 9, 11)` on `rgb(208, 162, 21)`; Dark Peak badges `rgb(9, 9, 11)` on `rgb(58, 169, 159)` & `rgb(78, 146, 204)`; monochrome CTAs intact (`17,17,17` / `250,250,250`); `0` scroll overflow and `0` console/page errors.

---

## `2026-12-12T20:15:00-06:00` — High-Contrast Monochrome Black & White Chrome Theme

- **Files / Scope**: `web/src/index.css`, `web/index.html`, `web/src/App.tsx`, `web/src/components/StartHomeStage.tsx`, `web/src/components/DiscoveryReviewCard.tsx`, `web/src/components/BackendModal.tsx`, `web/src/components/EmotionChart.tsx`, `web/src/components/BrandIdentIntro.tsx`, `DESIGN.md`, `docs/studio_preview.png`, `HANDOFF.md`, `docs/WORKLOG.md`.
- **Key Changes & Decisions**:
  1. Switched UI surface & chrome tokens from lavender-purple to high-contrast Monochrome Black & White (`#f8f8f8` / `#ffffff` / `#111111` light; `#09090b` / `#121215` / `#fafafa` dark) and introduced `--accent-ink` (`#ffffff` light / `#09090b` dark) across all `--accent-primary` buttons and toggles so dark-mode CTAs invert cleanly without white-on-white regressions.
  2. Neutralized ECharts chrome (total bars, markArea selection band, `dataZoom` slider, tooltip border, PNG export background) and `BrandIdentIntro` obsidian curtain while keeping all semantic emotion series colors vivid so curves, peaks, and emotion tags contrast sharply.
  3. Updated `DESIGN.md` color tokens and refreshed `docs/studio_preview.png` (`1440x900 @ 2x`).
- **Verification**:
  - Frontend build: `web/` `.\node_modules\.bin\tsc.cmd -b && .\node_modules\.bin\vite.cmd build` (`vite v8.4.2`, `index.js` `139.88 kB` gzip + `echarts.js` `195.16 kB` gzip) -> **0 errors**.
  - Offline suite & OpenSpec: **154 / 154 passed** (`pytest tests -q`), **12 / 12 passed** (`openspec validate --all --strict`).
  - Headless Chrome CDP contrast & visual audit: `rgb(255, 255, 255)` on `rgb(17, 17, 17)` (light CTA), `rgb(9, 9, 11)` on `rgb(250, 250, 250)` (dark CTA & dark modal CTA), `0` overflow on `1440x900` (`900/900`) and `1366x768` (`768/768`), `0` console/page errors.

---

## `2026-12-12T20:00:00-06:00` — Explicit Configure -> Start Analysis Flow & Staged Config Tracking

- **Files / Scope**: `web/src/i18n.ts`, `web/src/components/DiscoveryReviewCard.tsx`, `web/src/components/StartHomeStage.tsx`, `web/src/App.tsx`, `HANDOFF.md`, `docs/WORKLOG.md`.
- **Key Changes & Decisions**:
  1. Stopped all premature analysis auto-triggers on Start Home (`StartHomeStage.tsx`) and Editing Desk sidebar (`App.tsx`): plain `Enter` in URL inputs now blurs cleanly (`Ctrl+Enter` submits explicitly), file selection/drop stages the file without auto-running, and switching emotion modes (`默认情绪` / `自动识别` / `手动`) or dropdown options never auto-runs prematurely.
  2. Added an explicit staged readiness strip (`data-testid="start-ready-strip"`) and labeled `▶ 开始分析` (`data-testid="start-analyze-btn"`) button on Start Home, and tracked analyzed snapshots (`lastAnalyzedKey`, `lastAnalyzedSourceKey`) in `App.tsx` so the always-visible sidebar CTA (`data-testid="sidebar-analyze-btn"`) displays a pending banner (`data-testid="sidebar-pending-banner"`) and adapts between `开始分析`, `按新配置重新分析`, and `重新分析`.
  3. Added `willReanalyze` support to `DiscoveryReviewCard.tsx`: shows `保存词表配置` (closing without running) when staging a new source or configuring on Start Home, and `保存并更新曲线` only when editing categories on the active displayed result.
- **Verification**:
  - Frontend build: `web/` `.\node_modules\.bin\tsc.cmd -b && .\node_modules\.bin\vite.cmd build` (`vite v8.4.2`, `index.js` `139.94 kB` gzip + `echarts.js` `195.16 kB` gzip) -> **0 errors**.
  - Offline suite & OpenSpec: **154 / 154 passed** (`pytest tests -q`), **12 / 12 passed** (`openspec validate --all --strict`).
  - Headless Chrome CDP (`1440x900` & `1366x768`): Start Home plain-`Enter` & modal save keep user on Start Home with readiness strip + `开始分析` CTA; Editing Desk preserves zero scroll (`900/900`, `768/768`); staging new Bilibili URL or switching emotion mode displays pending banner + contextual CTA (`开始分析` / `按新配置重新分析`); `0` console/page errors.

---

## `2026-12-12T19:30:00-06:00` — Release `v1.4.2` Live on PyPI (OIDC) & GitHub Releases

- **Release Commit & Tag**: `c7e65aa` / annotated tag `v1.4.2` (includes `efdb668`, `f04fc46`, `dd6018e`, `634e735`)
- **Live URLs**:
  - PyPI: https://pypi.org/project/danmakucurve/1.4.2/ (`HTTP 200` on `/pypi/danmakucurve/1.4.2/json`, 2 distributions: wheel + sdist, GitHub Actions run `49051181594`)
  - GitHub Release: https://github.com/alexxhchen-nu/danmakucurve/releases/tag/v1.4.2
  - Online Studio: https://danmakucurve-studio.pages.dev (backed by Modal `https://alexxhchen-nu--danmakucurve-api-danmakuapiservice-serve.us-east.modal.run`)
- **Files / Scope**: `pyproject.toml`, `CITATION.cff`, `manifest.py`, `web/package.json`, `web/package-lock.json`, `DanmakuCurve.ipynb`, `docs/releases/v1.4.2.md`, `AGENTS.md`, `HANDOFF.md`, `docs/WORKLOG.md`.
- **Verification**:
  - Offline suite: **154 / 154 passed** (`.venv\Scripts\python.exe -m pytest tests -q --tb=short --no-header`).
  - OpenSpec strict validation: **12 / 12 passed** (`openspec validate --all --strict`).
  - Frontend build: `web/` `tsc.cmd -b && vite.cmd build` -> **0 errors** (`index.js` `138.74 kB` gzip + `echarts.js` `195.16 kB` gzip).
  - Wheel build (`uv build --wheel`): `danmakucurve-1.4.2-py3-none-any.whl` verified to include all `taxonomies/*.yaml` and `data/*.xml` bundled assets.
  - GitHub Actions CI (`49051080614`): Python 3.10 / 3.11 / 3.12 passed on `c7e65aa`.
  - PyPI Trusted Publisher OIDC (`49051181594`): completed in 59s (`https://pypi.org/pypi/danmakucurve/1.4.2/json` -> `HTTP 200`).

---

## `2026-12-12T10:15:00-06:00` — Category Config Modal Popup & Zero-Scroll 3-Tab Editing Desk

- **Files / Scope**: `web/src/App.tsx`, `web/src/components/DiscoveryReviewCard.tsx`, `web/src/components/PeakCards.tsx`, `web/src/components/EmotionChart.tsx`, `web/src/components/CommentInspector.tsx`, `web/src/i18n.ts`, `docs/studio_preview.png`, `HANDOFF.md`, `docs/WORKLOG.md`.
- **Key Changes & Decisions**:
  1. Converted `DiscoveryReviewCard` into a centered animated modal popup (`open`, `onClose`, Escape + backdrop close, sticky header/footer, scrollable category list) reused by both auto-discovered and manual `__custom__` flows so editing categories keeps the timeline stationary behind the backdrop.
  2. Relocated full `PeakCards` into a 3rd tab (`高光` / `Peaks`) inside the sticky right inspector rail (with a matching `Flame` quick-open icon in the collapsed `56px` right icon rail), keeping compact sparsity warnings visible in the main column.
  3. Added a 1-line Peak Quick-Jump Strip (`#1` / `#2` / `#3` compact start-timestamp pills + `详情 >`) above `EmotionChart` and locked desktop (`xl+`) workspace height (`xl:h-[calc(100vh-88px)]`) with flex-growing `EmotionChart` and `CommentInspector` comment lists.
- **Verification**:
  - Frontend build: `web/` `.\node_modules\.bin\tsc.cmd -b && .\node_modules\.bin\vite.cmd build` (`vite v8.4.2`, `index.js` `138.74 kB` gzip + async `echarts.js` `195.16 kB` gzip) -> **0 errors**.
  - Offline suite: **154 / 154 passed** (`.venv\Scripts\python.exe -m pytest tests -q --tb=short --no-header`).
  - OpenSpec strict validation: **12 / 12 passed** (`openspec validate --all --strict`).
  - Headless Chrome CDP (`1366x768`, `1440x900` Light/Dark, `390x844` Mobile): **0 vertical/horizontal overflow** on desktop (`768/768` and `900/900`), peak strip unclipped (`431/431`), chart `top: 232px` stationary on modal open and tab switch, peak card click filters comments (`已选时段: 01:10`), left/right collapse expands canvas to `1210px`, mobile `0` horizontal overflow (`390/390`).

---

## `2026-12-12T09:40:00-06:00` — Live Modal Cloud Deployment + FastEmbed Multilingual Model Fix + Studio Default Connection

- **Live Modal Endpoint**: `https://alexxhchen-nu--danmakucurve-api-danmakuapiservice-serve.us-east.modal.run` (`alexxhchen-nu`, CPU memory snapshot)
- **Files / Scope**: `discover.py`, `modal_app.py`, `Dockerfile`, `DanmakuCurve.ipynb`, `tests/test_discover.py`, `web/src/apiClient.ts`, `README.md`, `HANDOFF.md`, `docs/WORKLOG.md`.
- **Key Changes & Decisions**:
  1. Caught and fixed two pre-deploy issues in `modal_app.py` and `discover.py`: `warm_memory_snapshot` passed full HF ID `"BAAI/bge-small-zh-v1.5"` instead of whitelisted key `"zh"`, and `fastembed 0.9.1` dropped `intfloat/multilingual-e5-small`. Switched multilingual spec to `sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2`, added `test_modal_app_snapshot_uses_whitelisted_embedder_key`, and rebuilt `DanmakuCurve.ipynb`.
  2. Verified `uvx --from "danmakucurve[api,discover]==1.4.1" danmakucurve-api` locally in a clean no-proxy environment (`/api/health`, PNA `OPTIONS` preflight `200`, live Bilibili `BV1614y197xJ` `1200` comments, FastEmbed `semantic` `/api/discover`).
  3. Deployed `modal_app.py` to Modal (`21.1s`), verified all 5 live endpoints (`200` on `/api/health`, `/api/presets`, CORS for `danmakucurve-studio.pages.dev`, `semantic` `/api/discover`, and live Bilibili `BV1614y197xJ` `1200` comments), and wired `DEFAULT_PUBLIC_API_BASE` in `web/src/apiClient.ts`.
- **Verification**:
  - Offline suite: **154 / 154 passed** (`.venv\Scripts\python.exe -m pytest tests -q --tb=short --no-header`)
  - Frontend build: `web/` `tsc -b && vite build` -> **0 errors**
  - OpenSpec strict validation: **12 / 12 passed** (`openspec validate --all --strict`)

---

## `2026-12-12T07:45:00-06:00` — Analysis Results Editing Desk Redesign + Symmetric Collapsible Rails + README Credits

- **Commits**: `efdb668` (Variation C Editing Desk) + follow-up commit (symmetric `[` / `]` collapsible rails, `docs/studio_preview.png`, `README.md` credits, continuity logs)
- **Files / Scope**: `web/src/App.tsx`, `web/src/index.css`, `web/src/i18n.ts`, `web/src/components/EmotionChart.tsx`, `web/src/components/EmotionDonutCard.tsx`, `web/src/components/PeakCards.tsx`, `web/src/components/CommentInspector.tsx`, `docs/studio_preview.png`, `README.md`, `HANDOFF.md`, `docs/WORKLOG.md`.
- **Key Changes & Decisions**:
  1. Ran Mobbin Explore across web analytics workspaces (`Mixpanel`, `Steep`, `Vimeo`) and shipped Variation C (`efdb668`): replaced duplicated top mode pills and 4 detached KPI boxes with a compact Desk Header (inline metrics, clickable peak button, and unified `Export` menu for PNG/CSV/JSON), relocated `EmotionDonutCard` + docked `CommentInspector` into a sticky right-hand two-tab rail (`弹幕原文` | `情绪构成`), and synced `EmotionChart` / `PeakCards` clicks directly to the adjacent inspector.
  2. Added symmetric collapsible behavior to both left (`[`) and right (`]`) panels across desktop (`56px` icon rails via `.studio-grid` / `.desk-grid` transitions) and mobile (`1`-line compact collapse bars), with automatic right-rail expansion when clicking any curve bin or peak card.
  3. Refreshed `docs/studio_preview.png` (`1440x900 @ 2x`) and updated `README.md` with current test counts (`153`), Studio Editing Desk instructions, and bilingual Open-Source & Research Acknowledgments.
- **Verification**:
  - Frontend production build: `web/` `tsc -b && vite build` (`vite v8.4.2`, `index.js` `137.74 kB` gzip + `echarts.js` `195.16 kB` gzip) -> **0 errors**
  - Local offline suite: **153 / 153 passed** (`.venv\Scripts\python.exe -m pytest tests -q --tb=short --no-header`)
  - OpenSpec strict validation: **12 / 12 passed** (`openspec validate --all --strict`)
  - Headless Chrome verification: Desktop (`1440x900`, Light & Dark) and Mobile (`390x844`) **0 horizontal overflow**, ECharts canvas expands smoothly (`628px` -> `932px` -> `1206px`), peak click auto-expands right inspector with `139` filtered comments.

---

## `2026-12-08T17:24:00-06:00` — Release `v1.4.1` Live on PyPI (OIDC) & GitHub Releases + PNA CORS Learning

- **Release Commit & Tag**: `bd4c9cd` / annotated tag `v1.4.1` (includes `29f8217` and `bd0a37d`)
- **Live Links**:
  - PyPI: https://pypi.org/project/danmakucurve/1.4.1/ (`HTTP 200`, GitHub Actions run `48186083897`)
  - GitHub Release: https://github.com/alexxhchen-nu/danmakucurve/releases/tag/v1.4.1
  - Online Studio: https://danmakucurve-studio.pages.dev
- **Files / Scope**: `pyproject.toml`, `CITATION.cff`, `manifest.py`, `DanmakuCurve.ipynb`, `docs/releases/v1.4.1.md`, `web/package.json`, `web/package-lock.json`, `.compound-engineering/artifacts/solutions/integration-issues/starlette-cors-private-network-access-400.md`, `AGENTS.md`, `HANDOFF.md`, `docs/WORKLOG.md`.
- **Key Changes & Decisions**:
  1. Shipped `BackendModal.tsx` redesign (`29f8217`: left category rail, provider dropdown, top-right primary Save, collapsible custom HTTP headers) and Private Network Access CORS + local port auto-probe (`bd0a37d`: signature-checked `allow_private_network=True` on Starlette `CORSMiddleware`, HTTP middleware header fallback, `test_private_network_access_preflight`, `8000` -> `8765` -> `8766` auto-probe, and 1-click `uvx` launch command card).
  2. Captured the verified Starlette PNA `400` preflight lesson via `ce-compound` (`mode:non-interactive depth:lightweight`) at `.compound-engineering/artifacts/solutions/integration-issues/starlette-cors-private-network-access-400.md` and validated frontmatter + doc claims cleanly.
- **Verification**:
  - Local offline suite: **153 / 153 passed** (`.venv\Scripts\python.exe -m pytest tests -q --tb=short --no-header`)
  - OpenSpec strict validation: **12 / 12 passed** (`openspec validate --all --strict`)
  - Frontend production build & audit: `web/` `tsc -b && vite build` (`vite v8.4.2`, `index.js` `135.89 kB` gzip + async `echarts.js` `195.16 kB` gzip) -> **0 errors**; `npm audit --omit=dev` -> **0 vulnerabilities**
  - GitHub Actions CI (`48185877460`): Python 3.10, 3.11, 3.12 green
  - PyPI Trusted Publisher OIDC (`48186083897`): published in 52s (`https://pypi.org/pypi/danmakucurve/1.4.1/json` -> `HTTP 200`)

---

## `2026-12-08T13:45:00-06:00` — Release `v1.4.0` Live on PyPI (OIDC) & GitHub Releases + Frontend Stack Upgrade

- **Release Commit & Tag**: `d0ff36a` / annotated tag `v1.4.0`
- **Live Links**:
  - PyPI: https://pypi.org/project/danmakucurve/1.4.0/ (`HTTP 200`, GitHub Actions run `48145088478`)
  - GitHub Release: https://github.com/alexxhchen-nu/danmakucurve/releases/tag/v1.4.0
  - Online Studio: https://danmakucurve-studio.pages.dev
- **Files / Scope**: `pyproject.toml`, `CITATION.cff`, `manifest.py`, `DanmakuCurve.ipynb`, `docs/releases/v1.4.0.md`, `web/package.json`, `web/package-lock.json`, `AGENTS.md`, `HANDOFF.md`, `docs/WORKLOG.md`.
- **Key Changes & Decisions**:
  1. Upgraded all 6 major `web/` dependencies (`echarts` `5.6.0 → 6.1.0` fixing `GHSA-fgmj-fm8m-jvvx`, `lucide-react` `0.475.0 → 1.89.0`, `motion` `14.14.0 → 15.0.2`, `vite` `6.4.6 → 8.4.2`, `@vitejs/plugin-react` `4.7.0 → 6.3.1`, `typescript` `5.9.3 → 7.0.2`, plus `tailwindcss` `4.3.5`), eliminating the only production npm audit vulnerability.
  2. Synchronized `v1.4.0` across `pyproject.toml`, `CITATION.cff`, `manifest.py`, `web/package.json`, and rebuilt `DanmakuCurve.ipynb` with bilingual `docs/releases/v1.4.0.md`, rolling up universal any-endpoint adapter (`e806c8c`), start-home launchpad (`c2153b2`), Motion brand ident + pure affective discovery (`461051b`), and Compound Engineering setup (`a450d9f`).
- **Verification**:
  - Local offline suite: **152 / 152 passed** (`.venv\Scripts\python.exe -m pytest tests -q`)
  - OpenSpec strict validation: **12 / 12 passed** (`openspec validate --all --strict`)
  - Frontend production build & audit: `web/` `tsc -b && vite build` (`vite v8.4.2` in 1.47s) -> **0 errors**; `npm audit --omit=dev` -> **0 vulnerabilities**
  - GitHub Actions CI (`48144843080`): Python 3.10, 3.11, 3.12 green
  - PyPI Trusted Publisher OIDC (`48145088478`): published in 1m8s (`https://pypi.org/pypi/danmakucurve/1.4.0/json` -> `HTTP 200`)

---

## `2026-12-08T12:05:00-06:00` — Commit Motion Brand Ident + Pure Affective Discovery (`461051b`) & Compound Engineering Setup

- **Feature Commit**: `461051b` (`feat(discover,web): add Motion brand ident, pure affective emotion discovery, and 3-option UI`)
- **Files / Scope**: `.compound-engineering/config.yaml`, `.compound-engineering/config.example.yaml`, `.gitignore`, `AGENTS.md`, `CODING_STANDARDS.md`, `REVIEW.md`, `HANDOFF.md`, `docs/WORKLOG.md`.
- **Key Changes & Decisions**:
  1. Verified and committed the pre-existing uncommitted feature draft (`461051b`, 18 files): Motion + View Transitions opening brand ident, GoEmotions × Cowen & Keltner × DLUT pure emotion discovery, 3-option emotion selector UI, regenerated demo snapshots, and synced `DanmakuCurve.ipynb`.
  2. Configured Compound Engineering (`/ce-setup`): created `.compound-engineering/config.yaml` (`docs_root: .compound-engineering/artifacts`) and `config.example.yaml`, gitignored `.context/compound-engineering/`, drafted root `CODING_STANDARDS.md` (14 rules from `10` fix commits, `AGENTS.md`, and `docs/WORKLOG.md`) and `REVIEW.md` (`@CODING_STANDARDS.md`), and updated `AGENTS.md` with the `.compound-engineering/artifacts/solutions/` knowledge-store entry, review-doc pointers, automatic `ce-compound` directive, and `ce-noslop` chat-register directive.
- **Verification**:
  - `.venv\Scripts\python.exe -m pytest tests -q` -> **152 passed**
  - `web/` `mise x -- npm ci && mise x -- npm run build` (`tsc -b && vite build`) -> **passed** (`dist/assets/echarts-*.js` `182.21 kB` gzip, `dist/assets/index-*.js` `172.62 kB` gzip)
  - `openspec validate --all --strict` -> **12 / 12 passed**
  - `check-health` -> **Project config healthy (`0` project issues)**

---

## `2026-12-03T22:14:00-06:00` — Motion + View Transitions Brand Ident & GoEmotions × DLUT Pure Emotion Discovery + 3-Option UI

- **Parent Commit**: `c2153b2` (committed as `461051b`)
- **Files / Scope**: `discover.py`, `DanmakuCurve.ipynb`, `tests/test_discover.py`, `DESIGN.md`, `web/package.json`, `web/public/demo/discover_*.json`, `web/src/lib/motion.ts`, `web/src/components/BrandIdentIntro.tsx`, `web/src/components/StartHomeStage.tsx`, `web/src/utils/browserDirectAi.ts`, `web/src/i18n.ts`, `web/src/index.css`, `web/src/App.tsx`, `HANDOFF.md`, `docs/WORKLOG.md`.
- **Key Changes & Decisions**:
  1. **Framework-Backed Opening Brand Ident (`motion/react` + `oil-motion-effect` + View Transitions API)**: Upgraded `BrandIdentIntro.tsx` to use official `motion` (`MotionConfig reducedMotion="user"`, `AnimatePresence`, `motion.*` SVG path drawing) + `oil-motion-effect` `spring.mjs` tokens (`web/src/lib/motion.ts`: `springs.glide` / `springs.pop`) + Browser View Transitions API (`document.startViewTransition` with `view-transition-name: dc-brand-emblem` shared-element handoff to the top-left header emblem).
  2. **Pure Affective Ontology Self-Detection (GoEmotions × Cowen & Keltner × DLUT Chinese Emotion Ontology)**: Eliminated all non-emotion noun/entity clusters (`热议XX`, `Topic: XX`, food/music subject nouns) across `discover.py` (`rule`, `semantic`, and `openai` engines) and `browserDirectAi.ts`. Replaced unconstrained noun-NMF with Zero-Shot Affective Prototype Selection over a 13-class Chinese / 10-class English fine-grained emotion bank grounded in GoEmotions (ACL 2020), Cowen & Keltner (PNAS 2017), and DLUT 21-class Chinese Emotion Ontology, regenerated `web/public/demo/discover_*.json`, and rebuilt `DanmakuCurve.ipynb`.
  3. **Strictly 3 Emotion Classification Modes**: Simplified every selector and segmented bar across `StartHomeStage.tsx` and `App.tsx` to ONLY 3 clear options: `默认情绪` (`zh_danmaku_5`), `自动识别` (`__auto__`), and `手动` (`__custom__`).
- **Verification**:
  - `npx @google/design.md lint DESIGN.md` -> **passed (exit 0)**
  - `.venv\Scripts\python.exe -m pytest tests -q` -> **152 passed**
  - `web/` `npm run build` (`tsc -b && vite build`) -> **passed (0 warnings)**
  - `chrome-devtools-headless` Desktop (`1440x900`) & Mobile (`390x844`) + Lighthouse -> **Accessibility 100, Best Practices 100, SEO 100, Agentic Browsing 100 (0 failed audits)**.

---

## `2026-12-03T17:30:00-06:00` — Start-Only Launchpad Redesign (Intercom × Midjourney) + `DESIGN.md` & Full A11y Audit

- **Parent Commit**: `e806c8c` -> pushed as `c2153b2`
- **Files / Scope**: `DESIGN.md`, `web/index.html`, `web/src/index.css`, `web/src/App.tsx`, `web/src/components/StartHomeStage.tsx`, `HANDOFF.md`, `docs/WORKLOG.md`.
- **Key Changes & Decisions**:
  - Redesigned **only the initial start home stage** (`isStartHome = !result && !loading && !discoveryReviewOpen && !error`) inspired by Mobbin references **Intercom** (`0ca610f9-9ac3-417d-9ac8-94cc008480b6`) and **Midjourney** (`f4a3aff7-2e92-4bf4-a298-b021712182c1`): replaced the duplicate sample list + static purple banner with a calm centered prompt (`从哪条视频开始？` / `Where shall we start?`), a unified URL/BV + drag-and-drop file omnibox (`上传文件`, `[通用五情绪 | 自动话题]`, inline `选项` parameters tray, circular `↑` submit), and a 3-card live SVG waveform gallery (`MiniCurvePreview` rendered from real `/demo/*.json` + `/demo/discover_*.json`).
  - Strictly preserved the full two-column Studio workspace (`aside` + `EmotionDonutCard` + `EmotionChart` + `PeakCards` + `CommentInspector`) the moment an analysis runs or opens, with clicking `DanmakuCurve` in the top-left returning to Start Home anytime.
  - Authored `DESIGN.md` following `google-labs-code/design.md` and upgraded `--text-muted` WCAG AA contrast (`> 5.4:1`), `48x48` mobile touch targets, accessible button naming (`0` `label-content-name-mismatch` warnings), meta description, and inline SVG favicon.
- **Verification**:
  - `npx @google/design.md lint DESIGN.md` -> **passed (exit 0)**
  - `.venv\Scripts\python.exe -m pytest tests -q` -> **152 passed**
  - `web/` `npm run build` (`tsc -b && vite build`) -> **passed (0 warnings)**
  - `chrome-devtools-headless` Lighthouse (`1440x900` Desktop & `390x844` Mobile) -> **Accessibility 100, Best Practices 100, SEO 100, Agentic Browsing 100 (0 failed audits)**; `390x844` viewport `hasHorizontalOverflow: false`, `undersized (<48x48): []`.

---

## `2026-12-03T15:45:00-06:00` — Universal Any-Endpoint Connection Engine (OpenAI / Anthropic / Ollama / Azure / Modal Proxy / Custom Headers)

- **Parent Commit**: `ba24676`
- **Files / Scope**: `discover.py`, `api.py`, `modal_app.py`, `DanmakuCurve.ipynb`, `docs/web-deploy.md`, `tests/test_api.py`, `web/src/apiClient.ts`, `web/src/utils/browserDirectAi.ts`, `web/src/components/BackendModal.tsx`, `web/src/App.tsx`.
- **Key Changes & Decisions**:
  - Replaced separate provider silos with a single **Universal Model & Compute Connection** screen (`BackendModal.tsx`) and unified multi-protocol adapter (`resolve_universal_endpoint`, `call_universal_llm`, `list_universal_models` in Python + `resolveUniversalBrowserSpec` in TypeScript) so literally any endpoint a user brings runs seamlessly.
  - Supports 18 quick-fill presets (`DeepSeek`, `Gemini`, `Claude`, `OpenAI`, `OpenRouter`, `硅基流动`, `阿里百炼`, `火山豆包`, `智谱 GLM`, `Kimi`, `Hugging Face`, `Groq`, `Together`, `Modal`, `RunPod`, `Ollama`, `LM Studio`, `Local Backend`) PLUS arbitrary URLs, key-prefix auto-inference (`sk-ant-...`, `AIza...`, `hf_...`, `gsk_...`, `sk-or-...`, `fw_...`, `csk-...`), keyless localhost (`Ollama` / `LM Studio` with `/api/tags` auto-fallback), Anthropic `/v1/messages` (`x-api-key` + `anthropic-version`), Azure `api-key`, Modal Proxy Auth (`wk-...` + `ws-...` auto-joining + `MODAL_REQUIRE_PROXY_AUTH=1` server lock), and arbitrary custom HTTP headers (stripping forbidden hop-by-hop headers).
- **Verification**: `.venv\Scripts\python.exe -m pytest tests -q` (**152 passed**), `web/` `npm run build` (`tsc -b && vite build` zero warnings).

---

## `2026-12-03T08:21:00-06:00` — Release `v1.3.0` Live on PyPI (OIDC), GitHub Releases & Cloudflare Pages

- **Release Commit & Tag**: `4898fe9` / annotated tag `v1.3.0`
- **Live Links**:
  - PyPI: https://pypi.org/project/danmakucurve/1.3.0/ (`HTTP 200`, GitHub Actions run `47071440003`)
  - GitHub Release: https://github.com/alexxhchen-nu/danmakucurve/releases/tag/v1.3.0
  - Online Studio: https://danmakucurve-studio.pages.dev
- **Files / Scope**: `pyproject.toml`, `CITATION.cff`, `manifest.py`, `web/package.json`, `DanmakuCurve.ipynb`, `docs/releases/v1.3.0.md`, `AGENTS.md`, `HANDOFF.md`, `docs/WORKLOG.md`.
- **Verification**:
  - Local offline suite: **151 / 151 passed** (`.venv\Scripts\python.exe -m pytest tests -q` in 22.51s)
  - OpenSpec strict validation: **12 / 12 passed** (`openspec validate --all --strict`)
  - Wheel verification: `danmakucurve-1.3.0-py3-none-any.whl` (32 entries including `discover.py`, `api.py`, `taxonomies/*.yaml`, `data/*.xml`)
  - GitHub Actions CI (`47071237064`): Python 3.10, 3.11, 3.12 green in 38s
  - PyPI Trusted Publisher OIDC (`47071440003`): published in 1m7s (`https://pypi.org/pypi/danmakucurve/1.3.0/json` -> `HTTP 200`)

---

## `2026-12-03T02:53:00-06:00` — ECharts Tree-Shaken Async Lazy Chunking (`-76%` Cold Bundle) & Interactive Emotion Template Detail Card

- **Parent Commit**: `617126e` (CI green on `main` in 47s; Cloudflare Pages HTTP 200)
- **Files / Scope**: `web/src/components/EmotionChart.tsx`, `web/src/App.tsx`, `web/vite.config.ts`, `HANDOFF.md`, `docs/WORKLOG.md`.
- **Key Changes & Decisions**:
  - Completed both remaining UI backlog items from `HANDOFF.md`: migrated `EmotionChart.tsx` from `import * as echarts from "echarts"` to modular `echarts/core` (`LineChart`, `BarChart`, `Grid`, `Tooltip`, `Legend`, `DataZoom`, `MarkPoint`, `MarkArea`, `CanvasRenderer`) and wrapped `EmotionChart` in `React.lazy` + `<Suspense>` with a dedicated `echarts` Rollup chunk — shrinking cold initial JS from `458.65 kB` gzip down to `110.69 kB` gzip (`-76%`) and total app payload from `458 kB` to `296 kB` gzip with zero Vite chunk warnings.
  - Replaced the slow browser `title` attribute on preset taxonomy pills with an instant interactive hover/tap detail card displaying each category's plain description and example danmaku chips.
- **Verification**: `web/` `npm run build` (`tsc -b && vite build` zero warnings in 5.3s).

---

## `2026-12-03T02:41:00-06:00` — Intuitive 3-Tab AI Key / Serverless GPU / Service UI, Browser-Direct AI & Modal GPU/Secret Support

- **Files / Scope**: `api.py`, `modal_app.py`, `Dockerfile`, `.github/workflows/deploy-api.yml`, `launch_web.bat`, `launch_web.command`, `pyproject.toml`, `discover.py`, `DanmakuCurve.ipynb`, `docs/specs/0001-dynamic-category-discovery.md`, `docs/web-deploy.md`, `tests/test_api.py`, `tests/test_discover.py`, `web/package.json`, `web/vite.config.ts`, `web/src/apiClient.ts`, `web/src/App.tsx`, `web/src/types.ts`, `web/src/utils/clientCustomScore.ts`, `web/src/utils/browserDirectAi.ts`, `web/src/components/BackendModal.tsx`, `web/src/components/DiscoveryReviewCard.tsx`, `web/src/components/EmotionDonutCard.tsx`, `web/src/components/PeakCards.tsx`.
- **Key Changes & Decisions**:
  - Consolidated all compute/AI settings into a single intuitive 3-tab visual dialog (`BackendModal.tsx`: `AI 密钥` / `无服务器显卡` / `B 站与后端`) with 1-click provider presets (`DeepSeek`, `Gemini`, `硅基流动`, `OpenRouter`, `OpenAI`, `Modal GPU`, `RunPod Serverless`, `Together GPU`, `Groq`), key-portal shortcuts, and an always-visible 3-button `AI 与算力` bar right on the left sidebar — eliminating the duplicated nested forms inside `更多选项`.
  - Added zero-dependency `web/src/utils/browserDirectAi.ts` so visitors on static Cloudflare Pages can use their configured API Key or Serverless GPU endpoint (and upload `.xml`/`.csv`/`.json`/`.jsonl` files) directly in the browser even when no Python backend is connected, while automatically routing through FastAPI (`api.py`) when Modal/Colab/Local is connected.
  - Added `MODAL_GPU` on-demand Serverless GPU support (`T4`/`L4` + GPU memory snapshots) and `MODAL_SECRET_NAME` / `DANMAKUCURVE_LLM_API_KEY` server-side secret fallback alongside per-IP rate limiting (`429`) and comment caps (`413`).
- **Verification**: `.venv\Scripts\python.exe -m pytest tests -q` (**151 passed**), `openspec validate --all --strict` (**12/12 passed**), `web/` `npm run build` (`tsc -b && vite build` clean, `458.65 kB` gzip).

---

## `2026-12-02T22:47:00-06:00` — Spec `0001` Semantic Dynamic Discovery (`FastEmbed` + Keyword NMF + `Transformers.js` Worker + Colab GPU Tunnel)

- **Files / Scope**: `docs/specs/0001-dynamic-category-discovery.md`, `docs/dynamic-discovery-flow.html`, `discover.py`, `cache.py`, `label.py`, `run.py`, `api.py`, `pyproject.toml`, `make_notebook.py`, `DanmakuCurve.ipynb`, `docs/web-deploy.md`, `tests/test_discover.py`, `tests/test_api.py`, `web/package.json`, `web/vite.config.ts`, `web/src/workers/semanticWorker.ts`, `web/src/utils/semanticClient.ts`, `web/src/utils/danmakuLexicon.ts`, `web/src/utils/export.ts`, `web/src/components/DiscoveryReviewCard.tsx`, `web/src/components/BackendModal.tsx`, `web/src/components/EmotionDonutCard.tsx`, `web/src/App.tsx`.
- **Key Changes & Decisions**:
  - Designed and independently cross-checked `docs/specs/0001-dynamic-category-discovery.md` (`Status: Accepted`), eliminating `turftopic`/`PyTorch`/`Numba` bloat in favor of `fastembed` ONNX (`BAAI/bge-small-zh-v1.5` & `intfloat/multilingual-e5-small`, auto-detecting `CUDAExecutionProvider` on Colab GPU) + `scikit-learn`/NumPy contextual keyword NMF (`init="nndsvd", random_state=42`).
  - Implemented per-model calibrated prototype soft probabilities (`score_corpus_semantic`) with an order-preserving logistic margin gate (`argmax(probs) == label`, `sum(probs) == 1.0`), SQLite `embedding_cache` (`float16` prefix-isolated SHA-256 keys, 450-row chunking, 200k-row eviction), and CSV formula-injection escaping (`_sanitize_csv_text` & `escapeSpreadsheetCell`).
  - Built `@huggingface/transformers` Web Worker (`semanticWorker.ts`, `WebGPU fp16` / `WASM q8`, aliased to `transformers.min.js` in `vite.config.ts` so every `web/dist` asset stays `< 1.4 MB` under Cloudflare Pages' `25 MiB` cap) supporting zero-backend local `.xml`/`.csv`/`.jsonl`/`.json` uploads and live semantic re-scanning.
  - Upgraded `make_notebook.py` & `DanmakuCurve.ipynb` with 1-click Colab GPU semantic category discovery, bundled `api.py` + `data/*.xml`, and Cell ⑤ (`cloudflared` Quick Tunnel) to power the online Studio directly from free Google Colab T4 GPUs.
- **Verification**: `.venv\Scripts\python.exe -m pytest tests -v` (**149 passed** in 28.52s), `openspec validate --all --strict` (**12/12 passed**), `web/` `npm run build` (`tsc -b && vite build` clean in 9.84s), `docs/dynamic-discovery-flow.html` (`self_check.py` OK, `verify_geometry.py` 0 findings).

---

## `2026-12-02T20:15:00-06:00` — Two-Stage Dynamic Category Auto-Discovery (`discover.py` + FastAPI + Studio UI)

- **Files / Scope**: `discover.py`, `api.py`, `run.py`, `pyproject.toml`, `make_notebook.py`, `DanmakuCurve.ipynb`, `openspec/specs/taxonomy-config/spec.md`, `tests/test_discover.py`, `tests/test_api.py`, `web/public/demo/discover_*.json`, `web/src/` (`DiscoveryReviewCard.tsx`, `clientCustomScore.ts`, `App.tsx`, `apiClient.ts`, `types.ts`, `i18n.ts`, `export.ts`).
- **Key Changes & Decisions**:
  - Built `discover.py` implementing Stage 1 corpus-adaptive category discovery: offline mode combines multi-facet reaction triggers, `jieba.posseg` salient noun/entity topic synthesis, spam filtering, and greedy set-cover selection; `openai` mode performs stratified timeline comment sampling via `/chat/completions` with SSRF host validation and zero API key persistence.
  - Added CLI flags `--discover-taxonomy`, `--discover-max-categories`, `--discover-only`, and `--discover-out` to `run.py`, plus `POST /api/discover` to `api.py`.
  - Built `DiscoveryReviewCard.tsx` in the Studio Web UI (Simple & Researcher modes) showing estimated hit counts, real danmaku quotes, editable labels/descriptions/keywords/colors, 1-click YAML export, and `Confirm & Generate Curve`, backed by pre-computed `web/public/demo/discover_*.json` and `rescoreDemoSnapshot` so Cloudflare Pages Demo Mode also supports full two-stage interactive editing offline.
- **Verification**: `.venv\Scripts\python.exe -m pytest tests -q` (**144 passed** in 28.11s), `openspec validate --all --strict` (**12/12 passed**), `web/` `tsc -b && vite build` clean (18.78s), `DanmakuCurve.ipynb` rebuilt & verified in sync.

---

## `2026-12-02T19:49:00-06:00` — Brand Violet Unification & Refreshed README

- **Commit**: `f7fbb89`
- **Files / Scope**: `README.md`, `docs/studio_preview.png`, `web/src/index.css`, `web/src/components/EmotionChart.tsx`.
- **Key Changes & Decisions**:
  - Restored the iconic purple ASCII-line `docs/banner-light.svg` / `docs/banner-dark.svg` banners and unified both the Cloudflare Pages Studio Web UI (`#7C3AED` light / `#110E1A` obsidian dark) and `README.md` badges/Mermaid/screenshots around DanmakuCurve's signature violet palette.
  - Streamlined `README.md` with a live zero-config Studio CTA, fresh purple `docs/studio_preview.png`, and deduplicated Quick Start tracks while preserving all bilingual anchors.
- **Verification**: `web/` `tsc -b && vite build` clean (10.91s), `pytest tests/test_css_improvements.py tests/test_packaging.py -q` (21 passed), local preview daemon stopped cleanly.

---

## `2026-12-02T19:22:00-06:00` — Release `v1.2.0` (Decoupled Studio Web UI, Cloudflare Pages & External LLM API)

- **Commit / Tag**: `45ad2d8`, `99b9877` / `v1.2.0`
- **Artifacts**:
  - Online Studio: https://danmakucurve-studio.pages.dev (Cloudflare Pages auto-deploy)
  - PyPI: https://pypi.org/project/danmakucurve/1.2.0/ (Workflow run `47010881385`, passed in 1m0s, HTTP 200 verified)
  - GitHub Release: https://github.com/alexxhchen-nu/danmakucurve/releases/tag/v1.2.0
  - Release Notes: `docs/releases/v1.2.0.md`
- **Key Changes**: Three-way version bump to `1.2.0`, rebuilt `DanmakuCurve.ipynb`, added FastAPI test deps to `.github/workflows/publish-pypi.yml`, ignored `*.tsbuildinfo`, published PyPI package + GitHub Release.
- **Verification**: `136 passed in 25.60s`, `12/12` OpenSpec specs valid, GitHub Actions CI green on Python 3.10 / 3.11 / 3.12, PyPI `1.2.0` JSON endpoint HTTP 200.

---

## `2026-12-02T19:12:00-06:00` — Live Connection State, External /models Refresh, Titled PNG Export & Unified Donut/Bar Overview

- **Commits**: `9c118ec`, `65793ff`, `4c40bc0`, `9f5e6a3`, `d53da64`
- **Live Site**: https://danmakucurve-studio.pages.dev (Cloudflare Pages Git auto-deploy from `main`)
- **Key Changes & Decisions**:
  - Added 3-state live connection indicator (`Checking` / `Engine Ready · <host>` / `Demo Mode`) and `POST /api/external/models` live model refresh for OpenAI-compatible providers.
  - Upgraded PNG export to composite custom title + statistical subtitle at 2x DPI while hiding interactive `dataZoom` slider.
  - Distilled Simple Mode by hiding redundant static template dropdowns, added a coral indeterminate loading status bar, and unified the Emotion Breakdown Donut (default) + Single-Line Horizontal Stacked Bar + categorization methodology disclosure into one interchangeable left-rail card.
- **Verification**: `tests/test_api.py` 9/9 passed, `web/` `tsc -b && vite build` clean (6.17s), `impeccable detect` 0 errors.

---

## `2026-12-02T18:13:00-06:00` — Zero-Config Static Demos & OpenAI-Compatible External LLM API

- **Files / Scope**: `api.py`, `tests/test_api.py`, `web/public/demo/*.json`, `web/src/App.tsx`, `web/src/i18n.ts`, `web/src/types.ts`.
- **Key Changes & Decisions**:
  - Generated pre-computed static JSON snapshots for all 3 built-in samples (`47 KB`, `155 KB`, `51 KB`) so `https://danmakucurve-studio.pages.dev` works immediately with zero backend configuration.
  - Added `backend="openai"` to `api.py` supporting any OpenAI-compatible `/chat/completions` provider (DeepSeek, Gemini, OpenAI, OpenRouter, custom HTTPS endpoints) with SSRF host guards, batched JSON labeling, automatic rule fallback, and strict zero-persistence API key handling.
  - Added 1-click provider presets and in-memory API key input in Researcher Mode.
- **Verification**: `tests/test_api.py` 8/8 passed (including key-redaction check), `web/` `tsc -b && vite build` clean (6.87s).

---

## `2026-12-02T17:33:00-06:00` — Cloudflare Static Deployment Config & Colab GPU Tunnel Guide

- **Files / Scope**: `web/wrangler.jsonc`, `web/public/_redirects`, `web/.env.example`, `docs/web-deploy.md`.
- **Key Changes & Decisions**:
  - Added Cloudflare Pages SPA redirect (`web/public/_redirects`), Workers Static Assets config (`web/wrangler.jsonc`), and `.env.example` for optional `VITE_API_BASE`.
  - Documented zero-account Google Colab T4 GPU FastAPI + Cloudflare Quick Tunnel launcher in `docs/web-deploy.md`.
- **Verification**: `web/` `tsc -b && vite build` clean (6.05s), `web/dist/_redirects` verified present.

---

## `2026-12-02T17:27:00-06:00` — Collapsible Data Source Rail & Live ECharts Width Expansion

- **Files / Scope**: `web/src/App.tsx`, `web/src/components/EmotionChart.tsx`, `web/src/index.css`, `web/src/i18n.ts`.
- **Key Changes & Decisions**:
  - Added desktop collapsible 330px ↔ 56px icon-rail sidebar (`glide` expand, 220ms `--ease-out` collapse, `[` keyboard shortcut, `localStorage` persistence) giving the analytical stage ~30% more horizontal chart width.
  - Added `ResizeObserver` on the ECharts container so the emotion curve reflows smoothly in real time during sidebar collapse/expand.
- **Verification**: `web/` `tsc -b && vite build` clean (7.37s); live preview verified at `http://127.0.0.1:18080`.

---

## `2026-12-02T17:23:00-06:00` — Decoupled FastAPI Backend & Modern React/ECharts Studio Web UI

- **Files / Scope**: `api.py`, `tests/test_api.py`, `web/` (`App.tsx`, `EmotionChart.tsx`, `PeakCards.tsx`, `CommentInspector.tsx`, `BackendModal.tsx`, `i18n.ts`, `apiClient.ts`, `useAnimatedNumber.ts`, `export.ts`), `pyproject.toml`, `.github/workflows/ci.yml`, `.gitignore`.
- **Key Changes & Decisions**:
  - Built a decoupled, CORS-enabled FastAPI backend (`api.py`) supporting local, cloud, and Colab GPU deployments while preserving XML XXE blocking and taxonomy/sample whitelisting.
  - Built an independent React 19 + TypeScript + Vite + Tailwind v4 + ECharts Studio UI (`web/`) with Cal Sans + Inter/Noto Sans SC typography, warm alabaster/coral/espresso light & dark themes, full bilingual UI + emotion label sync, interactive curve-to-comment bin locking, plain-language peak cards, and client-side PNG / Excel CSV / Manifest export.
  - Applied `oil-motion-effect` spring physics tokens (`snap`, `glide`, `flow`, `pop`) and `impeccable` typography/icon/craft-floor polish.
- **Verification**: `133 passed` (`.venv\Scripts\python.exe -m pytest tests -q`), `web/` `tsc -b && vite build` clean, `oil-motion-effect` audit `✗ = 0`, `impeccable detect` 0 errors.

---

## `2026-12-02T14:05:00-06:00` — Repository Discipline & Continuity Docs

- **Scope**: Added `AGENTS.md`, `HANDOFF.md`, and `docs/WORKLOG.md` for cross-session traceability and engineering invariants.
- **Why**: Ensure every future session or contributor has a single source of truth for invariants, release procedures, exact commit/tag lineage, and next-up UX work without re-discovering context.
- **Verification**: Offline `pytest tests -v` (127 passed) and `openspec validate --all --strict` (12/12 specs passed).

---

## `2026-12-02T13:50:39-06:00` — Web UI & UX Backlog Recorded

- **Commit**: `2043cca` (`docs: add Web UI design, result interpretation, and user journey backlog`)
- **Files**: `docs/scaling-roadmap.md`
- **Summary**: Added Section 5 backlog covering frontend visual design system, result interpretation UX for non-technical users, and end-to-end user journey polish.

---

## `2026-12-02T13:43:34-06:00` — Release `v1.1.2` (Bundled Samples, Bilingual Simple/Dev Web UI & Tutorial)

- **Commit / Tag**: `2a2d704` / `v1.1.2`
- **Artifacts**:
  - PyPI: https://pypi.org/project/danmakucurve/1.1.2/ (Workflow run `46955245578`, passed in 51s)
  - GitHub Release: https://github.com/alexxhchen-nu/danmakucurve/releases/tag/v1.1.2
  - Release Notes: `docs/releases/v1.1.2.md`
- **Root Cause Fixed**: `uvx --from "danmakucurve[web]" danmakucurve-web` showed red error boxes on startup because `data/*.xml` was not included in the PyPI wheel. Added `data/__init__.py` and `data = ["*.xml"]` package data in `pyproject.toml`, verified via `uv build --wheel`.
- **Key Changes**:
  - `app.py`: Added live `简体中文` / `English` language toggle, `Simple Mode (Non-Developers)` default vs `Developer & Researcher Mode`, embedded 3-step Quick Guide accordion, and dynamic source-input visibility.
  - `docs/tutorial.md` & `README.md`: Wrote bilingual step-by-step tutorial (`oil-tone` lint: `PASS no wording hints`) with explicit Non-Developer vs Developer/Researcher tracks.
- **Verification**: `127 passed in 14.66s` (`.venv\Scripts\python.exe -m pytest tests -q`).

---

## `2026-12-02T13:24:04-06:00` — Release `v1.1.1` (18-Finding Audit Fix Patch)

- **Commits / Tag**: `281db89` (`io-web`), `848d314` (`ml-math`), `e448083` (`llm-pipeline`), `ed8be0c` (notebook rebuild), `d25dfbe` (version bump & notes), `29e2480` (CRLF->LF fix) / `v1.1.1`; followed by `0b00686` (`.gitignore` `build/` & `dist/`).
- **Artifacts**:
  - PyPI: https://pypi.org/project/danmakucurve/1.1.1/ (Workflow run `46951815341`, passed in 42s)
  - GitHub Release: https://github.com/alexxhchen-nu/danmakucurve/releases/tag/v1.1.1
  - Release Notes: `docs/releases/v1.1.1.md`
- **Key Changes**:
  - Resolved all 18 findings from a full-repository `ponytail-audit` via a 5-worker parallel Swarm (`io-web`, `llm-pipeline`, `ml-math`, `integrator`, `verifier`): Colab full-module bundling, XML entity-expansion blocking, Web UI path traversal / whitelist / soft-prob plotting / cache lock, unified default `taxonomy_hash` cache keys, context truncation sanitization, batched SQLite `get_labels_bulk_ctx`, shared HF/vLLM orchestration, non-default taxonomy distillation scorecard, real `validate.py --include-context` & `fit_temperature` output, precomputed bootstrap `M.T @ M`, and matplotlib font-cache/close-handle fixes.
  - Normalized CRLF to LF before base64 encoding in `make_notebook.py` (`29e2480`) to fix Linux vs Windows CI notebook-sync mismatch.
- **Verification**: `126 passed in 12.05s` (+29 new regression tests), `12/12` OpenSpec specs passed, GitHub Actions CI green on Python 3.10 / 3.11 / 3.12, live `uvx --from "danmakucurve==1.1.1" danmakucurve --help` verified by user.

---

## `2026-12-02T12:21:08-06:00` — Release `v1.1.0` (Stage 3 Local Framework, Cross-Platform & PyPI OIDC Launch)

- **Commits / Tag**: `ede5f68` (Stage 3 implementation & OpenSpec archive), `2ce0b26` (`docs/releases/v1.1.0.md`), `cb7f0f2` (CI `pythonpath` fix) / `v1.1.0`; followed by `820e19f` (Python 3.10 `tomli` fallback) and `ca23564` (PyPI badge & `uvx` quick-start in `README.md`).
- **Artifacts**:
  - PyPI: https://pypi.org/project/danmakucurve/1.1.0/ (First live OIDC Trusted Publisher upload, run `46939124364`)
  - GitHub Release: https://github.com/alexxhchen-nu/danmakucurve/releases/tag/v1.1.0
  - OpenSpec Archive: `openspec/changes/archive/2026-12-02-stage3-community-scale-platform`
- **Key Decisions**: Kept high-accuracy LLM (local GPU or personal Colab GPU) as primary default; scoped `distill.py` as optional zero-human-labor CPU sample mode with automated teacher-vs-student traffic-light scorecard; replaced public shared hosting with local-first framework + personal Colab Gradio launcher.
- **Verification**: `97 passed`, `12/12` OpenSpec specs valid, live `uvx` install verified in 1.34s.

---

## `2026-12-02T11:24:44-06:00` — Stage 2 Paper-Grade Batch & Architecture Diagram

- **Commit**: `672238e` (`feat: implement Stage 2 paper-grade batch, add architecture diagram, and archive OpenSpec change`)
- **OpenSpec Archive**: `openspec/changes/archive/2026-12-02-stage2-paper-grade-batch`
- **Key Changes**: `label_cache_v2`, context-aware prompting, lazy `vllm_label.py`, upgraded `validate.py`, pure stdlib+numpy `calibrate.py` + CI bands in `curve.py`, and `docs/architecture.html` (geometry-verified).
- **Verification**: `88 passed`, `8/8` OpenSpec specs valid.

---

## `2026-12-01T22:44:10-06:00` — Release `v1.0.0` (General Research Toolkit)

- **Commits / Tag**: `32535b6` / `v1.0.0`; `57017b7` (`docs/releases/v1.0.0.md`)
- **OpenSpec Archive**: `openspec/changes/archive/2026-12-01-v1-general-research-toolkit`
- **GitHub Release**: https://github.com/alexxhchen-nu/danmakucurve/releases/tag/v1.0.0
- **Key Changes**: Platform-agnostic `importers.py`, external YAML `taxonomy.py` + 3 built-in templates, adaptive binning & peak summaries, `manifest.py`, SQLite WAL `cache.py`, resumable `batch.py`, Gradio `app.py`.
- **Verification**: `70 passed`, `4/4` OpenSpec specs valid.

---

## Entry Template (Copy for Future Milestones)

```markdown
## `YYYY-MM-DDTHH:MM:SS-06:00` — <Short Milestone Title>

- **Commit / Tag**: `<short-sha>` / `<tag-if-any>`
- **Files / Scope**: <key files or OpenSpec archive path>
- **Key Changes & Decisions**: <1-3 concise bullets>
- **Verification**: <exact command and pass count>
```
