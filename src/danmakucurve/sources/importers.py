"""平台无关的时间对齐语料导入层：支持 B 站 XML、通用 CSV / JSONL / JSON 与 SRT / VTT 字幕。

统一底层契约：
  rows     = [(video_sec, text), ...]          # 非负有限秒数、非空文本、按时间升序
  metadata = [(send_time_bucket, sender_anon), ...] | None
"""
import csv
from datetime import datetime, timezone
import html
import io
import json
import math
import os
import re
import secrets

from danmakucurve.sources.danmaku import (
    _validate_bucket_sec,
    anonymize_sender,
    bucket_timestamp,
    parse_xml,
    parse_xml_with_metadata,
)

TIME_ALIASES = ("video_sec", "sec", "秒", "timestamp", "time", "time_sec")
TEXT_ALIASES = ("text", "弹幕", "content", "message", "comment")
SEND_TIME_ALIASES = ("send_time", "timestamp_utc", "sent_at", "created_at")
SENDER_ID_ALIASES = ("sender_id", "user_id", "sender", "uid", "author")

SUPPORTED_EXTENSIONS = {
    ".xml": "xml",
    ".csv": "csv",
    ".jsonl": "jsonl",
    ".ndjson": "jsonl",
    ".json": "json",
    ".srt": "srt",
    ".vtt": "vtt",
}

_SUBTITLE_ARROW_RE = re.compile(
    r"^\s*(?:-\s*)?\d{1,3}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?\s*-->\s*\S+"
)
_SUBTITLE_TS_RE = re.compile(
    r"^(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$"
)
_TAG_RE = re.compile(r"<[^>]+>")


def _read_source_text(path_or_text):
    """兼容文件路径（PathLike / str）与原始文本字符串，返回 (text, ext_or_none)。"""
    if isinstance(path_or_text, os.PathLike):
        path = os.fspath(path_or_text)
        with open(path, encoding="utf-8-sig") as f:
            return f.read(), os.path.splitext(path)[1].lower()
    if isinstance(path_or_text, (bytes, bytearray)):
        return path_or_text.decode("utf-8-sig"), None
    if isinstance(path_or_text, str):
        if "\n" not in path_or_text and "\r" not in path_or_text and os.path.isfile(path_or_text):
            with open(path_or_text, encoding="utf-8-sig") as f:
                return f.read(), os.path.splitext(path_or_text)[1].lower()
        return path_or_text.lstrip("\ufeff"), None
    raise TypeError(f"不支持的语料输入类型: {type(path_or_text).__name__}")


def _resolve_col(available_cols, explicit_name, aliases, required_label):
    if explicit_name:
        if explicit_name not in available_cols:
            raise ValueError(
                f"指定的 {required_label} 列 '{explicit_name}' 不存在，可用列: {list(available_cols)}"
            )
        return explicit_name
    lower_map = {c.strip().lower(): c for c in available_cols}
    for alias in aliases:
        if alias in available_cols:
            return alias
        if alias.lower() in lower_map:
            return lower_map[alias.lower()]
    if required_label is not None:
        raise ValueError(
            f"缺少必需的 {required_label} 列（默认支持 {list(aliases)}），当前列: {list(available_cols)}"
        )
    return None


def _parse_video_sec(raw_val, line_no):
    if raw_val is None or isinstance(raw_val, bool):
        raise ValueError(f"第 {line_no} 行时间值非法: {raw_val!r}")
    if isinstance(raw_val, str):
        cleaned = raw_val.strip()
        if not cleaned:
            raise ValueError(f"第 {line_no} 行时间值为空")
        raw_val = cleaned
    try:
        val = float(raw_val)
    except (TypeError, ValueError) as e:
        raise ValueError(f"第 {line_no} 行时间值无法解析为数字: {raw_val!r}") from e
    if not math.isfinite(val) or val < 0:
        raise ValueError(f"第 {line_no} 行时间值必须为非负有限数值，当前为: {raw_val!r}")
    return val


def _to_unix_ts(raw_ts):
    """支持 Unix 秒数与 ISO-8601 字符串，供 bucket_timestamp 统一分桶。"""
    if raw_ts is None or isinstance(raw_ts, bool):
        return None
    if isinstance(raw_ts, (int, float)):
        return raw_ts
    s = str(raw_ts).strip()
    if not s:
        return None
    try:
        return float(s)
    except ValueError:
        pass
    try:
        iso = s[:-1] + "+00:00" if s.endswith("Z") else s
        dt = datetime.fromisoformat(iso)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.timestamp()
    except ValueError:
        return None


def _prepare_salts(include_meta, bucket_sec, primary_salt, secondary_salt):
    if not include_meta:
        return None, None
    _validate_bucket_sec(bucket_sec)
    s1 = primary_salt if (primary_salt is not None and primary_salt != "") else secrets.token_hex(16)
    s2 = secondary_salt if (secondary_salt is not None and secondary_salt != "") else secrets.token_hex(16)
    return s1, s2


def _normalize_col_map(col_map):
    if not col_map:
        return {}
    m = dict(col_map)
    if "video_sec" not in m and "time" in m:
        m["video_sec"] = m["time"]
    if "video_sec" not in m and "sec" in m:
        m["video_sec"] = m["sec"]
    return m


def _sort_and_finalize(records, include_meta):
    if not records:
        raise ValueError("语料中没有有效记录（全部为空文本或空文件）")
    records.sort(key=lambda r: r[0])
    rows = [(r[0], r[1]) for r in records]
    if include_meta:
        metadata = [(r[2], r[3]) for r in records]
        return rows, metadata
    return rows, None


def parse_csv(
    path_or_text,
    col_map=None,
    include_meta=False,
    bucket_sec=3600,
    primary_salt=None,
    secondary_salt=None,
):
    """解析 UTF-8 / UTF-8-BOM CSV 语料，返回 (rows, metadata)。"""
    raw_text, _ = _read_source_text(path_or_text)
    s1, s2 = _prepare_salts(include_meta, bucket_sec, primary_salt, secondary_salt)
    cmap = _normalize_col_map(col_map)

    reader = csv.DictReader(io.StringIO(raw_text))
    if not reader.fieldnames:
        raise ValueError("CSV 缺少表头，无法解析")
    fieldnames = [f.lstrip("\ufeff") if f else f for f in reader.fieldnames]
    reader.fieldnames = fieldnames

    time_col = _resolve_col(fieldnames, cmap.get("video_sec"), TIME_ALIASES, "时间(video_sec)")
    text_col = _resolve_col(fieldnames, cmap.get("text"), TEXT_ALIASES, "文本(text)")
    send_col = _resolve_col(fieldnames, cmap.get("send_time"), SEND_TIME_ALIASES, None)
    sender_col = _resolve_col(fieldnames, cmap.get("sender_id"), SENDER_ID_ALIASES, None)

    records = []
    for line_no, row in enumerate(reader, start=2):
        # 跳过完全空行（注意：csv.DictReader 会把多余列以 list 形式存入 key=None）
        has_content = False
        for v in row.values():
            if v is None:
                continue
            if isinstance(v, list):
                if any((item or "").strip() for item in v if item is not None):
                    has_content = True
                    break
            elif str(v).strip():
                has_content = True
                break
        if not has_content:
            continue
        raw_text_val = row.get(text_col)
        text = (raw_text_val or "").strip()
        if not text:
            continue
        sec = _parse_video_sec(row.get(time_col), line_no)
        if include_meta:
            tb = bucket_timestamp(_to_unix_ts(row.get(send_col)), bucket_sec=bucket_sec) if send_col else None
            anon = anonymize_sender(row.get(sender_col), s1, s2) if sender_col else None
            records.append((sec, text, tb, anon))
        else:
            records.append((sec, text))
    return _sort_and_finalize(records, include_meta)


def parse_jsonl(
    path_or_text,
    col_map=None,
    include_meta=False,
    bucket_sec=3600,
    primary_salt=None,
    secondary_salt=None,
):
    """解析 JSONL / NDJSON 语料，返回 (rows, metadata)。"""
    raw_text, _ = _read_source_text(path_or_text)
    s1, s2 = _prepare_salts(include_meta, bucket_sec, primary_salt, secondary_salt)
    cmap = _normalize_col_map(col_map)

    explicit_time = cmap.get("video_sec")
    explicit_text = cmap.get("text")
    explicit_send = cmap.get("send_time")
    explicit_sender = cmap.get("sender_id")

    records = []
    for line_no, raw_line in enumerate(raw_text.splitlines(), start=1):
        line = raw_line.strip()
        if not line:
            continue
        try:
            obj = json.loads(line)
        except json.JSONDecodeError as e:
            raise ValueError(f"JSONL 第 {line_no} 行不是合法 JSON: {e.msg}") from e
        if not isinstance(obj, dict):
            raise ValueError(f"JSONL 第 {line_no} 行必须为 JSON 对象，实际为 {type(obj).__name__}")

        keys = list(obj.keys())
        time_key = _resolve_col(keys, explicit_time, TIME_ALIASES, f"第 {line_no} 行时间(video_sec)")
        text_key = _resolve_col(keys, explicit_text, TEXT_ALIASES, f"第 {line_no} 行文本(text)")

        raw_txt = obj.get(text_key)
        text = ("" if raw_txt is None else str(raw_txt)).strip()
        if not text:
            continue
        sec = _parse_video_sec(obj.get(time_key), line_no)

        if include_meta:
            send_key = _resolve_col(keys, explicit_send, SEND_TIME_ALIASES, None)
            sender_key = _resolve_col(keys, explicit_sender, SENDER_ID_ALIASES, None)
            tb = bucket_timestamp(_to_unix_ts(obj.get(send_key)), bucket_sec=bucket_sec) if send_key else None
            anon = anonymize_sender(obj.get(sender_key), s1, s2) if sender_key else None
            records.append((sec, text, tb, anon))
        else:
            records.append((sec, text))
    return _sort_and_finalize(records, include_meta)


_JSON_CONTAINER_KEYS = ("records", "items", "data", "comments", "messages", "rows")


def parse_json(
    path_or_text,
    col_map=None,
    include_meta=False,
    bucket_sec=3600,
    primary_salt=None,
    secondary_salt=None,
):
    """解析通用 JSON 语料（支持 list[dict]、单条 dict 或含列表字段的 dict），返回 (rows, metadata)。"""
    raw_text, _ = _read_source_text(path_or_text)
    s1, s2 = _prepare_salts(include_meta, bucket_sec, primary_salt, secondary_salt)
    cmap = _normalize_col_map(col_map)

    explicit_time = cmap.get("video_sec")
    explicit_text = cmap.get("text")
    explicit_send = cmap.get("send_time")
    explicit_sender = cmap.get("sender_id")

    try:
        payload = json.loads(raw_text)
    except json.JSONDecodeError as e:
        raise ValueError(f"JSON 解析失败: {e.msg}") from e

    if isinstance(payload, list):
        items = payload
    elif isinstance(payload, dict):
        items = None
        for key in _JSON_CONTAINER_KEYS:
            if isinstance(payload.get(key), list):
                items = payload[key]
                break
        if items is None:
            items = [payload]
    else:
        raise ValueError(f"JSON 顶层必须为数组或对象，实际为 {type(payload).__name__}")

    records = []
    for idx, obj in enumerate(items, start=1):
        if not isinstance(obj, dict):
            raise ValueError(f"JSON 第 {idx} 条记录必须为对象，实际为 {type(obj).__name__}")
        keys = list(obj.keys())
        time_key = _resolve_col(keys, explicit_time, TIME_ALIASES, f"第 {idx} 条时间(video_sec)")
        text_key = _resolve_col(keys, explicit_text, TEXT_ALIASES, f"第 {idx} 条文本(text)")

        raw_txt = obj.get(text_key)
        text = ("" if raw_txt is None else str(raw_txt)).strip()
        if not text:
            continue
        sec = _parse_video_sec(obj.get(time_key), idx)

        if include_meta:
            send_key = _resolve_col(keys, explicit_send, SEND_TIME_ALIASES, None)
            sender_key = _resolve_col(keys, explicit_sender, SENDER_ID_ALIASES, None)
            tb = bucket_timestamp(_to_unix_ts(obj.get(send_key)), bucket_sec=bucket_sec) if send_key else None
            anon = anonymize_sender(obj.get(sender_key), s1, s2) if sender_key else None
            records.append((sec, text, tb, anon))
        else:
            records.append((sec, text))
    return _sort_and_finalize(records, include_meta)


def _parse_subtitle_timestamp(raw_ts):
    """解析 SRT / WebVTT 时间戳（HH:MM:SS,mmm / HH:MM:SS.mmm / MM:SS.mmm）为非负有限秒数。"""
    s = (raw_ts or "").strip()
    if not s or s.startswith("-"):
        raise ValueError(f"非法字幕时间戳（不支持负值或空值）: {raw_ts!r}")
    m = _SUBTITLE_TS_RE.match(s)
    if not m:
        raise ValueError(f"无法解析字幕时间戳: {raw_ts!r}")
    hours_raw, mins_raw, secs_raw, ms_raw = m.groups()
    hours = int(hours_raw) if hours_raw is not None else 0
    mins = int(mins_raw)
    secs = int(secs_raw)
    ms = int(ms_raw.ljust(3, "0")) if ms_raw is not None else 0
    if secs >= 60 or (hours_raw is not None and mins >= 60):
        raise ValueError(f"字幕时间戳分钟/秒字段越界: {raw_ts!r}")
    val = hours * 3600.0 + mins * 60.0 + secs + ms / 1000.0
    if not math.isfinite(val) or val < 0:
        raise ValueError(f"字幕时间戳必须为非负有限数值: {raw_ts!r}")
    return round(val, 3)


def _clean_subtitle_text(raw_lines):
    """剥离 WebVTT 内联时间戳/标签（<c>、<b> 等）与 HTML 实体，合并为干净单行文本。"""
    joined = " ".join(line.strip() for line in raw_lines if line and line.strip())
    if not joined:
        return ""
    stripped = _TAG_RE.sub("", joined)
    unescaped = html.unescape(stripped)
    return re.sub(r"\s+", " ", unescaped).strip()


def _collapse_rolling_captions(cues):
    """折叠 YouTube 自动生成字幕中的相邻重复或滚动叠加行，保留每段语义的最早 video_sec。"""
    if not cues:
        return []
    collapsed = []
    for sec, text in cues:
        if not text:
            continue
        if not collapsed:
            collapsed.append((sec, text))
            continue
        prev_sec, prev_text = collapsed[-1]
        prev_low = prev_text.lower()
        cur_low = text.lower()
        if cur_low == prev_low:
            continue
        if cur_low.startswith(prev_low):
            collapsed[-1] = (prev_sec, text)
            continue
        if prev_low.startswith(cur_low):
            continue

        # 检测后缀-前缀重叠（处理 YouTube 2 行滚动缓冲窗口）
        max_olap = min(len(prev_text), len(text))
        overlap_len = 0
        min_match = 4 if max_olap >= 4 else max_olap
        for k in range(max_olap, max(min_match - 1, 0), -1):
            if prev_low.endswith(cur_low[:k]):
                # 仅在词边界或含 CJK 字符时触发重叠裁剪，避免误切英文单词前缀
                at_prev_boundary = (k == len(prev_text)) or prev_text[-k - 1].isspace() or ord(prev_text[-k]) > 127
                at_cur_boundary = (k == len(text)) or text[k].isspace() or ord(text[k - 1]) > 127
                if at_prev_boundary and at_cur_boundary:
                    overlap_len = k
                    break
        if overlap_len > 0:
            remainder = text[overlap_len:].strip()
            if not remainder:
                continue
            collapsed.append((sec, remainder))
            continue
        collapsed.append((sec, text))
    return collapsed


def _split_blocks(raw_text):
    normalized = (raw_text or "").replace("\r\n", "\n").replace("\r", "\n")
    return re.split(r"\n\s*\n", normalized.strip())


def parse_srt(
    path_or_text,
    include_meta=False,
    bucket_sec=3600,
    primary_salt=None,
    secondary_salt=None,
):
    """解析 SubRip (.srt) 字幕文件或文本，返回按 video_sec 升序排列的 (rows, metadata)。"""
    raw_text, _ = _read_source_text(path_or_text)
    _prepare_salts(include_meta, bucket_sec, primary_salt, secondary_salt)

    blocks = _split_blocks(raw_text)
    cues = []
    bad_ts_errors = []
    for block in blocks:
        lines = [ln.rstrip() for ln in block.splitlines() if ln.strip()]
        if not lines:
            continue
        ts_idx = None
        for idx, ln in enumerate(lines[:2]):
            if "-->" in ln:
                ts_idx = idx
                break
        if ts_idx is None:
            continue
        start_part = lines[ts_idx].split("-->", 1)[0].strip().split()[0]
        try:
            sec = _parse_subtitle_timestamp(start_part)
        except ValueError as exc:
            bad_ts_errors.append(str(exc))
            continue
        end_part_raw = lines[ts_idx].split("-->", 1)[1].strip()
        if end_part_raw:
            end_token = end_part_raw.split()[0]
            try:
                _parse_subtitle_timestamp(end_token)
            except ValueError as exc:
                bad_ts_errors.append(str(exc))
                continue
        text = _clean_subtitle_text(lines[ts_idx + 1 :])
        if text:
            cues.append((sec, text))

    cues = _collapse_rolling_captions(cues)
    if not cues:
        if bad_ts_errors:
            raise ValueError(f"SRT 字幕时间戳全部无效: {bad_ts_errors[0]}")
        raise ValueError("SRT 字幕中没有有效文本或时间段")

    if include_meta:
        records = [(sec, txt, None, None) for sec, txt in cues]
    else:
        records = cues
    return _sort_and_finalize(records, include_meta)


def parse_vtt(
    path_or_text,
    include_meta=False,
    bucket_sec=3600,
    primary_salt=None,
    secondary_salt=None,
):
    """解析 WebVTT (.vtt) 字幕文件，清理元数据头/定位标签/滚动重复，返回 (rows, metadata)。"""
    raw_text, _ = _read_source_text(path_or_text)
    _prepare_salts(include_meta, bucket_sec, primary_salt, secondary_salt)

    blocks = _split_blocks(raw_text)
    cues = []
    bad_ts_errors = []
    for b_idx, block in enumerate(blocks):
        lines = [ln.rstrip() for ln in block.splitlines() if ln.strip()]
        if not lines:
            continue
        first_up = lines[0].lstrip("\ufeff").strip().upper()
        if b_idx == 0 and first_up.startswith("WEBVTT"):
            # 允许第一块在 WEBVTT 头后无空行直接跟 cue 的非标准情况，否则跳过头部元数据
            if not any("-->" in ln for ln in lines):
                continue
        if first_up.startswith(("NOTE", "STYLE", "REGION")):
            continue
        ts_idx = None
        for idx, ln in enumerate(lines[:3]):
            if "-->" in ln:
                ts_idx = idx
                break
        if ts_idx is None:
            continue
        start_part = lines[ts_idx].split("-->", 1)[0].strip().split()[0]
        try:
            sec = _parse_subtitle_timestamp(start_part)
        except ValueError as exc:
            bad_ts_errors.append(str(exc))
            continue
        end_part_raw = lines[ts_idx].split("-->", 1)[1].strip()
        if end_part_raw:
            end_token = end_part_raw.split()[0]
            try:
                _parse_subtitle_timestamp(end_token)
            except ValueError as exc:
                bad_ts_errors.append(str(exc))
                continue
        text = _clean_subtitle_text(lines[ts_idx + 1 :])
        if text:
            cues.append((sec, text))

    cues = _collapse_rolling_captions(cues)
    if not cues:
        if bad_ts_errors:
            raise ValueError(f"WebVTT 字幕时间戳全部无效: {bad_ts_errors[0]}")
        raise ValueError("WebVTT 字幕中没有有效文本或时间段")

    if include_meta:
        records = [(sec, txt, None, None) for sec, txt in cues]
    else:
        records = cues
    return _sort_and_finalize(records, include_meta)


def detect_format(path_or_text, fmt=None):
    """根据显式参数、文件扩展名或内容前缀判断语料格式（xml / csv / jsonl / json / srt / vtt）。"""
    if fmt:
        norm = str(fmt).strip().lower().lstrip(".")
        if norm == "ndjson":
            return "jsonl"
        if norm in ("xml", "csv", "jsonl", "json", "srt", "vtt"):
            return norm
        raise ValueError(f"不支持的语料格式: {fmt!r}（仅支持 xml、csv、jsonl、json、srt、vtt）")

    if isinstance(path_or_text, os.PathLike):
        ext = os.path.splitext(os.fspath(path_or_text))[1].lower()
        if ext in SUPPORTED_EXTENSIONS:
            return SUPPORTED_EXTENSIONS[ext]
        raise ValueError(f"不支持的文件扩展名: {ext!r}（支持 .xml/.csv/.jsonl/.ndjson/.json/.srt/.vtt）")

    if isinstance(path_or_text, (bytes, bytearray)):
        path_or_text = path_or_text.decode("utf-8-sig")

    if isinstance(path_or_text, str):
        if "\n" not in path_or_text and "\r" not in path_or_text:
            ext = os.path.splitext(path_or_text.strip())[1].lower()
            if ext in SUPPORTED_EXTENSIONS:
                return SUPPORTED_EXTENSIONS[ext]
        stripped = path_or_text.lstrip("\ufeff").strip()
        if stripped.startswith("WEBVTT"):
            return "vtt"
        if stripped.startswith("<"):
            return "xml"
        if stripped.startswith("["):
            return "json"
        if stripped.startswith("{"):
            if "\n" not in stripped:
                return "json"
            first_line = stripped.splitlines()[0].strip()
            try:
                if isinstance(json.loads(first_line), dict):
                    return "jsonl"
            except json.JSONDecodeError:
                pass
            return "json"
        for ln in stripped.splitlines()[:15]:
            if _SUBTITLE_ARROW_RE.match(ln):
                return "vtt" if "." in ln.split("-->", 1)[0] and "," not in ln.split("-->", 1)[0] else "srt"
        return "csv"

    raise TypeError(f"不支持的语料输入类型: {type(path_or_text).__name__}")


def load_corpus(
    path_or_text,
    fmt=None,
    col_map=None,
    include_meta=False,
    bucket_sec=3600,
    primary_salt=None,
    secondary_salt=None,
    platform="auto",
):
    """统一语料加载入口：支持 B 站 XML、通用 CSV/JSONL/JSON、SRT/VTT 字幕及 YouTube/Twitch/Niconico 导出。"""
    plat = (platform or "auto").strip().lower()
    if plat not in ("auto", "bilibili", "youtube", "youtube_info", "twitch", "niconico"):
        raise ValueError(f"不支持的平台 {platform!r}（可选: auto, bilibili, youtube, youtube_info, twitch, niconico）")

    raw_text, ext = _read_source_text(path_or_text)
    if plat == "auto":
        from danmakucurve.sources.adapters import detect_platform_from_text

        detected = detect_platform_from_text(raw_text)
        if detected in ("youtube", "youtube_info", "twitch", "niconico"):
            plat = detected

    if plat == "youtube":
        from danmakucurve.sources.adapters import parse_youtube_chat

        return parse_youtube_chat(
            raw_text,
            include_meta=include_meta,
            bucket_sec=bucket_sec,
            primary_salt=primary_salt,
            secondary_salt=secondary_salt,
        )
    if plat == "youtube_info":
        from danmakucurve.sources.adapters import parse_youtube_info_json

        parsed = parse_youtube_info_json(
            raw_text,
            include_meta=include_meta,
            bucket_sec=bucket_sec,
            primary_salt=primary_salt,
            secondary_salt=secondary_salt,
        )
        ts_rows = parsed["timestamped_rows"]
        if not ts_rows:
            raise ValueError("YouTube .info.json 中未检测到含时间戳评论，请搭配字幕使用多轨对齐模式。")
        return ts_rows, (parsed["timestamped_metadata"] if include_meta else None)
    if plat == "twitch":
        from danmakucurve.sources.adapters import parse_twitch_chat

        return parse_twitch_chat(
            raw_text,
            include_meta=include_meta,
            bucket_sec=bucket_sec,
            primary_salt=primary_salt,
            secondary_salt=secondary_salt,
        )
    if plat == "niconico":
        from danmakucurve.sources.adapters import parse_niconico_chat

        return parse_niconico_chat(
            raw_text,
            include_meta=include_meta,
            bucket_sec=bucket_sec,
            primary_salt=primary_salt,
            secondary_salt=secondary_salt,
        )

    if fmt:
        resolved_fmt = detect_format(raw_text, fmt=fmt)
    elif ext is not None:
        if ext in SUPPORTED_EXTENSIONS:
            resolved_fmt = SUPPORTED_EXTENSIONS[ext]
        else:
            raise ValueError(f"不支持的文件扩展名: {ext!r}（支持 .xml/.csv/.jsonl/.ndjson/.json/.srt/.vtt）")
    else:
        resolved_fmt = detect_format(raw_text, fmt=None)

    if resolved_fmt == "srt":
        return parse_srt(
            raw_text,
            include_meta=include_meta,
            bucket_sec=bucket_sec,
            primary_salt=primary_salt,
            secondary_salt=secondary_salt,
        )

    if resolved_fmt == "vtt":
        return parse_vtt(
            raw_text,
            include_meta=include_meta,
            bucket_sec=bucket_sec,
            primary_salt=primary_salt,
            secondary_salt=secondary_salt,
        )

    if resolved_fmt == "xml":
        if include_meta:
            meta_rows = parse_xml_with_metadata(
                raw_text,
                bucket_sec=bucket_sec,
                primary_salt=primary_salt,
                secondary_salt=secondary_salt,
            )
            if not meta_rows:
                raise ValueError("语料中没有有效记录（XML 无有效弹幕）")
            rows = [(sec, txt) for sec, txt, _, _ in meta_rows]
            metadata = [(tb, anon) for _, _, tb, anon in meta_rows]
            return rows, metadata
        rows = parse_xml(raw_text)
        if not rows:
            raise ValueError("语料中没有有效记录（XML 无有效弹幕）")
        return rows, None

    if resolved_fmt == "csv":
        return parse_csv(
            raw_text,
            col_map=col_map,
            include_meta=include_meta,
            bucket_sec=bucket_sec,
            primary_salt=primary_salt,
            secondary_salt=secondary_salt,
        )

    if resolved_fmt == "jsonl":
        return parse_jsonl(
            raw_text,
            col_map=col_map,
            include_meta=include_meta,
            bucket_sec=bucket_sec,
            primary_salt=primary_salt,
            secondary_salt=secondary_salt,
        )

    if resolved_fmt == "json":
        return parse_json(
            raw_text,
            col_map=col_map,
            include_meta=include_meta,
            bucket_sec=bucket_sec,
            primary_salt=primary_salt,
            secondary_salt=secondary_salt,
        )

    raise ValueError(f"未知语料格式: {resolved_fmt!r}")
