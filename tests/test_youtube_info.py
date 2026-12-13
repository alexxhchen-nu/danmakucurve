"""Offline unit tests for YouTube .info.json adapter and platform auto-detection."""
import json

from adapters import (
    detect_platform_from_text,
    extract_comment_timestamp_sec,
    parse_youtube_info_json,
)
from importers import load_corpus


def _sample_info_payload():
    return {
        "id": "yt_cat_diy_01",
        "title": "Building a Cardboard Castle for My Cat",
        "extractor_key": "Youtube",
        "webpage_url": "https://www.youtube.com/watch?v=yt_cat_diy_01",
        "duration": 180,
        "chapters": [
            {"start_time": 0, "end_time": 60, "title": "Intro & Materials"},
            {"start_time": 60, "end_time": 180, "title": "Cutting & Assembly"},
        ],
        "heatmap": [
            {"start_time": 0.0, "end_time": 60.0, "value": 0.4},
            {"start_time": 60.0, "end_time": 120.0, "value": 2.0},
            {"start_time": 120.0, "end_time": 180.0, "value": 1.0},
        ],
        "comments": [
            {
                "text": "At 02:15 when the cat inspects the tower is so cute!",
                "author_id": "UC_REAL_CHANNEL_ABC123",
                "author": "CatLoverRealName",
                "timestamp": 1700001234,
                "like_count": 42,
            },
            {
                "text": "Rating this cardboard build 99:59 out of 100!",
                "author_id": "UC_REAL_CHANNEL_DEF456",
                "author": "CraftFan99",
                "timestamp": 1700004567,
                "like_count": 5,
            },
            {
                "text": "Best weekend DIY tutorial on the channel.",
                "author_id": "UC_REAL_CHANNEL_GHI789",
                "author": "WorkshopViewer",
                "publishedAt": "2026-01-15T12:34:56Z",
                "like_count": 12,
            },
        ],
    }


def test_extract_comment_timestamp_and_duration_boundary():
    assert extract_comment_timestamp_sec("Look at 02:15 here!", duration=180) == 135.0
    assert extract_comment_timestamp_sec("Jump to 1:02:05", duration=4000) == 3725.0
    assert extract_comment_timestamp_sec("Out of bounds 99:59", duration=180) is None


def test_parse_youtube_info_json_separates_tracks_heatmap_chapters():
    payload = _sample_info_payload()
    parsed = parse_youtube_info_json(json.dumps(payload), include_meta=False)

    assert parsed["video_id"] == "yt_cat_diy_01"
    assert parsed["duration_sec"] == 180.0
    assert parsed["timestamped_rows"] == [
        (135.0, "At 02:15 when the cat inspects the tower is so cute!"),
    ]
    assert len(parsed["untimestamped_comments"]) == 2
    assert parsed["untimestamped_comments"][0]["like_count"] == 5
    assert parsed["untimestamped_comments"][1]["published_at"] == "2026-01-15T12:34:56Z"

    # Heatmap values normalized to [0.0, 1.0]
    vals = [h["value"] for h in parsed["heatmap"]]
    assert all(0.0 <= v <= 1.0 for v in vals)
    assert max(vals) == 1.0
    assert len(parsed["chapters"]) == 2
    assert parsed["chapters"][1]["title"] == "Cutting & Assembly"


def test_parse_youtube_info_json_anonymizes_meta_with_zero_raw_id_leakage():
    payload = _sample_info_payload()
    parsed = parse_youtube_info_json(
        json.dumps(payload),
        include_meta=True,
        bucket_sec=3600,
        primary_salt="salt-one",
        secondary_salt="salt-two",
    )
    serialized = json.dumps(parsed, ensure_ascii=False)
    for raw_id in ("UC_REAL_CHANNEL_ABC123", "UC_REAL_CHANNEL_DEF456", "UC_REAL_CHANNEL_GHI789", "CatLoverRealName"):
        assert raw_id not in serialized
    assert parsed["timestamped_metadata"] is not None
    assert len(parsed["timestamped_metadata"][0][1]) == 16
    assert parsed["untimestamped_comments"][0]["published_at"] is None


def test_detect_platform_distinguishes_live_chat_vs_info_json():
    live_chat_line = json.dumps(
        {
            "replayChatItemAction": {
                "videoOffsetTimeMsec": "12000",
                "actions": [
                    {"addChatItemAction": {"item": {"liveChatTextMessageRenderer": {"message": {"simpleText": "Hi!"}}}}}
                ],
            }
        }
    )
    info_str = json.dumps(_sample_info_payload())
    generic_json = json.dumps({"comments": [{"video_sec": 3.0, "text": "hello"}]})

    assert detect_platform_from_text(live_chat_line) == "youtube"
    assert detect_platform_from_text(info_str) == "youtube_info"
    assert detect_platform_from_text(generic_json) is None

    rows, _ = load_corpus(info_str)
    assert rows == [(135.0, "At 02:15 when the cat inspects the tower is so cute!")]
