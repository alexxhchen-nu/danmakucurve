"""跨平台语料适配器：YouTube Live Chat、YouTube 点播 .info.json、Twitch VOD Chat 与 Niconico 评论。

全部适配器统一输出按 video_sec 升序排列的 (rows, metadata)（或结构化多轨字段），
并复用 danmaku.bucket_timestamp 与 danmaku.anonymize_sender 确保跨平台零原始用户标识泄露。
"""
import json
import math
import re
import xml.etree.ElementTree as ET

from danmakucurve.sources.danmaku import _safe_fromstring, anonymize_sender, bucket_timestamp
from danmakucurve.sources.importers import _prepare_salts, _read_source_text, _sort_and_finalize, _to_unix_ts

_COMMENT_HMS_RE = re.compile(r"(?<!\d)(\d{1,2}):([0-5]\d):([0-5]\d)(?!\d)")
_COMMENT_MS_RE = re.compile(r"(?<!\d)(\d{1,3}):([0-5]\d)(?!\d)")


def extract_comment_timestamp_sec(text, duration=None):
    """从评论正文提取首个合法视频时间点（MM:SS 或 HH:MM:SS），受视频总时长 duration 上限约束。"""
    if not text:
        return None
    if duration is not None:
        if isinstance(duration, bool) or not isinstance(duration, (int, float)) or not math.isfinite(duration) or duration < 0:
            raise ValueError(f"视频时长 duration 必须是非负有限数值，当前为: {duration!r}")
    s = str(text)
    sec = None
    m_hms = _COMMENT_HMS_RE.search(s)
    if m_hms:
        h, m, sec_part = int(m_hms.group(1)), int(m_hms.group(2)), int(m_hms.group(3))
        sec = float(h * 3600 + m * 60 + sec_part)
    else:
        m_ms = _COMMENT_MS_RE.search(s)
        if m_ms:
            m, sec_part = int(m_ms.group(1)), int(m_ms.group(2))
            sec = float(m * 60 + sec_part)
    if sec is None or not math.isfinite(sec) or sec < 0:
        return None
    if duration is not None and duration > 0 and sec > float(duration):
        return None
    return sec


def _finite_nonneg_float(raw, default=None):
    if raw is None or isinstance(raw, bool):
        return default
    try:
        val = float(raw)
    except (TypeError, ValueError):
        return default
    if not math.isfinite(val) or val < 0:
        return default
    return val


def parse_youtube_info_json(
    path_or_text,
    include_meta=False,
    bucket_sec=3600,
    primary_salt=None,
    secondary_salt=None,
):
    """解析 yt-dlp 导出的 YouTube .info.json，分离时间戳评论/普通评论、归一化 heatmap 与 chapters。"""
    raw_text, _ = _read_source_text(path_or_text)
    s1, s2 = _prepare_salts(include_meta, bucket_sec, primary_salt, secondary_salt)

    try:
        payload = json.loads(raw_text)
    except json.JSONDecodeError as e:
        raise ValueError(f"YouTube .info.json 解析失败: {e.msg}") from e
    if not isinstance(payload, dict):
        raise ValueError(f"YouTube .info.json 顶层必须为 JSON 对象，实际为 {type(payload).__name__}")

    raw_dur = payload.get("duration")
    duration_sec = None
    if raw_dur is not None:
        if isinstance(raw_dur, bool):
            raise ValueError(f"YouTube .info.json duration 非法: {raw_dur!r}")
        try:
            dur_val = float(raw_dur)
        except (TypeError, ValueError) as e:
            raise ValueError(f"YouTube .info.json duration 无法解析: {raw_dur!r}") from e
        if not math.isfinite(dur_val) or dur_val < 0:
            raise ValueError(f"YouTube .info.json duration 必须是非负有限数值: {raw_dur!r}")
        duration_sec = dur_val

    raw_comments = payload.get("comments")
    if raw_comments is None:
        raw_comments = []
    if not isinstance(raw_comments, list):
        raise ValueError("YouTube .info.json comments 字段必须为列表")

    timestamped_entries = []
    untimestamped_comments = []
    for item in raw_comments:
        if not isinstance(item, dict):
            continue
        text = str(item.get("text") or item.get("textOriginal") or "").strip()
        if not text:
            continue

        raw_likes = item.get("like_count", item.get("likeCount", 0))
        like_count = 0 if isinstance(raw_likes, bool) else int(_finite_nonneg_float(raw_likes, 0.0) or 0)

        raw_ts = item.get("timestamp") if item.get("timestamp") is not None else (item.get("publishedAt") or item.get("published_at"))
        unix_ts = _to_unix_ts(raw_ts)
        published_at = None if include_meta else (None if raw_ts is None else str(raw_ts))

        if include_meta:
            tb = bucket_timestamp(unix_ts, bucket_sec=bucket_sec)
            raw_sender = item.get("author_id") or item.get("authorChannelId") or item.get("author")
            anon = anonymize_sender(raw_sender, s1, s2)
        else:
            tb = None
            anon = None

        sec = extract_comment_timestamp_sec(text, duration=duration_sec)
        if sec is not None:
            entry = {
                "video_sec": sec,
                "text": text,
                "like_count": like_count,
                "published_at": published_at,
            }
            if include_meta:
                entry["send_time_bucket"] = tb
                entry["sender_anon"] = anon
            timestamped_entries.append((sec, text, tb, anon, entry))
        else:
            entry = {
                "text": text,
                "like_count": like_count,
                "published_at": published_at,
            }
            if include_meta:
                entry["send_time_bucket"] = tb
                entry["sender_anon"] = anon
            untimestamped_comments.append(entry)

    timestamped_entries.sort(key=lambda r: r[0])
    timestamped_rows = [(r[0], r[1]) for r in timestamped_entries]
    timestamped_metadata = [(r[2], r[3]) for r in timestamped_entries] if include_meta else None
    timestamped_comments = [r[4] for r in timestamped_entries]

    # 解析并归一化 heatmap 到 [0.0, 1.0]
    raw_heatmap = payload.get("heatmap") or []
    heatmap_clean = []
    max_heat_val = 0.0
    if isinstance(raw_heatmap, list):
        for h in raw_heatmap:
            if not isinstance(h, dict):
                continue
            st = _finite_nonneg_float(h.get("start_time"))
            et = _finite_nonneg_float(h.get("end_time"), st)
            val = _finite_nonneg_float(h.get("value"))
            if st is None or et is None or val is None:
                continue
            if et < st:
                et = st
            max_heat_val = max(max_heat_val, val)
            heatmap_clean.append({"start_time": round(st, 3), "end_time": round(et, 3), "value": val})
    if heatmap_clean:
        denom = max_heat_val if max_heat_val > 1.0 else 1.0
        for h in heatmap_clean:
            norm_v = max(0.0, min(1.0, h["value"] / denom))
            h["value"] = round(norm_v, 6)
        heatmap_clean.sort(key=lambda h: h["start_time"])

    # 解析章节 markers
    raw_chapters = payload.get("chapters") or []
    chapters_clean = []
    if isinstance(raw_chapters, list):
        for ch in raw_chapters:
            if not isinstance(ch, dict):
                continue
            st = _finite_nonneg_float(ch.get("start_time"))
            if st is None:
                continue
            et = _finite_nonneg_float(ch.get("end_time"), duration_sec if duration_sec is not None else st)
            if et is None or et < st:
                et = st
            ch_title = str(ch.get("title") or "").strip()
            if not ch_title:
                continue
            chapters_clean.append({
                "start_time": round(st, 3),
                "end_time": round(et, 3),
                "title": ch_title,
            })
        chapters_clean.sort(key=lambda c: c["start_time"])

    return {
        "video_id": str(payload.get("id") or "").strip() or None,
        "title": str(payload.get("title") or "").strip() or None,
        "duration_sec": duration_sec,
        "timestamped_rows": timestamped_rows,
        "timestamped_metadata": timestamped_metadata,
        "timestamped_comments": timestamped_comments,
        "untimestamped_comments": untimestamped_comments,
        "heatmap": heatmap_clean,
        "chapters": chapters_clean,
    }


def _extract_yt_runs_text(msg_obj):
    if isinstance(msg_obj, str):
        return msg_obj.strip()
    if not isinstance(msg_obj, dict):
        return ""
    if "simpleText" in msg_obj:
        return str(msg_obj["simpleText"]).strip()
    parts = []
    for run in msg_obj.get("runs") or []:
        if not isinstance(run, dict):
            continue
        if "text" in run:
            parts.append(str(run["text"]))
        elif "emoji" in run and isinstance(run["emoji"], dict):
            shortcuts = run["emoji"].get("shortcuts") or []
            if shortcuts:
                parts.append(str(shortcuts[0]))
    return "".join(parts).strip()


def _iter_yt_renderers(obj):
    if not isinstance(obj, dict):
        return
    if "liveChatTextMessageRenderer" in obj:
        yield obj.get("videoOffsetTimeMsec"), obj["liveChatTextMessageRenderer"]
        return
    rcia = obj.get("replayChatItemAction")
    if isinstance(rcia, dict):
        top_offset = rcia.get("videoOffsetTimeMsec", obj.get("videoOffsetTimeMsec"))
        for act in rcia.get("actions") or []:
            if not isinstance(act, dict):
                continue
            item = (act.get("addChatItemAction") or {}).get("item") or {}
            if "liveChatTextMessageRenderer" in item:
                yield top_offset, item["liveChatTextMessageRenderer"]
        return
    if "videoOffsetTimeMsec" in obj and ("text" in obj or "message" in obj):
        yield obj["videoOffsetTimeMsec"], obj


def parse_youtube_chat(
    path_or_text,
    include_meta=False,
    bucket_sec=3600,
    primary_salt=None,
    secondary_salt=None,
):
    """解析 yt-dlp 导出的 YouTube Live Chat JSONL / JSON 回放文件。"""
    raw_text, _ = _read_source_text(path_or_text)
    s1, s2 = _prepare_salts(include_meta, bucket_sec, primary_salt, secondary_salt)

    stripped = raw_text.strip()
    if stripped.startswith("["):
        try:
            items = json.loads(stripped)
        except json.JSONDecodeError as e:
            raise ValueError(f"YouTube Live Chat JSON 解析失败: {e.msg}") from e
    else:
        items = []
        for line_no, line in enumerate(raw_text.splitlines(), start=1):
            s = line.strip()
            if not s:
                continue
            try:
                items.append(json.loads(s))
            except json.JSONDecodeError as e:
                raise ValueError(f"YouTube Live Chat 第 {line_no} 行不是合法 JSON: {e.msg}") from e

    records = []
    for obj in items:
        for offset_ms, renderer in _iter_yt_renderers(obj):
            if offset_ms is None:
                continue
            try:
                sec = float(offset_ms) / 1000.0
            except (TypeError, ValueError):
                continue
            if not math.isfinite(sec) or sec < 0:
                continue
            text = _extract_yt_runs_text(renderer.get("message", renderer.get("text", "")))
            if not text:
                continue
            if include_meta:
                raw_usec = renderer.get("timestampUsec")
                unix_ts = None
                if raw_usec is not None:
                    try:
                        unix_ts = float(raw_usec) / 1_000_000.0
                    except (TypeError, ValueError):
                        unix_ts = None
                tb = bucket_timestamp(unix_ts, bucket_sec=bucket_sec)
                raw_sender = renderer.get("authorExternalChannelId") or _extract_yt_runs_text(renderer.get("authorName"))
                anon = anonymize_sender(raw_sender, s1, s2)
                records.append((sec, text, tb, anon))
            else:
                records.append((sec, text))
    return _sort_and_finalize(records, include_meta)


def parse_twitch_chat(
    path_or_text,
    include_meta=False,
    bucket_sec=3600,
    primary_salt=None,
    secondary_salt=None,
):
    """解析 TwitchDownloaderCLI / Twitch GQL 导出的 VOD Chat JSON 文件。"""
    raw_text, _ = _read_source_text(path_or_text)
    s1, s2 = _prepare_salts(include_meta, bucket_sec, primary_salt, secondary_salt)

    try:
        payload = json.loads(raw_text)
    except json.JSONDecodeError as e:
        raise ValueError(f"Twitch VOD Chat JSON 解析失败: {e.msg}") from e

    comments = payload.get("comments", []) if isinstance(payload, dict) else (payload if isinstance(payload, list) else None)
    if comments is None:
        raise ValueError("Twitch VOD Chat JSON 缺少 comments 列表")

    records = []
    for item in comments:
        if not isinstance(item, dict):
            continue
        raw_sec = item.get("content_offset_seconds")
        if raw_sec is None:
            continue
        try:
            sec = float(raw_sec)
        except (TypeError, ValueError):
            continue
        if not math.isfinite(sec) or sec < 0:
            continue
        msg = item.get("message")
        body = msg.get("body", "") if isinstance(msg, dict) else str(msg or "")
        text = str(body).strip()
        if not text:
            continue
        if include_meta:
            tb = bucket_timestamp(_to_unix_ts(item.get("created_at")), bucket_sec=bucket_sec)
            commenter = item.get("commenter") or {}
            raw_sender = commenter.get("_id") or commenter.get("name") or item.get("commenter_id")
            anon = anonymize_sender(raw_sender, s1, s2)
            records.append((sec, text, tb, anon))
        else:
            records.append((sec, text))
    return _sort_and_finalize(records, include_meta)


def parse_niconico_chat(
    path_or_text,
    include_meta=False,
    bucket_sec=3600,
    primary_salt=None,
    secondary_salt=None,
):
    """解析 Niconico 评论 XML（<chat vpos="...">，1/100 秒）或新版 JSON 线程格式（vposMs）。"""
    raw_text, _ = _read_source_text(path_or_text)
    s1, s2 = _prepare_salts(include_meta, bucket_sec, primary_salt, secondary_salt)

    stripped = raw_text.lstrip("\ufeff").strip()
    records = []

    if stripped.startswith("<"):
        try:
            root = _safe_fromstring(stripped)
        except ET.ParseError as e:
            raise ValueError(f"Niconico XML 解析失败: {e}") from e
        for chat in root.iter("chat"):
            vpos = chat.get("vpos")
            text = (chat.text or "").strip()
            if vpos is None or not text:
                continue
            try:
                sec = float(vpos) / 100.0
            except (TypeError, ValueError):
                continue
            if not math.isfinite(sec) or sec < 0:
                continue
            if include_meta:
                tb = bucket_timestamp(_to_unix_ts(chat.get("date")), bucket_sec=bucket_sec)
                anon = anonymize_sender(chat.get("user_id"), s1, s2)
                records.append((sec, text, tb, anon))
            else:
                records.append((sec, text))
        return _sort_and_finalize(records, include_meta)

    try:
        payload = json.loads(stripped)
    except json.JSONDecodeError as e:
        raise ValueError(f"Niconico JSON 解析失败: {e.msg}") from e

    comments = []
    if isinstance(payload, list):
        comments = payload
    elif isinstance(payload, dict):
        if "threads" in payload and isinstance(payload["threads"], list):
            for th in payload["threads"]:
                if isinstance(th, dict) and isinstance(th.get("comments"), list):
                    comments.extend(th["comments"])
        elif "comments" in payload and isinstance(payload["comments"], list):
            comments = payload["comments"]
        elif "data" in payload and isinstance(payload["data"], dict):
            for th in payload["data"].get("threads") or []:
                if isinstance(th, dict) and isinstance(th.get("comments"), list):
                    comments.extend(th["comments"])

    for c in comments:
        if not isinstance(c, dict):
            continue
        text = str(c.get("body") or c.get("text") or "").strip()
        if not text:
            continue
        if "vposMs" in c and c["vposMs"] is not None:
            raw_vpos = c["vposMs"]
            if isinstance(raw_vpos, bool):
                continue
            try:
                sec = float(raw_vpos) / 1000.0
            except (TypeError, ValueError):
                continue
        elif "vpos" in c and c["vpos"] is not None:
            raw_vpos = c["vpos"]
            if isinstance(raw_vpos, bool):
                continue
            try:
                sec = float(raw_vpos) / 100.0
            except (TypeError, ValueError):
                continue
        else:
            continue
        if not math.isfinite(sec) or sec < 0:
            continue
        if include_meta:
            tb = bucket_timestamp(_to_unix_ts(c.get("postedAt") or c.get("date")), bucket_sec=bucket_sec)
            anon = anonymize_sender(c.get("userId") or c.get("user_id"), s1, s2)
            records.append((sec, text, tb, anon))
        else:
            records.append((sec, text))
    return _sort_and_finalize(records, include_meta)


def detect_platform_from_text(raw_text):
    """根据内容特征自动探测平台：'youtube' | 'youtube_info' | 'twitch' | 'niconico' | 'bilibili' | None。"""
    s = (raw_text or "").lstrip("\ufeff").strip()
    if not s:
        return None
    if s.startswith("<"):
        if "<chat" in s and "vpos=" in s:
            return "niconico"
        if "<d " in s and "p=" in s:
            return "bilibili"
        return None
    if s.startswith("{") or s.startswith("["):
        if "replayChatItemAction" in s or "liveChatTextMessageRenderer" in s or "videoOffsetTimeMsec" in s:
            return "youtube"
        if "content_offset_seconds" in s:
            return "twitch"
        if "vposMs" in s or ("threads" in s and "postedAt" in s):
            return "niconico"
        if s.startswith("{"):
            try:
                obj = json.loads(s)
            except json.JSONDecodeError:
                obj = None
            if isinstance(obj, dict):
                ext = str(obj.get("extractor_key") or obj.get("extractor") or "").lower()
                url = str(obj.get("webpage_url") or obj.get("original_url") or "").lower()
                hm = obj.get("heatmap")
                has_yt_heatmap = isinstance(hm, list) and any(
                    isinstance(x, dict) and "start_time" in x and "value" in x for x in hm
                )
                has_yt_url = "youtube.com" in url or "youtu.be" in url
                if "youtube" in ext or has_yt_heatmap or (
                    has_yt_url and any(k in obj for k in ("comments", "chapters", "duration"))
                ):
                    return "youtube_info"
    return None
