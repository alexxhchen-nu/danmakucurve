"""抓弹幕 + 解析弹幕 XML。

B 站公开接口，不用登录：
  1. https://api.bilibili.com/x/player/pagelist?bvid=BV...      -> 拿 cid
  2. https://api.bilibili.com/x/v1/dm/list.so?oid=<cid>         -> 弹幕 XML（最多约 1000 条）
"""
import hashlib
import math
import re
import secrets
import time
import xml.etree.ElementTree as ET
from datetime import datetime, timezone

UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)


def bvid_from_url(url_or_bvid):
    m = re.search(r"(BV[0-9A-Za-z]{10})", url_or_bvid)
    if not m:
        raise ValueError(f"没找到 BV 号: {url_or_bvid}")
    return m.group(1)


def _decode(raw):
    """把接口返回的字节变成文字。不看响应头，按内容逐个试：
    未压缩、gzip、zlib、不带头的 deflate、brotli。哪个能解成 UTF-8 就用哪个。"""
    import gzip
    import zlib

    tries = [
        lambda b: b,
        gzip.decompress,
        zlib.decompress,
        lambda b: zlib.decompress(b, -zlib.MAX_WBITS),
    ]
    try:
        import brotli
        tries.append(brotli.decompress)
    except ImportError:
        pass
    for f in tries:
        try:
            return f(raw).decode("utf-8")
        except Exception:
            continue
    raise ValueError(f"接口返回的内容解不开（开头几个字节: {raw[:8]!r}）")


def _get_text(url, params, timeout, referer="https://www.bilibili.com/", retries=2):
    """B 站弹幕接口常返回压缩过的内容，而且响应头不一定写对，所以拿原始字节自己解；遇 412/429/503 短退避重试。"""
    import requests

    headers = {
        "User-Agent": UA,
        "Referer": referer,
        "Origin": "https://www.bilibili.com",
        "Accept": "*/*",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
        "Accept-Encoding": "gzip, deflate",
    }
    for attempt in range(retries + 1):
        with requests.get(url, params=params, headers=headers, timeout=timeout, stream=True) as r:
            status = getattr(r, "status_code", None)
            if status in (412, 429, 503) and attempt < retries:
                time.sleep(0.8 * (attempt + 1))
                continue
            r.raise_for_status()
            return _decode(r.raw.read(decode_content=False))


def fetch_xml(url_or_bvid, page=1, timeout=15):
    """返回 (title, xml_text)。需要能连上 api.bilibili.com。"""
    import json

    if isinstance(page, bool) or not isinstance(page, int) or page < 1:
        raise ValueError(f"分 P 页码必须为正整数，当前为: {page!r}")
    bvid = bvid_from_url(url_or_bvid)
    referer = f"https://www.bilibili.com/video/{bvid}/"
    data = json.loads(
        _get_text("https://api.bilibili.com/x/player/pagelist", {"bvid": bvid}, timeout, referer=referer)
    )
    if data.get("code") != 0:
        raise RuntimeError(f"B 站返回错误: {data.get('message')}")
    pages = data.get("data") or []
    if not pages or page > len(pages):
        raise ValueError(f"分 P 页码 {page} 超出范围（共 {len(pages)} 个分 P）")
    part = pages[page - 1]
    cid = part["cid"]
    title = part.get("part") or bvid
    try:  # 视频标题，拿不到就用分 P 名
        view = json.loads(
            _get_text("https://api.bilibili.com/x/web-interface/view", {"bvid": bvid}, timeout, referer=referer)
        )
        title = view["data"]["title"] or title
    except Exception:
        pass
    try:
        xml_text = _get_text(
            "https://api.bilibili.com/x/v1/dm/list.so",
            {"oid": cid},
            timeout,
            referer=referer,
        )
    except Exception as primary_exc:
        try:
            xml_text = _get_text(
                f"https://comment.bilibili.com/{cid}.xml",
                None,
                timeout,
                referer=referer,
            )
        except Exception:
            raise primary_exc
    return title, xml_text


_XML_FORBIDDEN_RE = re.compile(rb"<!\s*(?:DOCTYPE|ENTITY)\b", re.IGNORECASE)


def _safe_fromstring(xml_text):
    """安全解析 XML：先拒绝包含 DOCTYPE / ENTITY 的输入以防 Billion Laughs DoS。"""
    raw = xml_text.encode("utf-8") if isinstance(xml_text, str) else bytes(xml_text)
    if _XML_FORBIDDEN_RE.search(raw):
        raise ValueError("拒绝解析包含 DOCTYPE 或 ENTITY 声明的 XML（安全限制）")
    return ET.fromstring(raw)


def _parse_video_sec_or_none(raw_sec):
    try:
        val = float(raw_sec)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(val) or val < 0:
        return None
    return val


def parse_xml(xml_text):
    """弹幕 XML -> [(视频秒数, 文本)]，按时间排序。"""
    root = _safe_fromstring(xml_text)
    rows = []
    for d in root.iter("d"):
        p = d.get("p", "")
        text = (d.text or "").strip()
        if not p or not text:
            continue
        video_sec = _parse_video_sec_or_none(p.split(",")[0])
        if video_sec is None:
            continue
        rows.append((video_sec, text))
    rows.sort(key=lambda r: r[0])
    return rows


def _validate_bucket_sec(bucket_sec):
    if isinstance(bucket_sec, bool) or not isinstance(bucket_sec, int) or bucket_sec <= 1:
        raise ValueError(f"bucket_sec 必须是大于 1 的整数，当前为: {bucket_sec!r}")


def bucket_timestamp(raw_ts, bucket_sec=3600):
    """将原始 Unix 发送秒数向下取整为 UTC ISO-8601 时间桶；缺失、非法或负数返回 None。"""
    _validate_bucket_sec(bucket_sec)
    if raw_ts is None:
        return None
    if isinstance(raw_ts, bool):
        return None
    if isinstance(raw_ts, str):
        raw_ts = raw_ts.strip()
        if not raw_ts:
            return None
    try:
        ts_val = float(raw_ts)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(ts_val) or ts_val < 0:
        return None
    bucket_start = (int(ts_val) // bucket_sec) * bucket_sec
    try:
        dt = datetime.fromtimestamp(bucket_start, tz=timezone.utc)
    except (OverflowError, OSError, ValueError):
        return None
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def anonymize_sender(raw_hash, primary_salt, secondary_salt):
    """对发送者哈希做二次加盐 SHA-256 脱敏；空值或缺失返回 None。"""
    if raw_hash is None:
        return None
    cleaned = str(raw_hash).strip()
    if not cleaned:
        return None
    h1 = hashlib.sha256(f"{primary_salt}:{cleaned}".encode("utf-8")).hexdigest()
    return hashlib.sha256(f"{secondary_salt}:{h1}".encode("utf-8")).hexdigest()[:16]


def parse_xml_with_metadata(xml_text, bucket_sec=3600, primary_salt=None, secondary_salt=None):
    """弹幕 XML -> [(视频秒数, 文本, 发送时间桶, 匿名发送者)]，按时间排序。

    绝不返回原始 p[4] 时间戳、原始 p[6] 发送者哈希或盐值。
    """
    _validate_bucket_sec(bucket_sec)
    s1 = primary_salt if (primary_salt is not None and primary_salt != "") else secrets.token_hex(16)
    s2 = secondary_salt if (secondary_salt is not None and secondary_salt != "") else secrets.token_hex(16)

    root = _safe_fromstring(xml_text)
    rows = []
    for d in root.iter("d"):
        p = d.get("p", "")
        text = (d.text or "").strip()
        if not p or not text:
            continue
        parts = p.split(",")
        video_sec = _parse_video_sec_or_none(parts[0])
        if video_sec is None:
            continue
        raw_ts = parts[4] if len(parts) > 4 else None
        raw_sender = parts[6] if len(parts) > 6 else None
        rows.append((
            video_sec,
            text,
            bucket_timestamp(raw_ts, bucket_sec=bucket_sec),
            anonymize_sender(raw_sender, s1, s2),
        ))
    rows.sort(key=lambda r: r[0])
    return rows
