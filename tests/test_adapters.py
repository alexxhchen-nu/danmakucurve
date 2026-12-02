"""跨平台语料适配器（adapters.py）离线单元测试。"""
import json
import pytest

from adapters import (
    detect_platform_from_text,
    parse_niconico_chat,
    parse_twitch_chat,
    parse_youtube_chat,
)


def test_youtube_live_chat_parsing_and_zero_leak(tmp_path):
    raw_chan = "UC_SECRET_CHANNEL_999"
    yt_lines = [
        json.dumps({
            "replayChatItemAction": {
                "videoOffsetTimeMsec": "12500",
                "actions": [{
                    "addChatItemAction": {
                        "item": {
                            "liveChatTextMessageRenderer": {
                                "message": {"runs": [{"text": "lol "}, {"emoji": {"shortcuts": [":joy:"]}}]},
                                "timestampUsec": "1700001234000000",
                                "authorExternalChannelId": raw_chan,
                            }
                        }
                    }
                }],
            }
        }),
        json.dumps({
            "replayChatItemAction": {
                "videoOffsetTimeMsec": "-5000",
                "actions": [{
                    "addChatItemAction": {
                        "item": {
                            "liveChatTextMessageRenderer": {
                                "message": {"runs": [{"text": "pre-stream ignored"}]},
                            }
                        }
                    }
                }],
            }
        }),
        json.dumps({
            "replayChatItemAction": {
                "videoOffsetTimeMsec": "3000",
                "actions": [{
                    "addChatItemAction": {
                        "item": {
                            "liveChatTextMessageRenderer": {
                                "message": {"runs": [{"text": "omg insane"}]},
                                "timestampUsec": "1700000100000000",
                                "authorExternalChannelId": raw_chan,
                            }
                        }
                    }
                }],
            }
        }),
    ]
    p = tmp_path / "yt.live_chat.json"
    p.write_text("\n".join(yt_lines), encoding="utf-8")
    assert detect_platform_from_text(p.read_text(encoding="utf-8")) == "youtube"

    rows, meta = parse_youtube_chat(p, include_meta=True, bucket_sec=3600, primary_salt="s1", secondary_salt="s2")
    assert rows == [(3.0, "omg insane"), (12.5, "lol :joy:")]
    assert len(meta) == 2
    assert meta[0][1] == meta[1][1] and len(meta[0][1]) == 16
    assert raw_chan not in meta[0][1]


def test_twitch_vod_chat_parsing_and_zero_leak(tmp_path):
    raw_uid = "twitch_secret_uid_777"
    payload = {
        "comments": [
            {
                "content_offset_seconds": 45.2,
                "created_at": "2023-11-14T22:20:34Z",
                "commenter": {"_id": raw_uid, "name": "viewer1"},
                "message": {"body": "pog awesome play"},
            },
            {
                "content_offset_seconds": 10.0,
                "created_at": "2023-11-14T22:15:00Z",
                "commenter": {"_id": raw_uid, "name": "viewer1"},
                "message": {"body": "   "},
            },
            {
                "content_offset_seconds": 5.5,
                "created_at": "2023-11-14T22:10:00Z",
                "commenter": {"_id": raw_uid, "name": "viewer1"},
                "message": {"body": "haha nice"},
            },
        ]
    }
    p = tmp_path / "twitch.json"
    p.write_text(json.dumps(payload), encoding="utf-8")
    assert detect_platform_from_text(p.read_text(encoding="utf-8")) == "twitch"

    rows, meta = parse_twitch_chat(p, include_meta=True, bucket_sec=3600, primary_salt="s1", secondary_salt="s2")
    assert rows == [(5.5, "haha nice"), (45.2, "pog awesome play")]
    assert meta[0][0] == "2023-11-14T22:00:00Z"
    assert raw_uid not in meta[0][1] and len(meta[0][1]) == 16


def test_niconico_xml_and_json_equivalence_and_zero_leak(tmp_path):
    raw_uid = "nico_secret_user_123"
    nico_xml = (
        '<?xml version="1.0" encoding="UTF-8"?><packet>'
        f'<chat vpos="1250" date="1700001234" user_id="{raw_uid}">草</chat>'
        f'<chat vpos="300" date="1700001234" user_id="{raw_uid}">神回</chat>'
        '</packet>'
    )
    nico_json = json.dumps({
        "threads": [{
            "comments": [
                {"vposMs": 12500, "postedAt": "2023-11-14T22:20:34Z", "userId": raw_uid, "body": "草"},
                {"vposMs": 3000, "postedAt": "2023-11-14T22:20:34Z", "userId": raw_uid, "body": "神回"},
            ]
        }]
    }, ensure_ascii=False)

    assert detect_platform_from_text(nico_xml) == "niconico"
    assert detect_platform_from_text(nico_json) == "niconico"

    r_xml, m_xml = parse_niconico_chat(nico_xml, include_meta=True, bucket_sec=3600, primary_salt="s1", secondary_salt="s2")
    r_json, m_json = parse_niconico_chat(nico_json, include_meta=True, bucket_sec=3600, primary_salt="s1", secondary_salt="s2")
    assert r_xml == [(3.0, "神回"), (12.5, "草")]
    assert r_json == r_xml
    assert m_xml == m_json
    assert raw_uid not in m_xml[0][1]


def test_cross_platform_end_to_end_cli_api_and_web(tmp_path):
    import app
    import run

    payload = {
        "comments": [
            {"content_offset_seconds": 2.0, "message": {"body": "lol hilarious"}},
            {"content_offset_seconds": 12.0, "message": {"body": "omg insane"}},
            {"content_offset_seconds": 22.0, "message": {"body": "first"}},
        ]
    }
    twitch_file = tmp_path / "vod.json"
    twitch_file.write_text(json.dumps(payload), encoding="utf-8")

    # 1. High-level Python framework API run.analyze_corpus
    res = run.analyze_corpus(
        str(twitch_file),
        out_dir=str(tmp_path / "api_out"),
        platform="twitch",
        taxonomy="en_stream_emotions",
        bin_sec="auto",
    )
    assert res["count"] == 3
    assert (tmp_path / "api_out" / "curve.png").is_file()
    assert (tmp_path / "api_out" / "labels.csv").is_file()
    assert (tmp_path / "api_out" / "run_manifest.json").is_file()

    # 2. Local web app uploading cross-platform Twitch JSON
    png, csv_p, summary, preview = app.analyze_danmaku(
        source_mode="上传文件",
        xml_file=str(twitch_file),
        taxonomy_name="英文直播情绪（en_stream_emotions）",
        auto_bin=True,
        out_dir=str(tmp_path / "web_twitch"),
    )
    assert [r[2] for r in preview] == ["Joy", "Surprise", "Neutral"]
    assert "Joy" in summary


def test_detect_platform_long_headers():
    long_pad = "x" * 6000
    twitch_long = json.dumps({
        "video": {"title": long_pad},
        "comments": [{"content_offset_seconds": 3.0, "message": {"body": "pog"}}],
    })
    assert detect_platform_from_text(twitch_long) == "twitch"

    nico_json_long = json.dumps({
        "meta": {"description": long_pad},
        "threads": [{"comments": [{"vposMs": 2000, "body": "草"}]}],
    })
    assert detect_platform_from_text(nico_json_long) == "niconico"

    nico_xml_long = f'<?xml version="1.0"?><packet><!-- {long_pad} --><chat vpos="100">草</chat></packet>'
    assert detect_platform_from_text(nico_xml_long) == "niconico"


def test_niconico_xml_rejects_doctype_and_entity():
    bomb = '<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY a "lol">]><packet><chat vpos="100">&a;</chat></packet>'
    with pytest.raises(ValueError, match="DOCTYPE|ENTITY"):
        parse_niconico_chat(bomb)


def test_niconico_json_skips_non_numeric_and_bool_vpos():
    payload = json.dumps({
        "threads": [{
            "comments": [
                {"vposMs": "not-a-number", "body": "bad1"},
                {"vposMs": True, "body": "bad_bool"},
                {"vposMs": -100, "body": "bad_neg"},
                {"vpos": False, "body": "bad_vpos_bool"},
                {"vpos": "nan", "body": "bad_nan"},
                {"vposMs": 2500, "body": "valid"},
            ]
        }]
    })
    rows, meta = parse_niconico_chat(payload)
    assert rows == [(2.5, "valid")]
    assert meta is None

