# Design

## Context

See `proposal.md` for motivation and scope. Current DanmakuCurve behavior (`v1.4.3`) keeps 20 root Python modules (`tests/test_packaging.py` asserts every `pyproject.toml` `py-modules` file exists at repo root, and `make_notebook.py` base64-bundles them into `DanmakuCurve.ipynb`), uses `importers.load_corpus` + `adapters.py` (`parse_youtube_chat`) to yield single-track `(rows, metadata)` aligned on `video_sec`, stores sentence embeddings in SQLite `embedding_cache` (`discover.py` + `cache.py`), and renders interactive ECharts curves inside a modular React Studio (`App.tsx`, `EmotionChart.tsx`, `LeftConfigSidebar.tsx`, `StartHomeStage.tsx`, `BackendModal.tsx`).

Meanwhile, 2025 to 2026 YouTube anti-bot enforcement blocks `youtube-transcript-api` and unauthenticated `yt-dlp` on cloud datacenter IPs (such as Modal), whereas YouTube Data API v3 provides a datacenter-safe `10,000 units/day` free tier (`commentThreads.list` at `1 unit` per 100 comments) but omits `heatmap` and gates `captions.download` behind OAuth.

## Goals / Non-Goals

**Goals:**
- Support multi-layered YouTube VOD and archived livestream/Premiere text signals (`.live_chat.json`, `.srt`/`.vtt` subtitles, `.info.json` comments + `heatmap` + `chapters`, and optional BYO YouTube Data API v3 comments) under one unified auto-detecting model.
- Reuse existing ONNX `fastembed` embeddings (`SEMANTIC_MODEL_SPECS` + SQLite `embedding_cache`) for optional semantic alignment of untimestamped comments to transcript windows with strict global-remark rejection (`theta` + margin gate).
- Preserve 100% backward compatibility with single-track Bilibili/CSV/JSONL/Twitch/Niconico inputs, `tests/test_packaging.py`, `make_notebook.py`, and existing zero-scroll Web Studio geometry (`1440x900` / `1366x768`).

**Non-Goals:**
- Real-time scraping of active, unarchived live streams (`chat-downloader` tailing).
- Deploying or operating residential proxies from cloud servers to scrape YouTube subtitles or heatmaps.
- Moving root `.py` files into `src/danmakucurve/` in this change (deferred to a dedicated packaging milestone).

## Decisions

### Decision 1: Unified Multi-Track Bundle (`youtube_tracks.py`) vs. Overloading `(rows, metadata)`
- **Choice**: Keep `importers.load_corpus` returning standard `(rows, metadata)` for single-file calls (`.xml`, `.csv`, `.jsonl`, `.srt`, `.vtt`, single `.live_chat.json`), while adding a dedicated root module `youtube_tracks.py` (`TrackBundle`, `HeatmapBin`, `ChapterMarker`, `AlignmentReport`, `align_comments_to_transcript`, `fetch_youtube_api_comments`) registered in `pyproject.toml` and `make_notebook.py`.
- **Rationale**: Overloading `(rows, metadata)` tuples across 15+ callers would introduce breaking tuple-unpacking regressions (forbidden by `CODING_STANDARDS.md`). A separate `TrackBundle` contract lets CLI, `/api/analyze`, and Studio cleanly attach optional `secondary_track`, `heatmap`, `chapters`, and `unaligned_global` without altering single-track code paths.
- **Alternative Considered**: Moving modules into `src/danmakucurve/sources/` now. Rejected because `tests/test_packaging.py` enforces flat root `py-modules` in v1.x.

### Decision 2: Dual-Track Ingestion (Local File Drop / `yt-dlp` Bundle + Optional BYO Data API v3)
- **Choice**: Parse local `.srt`, `.vtt`, `.live_chat.json`, and `yt-dlp` `.info.json` uploads (plus multi-file selection/drop in Studio), and provide an optional ephemeral `youtube_api_key` path calling only `https://www.googleapis.com/youtube/v3/commentThreads`.
- **Rationale**: Cloud datacenter IPs (Modal/AWS/GCP) reliably hit YouTube `HTTP 429` / bot walls on `yt-dlp` and `youtube-transcript-api`. Accepting user-exported local files works everywhere at zero quota cost (and captures `heatmap` + `chapters` unavailable in official APIs), while BYO Data API v3 enables live URL comment fetching in the hosted Studio without bot blocks.
- **Alternative Considered**: Calling `yt-dlp` or `youtube-transcript-api` directly inside Modal endpoints. Rejected due to chronic cloud IP bans and latency spikes.

### Decision 3: Dual-Gate Semantic Alignment (`theta` + Margin) with Global Bucket Isolation
- **Choice**: Segment transcript rows into sliding/disjoint time windows (default 45s, configurable 30s to 60s), embed windows + untimestamped comments using the existing cached multilingual ONNX pipeline (`discover.py` + `cache.py`), and accept an alignment only when `max_sim >= theta` (default `0.42` tuned per embedding spec) AND `(top1_sim - top2_sim) >= margin` (default `0.03`). Rejected remarks stay in `unaligned_global` (and can optionally render along a `publishedAt` wall-clock summary view).
- **Rationale**: Pure argmax forces generic comments (`"Loved this video!"`) onto arbitrary seconds, creating spurious emotional spikes. Dual-gate rejection keeps the video timeline faithful to moment-grounded reactions while surfacing `aligned_ratio` in `run_manifest.json`.
- **Alternative Considered**: Zero-shot cross-encoder reranking. Deferred because it requires adding PyTorch/heavy transformer weights banned from base `danmakucurve[discover]`.

### Decision 4: Backward-Compatible Extensions to `/api/analyze` and `EmotionChart.tsx`
- **Choice**: Extend `api.py` `/api/analyze` multipart form to optionally accept `extra_files` (for multi-file YouTube drops such as `.live_chat.json` + `.info.json` + `.vtt`), `youtube_api_key`, `align_comments` (`bool`), `backdrop_mode` (`"count" | "heatmap"`), and return optional fields (`comparison_track`, `heatmap`, `chapters`, `alignment_summary`) on `AnalyzeResponse`. In `EmotionChart.tsx`, render `heatmap` via the existing secondary `yAxisIndex: 1` bar series toggle, render `chapters` via ECharts `markLine`, and overlay `comparison_track` as dashed companion curves via a compact pill toggle.
- **Rationale**: Reuses existing ECharts `BarSeriesOption`, `LineSeriesOption`, and `MarkAreaComponent`/`MarkLineComponent` without bloating the lazy `echarts.js` chunk or breaking zero-scroll `xl:h-[calc(100vh-88px)]` layout.

## Risks / Trade-offs

- **Rolling Auto-Captions in `.vtt` Inflating Word Counts** -> Mitigation: Deduplicate overlapping rolling cue lines via normalized prefix/overlap collapse in `parse_vtt`, preserving earliest `video_sec` per unique utterance.
- **Sparse Timestamped Comments on Short Videos** -> Mitigation: Fall back gracefully to aligned comments or transcript track, and let existing `assess_sparsity` warn when binned density falls below threshold.
- **False-Positive Timestamp Regex in Regular Comments (e.g., Ratios/Scores `10:00`)** -> Mitigation: Extract `MM:SS` / `HH:MM:SS` only when seconds `< 60` and, when `.info.json` supplies `duration`, reject parsed seconds exceeding `duration`.
- **Visual Clutter from Overlaying Two Multi-Class Curves** -> Mitigation: Default `comparison_track` to top dominant/net curve or clean dashed overlay toggle inside `EmotionChart` header pill so default 5-emotion clarity stays untouched.
- **Sensitive Credential / PII Exposure** -> Mitigation: Never persist `youtube_api_key` (skip in `sanitize_manifest`, caches, logs); hard-code `https://www.googleapis.com/youtube/v3/commentThreads` host validation; always route `author_id`/`author` through `anonymize_sender` when `include_meta=True`.
