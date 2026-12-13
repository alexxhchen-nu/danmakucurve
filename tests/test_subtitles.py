"""Offline unit tests for .srt and .vtt subtitle transcript import (importers.py)."""
import pytest

from importers import detect_format, load_corpus, parse_srt, parse_vtt


def test_parse_srt_standard_ascending_and_html_cleanup(tmp_path):
    srt_content = (
        "2\n"
        "00:01:05,200 --> 00:01:08,500\n"
        "Now sear the mushrooms in <i>olive oil</i> &amp; garlic.\n\n"
        "1\n"
        "00:00:12,500 --> 00:00:15,000\n"
        "Welcome back to the weekend kitchen workshop!\n"
    )
    srt_path = tmp_path / "cooking_lesson.srt"
    srt_path.write_text(srt_content, encoding="utf-8")

    assert detect_format(srt_path) == "srt"
    rows, meta = load_corpus(srt_path)
    assert meta is None
    assert rows == [
        (12.5, "Welcome back to the weekend kitchen workshop!"),
        (65.2, "Now sear the mushrooms in olive oil & garlic."),
    ]


def test_parse_vtt_strips_metadata_cue_settings_inline_tags_and_rolling_dupes():
    vtt_content = (
        "WEBVTT\n"
        "Kind: captions\n"
        "Language: en\n\n"
        "STYLE\n"
        "::cue { color: white; }\n\n"
        "NOTE auto-generated captions for pottery tutorial\n\n"
        "00:00:01.000 --> 00:00:02.500 align:start position:0%\n"
        "Center the clay\n\n"
        "00:00:02.500 --> 00:00:04.200 align:start position:0%\n"
        "Center the clay<00:00:03.100><c> slowly</c> on the wheel.\n\n"
        "00:00:04.200 --> 00:00:05.000\n"
        "<v Instructor>slowly on the wheel.</v>\n\n"
        "00:00:05.000 --> 00:00:07.500\n"
        "slowly on the wheel. Keep your wrists steady!\n\n"
        "01:05.500 --> 01:08.000\n"
        "Now lift the walls gently.\n"
    )
    assert detect_format(vtt_content) == "vtt"
    rows, meta = parse_vtt(vtt_content)
    assert meta is None
    assert rows == [
        (1.0, "Center the clay slowly on the wheel."),
        (5.0, "Keep your wrists steady!"),
        (65.5, "Now lift the walls gently."),
    ]


def test_parse_vtt_chinese_rolling_captions_collapse():
    vtt_zh = (
        "WEBVTT\n\n"
        "00:00:00.500 --> 00:00:02.000\n"
        "今天我们给小橘猫搭一个木头房子\n\n"
        "00:00:02.000 --> 00:00:03.500\n"
        "今天我们给小橘猫搭一个木头房子\n\n"
        "00:00:03.500 --> 00:00:06.000\n"
        "今天我们给小橘猫搭一个木头房子 首先砂纸打磨边缘\n"
    )
    rows, _ = load_corpus(vtt_zh)
    assert len(rows) == 1
    assert rows[0] == (0.5, "今天我们给小橘猫搭一个木头房子 首先砂纸打磨边缘")


@pytest.mark.parametrize(
    "bad_vtt",
    [
        "WEBVTT\nKind: captions\nLanguage: zh\n\nNOTE nothing here\n",
        "WEBVTT\n\n-00:00:02.000 --> 00:00:01.000\nBad negative time\n",
        "WEBVTT\n\n99:99:99.000 --> 99:99:99.500\nOverflow minute second\n",
        "WEBVTT\n\nnot-a-time --> 00:00:05.000\nMalformed cue\n",
    ],
)
def test_parse_vtt_rejects_empty_or_invalid_timestamps(bad_vtt):
    with pytest.raises(ValueError):
        parse_vtt(bad_vtt)


@pytest.mark.parametrize(
    "bad_srt",
    [
        "",
        "1\n\n",
        "1\n-00:00:01,000 --> 00:00:02,000\nNegative timestamp\n",
        "1\n00:00:75,000 --> 00:00:80,000\nSeconds out of range\n",
    ],
)
def test_parse_srt_rejects_empty_or_invalid_timestamps(bad_srt):
    with pytest.raises(ValueError):
        parse_srt(bad_srt)
