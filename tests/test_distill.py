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

