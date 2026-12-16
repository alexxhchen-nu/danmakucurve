"""DanmakuCurve Decoupled FastAPI Backend.

Provides CORS-enabled REST API endpoints for the modern React + ECharts frontend.
Can run locally, on a cloud server, or inside Google Colab GPU.

Usage:
  uvicorn api:app --host 0.0.0.0 --port 8000 --reload
  # or
  python api.py
"""
from __future__ import annotations

import argparse
import asyncio
from collections import Counter, deque
from dataclasses import asdict
import importlib.util
import inspect
import ipaddress
import json
import os
import re
import tempfile
import threading
import time
from typing import Awaitable, Callable, Optional
from urllib.parse import urlparse

import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool

from danmakucurve.runtime.batch import parse_targets
from danmakucurve.runtime.cache import DanmakuCache
from danmakucurve.analytics.curve import (
    _fmt_mmss,
    bin_counts,
    bin_relative_progress,
    project_chapters_to_bins,
    project_heatmap_to_bins,
    resolve_bin_sec,
    summarize_peaks,
)
from danmakucurve.sources.danmaku import bvid_from_url, fetch_xml
from danmakucurve.nlp.discover import (
    SEMANTIC_MODEL_SPECS,
    call_universal_llm,
    detect_semantic_lang,
    discover_taxonomy,
    infer_provider_from_key,
    list_universal_models,
    resolve_universal_endpoint,
    score_corpus_semantic,
)
from danmakucurve.sources.importers import detect_format, load_corpus
from danmakucurve.nlp.label import label_all
from danmakucurve.runtime.manifest import TOOL_VERSION, build_single_manifest, sha256_text
from danmakucurve.nlp.taxonomy import BUILTIN_NAMES, build_taxonomy_from_rows, load_taxonomy
from danmakucurve.sources.youtube_tracks import (
    YOUTUBE_COMMENT_THREADS_URL,
    TrackBundle,
    align_comments_to_transcript,
    assemble_youtube_tracks,
    fetch_youtube_api_comments,
    fetch_youtube_keyless,
    validate_youtube_api_url,
)

from danmakucurve._paths import get_project_root
HERE = get_project_root()
DATA_DIR = os.path.join(HERE, "data")
WEB_DIST_DIR = os.path.join(HERE, "web", "dist")

MAX_UPLOAD_BYTES = 20 * 1024 * 1024  # 20 MB

_RATE_BUCKETS: dict[str, deque[float]] = {}
_RATE_LOCK = threading.Lock()

_BILI_XML_CACHE: dict[tuple[int, str], tuple[float, str, str]] = {}
_BILI_CACHE_LOCK = threading.Lock()
_BILI_CACHE_TTL_SEC = 900.0
_BILI_CACHE_MAX = 256


def _format_bilibili_fetch_error(exc: Exception) -> str:
    msg = str(exc)
    if "412" in msg or "Precondition Failed" in msg:
        return "B 站云端风控限流 (HTTP 412)：请稍后重试，或改用本地部署 / 上传 .xml 文件"
    return f"Failed to fetch Bilibili danmaku: {exc}"


def _fetch_bilibili_xml_cached(clean_url: str) -> tuple[str, str, str, bool]:
    bvid = bvid_from_url(clean_url)
    cache_key = (id(fetch_xml), bvid)
    now = time.monotonic()
    with _BILI_CACHE_LOCK:
        hit = _BILI_XML_CACHE.get(cache_key)
        if hit and (now - hit[0]) < _BILI_CACHE_TTL_SEC:
            return bvid, hit[1], hit[2], True
    title, xml_text = fetch_xml(clean_url)
    with _BILI_CACHE_LOCK:
        if len(_BILI_XML_CACHE) >= _BILI_CACHE_MAX:
            oldest_key = min(_BILI_XML_CACHE, key=lambda k: _BILI_XML_CACHE[k][0])
            _BILI_XML_CACHE.pop(oldest_key, None)
        _BILI_XML_CACHE[cache_key] = (time.monotonic(), str(title or bvid), xml_text)
    return bvid, str(title or bvid), xml_text, False


def _parse_bilibili_xml_bytes(xml_text: str | bytes):
    tmp_path = None
    try:
        xml_bytes = xml_text.encode("utf-8") if isinstance(xml_text, str) else bytes(xml_text)
        with tempfile.NamedTemporaryFile(suffix=".xml", delete=False) as tf:
            tf.write(xml_bytes)
            tmp_path = tf.name
        items, _ = load_corpus(tmp_path)
        return items
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.unlink(tmp_path)


def _resolve_cache_path() -> str:
    env_path = os.environ.get("DANMAKUCURVE_CACHE_PATH", "").strip()
    return env_path if env_path else os.path.join(HERE, ".danmakucurve_cache.sqlite")


def _enforce_rate_limit(request: Request) -> None:
    raw_env = os.environ.get("DANMAKUCURVE_RATE_LIMIT_PER_MIN")
    limit = int(raw_env) if raw_env is not None else 30
    if limit <= 0:
        return
    client_host = request.client.host if request.client else "unknown"
    if client_host == "testclient" and raw_env is None:
        return
    if os.environ.get("DANMAKUCURVE_TRUST_PROXY") == "1":
        xff = request.headers.get("x-forwarded-for", "")
        if xff.strip():
            client_host = xff.split(",")[0].strip()

    now = time.monotonic()
    cutoff = now - 60.0
    with _RATE_LOCK:
        bucket = _RATE_BUCKETS.get(client_host)
        if bucket is None:
            bucket = deque()
            _RATE_BUCKETS[client_host] = bucket
        while bucket and bucket[0] < cutoff:
            bucket.popleft()
        if len(bucket) >= limit:
            raise HTTPException(
                status_code=429,
                detail="请求过于频繁，请稍等片刻再试。 / Too many requests, please wait a moment.",
            )
        bucket.append(now)
        if len(_RATE_BUCKETS) > 4096:
            stale_ips = [ip for ip, dq in _RATE_BUCKETS.items() if not dq or dq[-1] < cutoff]
            for ip in stale_ips:
                _RATE_BUCKETS.pop(ip, None)


def _enforce_comment_limit(items: list) -> None:
    max_comments = int(os.environ.get("DANMAKUCURVE_MAX_COMMENTS", "20000"))
    if max_comments > 0 and len(items) > max_comments:
        raise HTTPException(
            status_code=413,
            detail=(
                f"单次最多分析 {max_comments:,} 条弹幕（当前 {len(items):,} 条）。"
                f" / Single request limit is {max_comments:,} comments."
            ),
        )

SAMPLE_CATALOG = [
    {
        "id": "sample_hajimi",
        "bvid": "BV1JjZsYHEHE",
        "title_zh": "鬼畜 · 哈基米：我无怨无悔",
        "title_en": "Remix · Hajimi: No Regrets",
        "category_zh": "鬼畜娱乐",
        "category_en": "Remix / Humor",
        "filename": "sample_BV1JjZsYHEHE.xml",
    },
    {
        "id": "sample_cat_house",
        "bvid": "BV1614y197xJ",
        "title_zh": "萌宠手工 · 给猫做房子",
        "title_en": "Pets & DIY · Building a Cat House",
        "category_zh": "萌宠手工",
        "category_en": "Pets & Crafts",
        "filename": "sample_BV1614y197xJ.xml",
    },
    {
        "id": "sample_mountain_water",
        "bvid": "BV1YNZvYzELw",
        "title_zh": "自然动物 · 在山上放一盆水",
        "title_en": "Wildlife · A Bowl of Water on the Mountain",
        "category_zh": "自然动物",
        "category_en": "Nature & Wildlife",
        "filename": "sample_BV1YNZvYzELw.xml",
    },
]

_SAMPLE_BY_ID = {item["id"]: item for item in SAMPLE_CATALOG}
_SAMPLE_BY_BVID = {item["bvid"]: item["id"] for item in SAMPLE_CATALOG}
_ALLOWED_TAXONOMY_IDS = frozenset(list(BUILTIN_NAMES) + ["__custom__"])

MODEL_CHOICES = [
    "Qwen/Qwen2.5-1.5B-Instruct",
    "Qwen/Qwen2.5-7B-Instruct",
    "Qwen/Qwen2.5-14B-Instruct",
    "Qwen/Qwen2.5-0.5B-Instruct",
]

_LABELER_CACHE: dict[tuple[str, str, str], object] = {}
_LABELER_CACHE_LOCK = threading.Lock()


def _has_module(name: str) -> bool:
    return importlib.util.find_spec(name) is not None


def _detect_capabilities() -> dict:
    has_torch = _has_module("torch")
    has_transformers = _has_module("transformers")
    has_vllm = _has_module("vllm")
    has_fastembed = _has_module("fastembed")
    gpu_available = False
    if has_torch:
        try:
            import torch  # type: ignore

            gpu_available = bool(torch.cuda.is_available())
        except Exception:
            gpu_available = False
    if not gpu_available and _has_module("onnxruntime"):
        try:
            import onnxruntime as ort  # type: ignore

            gpu_available = "CUDAExecutionProvider" in ort.get_available_providers()
        except Exception:
            gpu_available = False
    backends = ["rule", "openai"]
    if has_fastembed:
        backends.append("semantic")
    if has_torch and has_transformers:
        backends.append("hf")
    if has_vllm:
        backends.append("vllm")
    return {
        "backends": backends,
        "gpu_available": gpu_available,
    }


def _validate_external_api_base(url: str) -> str:
    """Validate OpenAI-compatible base URL and block private/metadata SSRF targets."""
    cleaned = (url or "").strip().rstrip("/")
    parsed = urlparse(cleaned)
    if parsed.scheme not in {"https", "http"} or not parsed.hostname:
        raise HTTPException(status_code=400, detail="api_base_url must be a valid http(s) URL.")
    host = parsed.hostname.lower()
    if parsed.scheme == "http" and host not in {"localhost", "127.0.0.1"}:
        raise HTTPException(status_code=400, detail="External API URL must use https:// (except localhost).")
    # Block link-local / cloud metadata IPs
    try:
        ip = ipaddress.ip_address(host)
        if ip.is_link_local or ip.is_multicast or ip.is_reserved:
            raise HTTPException(status_code=400, detail="Blocked non-routable API host.")
    except ValueError:
        pass
    return cleaned


def _resolve_openai_creds(
    api_base_url: Optional[str],
    api_key: Optional[str],
    model_name: Optional[str] = None,
) -> tuple[str, str, str]:
    client_key = (api_key or "").strip()
    server_key = os.environ.get("DANMAKUCURVE_LLM_API_KEY", "").strip()
    resolved_key = client_key or server_key

    inferred_base, _, inferred_model = infer_provider_from_key(resolved_key)
    client_base = (api_base_url or "").strip()
    if client_base:
        resolved_base = client_base
    elif inferred_base:
        resolved_base = inferred_base
    elif server_key and not client_key:
        resolved_base = os.environ.get("DANMAKUCURVE_LLM_API_BASE", "https://api.deepseek.com/v1").strip()
    else:
        resolved_base = ""

    client_model = (model_name or "").strip()
    if client_model:
        resolved_model = client_model
    elif inferred_model:
        resolved_model = inferred_model
    elif server_key and not client_key:
        resolved_model = os.environ.get("DANMAKUCURVE_LLM_MODEL", "deepseek-chat").strip()
    else:
        resolved_model = "gpt-4o-mini"
    return resolved_base, resolved_key, resolved_model


def _label_with_openai_compat(
    items,
    taxonomy,
    api_base_url: str,
    api_key: str,
    model_name: str,
    api_protocol: str = "auto",
    auth_header: str = "auto",
    custom_headers: Optional[str] = None,
    batch_size: int = 40,
):
    """Classify (sec, text) items in batches using any OpenAI / Anthropic / Ollama / custom endpoint."""
    eff_base, eff_key, eff_model = _resolve_openai_creds(api_base_url, api_key, model_name)
    try:
        spec = resolve_universal_endpoint(
            api_base_url=eff_base,
            api_key=eff_key,
            model_name=eff_model,
            api_protocol=api_protocol,
            auth_header=auth_header,
            custom_headers=custom_headers,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    valid_labels = list(taxonomy.labels)
    valid_set = set(valid_labels)
    desc_lines = "\n".join(
        f"- {lab}: {taxonomy.descriptions.get(lab, '')}" for lab in valid_labels
    )
    sys_prompt = (
        f"You are a fast, accurate classifier for video comments.\n"
        f"Allowed labels (use EXACTLY these strings): {json.dumps(valid_labels, ensure_ascii=False)}\n"
        f"Definitions:\n{desc_lines}\n"
        f"Return ONLY a JSON array of label strings with the exact same length and order as the input array. No markdown, no extra text."
    )

    labeled = []
    for start in range(0, len(items), batch_size):
        chunk = items[start : start + batch_size]
        texts = [str(row[1]) for row in chunk]
        try:
            content = call_universal_llm(
                system_prompt=sys_prompt,
                user_prompt=json.dumps(texts, ensure_ascii=False),
                api_base_url=spec["base"],
                api_key=eff_key,
                model_name=spec["model"],
                temperature=0.0,
                api_protocol=api_protocol,
                auth_header=auth_header,
                custom_headers=custom_headers,
                timeout=45,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"External API request failed: {exc}") from exc

        try:
            content = re.sub(r"^```(?:json)?\s*|\s*```$", "", content, flags=re.I | re.S).strip()
            parsed = json.loads(content)
            if isinstance(parsed, dict):
                parsed = next((v for v in parsed.values() if isinstance(v, list)), [])
            if not isinstance(parsed, list):
                parsed = []
        except Exception:
            parsed = []

        for idx, row in enumerate(chunk):
            sec, txt = float(row[0]), str(row[1])
            cand = str(parsed[idx]).strip() if idx < len(parsed) else ""
            if cand in valid_set:
                lab = cand
            else:
                lab = label_all([(sec, txt)], taxonomy=taxonomy)[0][2]
            labeled.append((sec, txt, lab))

    return labeled


def _get_llm_labeler(backend: str, model_name: str, taxonomy):
    key = (backend, model_name, taxonomy.config_hash)
    with _LABELER_CACHE_LOCK:
        cached = _LABELER_CACHE.get(key)
        if cached is not None:
            return cached
        if backend == "vllm":
            from danmakucurve.nlp.vllm_label import VLLMLabeler

            labeler = VLLMLabeler(model_name=model_name, taxonomy=taxonomy)
        else:
            from danmakucurve.nlp.llm_label import LLMLabeler

            labeler = LLMLabeler(model_name=model_name, taxonomy=taxonomy)
        _LABELER_CACHE[key] = labeler
        return labeler


def _resolve_taxonomy(taxonomy_id: str, custom_taxonomy_json: Optional[str]):
    if taxonomy_id not in _ALLOWED_TAXONOMY_IDS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported taxonomy_id: {taxonomy_id!r}.",
        )
    if taxonomy_id == "__custom__":
        if not custom_taxonomy_json:
            raise HTTPException(
                status_code=400,
                detail="custom_taxonomy_json is required when taxonomy_id is '__custom__'.",
            )
        try:
            rows = json.loads(custom_taxonomy_json)
        except json.JSONDecodeError as exc:
            raise HTTPException(status_code=400, detail=f"Invalid custom_taxonomy_json: {exc}") from exc
        if not isinstance(rows, list) or not rows:
            raise HTTPException(status_code=400, detail="Custom taxonomy must be a non-empty list of rows.")
        normalized = []
        for row in rows:
            if isinstance(row, dict):
                raw_ex = row.get("examples", "")
                if isinstance(raw_ex, (list, tuple)):
                    ex_str = ", ".join(str(x).strip() for x in raw_ex if str(x).strip())
                else:
                    ex_str = str(raw_ex).strip()
                normalized.append(
                    [
                        str(row.get("label", "")).strip(),
                        str(row.get("description", "")).strip(),
                        ex_str,
                        str(row.get("color", "")).strip(),
                    ]
                )
            elif isinstance(row, (list, tuple)):
                padded = list(row) + [""] * max(0, 4 - len(row))
                normalized.append([str(x).strip() for x in padded[:4]])
        try:
            return build_taxonomy_from_rows("custom_web_taxonomy", normalized)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
    return load_taxonomy(taxonomy_id)


_ALLOWED_UPLOAD_EXTS = {".xml", ".csv", ".jsonl", ".ndjson", ".json", ".srt", ".vtt"}
_YOUTUBE_URL_RE = re.compile(r"(?:^https?://)?(?:www\.|m\.)?(?:youtube\.com/|youtu\.be/)", re.IGNORECASE)


def _pool_corpus_items(fetched_ok: list[dict], max_total: int = 1200) -> list[tuple[float, str]]:
    """Sample balanced, evenly-spaced items across fetched videos for corpus-level discovery."""
    if not fetched_ok:
        return []
    n_vids = len(fetched_ok)
    per_video = max(20, min(400, max_total // max(1, n_vids)))
    pooled: list[tuple[float, str]] = []
    for entry in fetched_ok:
        items = entry.get("items") or []
        n = len(items)
        if n <= per_video:
            pooled.extend(items)
        else:
            pooled.extend(items[int(i * n / per_video)] for i in range(per_video))
        if len(pooled) >= max_total:
            return pooled[:max_total]
    return pooled[:max_total]


def _taxonomy_from_discovered(disc: dict, taxonomy_name: str = "auto_discovered_corpus"):
    """Build a Taxonomy object directly from a discover_taxonomy() response dict."""
    norm_rows = []
    for cat in disc.get("categories") or []:
        exs = cat.get("examples") or []
        if isinstance(exs, (list, tuple)):
            ex_str = ", ".join(str(x).strip() for x in exs if str(x).strip())
        else:
            ex_str = str(exs).strip()
        norm_rows.append(
            [
                str(cat.get("label", "")).strip(),
                str(cat.get("description", "")).strip(),
                ex_str,
                str(cat.get("color", "")).strip(),
            ]
        )
    return build_taxonomy_from_rows(
        taxonomy_name,
        norm_rows,
        default_label=disc.get("default_label"),
    )


def _normalize_url_source_type(source_type: str, url: Optional[str]) -> str:
    """Normalize bilibili source_type to youtube when given a YouTube URL."""
    if source_type == "bilibili" and url and _YOUTUBE_URL_RE.search(url.strip()):
        return "youtube"
    return source_type


def _load_source_items(
    source_type: str,
    sample_id: Optional[str],
    url: Optional[str],
    upload_bytes: Optional[bytes],
    upload_filename: Optional[str],
    title_override: Optional[str],
):
    if source_type == "sample":
        chosen_id = sample_id or SAMPLE_CATALOG[0]["id"]
        sample = _SAMPLE_BY_ID.get(chosen_id)
        if not sample:
            raise HTTPException(status_code=400, detail=f"Unknown sample_id: {chosen_id!r}")
        xml_path = os.path.join(DATA_DIR, sample["filename"])
        if not os.path.isfile(xml_path):
            raise HTTPException(status_code=500, detail=f"Sample file not found: {sample['filename']}")
        items, _ = load_corpus(xml_path)
        return (
            items,
            title_override or sample["title_zh"],
            "xml",
            sample["bvid"],
        )

    if source_type == "bilibili":
        clean_url = (url or "").strip()
        if not clean_url:
            raise HTTPException(status_code=400, detail="Please provide a Bilibili video URL or BV ID.")
        try:
            bvid, title, xml_text, _ = _fetch_bilibili_xml_cached(clean_url)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=_format_bilibili_fetch_error(exc)) from exc
        try:
            items = _parse_bilibili_xml_bytes(xml_text)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Failed to parse Bilibili XML: {exc}") from exc
        return items, title_override or title or bvid, "xml", bvid

    if source_type == "upload":
        if not upload_bytes:
            raise HTTPException(status_code=400, detail="Please upload a danmaku, subtitle, or chat file.")
        if len(upload_bytes) > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail="Uploaded file exceeds 20 MB limit.")
        safe_name = os.path.basename(upload_filename or "uploaded.csv")
        _, ext = os.path.splitext(safe_name)
        ext = ext.lower() if ext else ".csv"
        if ext not in _ALLOWED_UPLOAD_EXTS:
            raise HTTPException(
                status_code=400,
                detail=f"Unsupported file extension {ext!r}. Use .xml, .csv, .jsonl, .ndjson, .json, .srt, or .vtt.",
            )
        tmp_path = None
        try:
            with tempfile.NamedTemporaryFile(suffix=ext, delete=False) as tf:
                tf.write(upload_bytes)
                tmp_path = tf.name
            fmt = detect_format(tmp_path)
            items, _ = load_corpus(tmp_path)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Failed to parse uploaded file: {exc}") from exc
        finally:
            if tmp_path and os.path.exists(tmp_path):
                os.unlink(tmp_path)
        stem = os.path.splitext(safe_name)[0]
        return items, title_override or stem, fmt, safe_name

    raise HTTPException(status_code=400, detail=f"Unsupported source_type: {source_type!r}")


def _validate_upload_pair(upload_filename: Optional[str], upload_bytes: bytes) -> tuple[str, bytes]:
    if not upload_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(upload_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Uploaded file exceeds 20 MB limit.")
    safe_name = os.path.basename(upload_filename or "uploaded.csv")
    _, ext = os.path.splitext(safe_name)
    ext = ext.lower() if ext else ".csv"
    if ext not in _ALLOWED_UPLOAD_EXTS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file extension {ext!r}. Use .xml, .csv, .jsonl, .ndjson, .json, .srt, or .vtt.",
        )
    return safe_name, upload_bytes


async def _label_items_async(
    items,
    *,
    taxonomy,
    backend_clean: str,
    model_name: Optional[str],
    api_base_url: Optional[str],
    api_key: Optional[str],
    api_protocol: str,
    auth_header: str,
    custom_headers_json: Optional[str],
    lang: str,
):
    """统一执行单轨或多轨对比语料的分类标注，返回 (labeled, chosen_model)。"""
    chosen_model = None
    if backend_clean == "semantic":
        sem_lang = detect_semantic_lang([str(r[1]) for r in items], lang=lang)
        chosen_model = SEMANTIC_MODEL_SPECS[sem_lang]["model_id"]

        def _run_sem_score():
            with DanmakuCache(_resolve_cache_path()) as cache_db:
                return score_corpus_semantic(items, taxonomy=taxonomy, cache=cache_db, lang=sem_lang)

        try:
            labeled = await run_in_threadpool(_run_sem_score)
        except (ImportError, OSError, RuntimeError) as exc:
            raise HTTPException(
                status_code=503,
                detail=f"Semantic backend requires fastembed: {exc}. Install with pip install \"danmakucurve[discover]\".",
            ) from exc
        return labeled, chosen_model

    if backend_clean == "openai":
        _, _, resolved_mod = _resolve_openai_creds(api_base_url, api_key, model_name)
        chosen_model = resolved_mod
        labeled = _label_with_openai_compat(
            items=items,
            taxonomy=taxonomy,
            api_base_url=api_base_url or "",
            api_key=api_key or "",
            model_name=chosen_model,
            api_protocol=api_protocol,
            auth_header=auth_header,
            custom_headers=custom_headers_json,
        )
        return labeled, chosen_model

    if backend_clean in {"hf", "vllm"}:
        caps = _detect_capabilities()
        if backend_clean not in caps["backends"]:
            raise HTTPException(
                status_code=400,
                detail=f"Backend '{backend_clean}' is not installed on this server. Available: {caps['backends']}",
            )
        chosen_model = (model_name or MODEL_CHOICES[0]).strip()
        try:
            labeler = _get_llm_labeler(backend_clean, chosen_model, taxonomy)
            labeled = label_all(items, llm_labeler=labeler, taxonomy=taxonomy)
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"LLM labeling failed: {exc}") from exc
        return labeled, chosen_model

    return label_all(items, taxonomy=taxonomy), None


def create_app() -> FastAPI:
    app = FastAPI(
        title="DanmakuCurve API",
        version=TOOL_VERSION,
        description="Decoupled REST API for time-aligned danmaku & livestream emotion curve analysis.",
    )

    cors_env = os.environ.get("DANMAKUCURVE_CORS_ORIGINS", "*").strip()
    allow_origins = [o.strip() for o in cors_env.split(",") if o.strip()] or ["*"]
    cors_kwargs = {
        "allow_origins": allow_origins,
        "allow_credentials": False,
        "allow_methods": ["*"],
        "allow_headers": ["*"],
    }
    if "allow_private_network" in inspect.signature(CORSMiddleware.__init__).parameters:
        cors_kwargs["allow_private_network"] = True
    app.add_middleware(CORSMiddleware, **cors_kwargs)

    @app.middleware("http")
    async def allow_private_network_access(request: Request, call_next):
        response = await call_next(request)
        if (
            request.headers.get("access-control-request-private-network", "").lower() == "true"
            and "access-control-allow-private-network" not in response.headers
        ):
            response.headers["Access-Control-Allow-Private-Network"] = "true"
        return response

    @app.get("/api/health")
    def health():
        caps = _detect_capabilities()
        return {
            "status": "ok",
            "version": TOOL_VERSION,
            "backends": caps["backends"],
            "gpu_available": caps["gpu_available"],
            "server_api_key": bool(os.environ.get("DANMAKUCURVE_LLM_API_KEY", "").strip()),
            "capabilities": {
                "multitrack": True,
                "youtube_keyless": bool(_has_module("yt_dlp") or _has_module("youtube_transcript_api")),
                "youtube_server_key": bool(os.environ.get("DANMAKUCURVE_YOUTUBE_API_KEY", "").strip()),
                "youtube_api": True,
                "batch": True,
                "batch_stream": True,
                "corpus_discover": True,
            },
        }

    @app.post("/api/external/models")
    def list_external_models(
        request: Request,
        api_base_url: str = Form(""),
        api_key: str = Form(""),
        api_protocol: str = Form("auto"),
        auth_header: str = Form("auto"),
        custom_headers_json: str = Form(""),
    ):
        _enforce_rate_limit(request)
        eff_base, eff_key, _ = _resolve_openai_creds(api_base_url, api_key, None)
        try:
            models = list_universal_models(
                api_base_url=eff_base,
                api_key=eff_key,
                api_protocol=api_protocol,
                auth_header=auth_header,
                custom_headers=custom_headers_json,
                timeout=15,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"Failed to fetch models: {exc}") from exc
        return {"models": models}

    @app.get("/api/presets")
    def presets():
        taxonomies = []
        for tid in BUILTIN_NAMES:
            tax = load_taxonomy(tid)
            taxonomies.append(
                {
                    "id": tid,
                    "name": tax.name,
                    "description": tax.description,
                    "labels": list(tax.labels),
                    "default_label": tax.default_label,
                    "colors": dict(tax.colors),
                    "descriptions": dict(tax.descriptions),
                    "examples": {k: list(v) for k, v in tax.examples.items()},
                }
            )
        available_samples = [
            {
                "id": s["id"],
                "bvid": s["bvid"],
                "title_zh": s["title_zh"],
                "title_en": s["title_en"],
                "category_zh": s["category_zh"],
                "category_en": s["category_en"],
            }
            for s in SAMPLE_CATALOG
            if os.path.isfile(os.path.join(DATA_DIR, s["filename"]))
        ]
        return {
            "samples": available_samples,
            "taxonomies": taxonomies,
            "models": MODEL_CHOICES,
        }

    async def _resolve_youtube_bundle_async(
        *,
        clean_yt_url: str,
        clean_yt_key: str,
        eff_yt_endpoint: str,
        extra_pairs: list[tuple[str, bytes]],
        align_comments: bool,
        lang: str,
    ) -> tuple[TrackBundle, str]:
        """优先用自带 Key / 开源免 Key（yt-dlp + youtube-transcript-api），机房风控时回退服务端 Secret。"""
        if not clean_yt_url:
            raise HTTPException(status_code=400, detail="Please provide a YouTube video URL or 11-char ID.")

        server_yt_key = os.environ.get("DANMAKUCURVE_YOUTUBE_API_KEY", "").strip()
        bundle = assemble_youtube_tracks(extra_pairs) if extra_pairs else TrackBundle()
        source_format = "youtube_keyless"

        async def _merge_api_key(active_key: str) -> None:
            api_res = await run_in_threadpool(
                lambda: fetch_youtube_api_comments(
                    clean_yt_url,
                    active_key,
                    max_comments=500,
                    endpoint_url=eff_yt_endpoint,
                )
            )
            bundle.video_id = api_res["video_id"]
            if api_res.get("title") and not bundle.title:
                bundle.title = api_res["title"]
            if api_res.get("duration_sec") is not None:
                bundle.duration_sec = max(bundle.duration_sec or 0.0, float(api_res["duration_sec"]))
            if api_res["timestamped_rows"]:
                bundle.timestamped_comments.extend(api_res["timestamped_rows"])
                bundle.timestamped_comments.sort(key=lambda r: r[0])
            if api_res["untimestamped_comments"]:
                bundle.untimestamped_comments.extend(api_res["untimestamped_comments"])

        if clean_yt_key:
            try:
                await _merge_api_key(clean_yt_key)
                source_format = "youtube_api"
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=str(exc)) from exc
            except Exception as exc:
                raise HTTPException(status_code=502, detail=str(exc)) from exc
        else:
            try:
                keyless_bundle = await run_in_threadpool(
                    lambda: fetch_youtube_keyless(clean_yt_url, max_comments=300)
                )
                bundle.video_id = bundle.video_id or keyless_bundle.video_id
                bundle.title = bundle.title or keyless_bundle.title
                if keyless_bundle.duration_sec is not None:
                    bundle.duration_sec = max(bundle.duration_sec or 0.0, keyless_bundle.duration_sec)
                if not bundle.transcript and keyless_bundle.transcript:
                    bundle.transcript = keyless_bundle.transcript
                if keyless_bundle.timestamped_comments:
                    bundle.timestamped_comments.extend(keyless_bundle.timestamped_comments)
                    bundle.timestamped_comments.sort(key=lambda r: r[0])
                if keyless_bundle.untimestamped_comments:
                    bundle.untimestamped_comments.extend(keyless_bundle.untimestamped_comments)
                if not bundle.heatmap and keyless_bundle.heatmap:
                    bundle.heatmap = keyless_bundle.heatmap
                if not bundle.chapters and keyless_bundle.chapters:
                    bundle.chapters = keyless_bundle.chapters
                bundle.warnings.extend(keyless_bundle.warnings)
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=str(exc)) from exc
            except Exception as keyless_exc:
                if server_yt_key:
                    try:
                        await _merge_api_key(server_yt_key)
                        source_format = "youtube_api"
                        bundle.warnings.append(f"免 Key 抓取受限，已自动回退服务端 YouTube API: {keyless_exc}")
                    except Exception as api_exc:
                        raise HTTPException(
                            status_code=502,
                            detail=f"YouTube 免 Key 与服务端回退均失败: {keyless_exc} | {api_exc}",
                        ) from api_exc
                else:
                    raise HTTPException(
                        status_code=502,
                        detail=(
                            f"{keyless_exc}。如在云端遇到 YouTube 机房 IP 风控，"
                            "可在右上角「数据与计算后端」填入临时 YouTube Data API v3 Key，或在「本地文件」上传 .srt / .info.json。"
                        ),
                    ) from keyless_exc

        should_align = bool(
            (align_comments or not bundle.timestamped_comments)
            and bundle.transcript
            and bundle.untimestamped_comments
        )
        if should_align:
            def _align_yt():
                with DanmakuCache(_resolve_cache_path()) as cache_db:
                    return align_comments_to_transcript(
                        bundle.untimestamped_comments,
                        bundle.transcript,
                        lang=lang,
                        cache=cache_db,
                    )

            try:
                aligned, unaligned, rep = await run_in_threadpool(_align_yt)
                bundle.aligned_comments = aligned
                bundle.unaligned_global = unaligned
                bundle.alignment_report = rep
            except Exception as exc:
                bundle.warnings.append(f"Comment semantic alignment skipped: {exc}")

        return bundle, source_format

    @app.post("/api/discover")
    async def discover_endpoint(
        request: Request,
        source_type: str = Form("sample"),
        sample_id: Optional[str] = Form(None),
        url: Optional[str] = Form(None),
        file: Optional[UploadFile] = File(None),
        max_categories: int = Form(5),
        engine: Optional[str] = Form(None),
        backend: str = Form("rule"),
        model_name: Optional[str] = Form(None),
        api_base_url: Optional[str] = Form(None),
        api_key: Optional[str] = Form(None),
        api_protocol: str = Form("auto"),
        auth_header: str = Form("auto"),
        custom_headers_json: Optional[str] = Form(None),
        title: Optional[str] = Form(None),
        lang: str = Form("auto"),
        youtube_api_key: Optional[str] = Form(None),
        youtube_api_endpoint: Optional[str] = Form(None),
    ):
        _enforce_rate_limit(request)
        t0 = time.perf_counter()
        source_type = _normalize_url_source_type(source_type, url)
        if not (2 <= int(max_categories) <= 10):
            raise HTTPException(status_code=400, detail="max_categories must be between 2 and 10.")

        eff_yt_endpoint = (youtube_api_endpoint or "").strip() or YOUTUBE_COMMENT_THREADS_URL
        if youtube_api_endpoint is not None or source_type == "youtube":
            try:
                validate_youtube_api_url(eff_yt_endpoint)
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=str(exc)) from exc

        upload_bytes = await file.read() if file is not None else None
        upload_filename = file.filename if file is not None else None
        if source_type == "youtube":
            bundle, source_format = await _resolve_youtube_bundle_async(
                clean_yt_url=(url or "").strip(),
                clean_yt_key=(youtube_api_key or "").strip(),
                eff_yt_endpoint=eff_yt_endpoint,
                extra_pairs=[],
                align_comments=False,
                lang=lang,
            )
            _, items, _, _ = bundle.resolve_tracks()
            if not items and bundle.untimestamped_comments:
                items = [(float(i), str(c["text"])) for i, c in enumerate(bundle.untimestamped_comments)]
            resolved_title = (title or "").strip() or bundle.title or f"YouTube {bundle.video_id or ''}".strip()
            source_ref = bundle.video_id or (url or "").strip()
        else:
            items, resolved_title, source_format, source_ref = _load_source_items(
                source_type=source_type,
                sample_id=sample_id,
                url=url,
                upload_bytes=upload_bytes,
                upload_filename=upload_filename,
                title_override=(title or "").strip() or None,
            )
        if not items:
            raise HTTPException(status_code=400, detail="No valid comments found in the selected input.")
        _enforce_comment_limit(items)

        chosen_engine = (engine if engine is not None else backend or "auto").strip().lower()
        if chosen_engine not in {"auto", "semantic", "rule", "openai", "hf", "vllm"}:
            raise HTTPException(status_code=400, detail=f"Unsupported discovery engine: {chosen_engine!r}")

        eff_disc_base, eff_disc_key, eff_disc_model = (
            _resolve_openai_creds(api_base_url, api_key, model_name)
            if chosen_engine == "openai"
            else (api_base_url, api_key, model_name)
        )

        def _run_disc():
            with DanmakuCache(_resolve_cache_path()) as cache_db:
                return discover_taxonomy(
                    items,
                    title=resolved_title,
                    max_categories=int(max_categories),
                    engine=chosen_engine,
                    backend=chosen_engine,
                    api_base_url=eff_disc_base,
                    api_key=eff_disc_key,
                    model_name=eff_disc_model,
                    api_protocol=api_protocol,
                    auth_header=auth_header,
                    custom_headers=custom_headers_json,
                    lang=lang,
                    cache=cache_db,
                )

        try:
            disc = await run_in_threadpool(_run_disc)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except RuntimeError as exc:
            msg = str(exc)
            status = 503 if chosen_engine == "semantic" or "fastembed" in msg.lower() else 502
            raise HTTPException(status_code=status, detail=msg) from exc
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"Category discovery failed: {exc}") from exc

        disc["source"] = {
            "title": resolved_title,
            "source_type": source_type,
            "source_ref": source_ref,
            "source_format": source_format,
        }
        disc["elapsed_sec"] = round(time.perf_counter() - t0, 3)
        return disc

    @app.post("/api/analyze")
    async def analyze(
        request: Request,
        source_type: str = Form("sample"),
        sample_id: Optional[str] = Form(None),
        url: Optional[str] = Form(None),
        file: Optional[UploadFile] = File(None),
        extra_files: Optional[list[UploadFile]] = File(None),
        taxonomy_id: str = Form("zh_danmaku_5"),
        custom_taxonomy_json: Optional[str] = Form(None),
        bin_sec: str = Form("auto"),
        relative_progress: bool = Form(False),
        backend: str = Form("rule"),
        model_name: Optional[str] = Form(None),
        api_base_url: Optional[str] = Form(None),
        api_key: Optional[str] = Form(None),
        api_protocol: str = Form("auto"),
        auth_header: str = Form("auto"),
        custom_headers_json: Optional[str] = Form(None),
        title: Optional[str] = Form(None),
        lang: str = Form("auto"),
        align_comments: bool = Form(False),
        backdrop_mode: str = Form("count"),
        compare_track: str = Form("auto"),
        youtube_api_key: Optional[str] = Form(None),
        youtube_api_endpoint: Optional[str] = Form(None),
    ):
        _enforce_rate_limit(request)
        t0 = time.perf_counter()
        upload_bytes = await file.read() if file is not None else None
        upload_filename = file.filename if file is not None else None

        extra_pairs: list[tuple[str, bytes]] = []
        for ef in (extra_files or []):
            eb = await ef.read()
            if eb:
                extra_pairs.append(_validate_upload_pair(ef.filename, eb))

        backdrop_clean = (backdrop_mode or "count").strip().lower()
        if backdrop_clean not in {"count", "heatmap"}:
            raise HTTPException(status_code=400, detail=f"Unsupported backdrop_mode: {backdrop_mode!r}")
        compare_clean = (compare_track or "auto").strip().lower()

        # Always validate any supplied YouTube API endpoint up front to enforce strict www.googleapis.com whitelist
        source_type = _normalize_url_source_type(source_type, url)
        eff_yt_endpoint = (youtube_api_endpoint or "").strip() or YOUTUBE_COMMENT_THREADS_URL
        if youtube_api_endpoint is not None or source_type == "youtube":
            try:
                validate_youtube_api_url(eff_yt_endpoint)
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=str(exc)) from exc

        taxonomy = _resolve_taxonomy(taxonomy_id, custom_taxonomy_json)

        bundle: Optional[TrackBundle] = None
        secondary_items: list[tuple[float, str]] = []
        secondary_track_name: Optional[str] = None

        if source_type == "youtube":
            bundle, source_format = await _resolve_youtube_bundle_async(
                clean_yt_url=(url or "").strip(),
                clean_yt_key=(youtube_api_key or "").strip(),
                eff_yt_endpoint=eff_yt_endpoint,
                extra_pairs=extra_pairs,
                align_comments=align_comments,
                lang=lang,
            )
            p_name, items, s_name, s_rows = bundle.resolve_tracks()
            bundle.primary_track_name = p_name
            bundle.secondary_track_name = s_name
            secondary_items = s_rows if compare_clean != "off" else []
            secondary_track_name = s_name if secondary_items else None
            resolved_title = (title or "").strip() or bundle.title or f"YouTube {bundle.video_id or ''}".strip()
            source_ref = bundle.video_id or (url or "").strip()
        elif source_type == "upload" and (
            extra_pairs
            or (upload_filename or "").lower().endswith((".info.json", ".srt", ".vtt", ".live_chat.json"))
        ):
            if not upload_bytes:
                raise HTTPException(status_code=400, detail="Please upload a danmaku, subtitle, or chat file.")
            primary_name, primary_bytes = _validate_upload_pair(upload_filename, upload_bytes)
            all_pairs = [(primary_name, primary_bytes)] + extra_pairs
            use_bundle = bool(extra_pairs) or primary_name.lower().endswith(".info.json")
            if use_bundle:
                try:
                    bundle = assemble_youtube_tracks(all_pairs)
                except Exception as exc:
                    raise HTTPException(status_code=400, detail=f"Failed to parse multi-track YouTube bundle: {exc}") from exc
                if align_comments and bundle.transcript and bundle.untimestamped_comments:
                    def _align_upload():
                        with DanmakuCache(_resolve_cache_path()) as cache_db:
                            return align_comments_to_transcript(
                                bundle.untimestamped_comments,
                                bundle.transcript,
                                lang=lang,
                                cache=cache_db,
                            )
                    try:
                        aligned, unaligned, rep = await run_in_threadpool(_align_upload)
                        bundle.aligned_comments = aligned
                        bundle.unaligned_global = unaligned
                        bundle.alignment_report = rep
                    except Exception as exc:
                        bundle.warnings.append(f"Comment semantic alignment skipped: {exc}")
                p_name, items, s_name, s_rows = bundle.resolve_tracks()
                bundle.primary_track_name = p_name
                bundle.secondary_track_name = s_name
                secondary_items = s_rows if compare_clean != "off" else []
                secondary_track_name = s_name if secondary_items else None
                resolved_title = (title or "").strip() or bundle.title or os.path.splitext(primary_name)[0]
                source_format = "youtube_multitrack" if len(all_pairs) > 1 else "youtube_info"
                source_ref = primary_name
            else:
                items, resolved_title, source_format, source_ref = _load_source_items(
                    source_type=source_type,
                    sample_id=sample_id,
                    url=url,
                    upload_bytes=upload_bytes,
                    upload_filename=upload_filename,
                    title_override=(title or "").strip() or None,
                )
        else:
            items, resolved_title, source_format, source_ref = _load_source_items(
                source_type=source_type,
                sample_id=sample_id,
                url=url,
                upload_bytes=upload_bytes,
                upload_filename=upload_filename,
                title_override=(title or "").strip() or None,
            )

        if not items:
            raise HTTPException(status_code=400, detail="No valid comments found in the selected input.")
        _enforce_comment_limit(items)

        # Normalize backend
        backend_clean = (backend or "rule").strip().lower()
        if backend_clean not in {"rule", "semantic", "hf", "vllm", "openai"}:
            raise HTTPException(status_code=400, detail=f"Unsupported backend: {backend_clean!r}")

        labeled, chosen_model = await _label_items_async(
            items,
            taxonomy=taxonomy,
            backend_clean=backend_clean,
            model_name=model_name,
            api_base_url=api_base_url,
            api_key=api_key,
            api_protocol=api_protocol,
            auth_header=auth_header,
            custom_headers_json=custom_headers_json,
            lang=lang,
        )

        secondary_labeled = []
        if secondary_items:
            _enforce_comment_limit(secondary_items)
            secondary_labeled, _ = await _label_items_async(
                secondary_items,
                taxonomy=taxonomy,
                backend_clean=backend_clean,
                model_name=model_name,
                api_base_url=api_base_url,
                api_key=api_key,
                api_protocol=api_protocol,
                auth_header=auth_header,
                custom_headers_json=custom_headers_json,
                lang=lang,
            )

        is_wallclock = bool(bundle is not None and bundle.primary_track_name == "comments_wallclock")
        effective_relative_progress = bool(relative_progress or is_wallclock)

        max_primary_t = max((float(r[0]) for r in labeled), default=0.0)
        max_sec_t = max((float(r[0]) for r in secondary_labeled), default=0.0)
        bundle_dur = float(bundle.duration_sec) if (bundle and bundle.duration_sec is not None) else 0.0
        bin_duration = 100.0 if is_wallclock else max(max_primary_t, max_sec_t, bundle_dur)
        display_duration_sec = bundle_dur if (is_wallclock and bundle_dur > 0) else bin_duration

        if is_wallclock and bundle is not None:
            bundle.warnings.append(
                "该视频未开启字幕且评论区不含时间戳，当前横轴按评论发布先后顺序（0%–100%）展示情绪演进；补充 .srt/.vtt 字幕文件可对齐视频播放进度。"
            )

        try:
            actual_bin_sec, is_auto_bin = resolve_bin_sec(labeled, bin_sec=bin_sec, duration=bin_duration)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        n_bins_rel = 20
        if effective_relative_progress:
            starts, counts = bin_relative_progress(labeled, n_bins=n_bins_rel, taxonomy=taxonomy, duration=bin_duration)
            n_bins = len(starts)
            step = 100.0 / n_bins_rel
            axis_labels = [f"{int(round(s))}%–{int(round(min(100.0, s + step)))}%" for s in starts]
        else:
            starts, counts = bin_counts(labeled, bin_sec=actual_bin_sec, duration=bin_duration, taxonomy=taxonomy)
            n_bins = len(starts)
            axis_labels = [_fmt_mmss(s) for s in starts]

        labels_list = list(taxonomy.labels)
        totals = [sum(counts.get(lab, [0] * n_bins)[i] for lab in labels_list) for i in range(n_bins)]
        proportions = {
            lab: [
                round(counts.get(lab, [0] * n_bins)[i] / totals[i], 4) if totals[i] > 0 else 0.0
                for i in range(n_bins)
            ]
            for lab in labels_list
        }

        # Map each comment to its bin index & build compact comments payload
        bin_buckets: list[list[dict]] = [[] for _ in range(n_bins)]
        comments_payload = []
        has_probs = len(labeled[0]) >= 4 and isinstance(labeled[0][3], dict)
        for idx, row in enumerate(labeled):
            sec = float(row[0])
            text = str(row[1])
            lab = str(row[2])
            if effective_relative_progress:
                b_idx = 0 if bin_duration <= 0 else min(int((sec / bin_duration) * n_bins_rel), n_bins - 1)
            else:
                b_idx = min(int(sec // actual_bin_sec), n_bins - 1)
            entry = {
                "index": idx,
                "sec": round(sec, 2),
                "time_str": f"{int(round(sec))}%" if is_wallclock else _fmt_mmss(sec),
                "text": text,
                "label": lab,
                "bin_index": b_idx,
            }
            if has_probs and isinstance(row[3], dict):
                entry["probs"] = {k: round(float(v), 4) for k, v in row[3].items()}
            comments_payload.append(entry)
            bin_buckets[b_idx].append(entry)

        # Pick up to 6 representative non-duplicate comments per bin for instant tooltip/inspector
        bin_samples: list[list[dict]] = []
        for b_idx in range(n_bins):
            ordered = sorted(
                bin_buckets[b_idx],
                key=lambda c: (0 if c["label"] != taxonomy.default_label else 1),
            )
            seen = set()
            picked = []
            for c in ordered:
                if c["text"] in seen:
                    continue
                seen.add(c["text"])
                picked.append({"time_str": c["time_str"], "text": c["text"], "label": c["label"]})
                if len(picked) >= 6:
                    break
            bin_samples.append(picked)

        peak_summary = summarize_peaks(
            labeled,
            bin_sec=actual_bin_sec,
            taxonomy=taxonomy,
            top_k=3,
            max_quotes=3,
            relative_progress=effective_relative_progress,
            n_bins=n_bins_rel,
        )

        # Distribution summary
        dist_counter = Counter(str(r[2]) for r in labeled)
        total_count = len(labeled)
        distribution = [
            {
                "label": lab,
                "count": dist_counter.get(lab, 0),
                "ratio": round(dist_counter.get(lab, 0) / total_count, 4) if total_count > 0 else 0.0,
                "color": taxonomy.colors.get(lab, "#71717a"),
                "is_default": lab == taxonomy.default_label,
            }
            for lab in labels_list
        ]

        elapsed_sec = round(time.perf_counter() - t0, 3)

        manifest = build_single_manifest(
            input_source=source_ref,
            input_format=source_format,
            input_sha256=sha256_text(f"{source_type}:{source_ref}:{total_count}"),
            taxonomy=taxonomy,
            backend_name=backend_clean,
            model_id=chosen_model,
            bin_sec=actual_bin_sec,
            auto_bin=is_auto_bin,
            relative_progress=effective_relative_progress,
            n_bins=n_bins_rel,
            total_records=total_count,
            label_counts=dict(dist_counter),
            duration_sec=display_duration_sec,
            sparsity=peak_summary["sparsity"],
            elapsed_sec=elapsed_sec,
            multitrack=(bundle.to_summary_dict() if bundle is not None else None),
        )

        duration_str_out = (
            "0%–100%"
            if (is_wallclock and bundle_dur <= 0)
            else _fmt_mmss(display_duration_sec)
        )
        response_payload = {
            "meta": {
                "title": resolved_title,
                "source_type": source_type,
                "source_ref": source_ref,
                "source_format": source_format,
                "total": total_count,
                "duration_sec": round(display_duration_sec, 2),
                "duration_str": duration_str_out,
                "bin_sec": actual_bin_sec,
                "auto_bin": is_auto_bin,
                "relative_progress": bool(effective_relative_progress),
                "backend": backend_clean,
                "model_name": chosen_model,
                "elapsed_sec": elapsed_sec,
                "taxonomy": {
                    "id": taxonomy_id,
                    "name": taxonomy.name,
                    "labels": labels_list,
                    "default_label": taxonomy.default_label,
                    "colors": dict(taxonomy.colors),
                },
            },
            "timeline": {
                "n_bins": n_bins,
                "starts": [round(float(s), 2) for s in starts],
                "axis_labels": axis_labels,
                "totals": totals,
                "counts": counts,
                "proportions": proportions,
                "bin_samples": bin_samples,
            },
            "peaks": peak_summary["peaks"],
            "summary_markdown": peak_summary["markdown"],
            "sparsity": peak_summary["sparsity"],
            "distribution": distribution,
            "comments": comments_payload,
            "manifest": manifest,
        }

        if secondary_labeled and secondary_track_name:
            if effective_relative_progress:
                _, sec_counts = bin_relative_progress(
                    secondary_labeled, n_bins=n_bins_rel, taxonomy=taxonomy, duration=bin_duration
                )
            else:
                _, sec_counts = bin_counts(
                    secondary_labeled, bin_sec=actual_bin_sec, duration=bin_duration, taxonomy=taxonomy
                )
            sec_totals = [sum(sec_counts.get(lab, [0] * n_bins)[i] for lab in labels_list) for i in range(n_bins)]
            sec_props = {
                lab: [
                    round(sec_counts.get(lab, [0] * n_bins)[i] / sec_totals[i], 4) if sec_totals[i] > 0 else 0.0
                    for i in range(n_bins)
                ]
                for lab in labels_list
            }
            response_payload["comparison_track"] = {
                "track_name": secondary_track_name,
                "total": len(secondary_labeled),
                "totals": sec_totals,
                "counts": sec_counts,
                "proportions": sec_props,
            }

        if bundle is not None and bundle.heatmap and not is_wallclock:
            bin_heat = project_heatmap_to_bins(
                bundle.heatmap,
                starts,
                bin_sec=actual_bin_sec,
                duration_sec=bin_duration,
                relative_progress=effective_relative_progress,
                n_bins=n_bins_rel,
            )
            response_payload["heatmap"] = {
                "bin_values": bin_heat,
                "raw": [asdict(h) for h in bundle.heatmap],
                "active_backdrop": backdrop_clean,
            }
            response_payload["backdrop_mode"] = backdrop_clean

        if bundle is not None and bundle.chapters and not is_wallclock:
            response_payload["chapters"] = project_chapters_to_bins(
                bundle.chapters,
                bin_sec=actual_bin_sec,
                duration_sec=bin_duration,
                relative_progress=effective_relative_progress,
                n_bins=n_bins_rel,
                total_bins=n_bins,
            )

        if bundle is not None and bundle.alignment_report is not None:
            response_payload["alignment_summary"] = asdict(bundle.alignment_report)

        return response_payload

    async def _collect_batch_targets(
        urls_text: str,
        sample_ids: str,
        files: Optional[list[UploadFile]],
    ) -> list[dict]:
        targets: list[dict] = []
        seen_keys: set[str] = set()

        for raw_sid in [s.strip() for s in re.split(r"[\r\n,;，；]+", sample_ids or "") if s.strip()]:
            resolved_sid = _SAMPLE_BY_BVID.get(raw_sid, raw_sid)
            dedup_key = f"sample:{resolved_sid}"
            if dedup_key in seen_keys:
                continue
            seen_keys.add(dedup_key)
            targets.append({"kind": "sample", "sample_id": resolved_sid, "ref": raw_sid})

        for raw_url in parse_targets(urls_text or ""):
            clean_url = raw_url.strip()
            if not clean_url:
                continue
            dedup_key = f"url:{clean_url}"
            if dedup_key in seen_keys:
                continue
            seen_keys.add(dedup_key)
            src_type = _normalize_url_source_type("bilibili", clean_url)
            targets.append({"kind": src_type, "url": clean_url, "ref": clean_url})

        for idx, uf in enumerate(files or []):
            raw_bytes = await uf.read()
            if not raw_bytes:
                continue
            safe_name, safe_bytes = _validate_upload_pair(uf.filename, raw_bytes)
            targets.append({"kind": "upload", "filename": safe_name, "bytes": safe_bytes, "ref": f"{idx}:{safe_name}"})

        if not targets:
            raise HTTPException(status_code=400, detail="请至少提供 1 条链接、样例或本地文件。")
        if len(targets) > 100:
            raise HTTPException(status_code=400, detail=f"单次批量分析最多支持 100 条（当前 {len(targets)} 条）。")
        return targets

    def _make_batch_error_item(order_idx: int, spec: dict, error_msg: str) -> dict:
        return {
            "index": order_idx,
            "status": "error",
            "title": spec.get("filename") or spec.get("url") or spec.get("ref") or f"Item {order_idx + 1}",
            "platform": spec["kind"],
            "source_ref": spec.get("ref", ""),
            "source_format": None,
            "total": 0,
            "duration_sec": 0.0,
            "duration_str": "-",
            "counts": {},
            "ratios": {},
            "dominant_label": "",
            "dominant_pct": 0.0,
            "peak_progress_pct": 0,
            "peak_time_label": "-",
            "peak_quote": "",
            "series": {},
            "error": error_msg,
        }

    async def _fetch_batch_targets(
        targets: list[dict],
        *,
        clean_yt_key: str,
        eff_yt_endpoint: str,
        lang: str,
        on_item_done: Optional[Callable[[dict, int, int], Awaitable[None]]] = None,
    ) -> tuple[list[dict], list[dict]]:
        sem = asyncio.Semaphore(4)
        bili_sem = asyncio.Semaphore(2)
        total_targets = len(targets)
        completed_count = 0

        async def _fetch_one(order_idx: int, spec: dict) -> dict:
            nonlocal completed_count
            kind = spec["kind"]
            outcome: dict
            async with sem:
                try:
                    bundle: Optional[TrackBundle] = None
                    if kind == "youtube":
                        bundle, source_format = await _resolve_youtube_bundle_async(
                            clean_yt_url=spec["url"],
                            clean_yt_key=clean_yt_key,
                            eff_yt_endpoint=eff_yt_endpoint,
                            extra_pairs=[],
                            align_comments=False,
                            lang=lang,
                        )
                        p_name, items, _, _ = bundle.resolve_tracks()
                        bundle.primary_track_name = p_name
                        resolved_title = bundle.title or f"YouTube {bundle.video_id or ''}".strip()
                        source_ref = bundle.video_id or spec["url"]
                    elif kind == "upload" and spec["filename"].lower().endswith(".info.json"):
                        bundle = await run_in_threadpool(
                            lambda: assemble_youtube_tracks([(spec["filename"], spec["bytes"])])
                        )
                        p_name, items, _, _ = bundle.resolve_tracks()
                        bundle.primary_track_name = p_name
                        resolved_title = bundle.title or os.path.splitext(spec["filename"])[0]
                        source_format = "youtube_info"
                        source_ref = spec["filename"]
                    elif kind == "sample":
                        items, resolved_title, source_format, source_ref = await run_in_threadpool(
                            lambda: _load_source_items("sample", spec["sample_id"], None, None, None, None)
                        )
                    elif kind == "upload":
                        items, resolved_title, source_format, source_ref = await run_in_threadpool(
                            lambda: _load_source_items("upload", None, None, spec["bytes"], spec["filename"], None)
                        )
                    else:
                        async with bili_sem:
                            try:
                                source_ref, resolved_title, xml_text, cache_hit = await run_in_threadpool(
                                    lambda: _fetch_bilibili_xml_cached(spec["url"])
                                )
                            except Exception as exc:
                                raise HTTPException(
                                    status_code=400, detail=_format_bilibili_fetch_error(exc)
                                ) from exc
                            if not cache_hit:
                                await asyncio.sleep(0.35)
                        try:
                            items = await run_in_threadpool(lambda: _parse_bilibili_xml_bytes(xml_text))
                        except Exception as exc:
                            raise HTTPException(
                                status_code=400, detail=f"Failed to parse Bilibili XML: {exc}"
                            ) from exc
                        source_format = "xml"

                    if not items:
                        raise ValueError("No valid comments found in input.")
                    _enforce_comment_limit(items)
                    outcome = {
                        "ok": True,
                        "order_idx": order_idx,
                        "kind": kind,
                        "items": items,
                        "bundle": bundle,
                        "resolved_title": resolved_title,
                        "source_format": source_format,
                        "source_ref": source_ref,
                    }
                except HTTPException as exc:
                    outcome = {
                        "ok": False,
                        "order_idx": order_idx,
                        "error_item": _make_batch_error_item(order_idx, spec, str(exc.detail)),
                    }
                except Exception as exc:
                    outcome = {
                        "ok": False,
                        "order_idx": order_idx,
                        "error_item": _make_batch_error_item(order_idx, spec, str(exc)),
                    }
            completed_count += 1
            if on_item_done is not None:
                await on_item_done(outcome, completed_count, total_targets)
            return outcome

        outcomes = await asyncio.gather(
            *[_fetch_one(idx, spec) for idx, spec in enumerate(targets)]
        )
        ok_fetched = [o for o in outcomes if o["ok"]]
        failed_items = [o["error_item"] for o in outcomes if not o["ok"]]
        return ok_fetched, failed_items

    @app.post("/api/discover/corpus")
    async def discover_corpus_endpoint(
        request: Request,
        urls_text: str = Form(""),
        sample_ids: str = Form(""),
        files: Optional[list[UploadFile]] = File(None),
        max_categories: int = Form(5),
        engine: Optional[str] = Form(None),
        backend: str = Form("auto"),
        model_name: Optional[str] = Form(None),
        api_base_url: Optional[str] = Form(None),
        api_key: Optional[str] = Form(None),
        api_protocol: str = Form("auto"),
        auth_header: str = Form("auto"),
        custom_headers_json: Optional[str] = Form(None),
        lang: str = Form("auto"),
        youtube_api_key: Optional[str] = Form(None),
    ):
        _enforce_rate_limit(request)
        t0 = time.perf_counter()
        if not (2 <= int(max_categories) <= 10):
            raise HTTPException(status_code=400, detail="max_categories must be between 2 and 10.")

        chosen_engine = (engine if engine is not None else backend or "auto").strip().lower()
        if chosen_engine not in {"auto", "semantic", "rule", "openai", "hf", "vllm"}:
            raise HTTPException(status_code=400, detail=f"Unsupported discovery engine: {chosen_engine!r}")

        targets = await _collect_batch_targets(urls_text, sample_ids, files)
        ok_fetched, failed_items = await _fetch_batch_targets(
            targets,
            clean_yt_key=(youtube_api_key or "").strip(),
            eff_yt_endpoint=YOUTUBE_COMMENT_THREADS_URL,
            lang=lang,
        )
        if not ok_fetched:
            first_err = failed_items[0]["error"] if failed_items else "No valid comments found in any target."
            raise HTTPException(status_code=400, detail=first_err)

        pooled = _pool_corpus_items(ok_fetched, max_total=1200)
        if not pooled:
            raise HTTPException(status_code=400, detail="No valid comments found in the selected corpus.")

        eff_disc_base, eff_disc_key, eff_disc_model = (
            _resolve_openai_creds(api_base_url, api_key, model_name)
            if chosen_engine == "openai"
            else (api_base_url, api_key, model_name)
        )
        corpus_title = f"Corpus ({len(ok_fetched)} videos)"

        def _run_corpus_disc():
            with DanmakuCache(_resolve_cache_path()) as cache_db:
                return discover_taxonomy(
                    pooled,
                    title=corpus_title,
                    max_categories=int(max_categories),
                    engine=chosen_engine,
                    backend=chosen_engine,
                    api_base_url=eff_disc_base,
                    api_key=eff_disc_key,
                    model_name=eff_disc_model,
                    api_protocol=api_protocol,
                    auth_header=auth_header,
                    custom_headers=custom_headers_json,
                    lang=lang,
                    cache=cache_db,
                )

        try:
            disc = await run_in_threadpool(_run_corpus_disc)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except RuntimeError as exc:
            msg = str(exc)
            status = 503 if chosen_engine == "semantic" or "fastembed" in msg.lower() else 502
            raise HTTPException(status_code=status, detail=msg) from exc
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"Corpus category discovery failed: {exc}") from exc

        disc["source"] = {
            "title": corpus_title,
            "source_type": "corpus",
            "n_videos": len(ok_fetched),
            "n_failed": len(failed_items),
            "total_pooled": len(pooled),
        }
        disc["elapsed_sec"] = round(time.perf_counter() - t0, 3)
        return disc

    def _sse_event(event: str, data: dict) -> str:
        return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"

    def _validate_batch_params(
        *,
        taxonomy_id: str,
        custom_taxonomy_json: Optional[str],
        max_categories: int,
        discover_engine: Optional[str],
        backend: str,
        n_progress_bins: int,
    ) -> tuple[bool, Optional[object], str, str, int, float, list[str]]:
        is_auto_discover = taxonomy_id == "__auto__"
        if is_auto_discover:
            if not (2 <= int(max_categories) <= 10):
                raise HTTPException(status_code=400, detail="max_categories must be between 2 and 10.")
            taxonomy = None
        else:
            taxonomy = _resolve_taxonomy(taxonomy_id, custom_taxonomy_json)

        backend_clean = (backend or "rule").strip().lower()
        if backend_clean not in {"rule", "semantic", "hf", "vllm", "openai"}:
            raise HTTPException(status_code=400, detail=f"Unsupported backend: {backend_clean!r}")

        if discover_engine is not None:
            disc_engine_clean = discover_engine.strip().lower()
            if disc_engine_clean not in {"auto", "semantic", "rule", "openai", "hf", "vllm"}:
                raise HTTPException(status_code=400, detail=f"Unsupported discovery engine: {disc_engine_clean!r}")
        else:
            disc_engine_clean = "openai" if backend_clean == "openai" else "auto"

        n_bins = max(10, min(50, int(n_progress_bins or 20)))
        step = 100.0 / n_bins
        progress_labels = [f"{int(round(i * step))}%" for i in range(n_bins)]
        return is_auto_discover, taxonomy, backend_clean, disc_engine_clean, n_bins, step, progress_labels

    def _build_batch_response(
        video_results: list[dict],
        *,
        taxonomy,
        resolved_tax_id: str,
        effective_backend: str,
        discovered_taxonomy,
        n_bins: int,
        progress_labels: list[str],
        step: float,
        elapsed_sec: float,
    ) -> dict:
        labels_list = list(taxonomy.labels)
        ok_videos = [v for v in video_results if v["status"] == "ok"]
        failed_videos = [v for v in video_results if v["status"] != "ok"]
        platform_breakdown = dict(Counter(v["platform"] for v in video_results))
        total_comments = sum(v["total"] for v in ok_videos)

        metric_keys = ["__total__"] + labels_list
        agg_series: dict[str, dict[str, list[float]]] = {}
        for mk in metric_keys:
            if ok_videos:
                mat = np.array([v["series"].get(mk, [0.0] * n_bins) for v in ok_videos], dtype=float)
                agg_series[mk] = {
                    "mean": [round(float(x), 2) for x in np.mean(mat, axis=0)],
                    "std": [round(float(x), 2) for x in np.std(mat, axis=0)],
                    "p25": [round(float(x), 2) for x in np.percentile(mat, 25, axis=0)],
                    "p75": [round(float(x), 2) for x in np.percentile(mat, 75, axis=0)],
                }
            else:
                zeros = [0.0] * n_bins
                agg_series[mk] = {"mean": zeros, "std": zeros, "p25": zeros, "p75": zeros}

        mean_ratios = {
            lab: round(
                float(np.mean([v["ratios"].get(lab, 0.0) for v in ok_videos])), 2
            )
            if ok_videos
            else 0.0
            for lab in labels_list
        }
        non_default_labs = [lab for lab in labels_list if lab != taxonomy.default_label]
        corpus_dom_candidates = non_default_labs or labels_list
        corpus_dominant_label = (
            max(corpus_dom_candidates, key=lambda l: mean_ratios.get(l, 0.0))
            if (ok_videos and corpus_dom_candidates)
            else ""
        )
        corpus_dominant_pct = round(mean_ratios.get(corpus_dominant_label, 0.0), 1)
        act_mean = agg_series["__total__"]["mean"]
        corpus_peak_idx = max(range(n_bins), key=lambda i: act_mean[i]) if ok_videos else 0
        corpus_peak_label = (
            f"{int(round(corpus_peak_idx * step))}%–{int(round(min(100.0, (corpus_peak_idx + 1) * step)))}%"
            if ok_videos
            else "-"
        )

        return {
            "meta": {
                "taxonomy": {
                    "id": resolved_tax_id,
                    "name": taxonomy.name,
                    "labels": labels_list,
                    "default_label": taxonomy.default_label,
                    "colors": dict(taxonomy.colors),
                },
                "backend": effective_backend,
                "elapsed_sec": elapsed_sec,
            },
            "discovered_taxonomy": discovered_taxonomy,
            "corpus_aggregate": {
                "n_total": len(video_results),
                "n_succeeded": len(ok_videos),
                "n_failed": len(failed_videos),
                "total_comments": total_comments,
                "platform_breakdown": platform_breakdown,
                "n_bins": n_bins,
                "progress_labels": progress_labels,
                "mean_ratios": mean_ratios,
                "dominant_label": corpus_dominant_label,
                "dominant_pct": corpus_dominant_pct,
                "peak_progress_label": corpus_peak_label,
                "series": agg_series,
            },
            "videos": video_results,
            "manifest": {
                "tool": "DanmakuCurve",
                "tool_version": TOOL_VERSION,
                "mode": "batch_corpus",
                "taxonomy_id": resolved_tax_id,
                "taxonomy_labels": labels_list,
                "backend": effective_backend,
                "n_progress_bins": n_bins,
                "n_total": len(video_results),
                "n_succeeded": len(ok_videos),
                "n_failed": len(failed_videos),
                "elapsed_sec": elapsed_sec,
            },
        }

    async def _execute_batch_pipeline(
        *,
        targets: list[dict],
        t0: float,
        is_auto_discover: bool,
        taxonomy,
        taxonomy_id: str,
        max_categories: int,
        backend_clean: str,
        disc_engine_clean: str,
        n_bins: int,
        step: float,
        progress_labels: list[str],
        model_name: Optional[str],
        api_base_url: Optional[str],
        api_key: Optional[str],
        api_protocol: str,
        auth_header: str,
        custom_headers_json: Optional[str],
        lang: str,
        youtube_api_key: Optional[str],
        on_progress: Optional[Callable[[dict], Awaitable[None]]] = None,
    ) -> dict:
        if on_progress is not None:
            await on_progress(
                {
                    "phase": "init",
                    "done": 0,
                    "total": len(targets),
                    "ok": 0,
                    "failed": 0,
                    "status": "running",
                }
            )

        fetch_ok_count = 0
        fetch_fail_count = 0

        async def _on_fetch_item(outcome: dict, done_n: int, total_n: int) -> None:
            nonlocal fetch_ok_count, fetch_fail_count
            if outcome["ok"]:
                fetch_ok_count += 1
                title = outcome["resolved_title"] or outcome["source_ref"]
                status_str = "ok"
            else:
                fetch_fail_count += 1
                err_item = outcome["error_item"]
                title = err_item.get("title") or err_item.get("source_ref") or ""
                status_str = "error"
            if on_progress is not None:
                await on_progress(
                    {
                        "phase": "fetch",
                        "done": done_n,
                        "total": total_n,
                        "ok": fetch_ok_count,
                        "failed": fetch_fail_count,
                        "current_title": title,
                        "status": status_str,
                    }
                )

        ok_fetched, failed_videos = await _fetch_batch_targets(
            targets,
            clean_yt_key=(youtube_api_key or "").strip(),
            eff_yt_endpoint=YOUTUBE_COMMENT_THREADS_URL,
            lang=lang,
            on_item_done=_on_fetch_item if on_progress is not None else None,
        )

        discovered_taxonomy = None
        effective_backend = backend_clean
        resolved_tax_id = taxonomy_id

        if is_auto_discover:
            if ok_fetched:
                if on_progress is not None:
                    await on_progress(
                        {
                            "phase": "discover",
                            "done": 0,
                            "total": 1,
                            "ok": len(ok_fetched),
                            "failed": len(failed_videos),
                            "status": "running",
                        }
                    )
                pooled = _pool_corpus_items(ok_fetched, max_total=1200)
                eff_disc_base, eff_disc_key, eff_disc_model = (
                    _resolve_openai_creds(api_base_url, api_key, model_name)
                    if disc_engine_clean == "openai"
                    else (api_base_url, api_key, model_name)
                )
                corpus_title = f"Corpus ({len(ok_fetched)} videos)"

                def _run_batch_disc():
                    with DanmakuCache(_resolve_cache_path()) as cache_db:
                        return discover_taxonomy(
                            pooled,
                            title=corpus_title,
                            max_categories=int(max_categories),
                            engine=disc_engine_clean,
                            backend=disc_engine_clean,
                            api_base_url=eff_disc_base,
                            api_key=eff_disc_key,
                            model_name=eff_disc_model,
                            api_protocol=api_protocol,
                            auth_header=auth_header,
                            custom_headers=custom_headers_json,
                            lang=lang,
                            cache=cache_db,
                        )

                try:
                    discovered_taxonomy = await run_in_threadpool(_run_batch_disc)
                except ValueError as exc:
                    raise HTTPException(status_code=400, detail=str(exc)) from exc
                except RuntimeError as exc:
                    msg = str(exc)
                    status = 503 if disc_engine_clean == "semantic" or "fastembed" in msg.lower() else 502
                    raise HTTPException(status_code=status, detail=msg) from exc
                except Exception as exc:
                    raise HTTPException(status_code=500, detail=f"Corpus category discovery failed: {exc}") from exc

                discovered_taxonomy["source"] = {
                    "title": corpus_title,
                    "source_type": "corpus",
                    "n_videos": len(ok_fetched),
                    "n_failed": len(failed_videos),
                    "total_pooled": len(pooled),
                }
                taxonomy = _taxonomy_from_discovered(discovered_taxonomy, "auto_discovered_corpus")
                resolved_tax_id = "auto_discovered_corpus"
                total_raw_comments = sum(len(e["items"]) for e in ok_fetched)
                if (
                    backend_clean == "rule"
                    and total_raw_comments <= 4000
                    and discovered_taxonomy.get("engine") == "semantic"
                    and "semantic" in _detect_capabilities()["backends"]
                ):
                    effective_backend = "semantic"
                if on_progress is not None:
                    await on_progress(
                        {
                            "phase": "discover",
                            "done": 1,
                            "total": 1,
                            "ok": len(ok_fetched),
                            "failed": len(failed_videos),
                            "status": "ok",
                        }
                    )
            else:
                taxonomy = load_taxonomy("zh_danmaku_5")
                resolved_tax_id = "zh_danmaku_5"

        assert taxonomy is not None
        labels_list = list(taxonomy.labels)
        label_sem = asyncio.Semaphore(4)
        score_done_count = 0
        score_ok_count = 0
        score_fail_count = len(failed_videos)
        score_total = len(ok_fetched)

        async def _score_one(entry: dict) -> dict:
            nonlocal score_done_count, score_ok_count, score_fail_count
            order_idx = entry["order_idx"]
            kind = entry["kind"]
            items = entry["items"]
            bundle: Optional[TrackBundle] = entry["bundle"]
            resolved_title = entry["resolved_title"]
            source_format = entry["source_format"]
            source_ref = entry["source_ref"]
            res_item: dict
            async with label_sem:
                try:
                    labeled, _ = await _label_items_async(
                        items,
                        taxonomy=taxonomy,
                        backend_clean=effective_backend,
                        model_name=model_name,
                        api_base_url=api_base_url,
                        api_key=api_key,
                        api_protocol=api_protocol,
                        auth_header=auth_header,
                        custom_headers_json=custom_headers_json,
                        lang=lang,
                    )

                    is_wallclock = bool(bundle is not None and bundle.primary_track_name == "comments_wallclock")
                    max_primary_t = max((float(r[0]) for r in labeled), default=0.0)
                    bundle_dur = float(bundle.duration_sec) if (bundle and bundle.duration_sec is not None) else 0.0
                    bin_duration = 100.0 if is_wallclock else max(max_primary_t, bundle_dur)
                    display_duration_sec = bundle_dur if (is_wallclock and bundle_dur > 0) else bin_duration
                    duration_str = (
                        "0%–100%"
                        if (is_wallclock and bundle_dur <= 0)
                        else _fmt_mmss(display_duration_sec)
                    )

                    starts, b_counts = bin_relative_progress(
                        labeled, n_bins=n_bins, taxonomy=taxonomy, duration=bin_duration
                    )
                    totals = [
                        sum(b_counts.get(lab, [0] * n_bins)[i] for lab in labels_list)
                        for i in range(n_bins)
                    ]
                    max_bin_total = max(totals) if totals else 0
                    activity_series = [
                        round(totals[i] / max_bin_total * 100.0, 2) if max_bin_total > 0 else 0.0
                        for i in range(n_bins)
                    ]
                    emotion_series = {
                        lab: [
                            round(b_counts.get(lab, [0] * n_bins)[i] / totals[i] * 100.0, 2)
                            if totals[i] > 0
                            else 0.0
                            for i in range(n_bins)
                        ]
                        for lab in labels_list
                    }
                    series_map = {"__total__": activity_series, **emotion_series}

                    dist_counter = Counter(str(r[2]) for r in labeled)
                    total_n = len(labeled)
                    ratios = {
                        lab: round(dist_counter.get(lab, 0) / total_n * 100.0, 2) if total_n > 0 else 0.0
                        for lab in labels_list
                    }
                    non_default = [lab for lab in labels_list if lab != taxonomy.default_label]
                    dom_candidates = non_default or labels_list
                    dominant_label = (
                        max(dom_candidates, key=lambda l: ratios.get(l, 0.0))
                        if dom_candidates
                        else ""
                    )
                    dominant_pct = round(ratios.get(dominant_label, 0.0), 1)

                    peak_idx = max(range(n_bins), key=lambda i: totals[i]) if totals else 0
                    peak_progress_pct = int(round((peak_idx + 0.5) / n_bins * 100))
                    peak_time_label = (
                        f"~{peak_progress_pct}%"
                        if (is_wallclock or display_duration_sec <= 0)
                        else _fmt_mmss((peak_idx + 0.5) / n_bins * display_duration_sec)
                    )
                    peak_quote = ""
                    for r in labeled:
                        b_i = (
                            0
                            if bin_duration <= 0
                            else min(int((float(r[0]) / bin_duration) * n_bins), n_bins - 1)
                        )
                        if b_i == peak_idx and str(r[2]) != taxonomy.default_label:
                            peak_quote = str(r[1])
                            break
                    if not peak_quote and labeled:
                        for r in labeled:
                            b_i = (
                                0
                                if bin_duration <= 0
                                else min(int((float(r[0]) / bin_duration) * n_bins), n_bins - 1)
                            )
                            if b_i == peak_idx:
                                peak_quote = str(r[1])
                                break

                    res_item = {
                        "index": order_idx,
                        "status": "ok",
                        "title": resolved_title,
                        "platform": kind,
                        "source_ref": source_ref,
                        "source_format": source_format,
                        "total": total_n,
                        "duration_sec": round(display_duration_sec, 2),
                        "duration_str": duration_str,
                        "counts": {lab: int(dist_counter.get(lab, 0)) for lab in labels_list},
                        "ratios": ratios,
                        "dominant_label": dominant_label,
                        "dominant_pct": dominant_pct,
                        "peak_progress_pct": peak_progress_pct,
                        "peak_time_label": peak_time_label,
                        "peak_quote": peak_quote,
                        "series": series_map,
                        "error": None,
                    }
                    score_ok_count += 1
                except HTTPException as exc:
                    res_item = _make_batch_error_item(order_idx, targets[order_idx], str(exc.detail))
                    score_fail_count += 1
                except Exception as exc:
                    res_item = _make_batch_error_item(order_idx, targets[order_idx], str(exc))
                    score_fail_count += 1

            score_done_count += 1
            if on_progress is not None:
                await on_progress(
                    {
                        "phase": "score",
                        "done": score_done_count,
                        "total": score_total,
                        "ok": score_ok_count,
                        "failed": score_fail_count,
                        "current_title": res_item.get("title") or res_item.get("source_ref") or "",
                        "status": res_item.get("status", "ok"),
                    }
                )
            return res_item

        scored_results = await asyncio.gather(*[_score_one(e) for e in ok_fetched])
        video_results = sorted([*scored_results, *failed_videos], key=lambda v: v["index"])

        if on_progress is not None:
            await on_progress(
                {
                    "phase": "aggregate",
                    "done": len(video_results),
                    "total": len(video_results),
                    "ok": sum(1 for v in video_results if v["status"] == "ok"),
                    "failed": sum(1 for v in video_results if v["status"] != "ok"),
                    "status": "running",
                }
            )

        elapsed_sec = round(time.perf_counter() - t0, 3)
        return _build_batch_response(
            video_results,
            taxonomy=taxonomy,
            resolved_tax_id=resolved_tax_id,
            effective_backend=effective_backend,
            discovered_taxonomy=discovered_taxonomy,
            n_bins=n_bins,
            progress_labels=progress_labels,
            step=step,
            elapsed_sec=elapsed_sec,
        )

    @app.post("/api/batch")
    async def analyze_batch(
        request: Request,
        urls_text: str = Form(""),
        sample_ids: str = Form(""),
        files: Optional[list[UploadFile]] = File(None),
        taxonomy_id: str = Form("zh_danmaku_5"),
        custom_taxonomy_json: Optional[str] = Form(None),
        max_categories: int = Form(5),
        discover_engine: Optional[str] = Form(None),
        backend: str = Form("rule"),
        model_name: Optional[str] = Form(None),
        api_base_url: Optional[str] = Form(None),
        api_key: Optional[str] = Form(None),
        api_protocol: str = Form("auto"),
        auth_header: str = Form("auto"),
        custom_headers_json: Optional[str] = Form(None),
        lang: str = Form("auto"),
        youtube_api_key: Optional[str] = Form(None),
        n_progress_bins: int = Form(20),
    ):
        _enforce_rate_limit(request)
        t0 = time.perf_counter()
        (
            is_auto_discover,
            taxonomy,
            backend_clean,
            disc_engine_clean,
            n_bins,
            step,
            progress_labels,
        ) = _validate_batch_params(
            taxonomy_id=taxonomy_id,
            custom_taxonomy_json=custom_taxonomy_json,
            max_categories=max_categories,
            discover_engine=discover_engine,
            backend=backend,
            n_progress_bins=n_progress_bins,
        )
        targets = await _collect_batch_targets(urls_text, sample_ids, files)
        return await _execute_batch_pipeline(
            targets=targets,
            t0=t0,
            is_auto_discover=is_auto_discover,
            taxonomy=taxonomy,
            taxonomy_id=taxonomy_id,
            max_categories=max_categories,
            backend_clean=backend_clean,
            disc_engine_clean=disc_engine_clean,
            n_bins=n_bins,
            step=step,
            progress_labels=progress_labels,
            model_name=model_name,
            api_base_url=api_base_url,
            api_key=api_key,
            api_protocol=api_protocol,
            auth_header=auth_header,
            custom_headers_json=custom_headers_json,
            lang=lang,
            youtube_api_key=youtube_api_key,
        )

    @app.post("/api/batch/stream")
    async def analyze_batch_stream(
        request: Request,
        urls_text: str = Form(""),
        sample_ids: str = Form(""),
        files: Optional[list[UploadFile]] = File(None),
        taxonomy_id: str = Form("zh_danmaku_5"),
        custom_taxonomy_json: Optional[str] = Form(None),
        max_categories: int = Form(5),
        discover_engine: Optional[str] = Form(None),
        backend: str = Form("rule"),
        model_name: Optional[str] = Form(None),
        api_base_url: Optional[str] = Form(None),
        api_key: Optional[str] = Form(None),
        api_protocol: str = Form("auto"),
        auth_header: str = Form("auto"),
        custom_headers_json: Optional[str] = Form(None),
        lang: str = Form("auto"),
        youtube_api_key: Optional[str] = Form(None),
        n_progress_bins: int = Form(20),
    ):
        _enforce_rate_limit(request)
        t0 = time.perf_counter()
        (
            is_auto_discover,
            taxonomy,
            backend_clean,
            disc_engine_clean,
            n_bins,
            step,
            progress_labels,
        ) = _validate_batch_params(
            taxonomy_id=taxonomy_id,
            custom_taxonomy_json=custom_taxonomy_json,
            max_categories=max_categories,
            discover_engine=discover_engine,
            backend=backend,
            n_progress_bins=n_progress_bins,
        )
        # UploadFile objects must be read before returning StreamingResponse
        targets = await _collect_batch_targets(urls_text, sample_ids, files)

        queue: asyncio.Queue[Optional[str]] = asyncio.Queue()

        async def _emit_progress(payload: dict) -> None:
            await queue.put(_sse_event("progress", payload))

        async def _worker() -> None:
            try:
                result_payload = await _execute_batch_pipeline(
                    targets=targets,
                    t0=t0,
                    is_auto_discover=is_auto_discover,
                    taxonomy=taxonomy,
                    taxonomy_id=taxonomy_id,
                    max_categories=max_categories,
                    backend_clean=backend_clean,
                    disc_engine_clean=disc_engine_clean,
                    n_bins=n_bins,
                    step=step,
                    progress_labels=progress_labels,
                    model_name=model_name,
                    api_base_url=api_base_url,
                    api_key=api_key,
                    api_protocol=api_protocol,
                    auth_header=auth_header,
                    custom_headers_json=custom_headers_json,
                    lang=lang,
                    youtube_api_key=youtube_api_key,
                    on_progress=_emit_progress,
                )
                await queue.put(_sse_event("complete", result_payload))
            except HTTPException as exc:
                await queue.put(_sse_event("error", {"detail": str(exc.detail), "status_code": exc.status_code}))
            except Exception as exc:
                await queue.put(_sse_event("error", {"detail": str(exc), "status_code": 500}))
            finally:
                await queue.put(None)

        worker_task = asyncio.create_task(_worker())

        async def _event_gen():
            try:
                while True:
                    chunk = await queue.get()
                    if chunk is None:
                        break
                    yield chunk
            finally:
                if not worker_task.done():
                    worker_task.cancel()

        return StreamingResponse(
            _event_gen(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "X-Accel-Buffering": "no",
            },
        )

    # Optional: if pre-built frontend exists in web/dist, serve it at /
    if os.path.isdir(WEB_DIST_DIR) and os.path.isfile(os.path.join(WEB_DIST_DIR, "index.html")):
        app.mount("/", StaticFiles(directory=WEB_DIST_DIR, html=True), name="static-web")

    return app


app = create_app()


def _pick_free_port(host: str, preferred: int) -> int:
    import socket

    bind_host = "127.0.0.1" if host in {"0.0.0.0", "::"} else host
    for candidate in (preferred, 8765, 8766, 8767):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            if sock.connect_ex((bind_host, candidate)) != 0:
                return candidate
    return preferred


def main(argv=None):
    ap = argparse.ArgumentParser(description="Start DanmakuCurve decoupled FastAPI server.")
    ap.add_argument("--host", default="127.0.0.1", help="Bind host (use 0.0.0.0 for cloud/Colab)")
    ap.add_argument("--port", type=int, default=8000, help="Bind port (default 8000, auto-falls back to 8765)")
    ap.add_argument("--reload", action="store_true", help="Enable auto-reload for development")
    ap.add_argument("--open", action="store_true", help="Open Studio UI in default browser")
    args = ap.parse_args(argv)

    chosen_port = _pick_free_port(args.host, args.port)
    target_host = "127.0.0.1" if args.host in {"0.0.0.0", "::"} else args.host
    print(f"DanmakuCurve Studio -> http://{target_host}:{chosen_port}/", flush=True)

    if args.open:
        import webbrowser

        threading.Timer(1.0, lambda: webbrowser.open(f"http://{target_host}:{chosen_port}")).start()

    import uvicorn

    uvicorn.run("danmakucurve.interfaces.api:app", host=args.host, port=chosen_port, reload=args.reload)


if __name__ == "__main__":
    main()
