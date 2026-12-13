# Proposal

## Why

DanmakuCurve currently focuses on real-time danmaku and livestream chat logs (`bilibili` XML, `youtube` Live Chat replay JSONL, `twitch` VOD chat, `niconico`, CSV/JSONL), leaving regular YouTube VODs and archived livestreams/Premieres unable to leverage their full multi-layered text signals. Expanding ingestion and analysis to YouTube subtitles (`.srt`/`.vtt`), `yt-dlp` `.info.json` exports (timestamped comments, untimestamped comments, `heatmap`, and `chapters`), `.live_chat.json`, and optional BYO YouTube Data API v3 comments enables both VOD emotion timelines and direct comparison between synchronous live affect and asynchronous post-stream reflection under 2025 to 2026 datacenter IP-block constraints.

## What Changes

- Extend `importers.py` (`SUPPORTED_EXTENSIONS`, `detect_format`, `load_corpus`) to natively parse `.srt` and `.vtt` subtitle transcripts into `(video_sec, text)` records while stripping WebVTT formatting tags and rolling auto-caption duplicates.
- Extend `adapters.py` (`parse_youtube_info_json`, `detect_platform_from_text`) to parse `yt-dlp` `.info.json` payloads, separating explicit timestamped comments, untimestamped comments (with `publishedAt` and `like_count`), normalized `heatmap` bins, and `chapters`, while preserving dual-salt sender anonymization and timestamp bucketing.
- Add semantic comment-to-transcript alignment (`align_comments_to_transcript` in a new root module `youtube_tracks.py`, reusing `discover.py` FastEmbed multilingual embeddings and SQLite `embedding_cache`) with similarity threshold `theta` and top-1 vs. top-2 margin rejection so video-global comments stay separated in `unaligned_global`.
- Add optional cloud-safe YouTube Data API v3 `commentThreads.list` ingestion restricted to `www.googleapis.com` with user-supplied ephemeral `youtube_api_key` (never persisted to disk, manifests, or logs).
- Extend `curve.py`, `manifest.py`, `run.py`, `api.py` (`/api/analyze`), and the Web Studio (`web/src/components/StartHomeStage.tsx`, `LeftConfigSidebar.tsx`, `EmotionChart.tsx`, `BackendModal.tsx`) to support multi-track overlay rendering (for example Live Chat vs. Post-Stream Comments or Transcript vs. Comments), optional `heatmap` attention backdrop bars, and `chapters` markers, with 100% backward compatibility for existing single-track inputs.
- Explicit non-goals for Phase 1: live/ongoing broadcast scraping daemons (`chat-downloader` real-time tailing), server-side residential proxy scraping of YouTube on Modal/cloud nodes, and moving root Python modules into `src/danmakucurve/` (deferred to preserve `tests/test_packaging.py` and `make_notebook.py` compatibility during v1.x/v2.0 transition).

## Capabilities

### New Capabilities
- `youtube-multitrack-overlay`: Auto-detecting YouTube multi-track bundle ingestion (`.live_chat.json`, `.srt`/`.vtt`, `.info.json`, optional BYO Data API v3), semantic comment-to-transcript alignment with global rejection, `heatmap`/chapter backdrop overlays, and dual-track comparison curves in CLI, API, and Web Studio.

### Modified Capabilities
- `corpus-import`: Add `.srt` and `.vtt` subtitle transcript parsing and format auto-detection alongside existing XML/CSV/JSONL/JSON contracts.
- `cross-platform-adapters`: Add `parse_youtube_info_json` and platform detection support for `yt-dlp` YouTube `.info.json` exports (timestamped/untimestamped comments, `heatmap`, `chapters`, and sender anonymization) alongside existing YouTube Live Chat replay support.

## Impact

- Backend Python modules: `importers.py`, `adapters.py`, `youtube_tracks.py` (new root module registered in `pyproject.toml` and `make_notebook.py`), `curve.py`, `manifest.py`, `run.py`, `api.py`.
- Frontend Studio (`web/`): `web/src/types.ts`, `web/src/apiClient.ts`, `web/src/i18n.ts`, `web/src/components/StartHomeStage.tsx`, `web/src/components/LeftConfigSidebar.tsx`, `web/src/components/EmotionChart.tsx`, `web/src/components/BackendModal.tsx`.
- Offline tests & fixtures: `tests/test_subtitles.py`, `tests/test_youtube_info.py`, `tests/test_alignment.py`, `tests/test_api.py`, `tests/test_packaging.py`.
- Zero breaking changes to existing single-track Bilibili/CSV/JSONL CLI flags, PyPI wheel layout, or Colab notebook execution.
