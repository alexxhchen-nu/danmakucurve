"""平台无关语料导入（importers.py）离线单元测试。"""
import json
import pytest

from importers import detect_format, load_corpus, parse_csv, parse_json, parse_jsonl


SAMPLE_XML = """<?xml version="1.0" encoding="UTF-8"?>
<i>
  <d p="12.5,1,25,16777215,1700001234,0,deadbeef,1">哈哈哈太好笑了</d>
  <d p="3.0,1,25,16777215,1700000100,0,cafebabe,2">   </d>
  <d p="3.0,1,25,16777215,1700000100,0,cafebabe,3">卧槽绝了</d>
</i>
"""


def test_xml_csv_jsonl_produce_identical_sorted_rows(tmp_path):
    xml_path = tmp_path / "sample.xml"
    xml_path.write_text(SAMPLE_XML, encoding="utf-8")

    csv_path = tmp_path / "sample.csv"
    csv_path.write_text(
        "\ufeffvideo_sec,text\n12.5,哈哈哈太好笑了\n3.0,   \n3.0,卧槽绝了\n",
        encoding="utf-8",
    )

    jsonl_path = tmp_path / "sample.jsonl"
    jsonl_path.write_text(
        "\n".join([
            json.dumps({"video_sec": 12.5, "text": "哈哈哈太好笑了"}, ensure_ascii=False),
            json.dumps({"video_sec": 3.0, "text": "   "}, ensure_ascii=False),
            json.dumps({"video_sec": 3.0, "text": "卧槽绝了"}, ensure_ascii=False),
        ]),
        encoding="utf-8",
    )

    xml_rows, xml_meta = load_corpus(xml_path)
    csv_rows, csv_meta = load_corpus(csv_path)
    jsonl_rows, jsonl_meta = load_corpus(jsonl_path)

    expected = [(3.0, "卧槽绝了"), (12.5, "哈哈哈太好笑了")]
    assert xml_rows == expected
    assert csv_rows == expected
    assert jsonl_rows == expected
    assert xml_meta is None and csv_meta is None and jsonl_meta is None


def test_csv_custom_column_mapping(tmp_path):
    csv_path = tmp_path / "custom.csv"
    csv_path.write_text("time_s,utterance\n20,great point\n5.5,confused here\n", encoding="utf-8")
    rows, meta = load_corpus(csv_path, col_map={"video_sec": "time_s", "text": "utterance"})
    assert rows == [(5.5, "confused here"), (20.0, "great point")]
    assert meta is None


def test_csv_missing_required_column_raises():
    with pytest.raises(ValueError, match="时间"):
        parse_csv("text\nhello\n")
    with pytest.raises(ValueError, match="文本"):
        parse_csv("video_sec\n1.0\n")


@pytest.mark.parametrize("bad_time", ["-1", "nan", "inf", "abc"])
def test_csv_invalid_time_raises_with_line_number(bad_time):
    with pytest.raises(ValueError, match="第 2 行"):
        parse_csv(f"video_sec,text\n{bad_time},hello\n")


def test_jsonl_malformed_line_raises_with_line_number():
    raw = '{"video_sec": 1.0, "text": "ok"}\nnot-json\n'
    with pytest.raises(ValueError, match="第 2 行"):
        parse_jsonl(raw)


def test_empty_corpus_raises():
    with pytest.raises(ValueError, match="没有有效记录"):
        parse_csv("video_sec,text\n1.0,   \n")
    with pytest.raises(ValueError, match="没有有效记录"):
        parse_jsonl('{"video_sec": 1.0, "text": ""}\n')


def test_csv_and_jsonl_metadata_anonymization_zero_leak(tmp_path):
    raw_sender = "user_secret_987654321"
    raw_ts = "1700001234"
    csv_path = tmp_path / "meta.csv"
    csv_path.write_text(
        f"video_sec,text,send_time,sender_id\n10.0,测试弹幕,{raw_ts},{raw_sender}\n",
        encoding="utf-8",
    )

    rows, meta = load_corpus(
        csv_path,
        include_meta=True,
        bucket_sec=3600,
        primary_salt="salt_a",
        secondary_salt="salt_b",
    )
    assert rows == [(10.0, "测试弹幕")]
    assert len(meta) == 1
    tb, anon = meta[0]
    assert tb == "2023-11-14T22:00:00Z"
    assert anon is not None and len(anon) == 16
    assert raw_sender not in anon
    assert raw_ts not in tb

    # JSONL with ISO timestamp produces identical bucket and anonymized hash
    jsonl_raw = json.dumps(
        {
            "video_sec": 10.0,
            "text": "测试弹幕",
            "timestamp_utc": "2023-11-14T22:20:34Z",
            "user_id": raw_sender,
        },
        ensure_ascii=False,
    )
    rows2, meta2 = parse_jsonl(
        jsonl_raw,
        include_meta=True,
        bucket_sec=3600,
        primary_salt="salt_a",
        secondary_salt="salt_b",
    )
    assert rows2 == rows
    assert meta2 == meta


def test_cli_batch_and_web_end_to_end_csv_jsonl(tmp_path):
    import app
    from batch import run_batch
    import run

    csv_path = tmp_path / "lecture.csv"
    csv_path.write_text(
        "time_s,utterance,send_time,sender_id\n"
        "5.0,哈哈哈笑死,1700001234,secret_u1\n"
        "15.0,泪目了,1700001240,secret_u2\n",
        encoding="utf-8",
    )
    jsonl_path = tmp_path / "stream.jsonl"
    jsonl_path.write_text(
        json.dumps({"video_sec": 2.0, "text": "哈哈哈"}, ensure_ascii=False) + "\n"
        + json.dumps({"video_sec": 8.0, "text": "卧槽绝了"}, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    xml_path = tmp_path / "clip.xml"
    xml_path.write_text(SAMPLE_XML, encoding="utf-8")

    # 1. CLI --input with custom column mapping and --include-meta
    out_png = tmp_path / "cli_out.png"
    out_csv = tmp_path / "cli_out.csv"
    labeled = run.main([
        "--input", str(csv_path),
        "--time-col", "time_s",
        "--text-col", "utterance",
        "--include-meta",
        "--bin", "10",
        "--out", str(out_png),
        "--csv", str(out_csv),
    ])
    assert len(labeled) == 2
    assert out_png.is_file() and out_csv.is_file()
    out_csv_text = out_csv.read_text(encoding="utf-8-sig")
    assert "secret_u1" not in out_csv_text and "1700001234" not in out_csv_text

    # 2. Batch mixing CSV + JSONL + XML + mocked URL
    batch_dir = tmp_path / "batch_mixed"
    report = run_batch(
        [str(csv_path), str(jsonl_path), str(xml_path), "BV1aaaaaaaaaa"],
        out_dir=str(batch_dir),
        bin_sec=5,
        col_map={"video_sec": "time_s", "text": "utterance"},
        fetcher=lambda target: ("MockURL", SAMPLE_XML),
    )
    # Note: col_map only applies to files that use those custom names; test standard CSV in mixed batch
    assert len(report["results"]) >= 1

    std_csv = tmp_path / "std.csv"
    std_csv.write_text("video_sec,text\n1.0,哈哈哈\n6.0,泪目\n", encoding="utf-8")
    batch_dir2 = tmp_path / "batch_mixed_std"
    report2 = run_batch(
        [str(std_csv), str(jsonl_path), str(xml_path), "BV1aaaaaaaaaa"],
        out_dir=str(batch_dir2),
        bin_sec=5,
        fetcher=lambda target: ("MockURL", SAMPLE_XML),
    )
    assert len(report2["results"]) == 4
    assert report2["errors"] == []

    # 3. Web app uploading CSV and JSONL
    web_dir = tmp_path / "web_csv"
    png, csv_out, summary, preview = app.analyze_danmaku(
        source_mode="上传文件（XML / CSV / JSONL）",
        xml_file=str(std_csv),
        bin_sec=5,
        out_dir=str(web_dir),
    )
    assert (web_dir / "curve.png").is_file()
    assert len(preview) == 2

    web_dir2 = tmp_path / "web_jsonl"
    png2, csv_out2, summary2, preview2 = app.analyze_danmaku(
        source_mode="上传文件",
        xml_file=str(jsonl_path),
        bin_sec=5,
        out_dir=str(web_dir2),
    )
    assert (web_dir2 / "curve.png").is_file()
    assert len(preview2) == 2


def test_parse_json_list_wrapper_and_single_dict(tmp_path):
    # 1. list[dict] .json file
    list_path = tmp_path / "list.json"
    list_path.write_text(
        json.dumps(
            [
                {"video_sec": 12.5, "text": "哈哈哈", "send_time": "1700001234", "sender_id": "u_secret"},
                {"video_sec": 3.0, "text": "   "},
                {"video_sec": 3.0, "text": "卧槽"},
            ],
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    rows, meta = load_corpus(
        list_path, include_meta=True, bucket_sec=3600, primary_salt="s1", secondary_salt="s2"
    )
    assert rows == [(3.0, "卧槽"), (12.5, "哈哈哈")]
    assert meta[1][0] == "2023-11-14T22:00:00Z"
    assert meta[1][1] is not None and "u_secret" not in meta[1][1]

    # 2. Pretty-printed wrapper dict {"records": [...]}
    wrapper_text = json.dumps(
        {"records": [{"sec": 5.0, "content": "好看"}, {"sec": 1.0, "content": "开场"}]},
        ensure_ascii=False,
        indent=2,
    )
    assert detect_format(wrapper_text) == "json"
    rows_w, meta_w = load_corpus(wrapper_text)
    assert rows_w == [(1.0, "开场"), (5.0, "好看")]
    assert meta_w is None

    # 3. Single dict record
    single_rows, _ = parse_json(json.dumps({"video_sec": 7.5, "text": "单条"}, ensure_ascii=False))
    assert single_rows == [(7.5, "单条")]


def test_load_corpus_bytes_input_without_fmt():
    csv_bytes = "video_sec,text\n10.0,哈哈哈\n2.0,绝了\n".encode("utf-8")
    rows_csv, _ = load_corpus(csv_bytes)
    assert rows_csv == [(2.0, "绝了"), (10.0, "哈哈哈")]

    json_bytes = json.dumps([{"video_sec": 4.0, "text": "字节JSON"}], ensure_ascii=False).encode("utf-8")
    rows_json, _ = load_corpus(json_bytes)
    assert rows_json == [(4.0, "字节JSON")]

    xml_bytes = SAMPLE_XML.encode("utf-8")
    rows_xml, _ = load_corpus(xml_bytes)
    assert rows_xml == [(3.0, "卧槽绝了"), (12.5, "哈哈哈太好笑了")]


def test_parse_csv_overflow_columns_do_not_crash():
    # Extra unquoted comma creates key=None with list value in csv.DictReader
    raw = "video_sec,text\n1.0,hello,extra1,extra2\n2.0,world\n"
    rows, meta = parse_csv(raw)
    assert rows == [(1.0, "hello"), (2.0, "world")]
    assert meta is None

