# Tasks

## 1. Subtitle Transcript Import (.srt / .vtt)

- [x] 1.1 Extend `importers.py` (`SUPPORTED_EXTENSIONS`, `detect_format`, `load_corpus`) with `parse_srt` and `parse_vtt` to parse `HH:MM:SS,mmm` / `HH:MM:SS.mmm` / `MM:SS.mmm` start timestamps, strip WebVTT metadata/cue settings/`<c>` HTML tags, collapse rolling auto-caption overlap lines, and reject empty or malformed subtitle inputs with `ValueError`; verify by running `.venv\Scripts\python.exe -m pytest tests/test_subtitles.py -v` against non-political sample `.srt` and `.vtt` fixtures.
- [x] 1.2 Add offline unit tests in `tests/test_subtitles.py` covering SRT parsing, VTT metadata/inline tag stripping, rolling duplicate collapsing, format auto-detection, and empty/invalid timestamp error cases; verify all assertions pass offline.

## 2. YouTube .info.json & Platform Routing

- [x] 2.1 Implement `parse_youtube_info_json` and update `detect_platform_from_text` in `adapters.py` to distinguish YouTube Live Chat replay (`youtube`) from `yt-dlp` `.info.json` (`youtube_info`), extract timestamped comments (`MM:SS` / `HH:MM:SS` bounded by `duration`), untimestamped comments (preserving `publishedAt` and `like_count`), normalized `heatmap` bins (`[0.0, 1.0]`), and `chapters`, while routing `author_id` / `author` and timestamps through `danmaku.anonymize_sender` and `danmaku.bucket_timestamp` when `include_meta=True`; verify with `.venv\Scripts\python.exe -m pytest tests/test_youtube_info.py -v`.
- [x] 2.2 Add unit tests in `tests/test_youtube_info.py` verifying timestamp regex extraction, out-of-duration numeric string filtering (`99:59` on a `180s` video), `heatmap` and `chapters` normalization, platform auto-detection vs `.live_chat.json`, and zero raw author ID leakage under `include_meta=True`.

## 3. Multi-Track Bundle, Semantic Alignment & Data API v3 Module

- [x] 3.1 Create root module `youtube_tracks.py` defining `TrackBundle`, `HeatmapBin`, `ChapterMarker`, `AlignmentReport`, `assemble_youtube_tracks`, `align_comments_to_transcript` (reusing `discover.py` multilingual ONNX embeddings + SQLite `embedding_cache` with similarity `theta` and top-1 vs top-2 margin gating into `unaligned_global`), and `fetch_youtube_api_comments` (host-whitelisted exclusively to `www.googleapis.com`, bounded page/comment cap, ephemeral in-memory `youtube_api_key` never written to disk or manifest); verify imports and behavior via `.venv\Scripts\python.exe -m pytest tests/test_alignment.py -v`.
- [x] 3.2 Register `youtube_tracks` in `pyproject.toml` (`tool.setuptools.py-modules`) and `make_notebook.py` (`MODULES`), rebuild `DanmakuCurve.ipynb`, and add offline unit tests in `tests/test_alignment.py` (with mocked deterministic embeddings and mocked HTTP transport for Data API v3) verifying moment grounding, global-remark rejection, host-whitelist SSRF rejection, and `.venv\Scripts\python.exe -m pytest tests/test_packaging.py -v` passing.

## 4. Curve Engine, CLI & FastAPI Multi-Track Integration

- [x] 4.1 Update `curve.py`, `manifest.py`, `run.py`, and `api.py` (`/api/analyze`) to accept optional `extra_files` multi-track bundles, `align_comments` flag, `backdrop_mode` (`"count" | "heatmap"`), and ephemeral `youtube_api_key`, emitting optional `comparison_track`, `heatmap`, `chapters`, and `alignment_summary` while keeping existing single-track responses and CLI runs 100% backward compatible and keys stripped from `run_manifest.json`; verify with `.venv\Scripts\python.exe -m pytest tests/test_api.py -v`.
- [x] 4.2 Extend `tests/test_api.py` with tests covering `.srt`/`.vtt`/`.info.json` uploads, dual-track Live Chat + `.info.json` overlay comparison, `heatmap` backdrop output, `run_manifest.json` key sanitization, and unchanged legacy single-track responses.

## 5. Web Studio Multi-Track UI & Chart Overlay

- [x] 5.1 Extend `web/src/types.ts`, `web/src/apiClient.ts`, `web/src/i18n.ts`, `web/src/components/StartHomeStage.tsx`, and `web/src/components/LeftConfigSidebar.tsx` to accept `.srt`, `.vtt`, `.info.json`, `.live_chat.json`, and multi-file YouTube bundle drops/selections plus optional alignment toggle; verify clean TypeScript compilation via `.\node_modules\.bin\tsc.cmd -b` in `web/`.
- [x] 5.2 Update `web/src/components/EmotionChart.tsx` and `web/src/components/BackendModal.tsx` to toggle `heatmap` attention bars vs raw counts, render chapter `markLine` markers (including 0%-100% relative progress coordinate scaling), toggle secondary comparison curves, and accept optional session-only YouTube Data API v3 key without persistence; verify `.\node_modules\.bin\tsc.cmd -b && .\node_modules\.bin\vite.cmd build` exits `0` and headless Chrome CDP checks confirm zero scroll overflow at `1440x900` / `1366x768` and zero console/page errors.

## 6. Full Regression & Continuity Check

- [x] 6.1 Run full verification after final edits: `.venv\Scripts\python.exe make_notebook.py`, `.venv\Scripts\python.exe -m pytest tests -q --tb=short --no-header`, `web/` build (`tsc.cmd -b && vite.cmd build`), and `openspec validate --all --strict`, then update `HANDOFF.md` and `docs/WORKLOG.md` with verified results.

## Workflow follow-up

- Run `openspec archive youtube-multitrack-text` once all implementation tasks and review checks are complete.
- Re-verify `openspec validate --all --strict` after archiving.
