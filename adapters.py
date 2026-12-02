"""跨平台语料适配器：YouTube Live Chat、Twitch VOD Chat 与 Niconico 评论。

全部适配器统一输出按 video_sec 升序排列的 (rows, metadata)，
并复用 danmaku.bucket_timestamp 与 danmaku.anonymize_sender 确保跨平台零原始用户标识泄露。
"""
import json
import math
import xml.etree.ElementTree as ET

from danmaku import _safe_fromstring, anonymize_sender, bucket_timestamp
from importers import _prepare_salts, _read_source_text, _sort_and_finalize, _to_unix_ts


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
    """根据内容特征自动探测平台：'youtube' | 'twitch' | 'niconico' | 'bilibili' | None。"""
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
    return None
