"""可复现实验清单 run_manifest.json 构造与原子写出。

严格过滤盐值、API 密钥与原始用户标识等敏感字段，确保清单可安全随论文与复现包公开。
"""
from datetime import datetime, timezone
import hashlib
import json
import os
import tempfile

TOOL_VERSION = "1.5.0"

_SENSITIVE_KEY_TOKENS = (
    "salt",
    "api_key",
    "apikey",
    "secret",
    "token",
    "password",
    "raw_sender",
    "sender_id",
)


def utc_now_iso():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def sha256_text(text):
    return hashlib.sha256((text or "").encode("utf-8")).hexdigest()


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def sanitize_manifest(obj):
    """递归移除任何敏感字段名，防止凭据或盐值意外落盘。"""
    if isinstance(obj, dict):
        cleaned = {}
        for k, v in obj.items():
            kl = str(k).lower()
            if any(tok in kl for tok in _SENSITIVE_KEY_TOKENS) and not kl.endswith("_provided") and not kl.endswith("_enabled"):
                continue
            cleaned[k] = sanitize_manifest(v)
        return cleaned
    if isinstance(obj, list):
        return [sanitize_manifest(x) for x in obj]
    return obj


def _build_stage2_block(stage2=None):
    defaults = {
        "inference_engine": None,
        "prefix_caching_enabled": False,
        "batch_size": None,
        "context_mode": "off",
        "context_window": 0,
        "context_bypass_fixed": False,
        "genre": None,
        "calibration_method": None,
        "validation_report_sha256": None,
        "ci_level": None,
        "bootstrap_n": None,
        "seed": None,
    }
    if stage2:
        defaults.update(stage2)
    return defaults


def build_single_manifest(
    *,
    input_source,
    input_format,
    input_sha256=None,
    backend_name,
    model_id=None,
    taxonomy=None,
    bin_sec=10,
    auto_bin=False,
    relative_progress=False,
    n_bins=20,
    include_meta=False,
    meta_bucket_sec=None,
    custom_salt_provided=False,
    total_records=0,
    label_counts=None,
    duration_sec=0.0,
    sparsity=None,
    cache_stats=None,
    elapsed_sec=0.0,
    outputs=None,
    stage2=None,
    multitrack=None,
):
    counts = dict(label_counts or {})
    if taxonomy is not None:
        tax_info = {
            "name": taxonomy.name,
            "config_hash": taxonomy.config_hash,
            "labels": list(taxonomy.labels),
            "default_label": taxonomy.default_label,
        }
        default_label = taxonomy.default_label
    else:
        tax_info = {
            "name": "zh_danmaku_5",
            "config_hash": None,
            "labels": ["开心", "惊讶", "感动", "愤怒", "无感"],
            "default_label": "无感",
        }
        default_label = "无感"

    non_default = sum(v for k, v in counts.items() if k != default_label)
    coverage = round(non_default / total_records, 4) if total_records > 0 else 0.0

    payload = {
        "schema_version": "1.0",
        "mode": "single",
        "tool_version": TOOL_VERSION,
        "timestamp_utc": utc_now_iso(),
        "input": {
            "source": str(input_source),
            "format": str(input_format),
            "sha256": input_sha256,
        },
        "backend": {
            "name": str(backend_name),
            "model_id": model_id,
        },
        "taxonomy": tax_info,
        "binning": {
            "bin_sec": bin_sec,
            "auto_bin": bool(auto_bin),
            "relative_progress": bool(relative_progress),
            "n_bins": int(n_bins) if relative_progress else None,
        },
        "privacy": {
            "include_meta": bool(include_meta),
            "meta_bucket_sec": int(meta_bucket_sec) if include_meta and meta_bucket_sec else None,
            "custom_salt_provided": bool(custom_salt_provided),
        },
        "stats": {
            "total_records": int(total_records),
            "non_default_count": int(non_default),
            "coverage_ratio": coverage,
            "duration_sec": round(float(duration_sec), 2),
            "label_counts": counts,
        },
        "sparsity": sparsity or {"warnings": [], "is_sparse": False},
        "cache": cache_stats or {"enabled": False},
        "stage2": _build_stage2_block(stage2),
        "elapsed_sec": round(float(elapsed_sec), 3),
        "outputs": outputs or {},
    }
    if multitrack is not None:
        payload["multitrack"] = multitrack
    return sanitize_manifest(payload)


def build_batch_manifest(
    *,
    targets,
    backend_name,
    model_id=None,
    taxonomy=None,
    bin_sec=10,
    relative_progress=False,
    include_meta=False,
    meta_bucket_sec=None,
    custom_salt_provided=False,
    succeeded=0,
    failed=0,
    resumed_skipped=0,
    cache_stats=None,
    warnings=None,
    elapsed_sec=0.0,
    outputs=None,
    stage2=None,
    multitrack=None,
):
    if taxonomy is not None:
        tax_info = {
            "name": taxonomy.name,
            "config_hash": taxonomy.config_hash,
            "labels": list(taxonomy.labels),
            "default_label": taxonomy.default_label,
        }
    else:
        tax_info = {
            "name": "zh_danmaku_5",
            "config_hash": None,
            "labels": ["开心", "惊讶", "感动", "愤怒", "无感"],
            "default_label": "无感",
        }

    return sanitize_manifest({
        "schema_version": "1.0",
        "mode": "batch",
        "tool_version": TOOL_VERSION,
        "timestamp_utc": utc_now_iso(),
        "input": {
            "target_count": len(targets),
            "targets": [str(t) for t in targets],
        },
        "backend": {
            "name": str(backend_name),
            "model_id": model_id,
        },
        "taxonomy": tax_info,
        "binning": {
            "bin_sec": bin_sec,
            "auto_bin": str(bin_sec).strip().lower() == "auto",
            "relative_progress": bool(relative_progress),
        },
        "privacy": {
            "include_meta": bool(include_meta),
            "meta_bucket_sec": int(meta_bucket_sec) if include_meta and meta_bucket_sec else None,
            "custom_salt_provided": bool(custom_salt_provided),
        },
        "summary": {
            "total_targets": len(targets),
            "succeeded": int(succeeded),
            "failed": int(failed),
            "resumed_skipped": int(resumed_skipped),
        },
        "cache": cache_stats or {"enabled": False},
        "stage2": _build_stage2_block(stage2),
        "warnings": list(warnings or []),
        "elapsed_sec": round(float(elapsed_sec), 3),
        "outputs": outputs or {},
    })


def write_manifest(path_or_dir, manifest):
    """将清单原子写入 run_manifest.json（先写同目录临时文件再 os.replace）。"""
    cleaned = sanitize_manifest(manifest)
    if os.path.isdir(path_or_dir) or not str(path_or_dir).lower().endswith(".json"):
        os.makedirs(path_or_dir, exist_ok=True)
        target_path = os.path.join(path_or_dir, "run_manifest.json")
    else:
        target_path = path_or_dir
        parent = os.path.dirname(os.path.abspath(target_path))
        if parent:
            os.makedirs(parent, exist_ok=True)

    parent_dir = os.path.dirname(os.path.abspath(target_path))
    fd, tmp_path = tempfile.mkstemp(prefix=".manifest_", suffix=".tmp", dir=parent_dir)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(cleaned, f, ensure_ascii=False, indent=2)
            f.write("\n")
        os.replace(tmp_path, target_path)
    except Exception:
        if os.path.exists(tmp_path):
            os.unlink(tmp_path)
        raise
    return target_path


def read_manifest(path_or_dir):
    """读取已有 run_manifest.json；不存在或损坏时返回 None。"""
    target_path = (
        os.path.join(path_or_dir, "run_manifest.json")
        if os.path.isdir(path_or_dir)
        else path_or_dir
    )
    if not os.path.isfile(target_path):
        return None
    try:
        with open(target_path, encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else None
    except Exception:
        return None
