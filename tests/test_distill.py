"""教师-学生轻量蒸馏与零人工自动对标（distill.py）离线单元测试。"""
import csv
import math
import pytest

from distill import StudentLabeler, compare_student_to_teacher, train_student_from_csv
from taxonomy import load_taxonomy


def _write_synthetic_teacher_csv(path, tax):
    labels = list(tax.labels)
    header = ["秒", "弹幕", "情绪"] + [f"概率_{l}" for l in labels]
    # Clear separable synthetic patterns across 5 classes
    patterns = [
        ("开心", ["哈哈哈太好笑了", "笑死我了2333", "太可爱了哈哈哈", "哈哈哈哈笑疯"]),
        ("惊讶", ["卧槽太强了吧", "居然还能这样", "离谱太牛了666", "震惊我一整年"]),
        ("感动", ["泪目了太暖心", "破防了致敬", "好心人太温暖", "谢谢感动哭了"]),
        ("愤怒", ["太气人了恶心", "差评退钱垃圾", "真缺德太坏了", "无语烦死了"]),
        ("无感", ["今天天气不错", "前面路过一下", "这个视频几分钟", "普通陈述句子"]),
    ]
    rows = []
    t = 1.0
    for repeat in range(4):
        for lab, phrases in patterns:
            for p in phrases:
                probs = [0.88 if l == lab else 0.03 for l in labels]
                rows.append([f"{t:.1f}", f"{p}{repeat}", lab] + [f"{v:.6f}" for v in probs])
                t += 2.0
    with open(path, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)


def test_distill_train_benchmark_reload_and_taxonomy_guard(tmp_path):
    tax = load_taxonomy("zh_danmaku_5")
    teacher_csv = tmp_path / "teacher.csv"
    _write_synthetic_teacher_csv(teacher_csv, tax)

    model_path = tmp_path / "student.npz"
    meta = train_student_from_csv(
        str(teacher_csv),
        str(model_path),
        taxonomy=tax,
        feature_dim=1024,
        epochs=50,
        seed=42,
    )
    assert model_path.is_file()
    bench = meta["benchmark_summary"]
    assert bench["agreement"] >= 0.70
    assert bench["verdict"] in ("green", "yellow", "red")
    assert "学生 vs 教师" in bench["markdown"]

    # Reload and verify consistent simplex predictions
    student = StudentLabeler(str(model_path), taxonomy=tax)
    assert student.backend_id.startswith("student:")
    preds = student.label_texts_with_probs(["哈哈哈太好笑了", "卧槽太强了吧", "泪目了太暖心"], taxonomy=tax)
    assert [lab for lab, _ in preds] == ["开心", "惊讶", "感动"]
    for _, p_dict in preds:
        assert math.isclose(sum(p_dict.values()), 1.0, abs_tol=1e-5)

    # Taxonomy hash mismatch rejected
    en_tax = load_taxonomy("en_stream_emotions")
    with pytest.raises(ValueError, match="标签体系哈希不匹配"):
        StudentLabeler(str(model_path), taxonomy=en_tax)


def test_distill_missing_prob_column_raises(tmp_path):
    bad_csv = tmp_path / "no_probs.csv"
    bad_csv.write_text("秒,弹幕,情绪\n1.0,哈哈哈,开心\n", encoding="utf-8-sig")
    with pytest.raises(ValueError, match="缺少必需的概率列"):
        train_student_from_csv(str(bad_csv), str(tmp_path / "out.npz"))


def test_cli_single_and_batch_with_student_model(tmp_path):
    import json
    import run

    tax = load_taxonomy("zh_danmaku_5")
    teacher_csv = tmp_path / "teacher.csv"
    _write_synthetic_teacher_csv(teacher_csv, tax)
    model_path = tmp_path / "student.npz"
    train_student_from_csv(str(teacher_csv), str(model_path), taxonomy=tax, feature_dim=512, epochs=25, seed=7)

    # Single CLI mode with --backend student
    out_png = tmp_path / "s_curve.png"
    out_csv = tmp_path / "s_labels.csv"
    labeled = run.main([
        "--xml", "data/sample_BV1JjZsYHEHE.xml",
        "--backend", "student",
        "--student-model", str(model_path),
        "--bin", "auto",
        "--no-cache",
        "--out", str(out_png),
        "--csv", str(out_csv),
    ])
    assert len(labeled) == 360
    assert out_png.is_file() and out_csv.is_file()
    header = out_csv.read_text(encoding="utf-8-sig").splitlines()[0]
    assert "概率_开心" in header
    manifest = json.loads((tmp_path / "run_manifest.json").read_text(encoding="utf-8"))
    assert manifest["backend"]["name"].startswith("student:")

    # Batch CLI mode with --backend student
    batch_dir = tmp_path / "s_batch"
    rep = run.main([
        "--batch", "data/sample_BV1JjZsYHEHE.xml",
        "--backend", "student",
        "--student-model", str(model_path),
        "--no-cache",
        "--out-dir", str(batch_dir),
    ])
    assert len(rep["results"]) == 1
    assert (batch_dir / "batch_summary.csv").is_file()


def test_compare_non_default_taxonomy_default_label_and_short_bins():
    # Non-default taxonomy (en_stream_emotions) must compute real mean_curve_corr & peak_overlap_top3
    en_tax = load_taxonomy("en_stream_emotions")
    en_labels = list(en_tax.labels)
    ts = [1.0, 12.0, 22.0, 32.0]
    teacher = [
        {"Joy": 0.9, "Surprise": 0.025, "Moved": 0.025, "Anger": 0.025, "Neutral": 0.025},
        {"Joy": 0.1, "Surprise": 0.8, "Moved": 0.04, "Anger": 0.03, "Neutral": 0.03},
        {"Joy": 0.05, "Surprise": 0.05, "Moved": 0.8, "Anger": 0.05, "Neutral": 0.05},
        {"Joy": 0.05, "Surprise": 0.05, "Moved": 0.05, "Anger": 0.05, "Neutral": 0.8},
    ]
    res = compare_student_to_teacher(teacher, teacher, labels=en_labels, timestamps=ts, bin_sec=10, taxonomy=en_tax)
    assert res["mean_curve_corr"] is not None and res["mean_curve_corr"] > 0.99
    assert res["peak_overlap_top3"] == 3
    assert "/3**" in res["markdown"]

    # Custom taxonomy where default_label is FIRST (not last) + only 2 bins -> reports /2
    custom_labels = ["Neutral", "Pos", "Neg"]
    t2 = [
        {"Neutral": 0.9, "Pos": 0.05, "Neg": 0.05},
        {"Neutral": 0.1, "Pos": 0.8, "Neg": 0.1},
    ]
    s2 = [
        {"Neutral": 0.9, "Pos": 0.05, "Neg": 0.05},
        {"Neutral": 0.1, "Pos": 0.8, "Neg": 0.1},
    ]
    res2 = compare_student_to_teacher(
        s2, t2, labels=custom_labels, timestamps=[1.0, 15.0], bin_sec=10, default_label="Neutral"
    )
    assert res2["mean_curve_corr"] is not None
    assert res2["peak_overlap_top3"] == 2
    assert "/2**" in res2["markdown"]


def test_distill_rejects_nan_inf_normalizes_npz_and_closes_handle(tmp_path):
    from distill import train_student

    tax = load_taxonomy("zh_danmaku_5")
    labels = list(tax.labels)
    valid_p = {l: (0.6 if l == "开心" else 0.1) for l in labels}
    nan_p = dict(valid_p, 开心=float("nan"))
    inf_p = dict(valid_p, 开心=float("inf"))

    with pytest.raises(ValueError, match="NaN|Inf"):
        compare_student_to_teacher([nan_p], [valid_p], labels=labels)
    with pytest.raises(ValueError, match="NaN|Inf"):
        compare_student_to_teacher([valid_p], [inf_p], labels=labels)
    with pytest.raises(ValueError, match="NaN|Inf"):
        train_student(["哈哈哈"], [nan_p], str(tmp_path / "bad.npz"), taxonomy=tax)

    # out_path without .npz extension is normalized before save and sha256_file
    no_ext = tmp_path / "student_no_ext"
    neg_p = {l: (-0.1 if l == "愤怒" else 0.25) for l in labels}
    meta = train_student(
        ["哈哈哈", "卧槽绝了", "泪目了", "普通弹幕"],
        [valid_p, neg_p, valid_p, neg_p],
        str(no_ext),
        taxonomy=tax,
        feature_dim=64,
        epochs=5,
        seed=42,
    )
    assert meta["model_path"].endswith(".npz")
    saved_path = tmp_path / "student_no_ext.npz"
    assert saved_path.is_file()
    assert len(meta["model_sha256"]) == 64

    # StudentLabeler closes npz file handle so file can be unlinked on Windows
    lbl = StudentLabeler(meta["model_path"], taxonomy=tax)
    assert lbl.labels == labels
    saved_path.unlink()
    assert not saved_path.exists()


