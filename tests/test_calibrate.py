"""比例校准、单形约束求解、温度缩放与置信区间（calibrate.py）单元测试。"""
import csv
import json
import math
import numpy as np
import pytest

from calibrate import (
    build_calibration_matrix,
    calibrate_bins,
    fit_temperature,
    solve_simplex_calibration,
    write_bin_stats_csv,
    write_calibrated_json,
)
from taxonomy import load_taxonomy


def _make_val_report(labels, cm_hard, cm_soft=None):
    rep = {
        "labels": list(labels),
        "matrix_axis": "gold_by_pred",
        "n_evaluated": int(np.asarray(cm_hard).sum()),
        "confusion_matrix_hard": cm_hard,
    }
    if cm_soft is not None:
        rep["confusion_matrix_soft"] = cm_soft
    return rep


def test_simplex_calibration_inverts_known_confusion_matrix():
    # True proportions pi = [0.5, 0.3, 0.2]
    M = np.array([
        [0.8, 0.1, 0.05],
        [0.15, 0.8, 0.15],
        [0.05, 0.1, 0.8],
    ])
    pi_true = np.array([0.5, 0.3, 0.2])
    p_obs = M @ pi_true
    pi_est = solve_simplex_calibration(M, p_obs)
    assert np.all(pi_est >= 0.0) and np.all(pi_est <= 1.0)
    assert math.isclose(float(pi_est.sum()), 1.0, abs_tol=1e-9)
    assert np.allclose(pi_est, pi_true, atol=1e-5)


def test_guardrails_reject_zero_support_low_support_and_matrix_type_mismatch():
    labels = ["A", "B", "C"]
    # Zero support class C
    rep_zero = _make_val_report(labels, [[20, 0, 0], [0, 20, 0], [0, 0, 0]])
    with pytest.raises(ValueError, match="零支持度"):
        build_calibration_matrix(rep_zero, labels, method="hard_matrix", min_support=30)

    # Below min_support
    rep_small = _make_val_report(labels, [[5, 0, 0], [0, 5, 0], [0, 0, 5]])
    with pytest.raises(ValueError, match="min_support"):
        build_calibration_matrix(rep_small, labels, method="hard_matrix", min_support=30)

    # Matrix type mismatch: soft_matrix requested without confusion_matrix_soft
    rep_hard_only = _make_val_report(labels, [[15, 1, 0], [1, 15, 1], [0, 1, 15]])
    with pytest.raises(ValueError, match="confusion_matrix_soft"):
        build_calibration_matrix(rep_hard_only, labels, method="soft_matrix", min_support=30)

    # soft_matrix without probs argument rejected
    with pytest.raises(ValueError, match="软概率 probs"):
        calibrate_bins([(1.0, "x", "开心")], probs=None, method="soft_matrix", val_report=rep_hard_only)


def test_temperature_fitting_pure_numpy():
    # Overconfident logits -> fitted T > 1 reduces NLL
    probs = np.array([
        [0.98, 0.01, 0.01],
        [0.01, 0.98, 0.01],
        [0.95, 0.04, 0.01],  # wrong prediction
        [0.01, 0.01, 0.98],
    ])
    gold = np.array([0, 1, 1, 2])
    T = fit_temperature(probs, gold)
    assert T > 0.0 and math.isfinite(T)


def test_empty_bin_sentinels_deterministic_bootstrap_and_exports(tmp_path):
    tax = load_taxonomy("zh_danmaku_5")
    labels = list(tax.labels)
    # 5x5 diagonally dominant validation report (n=50 >= 30)
    cm_hard = [[8 if i == j else 1 for j in range(5)] for i in range(5)]
    cm_hard = [[10 if i == j else 1 for j in range(5)] for i in range(5)]
    val_rep = _make_val_report(labels, cm_hard)

    # Bin 0 (0-10s) has 6 items, Bin 1 (10-20s) is EMPTY, Bin 2 (20-30s) has 4 items
    labeled = [
        (1.0, "a", "开心"), (2.0, "b", "开心"), (3.0, "c", "开心"),
        (4.0, "d", "惊讶"), (5.0, "e", "感动"), (6.0, "f", "无感"),
        (22.0, "g", "愤怒"), (23.0, "h", "开心"), (24.0, "i", "无感"), (25.0, "j", "无感"),
    ]
    res1 = calibrate_bins(
        labeled, bin_sec=10, taxonomy=tax, method="hard_matrix",
        val_report=val_rep, ci_level=0.95, bootstrap_n=100, seed=123,
    )
    res2 = calibrate_bins(
        labeled, bin_sec=10, taxonomy=tax, method="hard_matrix",
        val_report=val_rep, ci_level=0.95, bootstrap_n=100, seed=123,
    )
    assert res1 == res2  # deterministic seed!

    # Empty bin 1: all 0.0 proportions and None CI sentinels
    empty_bin = res1["bins"][1]
    assert empty_bin["n"] == 0
    assert all(v == 0.0 for v in empty_bin["calibrated"].values())
    assert all(v is None for v in empty_bin["ci_low"].values())
    assert all(v is None for v in empty_bin["ci_high"].values())

    # Non-empty bins satisfy simplex constraint
    for b in (res1["bins"][0], res1["bins"][2]):
        vals = list(b["calibrated"].values())
        assert all(0.0 <= v <= 1.0 for v in vals)
        assert math.isclose(sum(vals), 1.0, abs_tol=1e-6)

    # Export CSV (UTF-8 BOM + "" for None) and JSON (null for None)
    csv_p = tmp_path / "bin_stats.csv"
    json_p = tmp_path / "calibrated_curve.json"
    write_bin_stats_csv(str(csv_p), res1)
    write_calibrated_json(str(json_p), res1)

    assert csv_p.read_bytes().startswith(b"\xef\xbb\xbf")
    with open(csv_p, encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))
    assert rows[1]["ci_low_开心"] == ""
    assert rows[1]["ci_high_开心"] == ""
    loaded_json = json.loads(json_p.read_text(encoding="utf-8"))
    assert loaded_json["bins"][1]["ci_low"]["开心"] is None


def test_curve_plot_with_ci_bands_and_empty_bins_safe(tmp_path):
    from curve import plot

    tax = load_taxonomy("zh_danmaku_5")
    labels = list(tax.labels)
    cm_hard = [[10 if i == j else 1 for j in range(5)] for i in range(5)]
    val_rep = _make_val_report(labels, cm_hard)

    labeled = [
        (1.0, "a", "开心"), (2.0, "b", "开心"), (3.0, "c", "惊讶"),
        (22.0, "d", "感动"), (23.0, "e", "无感"),
    ]
    cal = calibrate_bins(
        labeled, bin_sec=10, taxonomy=tax, method="hard_matrix",
        val_report=val_rep, bootstrap_n=50, seed=7,
    )
    png_out = tmp_path / "ci_curve.png"
    plot(
        labeled,
        str(png_out),
        bin_sec=10,
        proportion=True,
        show_neutral=True,
        taxonomy=tax,
        calibrated_props=cal["calibrated_series"],
        ci_bounds=(cal["ci_low_series"], cal["ci_high_series"]),
    )
    assert png_out.is_file() and png_out.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"


def test_temperature_method_requires_temperature_and_rejects_nan_inf():
    from calibrate import apply_temperature

    tax = load_taxonomy("zh_danmaku_5")
    labels = list(tax.labels)
    labeled = [(1.0, "a", "开心"), (2.0, "b", "惊讶")]
    probs = [
        {"开心": 0.7, "惊讶": 0.1, "感动": 0.1, "愤怒": 0.05, "无感": 0.05},
        {"开心": 0.1, "惊讶": 0.7, "感动": 0.1, "愤怒": 0.05, "无感": 0.05},
    ]

    # Missing temperature in both argument and val_report -> ValueError (no silent 1.0 default)
    with pytest.raises(ValueError, match="temperature"):
        calibrate_bins(labeled, probs=probs, taxonomy=tax, method="temperature", val_report={})
    with pytest.raises(ValueError, match="temperature"):
        calibrate_bins(labeled, probs=probs, taxonomy=tax, method="temperature", val_report=None)

    # Valid temperature from val_report works
    res = calibrate_bins(
        labeled, probs=probs, taxonomy=tax, method="temperature",
        val_report={"temperature": 1.5}, bootstrap_n=0,
    )
    assert res["method"] == "temperature"

    # Reject NaN / Inf in fit_temperature, apply_temperature, calibrate_bins
    with pytest.raises(ValueError, match="NaN|Inf"):
        fit_temperature(np.array([[float("nan"), 0.5], [0.5, 0.5]]), np.array([0, 1]))
    with pytest.raises(ValueError, match="NaN|Inf"):
        apply_temperature({"开心": float("inf"), "无感": 0.5}, ["开心", "无感"], 1.0)
    bad_probs = [dict(probs[0], 开心=float("nan")), probs[1]]
    with pytest.raises(ValueError, match="NaN|Inf"):
        calibrate_bins(labeled, probs=bad_probs, taxonomy=tax, method="soft_avg", bootstrap_n=0)


def test_calibrate_bins_precomputes_eigvalsh_and_validates_timestamps(monkeypatch):
    tax = load_taxonomy("zh_danmaku_5")
    labels = list(tax.labels)
    cm_hard = [[10 if i == j else 1 for j in range(5)] for i in range(5)]
    val_rep = _make_val_report(labels, cm_hard)
    labeled = [
        (1.0, "a", "开心"), (2.0, "b", "惊讶"), (3.0, "c", "感动"),
        (12.0, "d", "愤怒"), (13.0, "e", "无感"), (14.0, "f", "开心"),
    ]

    orig_eigvalsh = np.linalg.eigvalsh
    calls = []

    def counting_eigvalsh(a):
        calls.append(1)
        return orig_eigvalsh(a)

    monkeypatch.setattr(np.linalg, "eigvalsh", counting_eigvalsh)
    res = calibrate_bins(
        labeled, bin_sec=10, taxonomy=tax, method="hard_matrix",
        val_report=val_rep, bootstrap_n=50, seed=42,
    )
    assert len(calls) == 1
    assert len(res["bins"]) == 2

    # Timestamp & n_bins validation
    with pytest.raises(ValueError, match="时间戳"):
        calibrate_bins([(-1.0, "x", "开心")], taxonomy=tax, method="hard_matrix", val_report=val_rep)
    with pytest.raises(ValueError, match="时间戳"):
        calibrate_bins([(float("nan"), "x", "开心")], taxonomy=tax, method="hard_matrix", val_report=val_rep)
    with pytest.raises(ValueError, match="n_bins"):
        calibrate_bins([(1.0, "x", "开心")], relative_progress=True, n_bins=0, taxonomy=tax, method="hard_matrix", val_report=val_rep)


