"""Offline unit tests for youtube_tracks.py: multi-track assembly, semantic alignment, and Data API v3 guardrails."""
import json
import numpy as np
import pytest

from cache import DanmakuCache
from youtube_tracks import (
    align_comments_to_transcript,
    assemble_youtube_tracks,
    extract_youtube_video_id,
    fetch_youtube_api_comments,
    fetch_youtube_keyless,
    fetch_youtube_transcript_keyless,
    validate_youtube_api_url,
)


class _DeterministicTopicEmbedder:
    model_id = "mock-paraphrase-multilingual-MiniLM-L12-v2"

    def __init__(self):
        self.calls = 0

    def embed_texts(self, texts, role="query"):
        self.calls += 1
        vecs = []
        for t in texts:
            low = str(t).lower()
            if "clay" in low or "glaze" in low or "kiln" in low:
                v = np.array([1.0, 0.0, 0.0, 0.0], dtype=np.float32)
            elif "caramel" in low or "espresso" in low or "latte" in low:
                v = np.array([0.0, 1.0, 0.0, 0.0], dtype=np.float32)
            elif "ambiguous" in low:
                # Nearly equal similarity to axes 0 and 1 -> fails margin gate
                v = np.array([0.7071, 0.70, 0.0, 0.0], dtype=np.float32)
            else:
                # Orthogonal generic remark ("Best channel on YouTube!") -> fails theta gate
                v = np.array([0.0, 0.0, 1.0, 0.0], dtype=np.float32)
            v /= max(float(np.linalg.norm(v)), 1e-12)
            vecs.append(v)
        return np.vstack(vecs)


def test_align_comments_to_transcript_gates_moments_and_rejects_global_remarks(tmp_path):
    transcript = [
        (10.0, "Making espresso shot and steamed milk for a morning latte."),
        (240.0, "Glazing the ceramic bowl before loading it into the kiln."),
    ]
    comments = [
        {"text": "The kiln glaze color came out gorgeous!", "like_count": 19, "published_at": "2026-02-01T10:00:00Z"},
        {"text": "Best channel on YouTube!", "like_count": 3, "published_at": "2026-02-01T11:00:00Z"},
        {"text": "An ambiguous reaction across topics", "like_count": 1, "published_at": "2026-02-01T12:00:00Z"},
    ]
    embedder = _DeterministicTopicEmbedder()
    db_path = tmp_path / "embed_cache.sqlite"
    with DanmakuCache(str(db_path)) as cache:
        aligned, unaligned, report = align_comments_to_transcript(
            comments,
            transcript,
            window_sec=45.0,
            theta=0.45,
            margin=0.05,
            embedder=embedder,
            cache=cache,
        )
        assert len(aligned) == 1
        assert aligned[0][0] == 225.0  # 240.0 // 45.0 * 45.0
        assert "kiln glaze" in aligned[0][1].lower()
        assert len(unaligned) == 2
        unaligned_texts = {u["text"] for u in unaligned}
        assert "Best channel on YouTube!" in unaligned_texts
        assert "An ambiguous reaction across topics" in unaligned_texts
        assert report.aligned_count == 1
        assert report.unaligned_count == 2
        assert report.aligned_ratio == pytest.approx(1 / 3, abs=1e-3)
        assert embedder.calls == 2

        # Second invocation reuses SQLite embedding_cache with 0 new inference calls
        aligned2, unaligned2, report2 = align_comments_to_transcript(
            comments,
            transcript,
            window_sec=45.0,
            theta=0.45,
            margin=0.05,
            embedder=embedder,
            cache=cache,
        )
        assert aligned2 == aligned
        assert len(unaligned2) == 2
        assert report2.aligned_count == 1
        assert embedder.calls == 2


def test_assemble_youtube_tracks_combines_live_chat_vtt_and_info_json():
    live_chat = "\n".join([
        json.dumps({"replayChatItemAction": {"videoOffsetTimeMsec": "15000", "actions": [{"addChatItemAction": {"item": {"liveChatTextMessageRenderer": {"message": {"simpleText": "So hyped for stream!"}}}}}]}}),
        json.dumps({"replayChatItemAction": {"videoOffsetTimeMsec": "48000", "actions": [{"addChatItemAction": {"item": {"liveChatTextMessageRenderer": {"message": {"simpleText": "Amazing craft!"}}}}}]}}),
    ])
    vtt = (
        "WEBVTT\n\n"
        "00:00:10.000 --> 00:00:14.000\n"
        "Welcome to our live woodworking stream.\n\n"
        "00:00:45.000 --> 00:00:50.000\n"
        "Testing the finishing oil coat.\n"
    )
    info = json.dumps({
        "id": "dQw4w9WgXcQ",
        "title": "Live Woodworking Workshop",
        "extractor_key": "Youtube",
        "duration": 120,
        "heatmap": [{"start_time": 0, "end_time": 60, "value": 0.9}],
        "chapters": [{"start_time": 0, "end_time": 60, "title": "Setup"}],
        "comments": [
            {"text": "00:50 that oil finish shines!", "like_count": 10},
            {"text": "Great cozy stream overall", "like_count": 4},
        ],
    })

    bundle = assemble_youtube_tracks([
        ("stream.live_chat.json", live_chat),
        ("stream.en.vtt", vtt),
        ("stream.info.json", info),
    ])
    assert bundle.video_id == "dQw4w9WgXcQ"
    assert bundle.title == "Live Woodworking Workshop"
    assert bundle.duration_sec == 120.0
    assert len(bundle.live_chat) == 2
    assert len(bundle.transcript) == 2
    assert bundle.timestamped_comments == [(50.0, "00:50 that oil finish shines!")]
    assert len(bundle.untimestamped_comments) == 1
    assert len(bundle.heatmap) == 1 and bundle.heatmap[0].value == 0.9
    assert len(bundle.chapters) == 1 and bundle.chapters[0].title == "Setup"
    assert bundle.primary_track_name == "live_chat"
    assert bundle.secondary_track_name == "comments"


class _FakeResponse:
    def __init__(self, status_code, payload):
        self.status_code = status_code
        self._payload = payload

    def json(self):
        return self._payload


class _FakeSession:
    def __init__(self, raise_with_key=False):
        self.calls = []
        self.raise_with_key = raise_with_key

    def get(self, url, params=None, timeout=15):
        self.calls.append((url, dict(params or {}), timeout))
        if self.raise_with_key:
            raise ConnectionError(f"Network error calling {url}?key={params.get('key')}")
        if not params.get("pageToken"):
            return _FakeResponse(
                200,
                {
                    "nextPageToken": "PAGE_2",
                    "items": [
                        {
                            "snippet": {
                                "topLevelComment": {
                                    "snippet": {
                                        "textOriginal": "At 01:10 the puppy jumps over the hoop!",
                                        "likeCount": 25,
                                        "publishedAt": "2026-03-01T08:00:00Z",
                                    }
                                }
                            }
                        }
                    ],
                },
            )
        return _FakeResponse(
            200,
            {
                "items": [
                    {
                        "snippet": {
                            "topLevelComment": {
                                "snippet": {
                                    "textOriginal": "Such a wholesome puppy training video.",
                                    "likeCount": 7,
                                    "publishedAt": "2026-03-01T09:00:00Z",
                                }
                            }
                        }
                    }
                ]
            },
        )


def test_fetch_youtube_api_comments_pagination_and_ssrf_whitelist():
    assert extract_youtube_video_id("https://www.youtube.com/watch?v=dQw4w9WgXcQ") == "dQw4w9WgXcQ"
    assert extract_youtube_video_id("https://youtu.be/dQw4w9WgXcQ") == "dQw4w9WgXcQ"

    for bad_url in (
        "http://www.googleapis.com/youtube/v3/commentThreads",
        "https://evil.example.com/youtube/v3/commentThreads",
        "https://169.254.169.254/latest/meta-data/",
        "https://www.googleapis.com/drive/v3/files",
    ):
        with pytest.raises(ValueError):
            validate_youtube_api_url(bad_url)
        with pytest.raises(ValueError):
            fetch_youtube_api_comments("dQw4w9WgXcQ", "AIzaFAKE_SECRET_123456", endpoint_url=bad_url)

    sess = _FakeSession()
    res = fetch_youtube_api_comments(
        "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        "AIzaFAKE_SECRET_123456",
        max_comments=50,
        session=sess,
    )
    assert len(sess.calls) == 2
    assert res["video_id"] == "dQw4w9WgXcQ"
    assert res["timestamped_rows"] == [(70.0, "At 01:10 the puppy jumps over the hoop!")]
    assert len(res["untimestamped_comments"]) == 1
    assert "AIzaFAKE_SECRET_123456" not in json.dumps(res)

    err_sess = _FakeSession(raise_with_key=True)
    with pytest.raises(RuntimeError) as excinfo:
        fetch_youtube_api_comments("dQw4w9WgXcQ", "AIzaFAKE_SECRET_123456", session=err_sess)
    assert "AIzaFAKE_SECRET_123456" not in str(excinfo.value)


def test_fetch_youtube_keyless_transcript_and_yt_dlp(monkeypatch):
    import types
    import sys

    class _FakeSnippet:
        def __init__(self, start, text):
            self.start = start
            self.text = text

    class _FakeYTTApi:
        def fetch(self, video_id, languages=None):
            return [
                _FakeSnippet(42.5, "Next we knead the sourdough gently."),
                _FakeSnippet(5.0, "Welcome to Sunday sourdough baking!"),
            ]

    fake_ytt_mod = types.ModuleType("youtube_transcript_api")
    fake_ytt_mod.YouTubeTranscriptApi = _FakeYTTApi
    monkeypatch.setitem(sys.modules, "youtube_transcript_api", fake_ytt_mod)

    transcript = fetch_youtube_transcript_keyless("https://www.youtube.com/watch?v=dQw4w9WgXcQ")
    assert transcript == [
        (5.0, "Welcome to Sunday sourdough baking!"),
        (42.5, "Next we knead the sourdough gently."),
    ]

    class _FakeYDL:
        def __init__(self, opts):
            self.opts = opts

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def extract_info(self, url, download=False):
            return {
                "id": "dQw4w9WgXcQ",
                "title": "Sunday Sourdough Baking",
                "duration": 180,
                "heatmap": [
                    {"start_time": 0, "end_time": 90, "value": 0.4},
                    {"start_time": 90, "end_time": 180, "value": 1.0},
                ],
                "chapters": [{"start_time": 0, "end_time": 90, "title": "Starter"}],
                "comments": [
                    {"text": "At 01:35 that golden crust is amazing!", "like_count": 30},
                    {"text": "Made this loaf for dinner, loved it!", "like_count": 5},
                ],
            }

    fake_ydl_mod = types.ModuleType("yt_dlp")
    fake_ydl_mod.YoutubeDL = _FakeYDL
    monkeypatch.setitem(sys.modules, "yt_dlp", fake_ydl_mod)

    bundle = fetch_youtube_keyless("https://www.youtube.com/watch?v=dQw4w9WgXcQ", max_comments=100)
    assert bundle.video_id == "dQw4w9WgXcQ"
    assert bundle.title == "Sunday Sourdough Baking"
    assert bundle.duration_sec == 180.0
    assert len(bundle.transcript) == 2
    assert bundle.timestamped_comments == [(95.0, "At 01:35 that golden crust is amazing!")]
    assert len(bundle.untimestamped_comments) == 1
    assert len(bundle.heatmap) == 2 and bundle.heatmap[1].value == 1.0
    assert len(bundle.chapters) == 1 and bundle.chapters[0].title == "Starter"


def test_wallclock_comment_track_and_clean_error_summary():
    from youtube_tracks import TrackBundle, _summarize_keyless_error

    bundle = TrackBundle(
        video_id="4QO1Io4IrOE",
        untimestamped_comments=[
            {"text": "Latest comment", "published_at": "2026-12-10T10:00:00Z"},
            {"text": "Earliest comment", "published_at": "2026-12-01T10:00:00Z"},
            {"text": "Mid comment", "published_at": "2026-12-05T10:00:00Z"},
        ],
    )
    p_name, rows, s_name, s_rows = bundle.resolve_tracks()
    assert p_name == "comments_wallclock"
    assert s_name is None
    assert s_rows == []
    assert [r[1] for r in rows] == ["Earliest comment", "Mid comment", "Latest comment"]
    assert rows[0][0] == 0.0
    assert rows[-1][0] == 100.0
    assert 0.0 < rows[1][0] < 100.0

    sub_msg = _summarize_keyless_error(
        RuntimeError("Could not retrieve a transcript: Subtitles are disabled for this video! https://github.com/...")
    )
    assert sub_msg == "该视频未开启公开字幕"
    assert "github.com" not in sub_msg

    bot_msg = _summarize_keyless_error(
        RuntimeError("ERROR: [youtube] xyz: Sign in to confirm you're not a bot. Use --cookies-from-browser")
    )
    assert bot_msg == "云端机房 IP 触发了 YouTube 人机校验"
    assert "--cookies" not in bot_msg

    curly_bot_msg = _summarize_keyless_error(
        RuntimeError("Sign in to confirm you\u2019re not a bot")
    )
    assert curly_bot_msg == "云端机房 IP 触发了 YouTube 人机校验"


