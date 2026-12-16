"""YouTube 多轨文本融合、评论-字幕语义对齐与云端安全 Data API v3 补充接入模块。

遵循 openspec/changes/youtube-multitrack-text 设计契约：
- 统一管理 live_chat（同步直播回放）、transcript（口播字幕 .srt/.vtt）、
  timestamped_comments / untimestamped_comments（.info.json 或 Data API v3）、
  heatmap（重播热度）与 chapters（章节边界）。
- 无时间戳评论语义对齐复用 discover.py 句向量与 SQLite embedding_cache，
  并通过最低相似度 theta 与首二名分差 margin 双门控将全片泛评隔离至 unaligned_global。
- fetch_youtube_api_comments 严格白名单校验 https://www.googleapis.com/youtube/v3/...，
  api_key 仅在单次调用内存中使用，绝不落盘、缓存或回显。
"""
from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import datetime
import math
import os
import re
from urllib.parse import urlparse

import numpy as np
import requests

from danmakucurve.sources.adapters import (
    detect_platform_from_text,
    extract_comment_timestamp_sec,
    parse_youtube_chat,
    parse_youtube_info_json,
)
from danmakucurve.nlp.discover import (
    SEMANTIC_MODEL_SPECS,
    _encode_texts_cached,
    _load_fastembed_embedder,
    detect_semantic_lang,
)
from danmakucurve.sources.importers import detect_format, load_corpus

YOUTUBE_COMMENT_THREADS_URL = "https://www.googleapis.com/youtube/v3/commentThreads"
YOUTUBE_VIDEOS_URL = "https://www.googleapis.com/youtube/v3/videos"
_ALLOWED_YOUTUBE_API_HOST = "www.googleapis.com"
_YT_VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
_ISO8601_DURATION_RE = re.compile(r"^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$")


@dataclass
class HeatmapBin:
    start_time: float
    end_time: float
    value: float


@dataclass
class ChapterMarker:
    start_time: float
    end_time: float
    title: str


@dataclass
class AlignmentReport:
    total_untimestamped: int
    aligned_count: int
    unaligned_count: int
    aligned_ratio: float
    theta: float
    margin: float
    window_sec: float
    model_id: str | None = None


@dataclass
class TrackBundle:
    video_id: str | None = None
    title: str | None = None
    duration_sec: float | None = None
    live_chat: list[tuple[float, str]] = field(default_factory=list)
    transcript: list[tuple[float, str]] = field(default_factory=list)
    timestamped_comments: list[tuple[float, str]] = field(default_factory=list)
    untimestamped_comments: list[dict] = field(default_factory=list)
    aligned_comments: list[tuple[float, str]] = field(default_factory=list)
    unaligned_global: list[dict] = field(default_factory=list)
    heatmap: list[HeatmapBin] = field(default_factory=list)
    chapters: list[ChapterMarker] = field(default_factory=list)
    alignment_report: AlignmentReport | None = None
    primary_track_name: str = "live_chat"
    secondary_track_name: str | None = None
    warnings: list[str] = field(default_factory=list)

    def get_comment_track(self) -> list[tuple[float, str]]:
        merged = list(self.timestamped_comments) + list(self.aligned_comments)
        merged.sort(key=lambda r: r[0])
        return merged

    def get_wallclock_comment_track(self) -> list[tuple[float, str]]:
        """当无字幕且评论无时间戳时，按发布时间戳（或原始顺序）映射至 0.0–100.0 相对进度轴。"""
        parsed: list[tuple[int, float | None, str]] = []
        for idx, item in enumerate(self.untimestamped_comments):
            if not isinstance(item, dict):
                continue
            text = str(item.get("text") or "").strip()
            if not text:
                continue
            ts = _parse_published_unix(item.get("published_at") or item.get("publishedAt") or item.get("timestamp"))
            parsed.append((idx, ts, text))
        if not parsed:
            return []

        valid_ts = [ts for _, ts, _ in parsed if ts is not None]
        if len(valid_ts) >= 2 and max(valid_ts) > min(valid_ts):
            ts_min = min(valid_ts)
            ts_span = max(valid_ts) - ts_min
            # 有明确发布时间的评论按时间正序排列，缺失时间的条目排在末尾 100.0
            ordered = sorted(
                parsed,
                key=lambda row: (0 if row[1] is not None else 1, row[1] if row[1] is not None else 0.0, row[0]),
            )
            return [
                (
                    round(((ts - ts_min) / ts_span) * 100.0, 3) if ts is not None else 100.0,
                    txt,
                )
                for _, ts, txt in ordered
            ]

        n = len(parsed)
        if n == 1:
            return [(0.0, parsed[0][2])]
        return [(round((i / (n - 1)) * 100.0, 3), row[2]) for i, row in enumerate(parsed)]

    def resolve_tracks(self) -> tuple[str, list[tuple[float, str]], str | None, list[tuple[float, str]]]:
        """返回 (primary_name, primary_rows, secondary_name, secondary_rows)。"""
        comment_rows = self.get_comment_track()
        if self.live_chat:
            sec_rows = comment_rows if comment_rows else self.transcript
            sec_name = "comments" if comment_rows else ("transcript" if self.transcript else None)
            return "live_chat", list(self.live_chat), sec_name, list(sec_rows)
        if comment_rows:
            sec_name = "transcript" if self.transcript else None
            return "comments", comment_rows, sec_name, list(self.transcript)
        if self.transcript:
            return "transcript", list(self.transcript), None, []
        if self.untimestamped_comments:
            wallclock_rows = self.get_wallclock_comment_track()
            if wallclock_rows:
                return "comments_wallclock", wallclock_rows, None, []
        return "empty", [], None, []

    def to_summary_dict(self) -> dict:
        out = {
            "video_id": self.video_id,
            "title": self.title,
            "duration_sec": self.duration_sec,
            "primary_track": self.primary_track_name,
            "secondary_track": self.secondary_track_name,
            "counts": {
                "live_chat": len(self.live_chat),
                "transcript": len(self.transcript),
                "timestamped_comments": len(self.timestamped_comments),
                "untimestamped_comments": len(self.untimestamped_comments),
                "aligned_comments": len(self.aligned_comments),
                "unaligned_global": len(self.unaligned_global),
                "heatmap_bins": len(self.heatmap),
                "chapters": len(self.chapters),
            },
            "warnings": list(self.warnings),
        }
        if self.alignment_report is not None:
            out["alignment"] = asdict(self.alignment_report)
        return out


def _decode_source_bytes(raw: bytes | bytearray | str) -> str:
    if isinstance(raw, (bytes, bytearray)):
        return raw.decode("utf-8-sig")
    return str(raw)


def _merge_sorted_rows(existing: list[tuple[float, str]], incoming: list[tuple[float, str]]) -> list[tuple[float, str]]:
    merged = list(existing) + list(incoming)
    merged.sort(key=lambda r: r[0])
    return merged


def assemble_youtube_tracks(
    sources,
    *,
    include_meta=False,
    bucket_sec=3600,
    primary_salt=None,
    secondary_salt=None,
) -> TrackBundle:
    """将单个或多个 YouTube 本地文件（.live_chat.json / .srt / .vtt / .info.json 等）自动装配为 TrackBundle。"""
    bundle = TrackBundle()
    if not sources:
        raise ValueError("assemble_youtube_tracks 需要至少一个输入源")

    for src in sources:
        if isinstance(src, (tuple, list)) and len(src) == 2:
            filename, raw_content = str(src[0] or ""), _decode_source_bytes(src[1])
            ext = os.path.splitext(filename.lower())[1]
            text_payload = raw_content
        elif isinstance(src, (str, os.PathLike)):
            path_str = os.fspath(src)
            if os.path.isfile(path_str):
                ext = os.path.splitext(path_str.lower())[1]
                with open(path_str, encoding="utf-8-sig") as f:
                    text_payload = f.read()
                filename = os.path.basename(path_str)
            else:
                filename = ""
                ext = ""
                text_payload = str(src)
        else:
            raise TypeError(f"不支持的多轨源类型: {type(src).__name__}")

        if not bundle.title and filename:
            stem = re.sub(r"\.(?:live_chat|info)\.json$|\.[^.]+$", "", filename, flags=re.I)
            if stem:
                bundle.title = stem

        plat = detect_platform_from_text(text_payload)
        if ext in {".srt", ".vtt"} or detect_format(text_payload) in {"srt", "vtt"}:
            rows, _ = load_corpus(
                text_payload,
                fmt=("vtt" if (ext == ".vtt" or detect_format(text_payload) == "vtt") else "srt"),
                include_meta=include_meta,
                bucket_sec=bucket_sec,
                primary_salt=primary_salt,
                secondary_salt=secondary_salt,
            )
            bundle.transcript = _merge_sorted_rows(bundle.transcript, rows)
            continue

        if plat == "youtube" or filename.lower().endswith(".live_chat.json"):
            rows, _ = parse_youtube_chat(
                text_payload,
                include_meta=include_meta,
                bucket_sec=bucket_sec,
                primary_salt=primary_salt,
                secondary_salt=secondary_salt,
            )
            bundle.live_chat = _merge_sorted_rows(bundle.live_chat, rows)
            continue

        if plat == "youtube_info" or filename.lower().endswith(".info.json"):
            parsed = parse_youtube_info_json(
                text_payload,
                include_meta=include_meta,
                bucket_sec=bucket_sec,
                primary_salt=primary_salt,
                secondary_salt=secondary_salt,
            )
            if parsed.get("video_id"):
                bundle.video_id = parsed["video_id"]
            if parsed.get("title"):
                bundle.title = parsed["title"]
            if parsed.get("duration_sec") is not None:
                dur = float(parsed["duration_sec"])
                bundle.duration_sec = max(bundle.duration_sec or 0.0, dur)
            if parsed["timestamped_rows"]:
                bundle.timestamped_comments = _merge_sorted_rows(
                    bundle.timestamped_comments, parsed["timestamped_rows"]
                )
            if parsed["untimestamped_comments"]:
                bundle.untimestamped_comments.extend(parsed["untimestamped_comments"])
            if parsed["heatmap"]:
                bundle.heatmap = [
                    HeatmapBin(start_time=h["start_time"], end_time=h["end_time"], value=h["value"])
                    for h in parsed["heatmap"]
                ]
            if parsed["chapters"]:
                bundle.chapters = [
                    ChapterMarker(start_time=c["start_time"], end_time=c["end_time"], title=c["title"])
                    for c in parsed["chapters"]
                ]
            continue

        # 通用 CSV / JSON / XML / Twitch / Niconico 回退作为主轨（或对比输入）
        rows, _ = load_corpus(
            text_payload,
            fmt=(ext.lstrip(".") if ext else None),
            include_meta=include_meta,
            bucket_sec=bucket_sec,
            primary_salt=primary_salt,
            secondary_salt=secondary_salt,
        )
        bundle.live_chat = _merge_sorted_rows(bundle.live_chat, rows)

    p_name, _, s_name, _ = bundle.resolve_tracks()
    bundle.primary_track_name = p_name
    bundle.secondary_track_name = s_name
    if bundle.duration_sec is None:
        all_t = [r[0] for r in (bundle.live_chat + bundle.transcript + bundle.timestamped_comments)]
        if all_t:
            bundle.duration_sec = max(all_t)
    return bundle


def _group_transcript_windows(
    transcript_rows: list[tuple[float, str]],
    window_sec: float,
) -> list[tuple[float, str]]:
    if window_sec < 5.0 or not math.isfinite(window_sec):
        raise ValueError(f"window_sec 必须是 >= 5.0 的有限数值，当前为: {window_sec!r}")
    if not transcript_rows:
        return []
    buckets: dict[int, list[str]] = {}
    for sec, txt in sorted(transcript_rows, key=lambda r: r[0]):
        s_clean = str(txt).strip()
        if not s_clean:
            continue
        idx = int(max(0.0, float(sec)) // window_sec)
        buckets.setdefault(idx, []).append(s_clean)
    windows = []
    for idx in sorted(buckets.keys()):
        merged = " ".join(buckets[idx]).strip()
        if merged:
            windows.append((round(idx * window_sec, 3), merged))
    return windows


def align_comments_to_transcript(
    untimestamped_comments: list[dict | str],
    transcript_rows: list[tuple[float, str]],
    *,
    window_sec: float = 45.0,
    theta: float | None = None,
    margin: float = 0.03,
    lang: str = "auto",
    embedder=None,
    cache=None,
) -> tuple[list[tuple[float, str]], list[dict], AlignmentReport]:
    """将无时间戳评论对齐到字幕时间窗口，低于 theta 或 margin 门控的泛评隔离至 unaligned_global。"""
    normalized_comments: list[dict] = []
    for item in untimestamped_comments or []:
        if isinstance(item, dict):
            txt = str(item.get("text") or "").strip()
            if txt:
                normalized_comments.append(dict(item, text=txt))
        else:
            txt = str(item or "").strip()
            if txt:
                normalized_comments.append({"text": txt, "published_at": None, "like_count": 0})

    windows = _group_transcript_windows(transcript_rows, float(window_sec))
    sample_texts = [c["text"] for c in normalized_comments] + [w[1] for w in windows]
    sem_lang = detect_semantic_lang(sample_texts, lang=lang)
    spec = SEMANTIC_MODEL_SPECS[sem_lang]
    eff_theta = float(spec["theta"] if theta is None else theta)
    eff_margin = max(0.0, float(margin))

    if not normalized_comments or not windows:
        report = AlignmentReport(
            total_untimestamped=len(normalized_comments),
            aligned_count=0,
            unaligned_count=len(normalized_comments),
            aligned_ratio=0.0,
            theta=eff_theta,
            margin=eff_margin,
            window_sec=float(window_sec),
            model_id=getattr(embedder, "model_id", spec["model_id"]),
        )
        return [], normalized_comments, report

    if embedder is None:
        embedder = _load_fastembed_embedder(sem_lang)
    model_id = getattr(embedder, "model_id", spec["model_id"])

    comment_texts = [c["text"] for c in normalized_comments]
    window_texts = [w[1] for w in windows]

    c_vecs = _encode_texts_cached(
        comment_texts,
        embedder=embedder,
        model_id=model_id,
        prefix=spec["query_prefix"],
        role="query",
        cache=cache,
    )
    w_vecs = _encode_texts_cached(
        window_texts,
        embedder=embedder,
        model_id=model_id,
        prefix=spec["passage_prefix"],
        role="passage",
        cache=cache,
    )

    sims = (c_vecs @ w_vecs.T).astype(np.float64)
    aligned_rows: list[tuple[float, str]] = []
    unaligned_global: list[dict] = []

    for i, c in enumerate(normalized_comments):
        row_sims = sims[i]
        top1_idx = int(np.argmax(row_sims))
        top1_sim = float(row_sims[top1_idx])
        if len(windows) > 1:
            part = np.partition(row_sims, -2)
            top2_sim = float(part[-2])
            sim_margin = top1_sim - top2_sim
        else:
            sim_margin = eff_margin

        if top1_sim >= eff_theta and sim_margin >= eff_margin:
            aligned_rows.append((windows[top1_idx][0], c["text"]))
        else:
            rejected = dict(c)
            rejected["best_sim"] = round(top1_sim, 4)
            rejected["margin"] = round(sim_margin, 4)
            unaligned_global.append(rejected)

    aligned_rows.sort(key=lambda r: r[0])
    total_n = len(normalized_comments)
    aligned_n = len(aligned_rows)
    report = AlignmentReport(
        total_untimestamped=total_n,
        aligned_count=aligned_n,
        unaligned_count=len(unaligned_global),
        aligned_ratio=round(aligned_n / total_n, 4) if total_n > 0 else 0.0,
        theta=eff_theta,
        margin=eff_margin,
        window_sec=float(window_sec),
        model_id=model_id,
    )
    return aligned_rows, unaligned_global, report


def extract_youtube_video_id(url_or_id: str) -> str:
    """从 YouTube URL 或 11 位视频 ID 中提取合法 video_id。"""
    s = (url_or_id or "").strip()
    if not s:
        raise ValueError("请输入 YouTube 视频链接或 11 位视频 ID")
    if _YT_VIDEO_ID_RE.match(s):
        return s
    parsed = urlparse(s)
    host = (parsed.hostname or "").lower()
    if host.startswith("www."):
        host = host[4:]
    if host == "youtu.be":
        vid = parsed.path.strip("/").split("/")[0]
        if _YT_VIDEO_ID_RE.match(vid):
            return vid
    if host in {"youtube.com", "m.youtube.com", "music.youtube.com"}:
        from urllib.parse import parse_qs

        qs = parse_qs(parsed.query)
        if "v" in qs and qs["v"] and _YT_VIDEO_ID_RE.match(qs["v"][0]):
            return qs["v"][0]
        parts = [p for p in parsed.path.split("/") if p]
        if len(parts) >= 2 and parts[0] in {"live", "shorts", "embed"} and _YT_VIDEO_ID_RE.match(parts[1]):
            return parts[1]
    raise ValueError(f"无法从输入中识别合法的 YouTube 视频 ID: {url_or_id!r}")


def validate_youtube_api_url(url: str) -> str:
    """严格白名单校验仅允许 https://www.googleapis.com/youtube/v3/...，防止 API Key 泄漏 SSRF。"""
    cleaned = (url or "").strip()
    parsed = urlparse(cleaned)
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https" or host != _ALLOWED_YOUTUBE_API_HOST or not parsed.path.startswith("/youtube/v3/"):
        raise ValueError(
            "安全校验拒绝：YouTube Data API 请求主机仅限 https://www.googleapis.com/youtube/v3/ 白名单"
        )
    return cleaned


def _redact_secret(msg: str, secret: str) -> str:
    if not secret:
        return msg
    return msg.replace(secret, "***REDACTED***")


def _parse_iso8601_duration(raw: str | None) -> float | None:
    """将 YouTube Data API contentDetails.duration (如 PT12M34S) 解析为秒数。"""
    s = (raw or "").strip().upper()
    if not s:
        return None
    m = _ISO8601_DURATION_RE.match(s)
    if not m:
        return None
    hours = int(m.group(1) or 0)
    minutes = int(m.group(2) or 0)
    seconds = int(m.group(3) or 0)
    total = float(hours * 3600 + minutes * 60 + seconds)
    return total if total > 0 else None


def fetch_youtube_api_comments(
    video_url_or_id: str,
    api_key: str,
    *,
    max_comments: int = 500,
    endpoint_url: str = YOUTUBE_COMMENT_THREADS_URL,
    duration_sec: float | None = None,
    session=None,
    timeout: int = 15,
) -> dict:
    """通过用户自带 YouTube Data API v3 Key 安全抓取公开视频评论，凭据严格仅停留在内存。"""
    safe_url = validate_youtube_api_url(endpoint_url)
    clean_key = (api_key or "").strip()
    if not clean_key:
        raise ValueError("调用 YouTube Data API v3 需要提供有效的 youtube_api_key")
    video_id = extract_youtube_video_id(video_url_or_id)
    cap = max(1, min(int(max_comments), 2000))

    http = session if session is not None else requests
    video_title: str | None = None
    eff_duration_sec: float | None = duration_sec
    if safe_url == YOUTUBE_COMMENT_THREADS_URL and session is None:
        try:
            meta_resp = http.get(
                YOUTUBE_VIDEOS_URL,
                params={"part": "snippet,contentDetails", "id": video_id, "key": clean_key},
                timeout=timeout,
            )
            if getattr(meta_resp, "status_code", 200) < 400:
                meta_items = (meta_resp.json() or {}).get("items") or []
                if meta_items and isinstance(meta_items[0], dict):
                    sn = meta_items[0].get("snippet") or {}
                    cd = meta_items[0].get("contentDetails") or {}
                    t_raw = str(sn.get("title") or "").strip()
                    if t_raw:
                        video_title = t_raw
                    parsed_dur = _parse_iso8601_duration(cd.get("duration"))
                    if parsed_dur is not None and eff_duration_sec is None:
                        eff_duration_sec = parsed_dur
        except Exception:
            pass

    timestamped_rows: list[tuple[float, str]] = []
    timestamped_comments: list[dict] = []
    untimestamped_comments: list[dict] = []

    page_token = None
    fetched = 0
    while fetched < cap:
        page_size = min(100, cap - fetched)
        params = {
            "part": "snippet",
            "videoId": video_id,
            "maxResults": page_size,
            "textFormat": "plainText",
            "order": "relevance",
            "key": clean_key,
        }
        if page_token:
            params["pageToken"] = page_token
        try:
            resp = http.get(safe_url, params=params, timeout=timeout)
        except Exception as exc:
            raise RuntimeError(f"YouTube Data API 请求失败: {_redact_secret(str(exc), clean_key)}") from None

        status = getattr(resp, "status_code", 200)
        if status >= 400:
            raise RuntimeError(f"YouTube Data API 返回 HTTP {status}")

        data = resp.json()
        items = data.get("items") or []
        if not items:
            break
        for thread in items:
            snippet = ((thread.get("snippet") or {}).get("topLevelComment") or {}).get("snippet") or {}
            text = str(snippet.get("textOriginal") or snippet.get("textDisplay") or "").strip()
            if not text:
                continue
            raw_likes = snippet.get("likeCount", 0)
            like_count = 0 if isinstance(raw_likes, bool) else int(raw_likes or 0)
            published_at = snippet.get("publishedAt")
            sec = extract_comment_timestamp_sec(text, duration=eff_duration_sec)
            if sec is not None:
                timestamped_rows.append((sec, text))
                timestamped_comments.append(
                    {
                        "video_sec": sec,
                        "text": text,
                        "like_count": like_count,
                        "published_at": published_at,
                    }
                )
            else:
                untimestamped_comments.append(
                    {
                        "text": text,
                        "like_count": like_count,
                        "published_at": published_at,
                    }
                )
            fetched += 1
            if fetched >= cap:
                break

        page_token = data.get("nextPageToken")
        if not page_token:
            break

    timestamped_rows.sort(key=lambda r: r[0])
    timestamped_comments.sort(key=lambda r: r["video_sec"])
    return {
        "video_id": video_id,
        "title": video_title,
        "duration_sec": eff_duration_sec,
        "timestamped_rows": timestamped_rows,
        "timestamped_comments": timestamped_comments,
        "untimestamped_comments": untimestamped_comments,
        "total_fetched": len(timestamped_rows) + len(untimestamped_comments),
    }


def _parse_published_unix(val) -> float | None:
    """将数字 Unix 秒或 ISO-8601 时间字符串解析为有限浮点秒数。"""
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        v = float(val)
        return v if math.isfinite(v) else None
    s = str(val).strip()
    if not s:
        return None
    try:
        v = float(s)
        return v if math.isfinite(v) else None
    except ValueError:
        pass
    try:
        iso = s[:-1] + "+00:00" if s.endswith(("Z", "z")) else s
        return datetime.fromisoformat(iso).timestamp()
    except ValueError:
        return None


def _summarize_keyless_error(exc: Exception) -> str:
    """将 yt-dlp / youtube-transcript-api 冗长英文报错提炼为简洁中文说明。"""
    raw = str(exc or "").strip()
    low = raw.lower().replace("\u2019", "'")
    if "subtitles are disabled" in low or "transcriptsdisabled" in low:
        return "该视频未开启公开字幕"
    if "notranscriptfound" in low or "no transcripts were found" in low or "未能获取视频" in raw:
        return "未找到可用字幕轨道"
    if "sign in to confirm you're not a bot" in low or "blocking requests from your ip" in low:
        return "云端机房 IP 触发了 YouTube 人机校验"
    first_line = raw.splitlines()[0].strip() if raw else type(exc).__name__
    return first_line[:120]


def fetch_youtube_transcript_keyless(
    video_url_or_id: str,
    *,
    languages: tuple[str, ...] = ("zh-Hans", "zh-Hant", "zh-CN", "zh", "en", "ja"),
) -> list[tuple[float, str]]:
    """通过开源 youtube-transcript-api 免 API Key 抓取公开 YouTube 字幕，返回升序 [(sec, text), ...]。"""
    video_id = extract_youtube_video_id(video_url_or_id)
    try:
        from youtube_transcript_api import YouTubeTranscriptApi  # type: ignore
    except ImportError as exc:
        raise RuntimeError(
            "未安装 youtube-transcript-api，请运行 pip install youtube-transcript-api"
        ) from exc

    lang_list = list(languages)
    raw_items = None
    # 兼容 v1.x (实例化 .fetch / .list) 与 v0.6.x (类方法 .get_transcript)
    if hasattr(YouTubeTranscriptApi, "get_transcript"):
        try:
            raw_items = YouTubeTranscriptApi.get_transcript(video_id, languages=lang_list)
        except Exception:
            if hasattr(YouTubeTranscriptApi, "list_transcripts"):
                t_list = YouTubeTranscriptApi.list_transcripts(video_id)
                first_t = next(iter(t_list), None)
                if first_t is not None:
                    raw_items = first_t.fetch()
    else:
        ytt = YouTubeTranscriptApi()
        try:
            raw_items = ytt.fetch(video_id, languages=lang_list)
        except Exception:
            if hasattr(ytt, "list"):
                t_list = ytt.list(video_id)
                first_t = next(iter(t_list), None)
                if first_t is not None:
                    raw_items = first_t.fetch()

    if not raw_items:
        raise RuntimeError(f"未能获取视频 {video_id} 的公开字幕")

    rows: list[tuple[float, str]] = []
    for item in raw_items:
        if isinstance(item, dict):
            raw_start = item.get("start")
            raw_txt = item.get("text", "")
        else:
            raw_start = getattr(item, "start", None)
            raw_txt = getattr(item, "text", "")
        if raw_start is None or isinstance(raw_start, bool):
            continue
        try:
            sec = float(raw_start)
        except (TypeError, ValueError):
            continue
        if not math.isfinite(sec) or sec < 0:
            continue
        clean_txt = re.sub(r"\s+", " ", str(raw_txt or "")).strip()
        if clean_txt:
            rows.append((round(sec, 3), clean_txt))

    rows.sort(key=lambda r: r[0])
    if not rows:
        raise RuntimeError(f"视频 {video_id} 字幕内容为空")
    return rows


def fetch_youtube_keyless(
    video_url_or_id: str,
    *,
    max_comments: int = 300,
    include_transcript: bool = True,
    include_comments: bool = True,
    languages: tuple[str, ...] = ("zh-Hans", "zh-Hant", "zh-CN", "zh", "en", "ja"),
) -> TrackBundle:
    """免 API Key 组合开源 youtube-transcript-api + yt-dlp 抓取 YouTube 字幕、评论、热力图与章节。"""
    import json

    video_id = extract_youtube_video_id(video_url_or_id)
    cap = max(1, min(int(max_comments), 500))
    bundle = TrackBundle(video_id=video_id)

    if include_transcript:
        try:
            bundle.transcript = fetch_youtube_transcript_keyless(video_id, languages=languages)
        except Exception as exc:
            bundle.warnings.append(f"字幕抓取跳过: {_summarize_keyless_error(exc)}")

    try:
        import yt_dlp  # type: ignore
    except ImportError as exc:
        yt_dlp = None
        bundle.warnings.append(f"未安装 yt-dlp: {exc}")

    if yt_dlp is not None:
        canonical_url = f"https://www.youtube.com/watch?v={video_id}"
        ydl_opts = {
            "quiet": True,
            "no_warnings": True,
            "skip_download": True,
            "ignoreerrors": False,
            "getcomments": bool(include_comments),
            "extractor_args": {
                "youtube": {
                    "max_comments": [str(cap)],
                    "comment_sort": ["top"],
                }
            },
        }
        try:
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                info = ydl.extract_info(canonical_url, download=False)
            if isinstance(info, dict):
                parsed = parse_youtube_info_json(json.dumps(info, default=str))
                if parsed.get("title"):
                    bundle.title = parsed["title"]
                if parsed.get("duration_sec") is not None:
                    bundle.duration_sec = parsed["duration_sec"]
                if parsed.get("timestamped_rows"):
                    bundle.timestamped_comments = list(parsed["timestamped_rows"])
                if parsed.get("untimestamped_comments"):
                    bundle.untimestamped_comments = list(parsed["untimestamped_comments"])
                if parsed.get("heatmap"):
                    bundle.heatmap = [
                        HeatmapBin(start_time=h["start_time"], end_time=h["end_time"], value=h["value"])
                        for h in parsed["heatmap"]
                    ]
                if parsed.get("chapters"):
                    bundle.chapters = [
                        ChapterMarker(start_time=c["start_time"], end_time=c["end_time"], title=c["title"])
                        for c in parsed["chapters"]
                    ]
        except Exception as exc:
            bundle.warnings.append(f"yt-dlp 抓取跳过: {_summarize_keyless_error(exc)}")

    p_name, p_rows, s_name, _ = bundle.resolve_tracks()
    bundle.primary_track_name = p_name
    bundle.secondary_track_name = s_name
    if not p_rows and not bundle.untimestamped_comments:
        detail = "；".join(bundle.warnings) if bundle.warnings else "无可用字幕或评论"
        raise RuntimeError(f"免 Key 抓取 YouTube 失败（{detail}）")
    return bundle
