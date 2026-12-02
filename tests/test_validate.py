"""跨垂类双人验证与混淆矩阵（validate.py）离线单元测试。"""
import csv
import json
import os

from taxonomy import load_taxonomy
import validate

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SAMPLE_1 = os.path.join(ROOT, "data", "sample_BV1JjZsYHEHE.xml")
SAMPLE_2 = os.path.join(ROOT, "data", "sample_BV1YNZvYzELw.xml")


def test_sample_stratify_time_and_context_columns_toggle(tmp_path):
    # Default: strictly 8 columns, blind annotator columns empty
    samples = validate.sample_datasets(
        [(SAMPLE_1, "meme"), (SAMPLE_2, "nature")],
        n_per_video=10,
        seed=42,
        stratify="time",
        include_context=False,
    )
    assert len(samples) == 20
    out_default = tmp_path / "blind_8col.csv"
    validate.export_annotation_template(samples, str(out_default), include_context=False)
    with open(out_default, encoding="utf-8-sig") as f:
        rows = list(csv.reader(f))
    assert rows[0] == ["sample_id", "video_id", "genre", "sec", "text", "annotator_1", "annotator_2", "adjudicated"]
    for r in rows[1:]:
        assert r[5] == "" and r[6] == "" and r[7] == ""

    # With include_context=True: 11 columns including video_title, prev_texts, next_texts
    samples_ctx = validate.sample_datasets(
        [(SAMPLE_1, "meme")],
        n_per_video=5,
        seed=42,
        stratify="time",
        include_context=True,
        context_window=2,
        titles=["鬼畜测试标题"],
    )
    out_ctx = tmp_path / "blind_ctx.csv"
    validate.export_annotation_template(samples_ctx, str(out_ctx), include_context=True)
    with open(out_ctx, encoding="utf-8-sig") as f:
        rows_ctx = list(csv.reader(f))
    assert rows_ctx[0] == [
        "sample_id", "video_id", "genre", "sec", "text",
        "annotator_1", "annotator_2", "adjudicated",
        "video_title", "prev_texts", "next_texts",
    ]
    assert rows_ctx[1][8] == "鬼畜测试标题"
    for r in rows_ctx[1:]:
        assert r[5] == "" and r[6] == "" and r[7] == ""


def test_evaluate_by_genre_hard_and_soft_confusion_and_custom_taxonomy(tmp_path):
    tax = load_taxonomy("en_stream_emotions")
    labels = list(tax.labels)
    csv_path = tmp_path / "synthetic_en.csv"
    header = [
        "sample_id", "video_id", "genre", "sec", "text",
        "annotator_1", "annotator_2", "adjudicated", "pred_col",
    ] + [f"概率_{l}" for l in labels]

    # Pure synthetic multi-genre fixture
    data_rows = [
        ["0001", "v1", "gaming", "1.0", "lol", "Joy", "Joy", "Joy", "Joy", "0.8", "0.05", "0.05", "0.05", "0.05"],
        ["0002", "v1", "gaming", "2.0", "omg", "Surprise", "Surprise", "Surprise", "Joy", "0.6", "0.25", "0.05", "0.05", "0.05"],
        ["0003", "v2", "vlog", "3.0", "tears", "Moved", "Moved", "Moved", "Moved", "0.05", "0.05", "0.8", "0.05", "0.05"],
        ["0004", "v2", "vlog", "4.0", "bad", "Anger", "Neutral", "Anger", "Anger", "0.05", "0.05", "0.05", "0.8", "0.05"],
        ["0005", "v2", "vlog", "5.0", "ok", "Neutral", "Neutral", "Neutral", "Neutral", "0.05", "0.05", "0.05", "0.05", "0.8"],
    ]
    with open(csv_path, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(data_rows)

    json_out = tmp_path / "val_report.json"
    rc = validate.main([
        "evaluate",
        "--csv", str(csv_path),
        "--taxonomy", "en_stream_emotions",
        "--pred-col", "pred_col",
        "--prob-prefix", "概率_",
        "--json-out", str(json_out),
    ])
    assert rc == 0
    rep = json.loads(json_out.read_text(encoding="utf-8"))
    assert rep["labels"] == labels
    assert rep["matrix_axis"] == "gold_by_pred"
    assert rep["taxonomy_name"] == "en_stream_emotions"
    assert rep["confusion_matrix_hard"][0][0] == 1  # Joy -> Joy
    assert rep["confusion_matrix_hard"][1][0] == 1  # Surprise -> Joy
    assert len(rep["confusion_matrix_soft"]) == 5
    assert rep["prob_metrics"]["nll"] > 0
    assert rep["prob_metrics"]["brier_score"] >= 0
    assert "gaming" in rep["by_genre"] and "vlog" in rep["by_genre"]
    assert rep["by_genre"]["gaming"]["n_evaluated"] == 2
    assert rep["by_genre"]["vlog"]["n_evaluated"] == 3

    # Backward-compatible 1-arg predictor(text) still works
    rep_1arg = validate.evaluate_annotations(
        str(csv_path),
        predictor=lambda t: "Joy" if "lol" in t else "Neutral",
        taxonomy="en_stream_emotions",
    )
    assert rep_1arg["n_evaluated"] == 5
