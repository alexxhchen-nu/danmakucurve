"""实验复现清单 run_manifest.json 单元测试。"""
import json

from manifest import (
    TOOL_VERSION,
    build_batch_manifest,
    build_single_manifest,
    read_manifest,
    write_manifest,
)
from taxonomy import load_taxonomy


def test_single_manifest_structure_and_no_secrets(tmp_path):
    tax = load_taxonomy("classroom_feedback")
    m = build_single_manifest(
        input_source="lecture.csv",
        input_format="csv",
        input_sha256="abc123",
        backend_name="规则+词表",
        model_id=None,
        taxonomy=tax,
        bin_sec=30,
        auto_bin=True,
        relative_progress=False,
        include_meta=True,
        meta_bucket_sec=3600,
        custom_salt_provided=True,
        total_records=100,
        label_counts={"Confused": 30, "Insight": 20, "Neutral": 50},
        duration_sec=1219.0,
        sparsity={"mean_per_bin": 2.4, "non_empty_ratio": 0.4, "is_sparse": True, "warnings": ["样本偏稀疏"]},
        elapsed_sec=0.42,
        outputs={"png": "curve.png", "csv": "labels.csv"},
    )
    # Inject forbidden keys to confirm sanitizer strips them on write
    m["meta_salt"] = "TOP_SECRET_SALT_VALUE"
    m["api_key"] = "sk-secret-key-999"

    out_path = write_manifest(str(tmp_path), m)
    raw = open(out_path, encoding="utf-8").read()
    assert "TOP_SECRET_SALT_VALUE" not in raw
    assert "sk-secret-key-999" not in raw

    loaded = json.loads(raw)
    assert loaded["tool_version"] == TOOL_VERSION
    assert loaded["mode"] == "single"
    assert loaded["taxonomy"]["name"] == "classroom_feedback"
    assert loaded["taxonomy"]["config_hash"] == tax.config_hash
    assert loaded["binning"]["bin_sec"] == 30
    assert loaded["binning"]["auto_bin"] is True
    assert loaded["privacy"]["include_meta"] is True
    assert loaded["privacy"]["custom_salt_provided"] is True
    assert loaded["stats"]["coverage_ratio"] == 0.5
    assert loaded["sparsity"]["is_sparse"] is True
    assert read_manifest(str(tmp_path))["mode"] == "single"


def test_batch_manifest_structure(tmp_path):
    tax = load_taxonomy("zh_danmaku_5")
    m = build_batch_manifest(
        targets=["a.xml", "b.csv"],
        backend_name="规则+词表",
        taxonomy=tax,
        bin_sec="auto",
        succeeded=2,
        failed=0,
        resumed_skipped=1,
        cache_stats={"enabled": True, "label_hits": 10, "label_misses": 5},
        elapsed_sec=1.23,
        outputs={"summary_csv": "batch_summary.csv"},
    )
    out_path = write_manifest(str(tmp_path), m)
    loaded = json.loads(open(out_path, encoding="utf-8").read())
    assert loaded["mode"] == "batch"
    assert loaded["summary"]["succeeded"] == 2
    assert loaded["summary"]["resumed_skipped"] == 1
    assert loaded["cache"]["label_hits"] == 10
