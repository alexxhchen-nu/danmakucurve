"""自适应分箱、相对进度横轴、稀疏告警与白话峰值摘要单元测试。"""
import pytest

from curve import (
    assess_sparsity,
    bin_counts,
    bin_relative_progress,
    plot,
    recommend_bin_sec,
    summarize_peaks,
)


@pytest.mark.parametrize(
    "duration,expected",
    [
        (0, 5),
        (46, 5),
        (180, 5),
        (181, 15),
        (900, 15),
        (1219, 30),
        (2700, 30),
        (2701, 60),
        (5400, 60),
    ],
)
def test_recommend_bin_sec_thresholds(duration, expected):
    assert recommend_bin_sec(duration) == expected


def test_relative_progress_normal_and_zero_duration(tmp_path):
    labeled = [
        (0.0, "开场", "开心"),
        (50.0, "中段", "惊讶"),
        (100.0, "结尾", "感动"),
    ]
    starts, counts = bin_relative_progress(labeled, n_bins=20)
    assert len(starts) == 20
    assert starts[0] == 0.0
    assert counts["开心"][0] == 1
    assert counts["惊讶"][10] == 1
    assert counts["感动"][19] == 1

    # Zero-duration corpus must not divide by zero and lands safely in bin 0
    zero_labeled = [(0.0, "a", "开心"), (0.0, "b", "无感")]
    z_starts, z_counts = bin_relative_progress(zero_labeled, n_bins=20)
    assert len(z_starts) == 20
    assert z_counts["开心"][0] == 1
    assert z_counts["无感"][0] == 1

    out_png = tmp_path / "rel.png"
    plot(zero_labeled, str(out_png), relative_progress=True, proportion=True)
    assert out_png.is_file() and out_png.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"


def test_assess_sparsity_sparse_vs_dense():
    # 20-min video (1200s) with 360 items at 5s bins -> 241 bins, mean ~1.49 -> sparse warning
    sparse_labeled = [(i * 3.3, f"t{i}", "开心") for i in range(360)]
    _, sparse_counts = bin_counts(sparse_labeled, bin_sec=5)
    sparse_report = assess_sparsity(sparse_counts)
    assert sparse_report["is_sparse"] is True
    assert sparse_report["mean_per_bin"] < 5.0
    assert len(sparse_report["warnings"]) >= 1

    # 46s video with 360 items at 5s bins -> 10 bins, mean 36 -> no warning
    dense_labeled = [(i * 46.0 / 360.0, f"t{i}", "开心") for i in range(360)]
    _, dense_counts = bin_counts(dense_labeled, bin_sec=5)
    dense_report = assess_sparsity(dense_counts)
    assert dense_report["is_sparse"] is False
    assert dense_report["warnings"] == []


def test_summarize_peaks_top3_and_markdown():
    labeled = [
        (5.0, "哈哈笑死1", "开心"),
        (6.0, "哈哈笑死2", "开心"),
        (7.0, "哈哈笑死3", "开心"),
        (8.0, "哈哈笑死4", "开心"),
        (35.0, "卧槽太强了", "惊讶"),
        (36.0, "居然能这样", "惊讶"),
        (37.0, "离谱啊", "惊讶"),
        (65.0, "泪目了", "感动"),
        (66.0, "破防了", "感动"),
        (95.0, "路过", "无感"),
    ]
    summary = summarize_peaks(labeled, bin_sec=10, top_k=3, max_quotes=3)
    assert len(summary["peaks"]) == 3
    assert summary["peaks"][0]["dominant_label"] == "开心"
    assert len(summary["peaks"][0]["quotes"]) == 3
    assert summary["peaks"][1]["dominant_label"] == "惊讶"
    assert summary["peaks"][2]["dominant_label"] == "感动"
    md = summary["markdown"]
    assert "峰值解读摘要" in md
    assert "00:00–00:10" in md
    assert "哈哈笑死1" in md
    assert "稀疏度提醒" in md  # 10 items over 10 bins -> sparse warning included


def test_cli_auto_bin_relative_progress_and_utf8_bom(tmp_path):
    import app
    import run

    csv_in = tmp_path / "long.csv"
    csv_in.write_text(
        "video_sec,text\n10.0,哈哈哈笑死\n600.0,卧槽绝了\n1219.0,泪目了\n",
        encoding="utf-8",
    )
    out_png = tmp_path / "auto.png"
    out_csv = tmp_path / "auto.csv"
    summary_md_path = tmp_path / "summary.md"

    run.main([
        "--input", str(csv_in),
        "--bin", "auto",
        "--relative-progress",
        "--out", str(out_png),
        "--csv", str(out_csv),
        "--summary-out", str(summary_md_path),
    ])
    assert out_png.is_file()
    assert out_csv.read_bytes().startswith(b"\xef\xbb\xbf")  # UTF-8 BOM for Excel
    assert "峰值解读摘要" in summary_md_path.read_text(encoding="utf-8")

    # Web app auto_bin + relative_progress
    png, csv_p, summary, _ = app.analyze_danmaku(
        source_mode="上传文件",
        xml_file=str(csv_in),
        auto_bin=True,
        relative_progress=True,
        out_dir=str(tmp_path / "web_auto"),
    )
    assert open(csv_p, "rb").read(3) == b"\xef\xbb\xbf"
    assert "峰值解读摘要" in summary

