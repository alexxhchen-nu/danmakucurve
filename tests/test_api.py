"""Tests for the decoupled FastAPI backend (api.py)."""
import json
import pytest

fastapi = pytest.importorskip("fastapi")
from fastapi.testclient import TestClient

from api import app

client = TestClient(app)


def test_health_endpoint():
    resp = client.get("/api/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert "version" in data
    assert "rule" in data["backends"]


def test_private_network_access_preflight():
    resp = client.options(
        "/api/health",
        headers={
            "Origin": "https://danmakucurve-studio.pages.dev",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Private-Network": "true",
        },
    )
    assert resp.status_code == 200
    assert resp.headers.get("access-control-allow-private-network") == "true"


def test_presets_endpoint():
    resp = client.get("/api/presets")
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["samples"]) >= 3
    assert any(t["id"] == "zh_danmaku_5" for t in data["taxonomies"])
    assert len(data["models"]) >= 1


def test_analyze_builtin_sample():
    resp = client.post(
        "/api/analyze",
        data={
            "source_type": "sample",
            "sample_id": "sample_cat_house",
            "taxonomy_id": "zh_danmaku_5",
            "bin_sec": "auto",
            "backend": "rule",
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["meta"]["total"] > 0
    assert data["meta"]["auto_bin"] is True
    assert len(data["timeline"]["axis_labels"]) == data["timeline"]["n_bins"]
    assert len(data["timeline"]["bin_samples"]) == data["timeline"]["n_bins"]
    assert len(data["peaks"]) >= 1
    assert len(data["comments"]) == data["meta"]["total"]
    assert data["manifest"]["mode"] == "single"


def test_analyze_csv_upload_and_relative_progress():
    csv_content = (
        "video_sec,text\n"
        "2.0,哈哈哈哈太好笑了\n"
        "5.0,哇塞惊呆了\n"
        "12.0,好感动看哭了\n"
        "20.0,哈哈哈笑死我了\n"
    ).encode("utf-8")
    resp = client.post(
        "/api/analyze",
        data={
            "source_type": "upload",
            "taxonomy_id": "zh_danmaku_5",
            "relative_progress": "true",
            "backend": "rule",
        },
        files={"file": ("demo.csv", csv_content, "text/csv")},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["meta"]["total"] == 4
    assert data["meta"]["relative_progress"] is True
    assert data["timeline"]["n_bins"] == 20


def test_analyze_custom_taxonomy():
    rows = [
        {"label": "赞美", "description": "表扬与夸赞", "examples": "太棒了,厉害", "keywords": "棒,厉害,牛"},
        {"label": "提问", "description": "观众发问", "examples": "怎么做,求教程", "keywords": "怎么,为什么,求"},
        {"label": "其他", "description": "默认分类", "examples": "打卡", "keywords": ""},
    ]
    csv_content = "video_sec,text\n1,太棒了真厉害\n4,请问怎么做的\n9,打卡路过\n".encode("utf-8")
    resp = client.post(
        "/api/analyze",
        data={
            "source_type": "upload",
            "taxonomy_id": "__custom__",
            "custom_taxonomy_json": json.dumps(rows, ensure_ascii=False),
            "bin_sec": "5",
        },
        files={"file": ("custom.csv", csv_content, "text/csv")},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["meta"]["taxonomy"]["labels"] == ["赞美", "提问", "其他"]
    assert data["meta"]["total"] == 3


def test_security_rejects_xxe_and_unknown_ids():
    # Reject unknown taxonomy whitelist bypass
    r1 = client.post(
        "/api/analyze",
        data={"source_type": "sample", "taxonomy_id": "../taxonomies/zh_danmaku_5.yaml"},
    )
    assert r1.status_code == 400

    # Reject unknown sample_id
    r2 = client.post(
        "/api/analyze",
        data={"source_type": "sample", "sample_id": "../../etc/passwd"},
    )
    assert r2.status_code == 400

    # Reject XXE XML upload
    xxe_xml = b'<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe "boom">]><i><d p="1,1,25,16777215,0,0,0,0">&xxe;</d></i>'
    r3 = client.post(
        "/api/analyze",
        data={"source_type": "upload", "taxonomy_id": "zh_danmaku_5"},
        files={"file": ("evil.xml", xxe_xml, "application/xml")},
    )
    assert r3.status_code == 400


def test_analyze_bilibili_url_unpacking(monkeypatch):
    sample_xml = '<?xml version="1.0" encoding="UTF-8"?><i><d p="3.5,1,25,16777215,0,0,0,0">哈哈哈哈太强了</d><d p="12.0,1,25,16777215,0,0,0,0">好感动泪目</d></i>'
    monkeypatch.setattr("api.fetch_xml", lambda url: ("测试视频标题", sample_xml))
    resp = client.post(
        "/api/analyze",
        data={
            "source_type": "bilibili",
            "url": "https://www.bilibili.com/video/BV16j421o7Cj/?spm_id_from=333",
            "taxonomy_id": "zh_danmaku_5",
            "bin_sec": "auto",
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["meta"]["title"] == "测试视频标题"
    assert data["meta"]["source_ref"] == "BV16j421o7Cj"
    assert data["meta"]["total"] == 2


def test_analyze_openai_compat_backend_and_key_redaction(monkeypatch):
    class _DummyResp:
        status_code = 200
        text = ""

        def json(self):
            return {
                "choices": [
                    {"message": {"content": '["开心", "感动"]'}}
                ]
            }

    captured = {}

    def _fake_post(url, headers=None, json=None, timeout=None):
        captured["url"] = url
        captured["auth"] = (headers or {}).get("Authorization")
        return _DummyResp()

    monkeypatch.setattr("requests.post", _fake_post)
    secret_key = "sk-test-never-leak-this-secret"
    csv_content = "video_sec,text\n1.0,哈哈哈哈\n8.0,看哭了\n".encode("utf-8")
    resp = client.post(
        "/api/analyze",
        data={
            "source_type": "upload",
            "taxonomy_id": "zh_danmaku_5",
            "backend": "openai",
            "api_base_url": "https://api.deepseek.com/v1",
            "api_key": secret_key,
            "model_name": "deepseek-chat",
        },
        files={"file": ("demo.csv", csv_content, "text/csv")},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert captured["url"] == "https://api.deepseek.com/v1/chat/completions"
    assert captured["auth"] == f"Bearer {secret_key}"
    assert [c["label"] for c in data["comments"]] == ["开心", "感动"]
    # Verify API key is NEVER leaked into response or manifest
    assert secret_key not in json.dumps(data, ensure_ascii=False)


def test_list_external_models(monkeypatch):
    class _DummyModelsResp:
        status_code = 200
        text = ""

        def json(self):
            return {"data": [{"id": "deepseek-chat"}, {"id": "deepseek-reasoner"}]}

    monkeypatch.setattr("requests.get", lambda url, headers=None, timeout=None: _DummyModelsResp())
    resp = client.post(
        "/api/external/models",
        data={
            "api_base_url": "https://api.deepseek.com/v1",
            "api_key": "sk-dummy",
        },
    )
    assert resp.status_code == 200
    assert resp.json()["models"] == ["deepseek-chat", "deepseek-reasoner"]


def test_discover_endpoint_two_stage_workflow():
    # Stage 1: discover candidate categories on built-in sample
    r_disc = client.post(
        "/api/discover",
        data={
            "source_type": "sample",
            "sample_id": "sample_cat_house",
            "max_categories": "5",
            "backend": "rule",
        },
    )
    assert r_disc.status_code == 200
    disc = r_disc.json()
    assert disc["lang"] == "zh"
    assert disc["total_comments"] == 1200
    assert len(disc["categories"]) == 5
    assert disc["yaml"]

    # Stage 2: user edits/confirms discovered rows and runs /api/analyze
    confirmed_rows = [
        {
            "label": c["label"],
            "description": c["description"],
            "examples": ", ".join(c["examples"]),
            "color": c["color"],
        }
        for c in disc["categories"]
    ]
    r_ana = client.post(
        "/api/analyze",
        data={
            "source_type": "sample",
            "sample_id": "sample_cat_house",
            "taxonomy_id": "__custom__",
            "custom_taxonomy_json": json.dumps(confirmed_rows, ensure_ascii=False),
            "bin_sec": "auto",
            "backend": "rule",
        },
    )
    assert r_ana.status_code == 200
    ana = r_ana.json()
    assert ana["meta"]["taxonomy"]["labels"] == [c["label"] for c in disc["categories"]]
    assert ana["meta"]["total"] == 1200


def test_discover_endpoint_openai_and_security_guards(monkeypatch):
    class _DummyDiscResp:
        status_code = 200
        text = ""

        def json(self):
            cats = [
                {"label": "爆笑", "description": "笑声", "examples": ["哈哈", "笑死"], "is_default": False},
                {"label": "感动", "description": "泪目", "examples": ["看哭", "泪目"], "is_default": False},
                {"label": "其他", "description": "中性", "examples": [], "is_default": True},
            ]
            return {"choices": [{"message": {"content": json.dumps(cats, ensure_ascii=False)}}]}

    monkeypatch.setattr("requests.post", lambda *a, **kw: _DummyDiscResp())
    secret_key = "sk-discover-api-secret-999"
    csv_bytes = "video_sec,text\n1.0,哈哈哈哈笑死\n5.0,看哭了泪目\n9.0,打卡\n".encode("utf-8")
    resp = client.post(
        "/api/discover",
        data={
            "source_type": "upload",
            "max_categories": "3",
            "backend": "openai",
            "api_base_url": "https://api.deepseek.com/v1",
            "api_key": secret_key,
            "model_name": "deepseek-chat",
        },
        files={"file": ("demo.csv", csv_bytes, "text/csv")},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["engine"] == "openai"
    assert [c["label"] for c in body["categories"]] == ["爆笑", "感动", "其他"]
    assert secret_key not in json.dumps(body, ensure_ascii=False)

    # Invalid max_categories returns HTTP 400
    bad_max = client.post(
        "/api/discover",
        data={"source_type": "sample", "sample_id": "sample_hajimi", "max_categories": "99"},
    )
    assert bad_max.status_code == 400

    # SSRF host blocked on /api/discover
    bad_ssrf = client.post(
        "/api/discover",
        data={
            "source_type": "sample",
            "sample_id": "sample_hajimi",
            "backend": "openai",
            "api_base_url": "http://169.254.169.254/v1",
            "api_key": secret_key,
            "model_name": "deepseek-chat",
        },
    )
    assert bad_ssrf.status_code == 400


def test_api_semantic_engine_and_503_missing_deps(monkeypatch):
    import discover
    from tests.test_discover import _DeterministicSemanticEmbedder

    fake_emb = _DeterministicSemanticEmbedder(dim=16)
    monkeypatch.setattr(discover, "_load_fastembed_embedder", lambda spec_key: fake_emb)

    csv_bytes = (
        "video_sec,text\n"
        "1.0,半夜刷到深夜放毒狂咽口水\n"
        "3.0,这碗红烧肉太下饭了看饿了\n"
        "6.0,大师级刀工和火候真是厨神\n"
        "8.0,大厨这手艺太牛逼了\n"
        "10.0,求红烧肉配方放几勺生抽\n"
        "12.0,请问酱汁教程怎么调\n"
    ).encode("utf-8")

    # Stage 1 semantic discovery via /api/discover
    r_disc = client.post(
        "/api/discover",
        data={"source_type": "upload", "max_categories": "4", "engine": "semantic"},
        files={"file": ("food.csv", csv_bytes, "text/csv")},
    )
    assert r_disc.status_code == 200
    disc = r_disc.json()
    assert disc["engine"] == "semantic"
    assert disc["embedding_model"] == "BAAI/bge-small-zh-v1.5"

    # Stage 2 semantic prototype scoring via /api/analyze
    rows = [
        {
            "label": c["label"],
            "description": c["description"],
            "examples": ", ".join(c["examples"]),
            "color": c["color"],
        }
        for c in disc["categories"]
    ]
    r_ana = client.post(
        "/api/analyze",
        data={
            "source_type": "upload",
            "taxonomy_id": "__custom__",
            "custom_taxonomy_json": json.dumps(rows, ensure_ascii=False),
            "backend": "semantic",
        },
        files={"file": ("food.csv", csv_bytes, "text/csv")},
    )
    assert r_ana.status_code == 200
    ana = r_ana.json()
    assert ana["meta"]["backend"] == "semantic"
    assert ana["meta"]["model_name"] == "BAAI/bge-small-zh-v1.5"
    assert all("probs" in c for c in ana["comments"])

    # Simulate missing fastembed: engine="auto" -> 200 rule fallback; explicit engine="semantic" -> 503
    monkeypatch.setattr(
        discover,
        "_load_fastembed_embedder",
        lambda spec_key: (_ for _ in ()).throw(ImportError("No fastembed")),
    )
    r_auto = client.post(
        "/api/discover",
        data={"source_type": "sample", "sample_id": "sample_hajimi", "engine": "auto"},
    )
    assert r_auto.status_code == 200
    assert r_auto.json()["engine"] == "rule"

    r_503 = client.post(
        "/api/discover",
        data={"source_type": "sample", "sample_id": "sample_hajimi", "engine": "semantic"},
    )
    assert r_503.status_code == 503


def test_production_rate_limit_max_comments_and_ephemeral_cache(monkeypatch, tmp_path):
    import api as api_mod

    cache_file = tmp_path / "ephemeral_cache.sqlite"
    monkeypatch.setenv("DANMAKUCURVE_CACHE_PATH", str(cache_file))
    assert api_mod._resolve_cache_path() == str(cache_file)

    # 1. Comment cap guard returns HTTP 413 cleanly
    monkeypatch.setenv("DANMAKUCURVE_MAX_COMMENTS", "10")
    r_cap = client.post(
        "/api/analyze",
        data={"source_type": "sample", "sample_id": "sample_hajimi"},
    )
    assert r_cap.status_code == 413
    monkeypatch.delenv("DANMAKUCURVE_MAX_COMMENTS", raising=False)

    # 2. Per-IP sliding-window rate limiter returns HTTP 429 when exceeded
    api_mod._RATE_BUCKETS.clear()
    monkeypatch.setenv("DANMAKUCURVE_RATE_LIMIT_PER_MIN", "2")
    monkeypatch.setenv("DANMAKUCURVE_TRUST_PROXY", "1")
    hdrs = {"x-forwarded-for": "203.0.113.42"}
    assert client.post("/api/analyze", data={"source_type": "sample"}, headers=hdrs).status_code == 200
    assert client.post("/api/analyze", data={"source_type": "sample"}, headers=hdrs).status_code == 200
    r_limited = client.post("/api/analyze", data={"source_type": "sample"}, headers=hdrs)
    assert r_limited.status_code == 429
    api_mod._RATE_BUCKETS.clear()


def test_server_side_api_key_secret_fallback(monkeypatch):
    server_secret = "sk-modal-secret-env-key-888"
    monkeypatch.setenv("DANMAKUCURVE_LLM_API_KEY", server_secret)
    monkeypatch.setenv("DANMAKUCURVE_LLM_API_BASE", "https://api.deepseek.com/v1")
    monkeypatch.setenv("DANMAKUCURVE_LLM_MODEL", "deepseek-chat")

    h = client.get("/api/health")
    assert h.status_code == 200
    assert h.json()["server_api_key"] is True
    assert server_secret not in h.text

    class _DummyModelsResp:
        status_code = 200
        text = ""

        def json(self):
            return {"data": [{"id": "deepseek-chat"}]}

    monkeypatch.setattr("requests.get", lambda url, headers=None, timeout=None: _DummyModelsResp())
    r_models = client.post("/api/external/models", data={})
    assert r_models.status_code == 200
    assert r_models.json()["models"] == ["deepseek-chat"]

    captured: dict[str, str] = {}

    class _DummyChatResp:
        status_code = 200
        text = ""

        def json(self):
            return {
                "choices": [
                    {"message": {"content": json.dumps([{"i": 0, "label": "开心"}], ensure_ascii=False)}}
                ]
            }

    def _fake_post(url, headers=None, json=None, timeout=None):
        captured["url"] = url
        captured["auth"] = (headers or {}).get("Authorization", "")
        return _DummyChatResp()

    monkeypatch.setattr("requests.post", _fake_post)
    csv_bytes = "video_sec,text\n2.0,哈哈哈哈\n".encode("utf-8")
    r_ana = client.post(
        "/api/analyze",
        data={
            "source_type": "upload",
            "taxonomy_id": "zh_danmaku_5",
            "backend": "openai",
        },
        files={"file": ("one.csv", csv_bytes, "text/csv")},
    )
    assert r_ana.status_code == 200
    assert captured["url"] == "https://api.deepseek.com/v1/chat/completions"
    assert captured["auth"] == f"Bearer {server_secret}"
    assert server_secret not in r_ana.text


def test_universal_endpoints_anthropic_ollama_modal_and_custom_headers(monkeypatch):
    # 1. Anthropic key prefix auto-inference (blank api_base_url -> api.anthropic.com/v1/messages + x-api-key)
    seen_req: dict = {}

    class _AnthropicResp:
        status_code = 200
        text = ""

        def json(self):
            return {"content": [{"type": "text", "text": '["开心"]'}]}

    def _fake_anthropic_post(url, headers=None, json=None, timeout=None):
        seen_req["url"] = url
        seen_req["headers"] = dict(headers or {})
        seen_req["json"] = json
        return _AnthropicResp()

    monkeypatch.setattr("requests.post", _fake_anthropic_post)
    ant_key = "sk-ant-api03-secret-test-key"
    csv_bytes = "video_sec,text\n1.0,哈哈哈哈\n".encode("utf-8")
    r_ant = client.post(
        "/api/analyze",
        data={
            "source_type": "upload",
            "taxonomy_id": "zh_danmaku_5",
            "backend": "openai",
            "api_base_url": "",
            "api_key": ant_key,
            "custom_headers_json": "X-Gateway-Trace: trace-123\nHost: evil.example.com",
        },
        files={"file": ("one.csv", csv_bytes, "text/csv")},
    )
    assert r_ant.status_code == 200
    assert seen_req["url"] == "https://api.anthropic.com/v1/messages"
    assert seen_req["headers"]["x-api-key"] == ant_key
    assert seen_req["headers"]["anthropic-version"] == "2023-06-01"
    assert seen_req["headers"]["X-Gateway-Trace"] == "trace-123"
    assert "Host" not in seen_req["headers"]
    assert ant_key not in r_ant.text

    # 2. Keyless local Ollama (http://localhost:11434 with empty api_key -> /api/tags fallback + /v1/chat/completions)
    class _NotFoundResp:
        status_code = 404
        text = "not found"

        def json(self):
            return {}

    class _OllamaTagsResp:
        status_code = 200
        text = ""

        def json(self):
            return {"models": [{"name": "qwen2.5:7b"}, {"name": "llama3.2:3b"}]}

    monkeypatch.setattr(
        "requests.get",
        lambda url, headers=None, timeout=None: _OllamaTagsResp() if url.endswith("/api/tags") else _NotFoundResp(),
    )
    r_ollama_models = client.post(
        "/api/external/models",
        data={"api_base_url": "http://localhost:11434", "api_key": ""},
    )
    assert r_ollama_models.status_code == 200
    assert r_ollama_models.json()["models"] == ["llama3.2:3b", "qwen2.5:7b"]

    # 3. Modal Proxy Auth pair ("wk-abc ws-xyz" -> "Bearer wk-abc.ws-xyz")
    class _ModalResp:
        status_code = 200
        text = ""

        def json(self):
            return {"choices": [{"message": {"content": '["感动"]'}}]}

    monkeypatch.setattr(
        "requests.post",
        lambda url, headers=None, json=None, timeout=None: (
            seen_req.update({"modal_url": url, "modal_auth": (headers or {}).get("Authorization", "")})
            or _ModalResp()
        ),
    )
    r_modal = client.post(
        "/api/analyze",
        data={
            "source_type": "upload",
            "taxonomy_id": "zh_danmaku_5",
            "backend": "openai",
            "api_base_url": "https://demo.us-west-2.modal.direct/v1",
            "api_key": "wk-demo123 ws-secret456",
            "model_name": "Qwen/Qwen2.5-7B-Instruct",
        },
        files={"file": ("one.csv", csv_bytes, "text/csv")},
    )
    assert r_modal.status_code == 200
    assert seen_req["modal_url"] == "https://demo.us-west-2.modal.direct/v1/chat/completions"
    assert seen_req["modal_auth"] == "Bearer wk-demo123.ws-secret456"
    assert "ws-secret456" not in r_modal.text


def test_multitrack_subtitles_info_json_dual_overlay_and_youtube_ssrf(monkeypatch):
    # 1. Upload .vtt subtitle directly -> 200 OK
    vtt_bytes = (
        "WEBVTT\n\n"
        "00:00:05.000 --> 00:00:10.000\n"
        "哈哈太好笑了，这是什么神仙手工\n\n"
        "00:01:05.000 --> 00:01:10.000\n"
        "哇塞太震撼了！\n"
    ).encode("utf-8")
    r_vtt = client.post(
        "/api/analyze",
        data={"source_type": "upload", "taxonomy_id": "zh_danmaku_5", "bin_sec": "30"},
        files={"file": ("tutorial.en.vtt", vtt_bytes, "text/vtt")},
    )
    assert r_vtt.status_code == 200
    d_vtt = r_vtt.json()
    assert d_vtt["meta"]["source_format"] == "vtt"
    assert d_vtt["meta"]["total"] == 2
    assert "heatmap" not in d_vtt
    assert "comparison_track" not in d_vtt

    # 2. Upload .live_chat.json + extra_files=[.info.json] -> dual-track comparison + heatmap + chapters
    live_chat = "\n".join([
        json.dumps({"replayChatItemAction": {"videoOffsetTimeMsec": "10000", "actions": [{"addChatItemAction": {"item": {"liveChatTextMessageRenderer": {"message": {"simpleText": "哈哈太可爱了"}}}}}]}}),
        json.dumps({"replayChatItemAction": {"videoOffsetTimeMsec": "95000", "actions": [{"addChatItemAction": {"item": {"liveChatTextMessageRenderer": {"message": {"simpleText": "厉害了天才"}}}}}]}}),
    ]).encode("utf-8")
    info_json = json.dumps({
        "id": "yt_pottery_99",
        "title": "Glazing Bowls Live",
        "extractor_key": "Youtube",
        "duration": 180,
        "heatmap": [
            {"start_time": 0, "end_time": 90, "value": 0.4},
            {"start_time": 90, "end_time": 180, "value": 1.0},
        ],
        "chapters": [
            {"start_time": 0, "end_time": 90, "title": "Wheel Throwing"},
            {"start_time": 90, "end_time": 180, "title": "Glaze Dipping"},
        ],
        "comments": [
            {"text": "At 01:40 that cobalt glaze color is breathtaking!", "like_count": 15},
            {"text": "Great calm craft stream!", "like_count": 4},
        ],
    }).encode("utf-8")
    r_dual = client.post(
        "/api/analyze",
        data={
            "source_type": "upload",
            "taxonomy_id": "zh_danmaku_5",
            "bin_sec": "30",
            "backdrop_mode": "heatmap",
            "relative_progress": "true",
        },
        files=[
            ("file", ("stream.live_chat.json", live_chat, "application/json")),
            ("extra_files", ("stream.info.json", info_json, "application/json")),
        ],
    )
    assert r_dual.status_code == 200
    d_dual = r_dual.json()
    assert d_dual["meta"]["source_format"] == "youtube_multitrack"
    assert d_dual["heatmap"]["active_backdrop"] == "heatmap"
    assert len(d_dual["heatmap"]["bin_values"]) == d_dual["timeline"]["n_bins"]
    assert len(d_dual["chapters"]) == 2
    assert 0 <= d_dual["chapters"][1]["bin_index"] < d_dual["timeline"]["n_bins"]
    assert d_dual["comparison_track"]["track_name"] == "comments"
    assert d_dual["comparison_track"]["total"] == 1
    assert len(d_dual["comparison_track"]["totals"]) == d_dual["timeline"]["n_bins"]

    # 3. YouTube Data API v3 endpoint SSRF guard + ephemeral key hygiene
    r_ssrf = client.post(
        "/api/analyze",
        data={
            "source_type": "youtube",
            "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "youtube_api_key": "AIzaSecretTestKey999",
            "youtube_api_endpoint": "https://evil.example.com/youtube/v3/commentThreads",
        },
    )
    assert r_ssrf.status_code == 400

    class _FakeYtResp:
        status_code = 200

        def json(self):
            return {
                "items": [
                    {
                        "snippet": {
                            "topLevelComment": {
                                "snippet": {
                                    "textOriginal": "00:35 haha amazing woodworking join!",
                                    "likeCount": 8,
                                    "publishedAt": "2026-03-01T12:00:00Z",
                                }
                            }
                        }
                    }
                ]
            }

    monkeypatch.setattr("youtube_tracks.requests.get", lambda url, params=None, timeout=15: _FakeYtResp())
    secret_yt_key = "AIzaSecretTestKey999"
    r_yt = client.post(
        "/api/analyze",
        data={
            "source_type": "youtube",
            "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "youtube_api_key": secret_yt_key,
            "taxonomy_id": "en_stream_emotions",
            "bin_sec": "30",
        },
    )
    assert r_yt.status_code == 200
    d_yt = r_yt.json()
    assert d_yt["meta"]["source_type"] == "youtube"
    assert d_yt["meta"]["source_format"] == "youtube_api"
    assert d_yt["meta"]["total"] == 1
    assert secret_yt_key not in r_yt.text
    assert secret_yt_key not in json.dumps(d_yt["manifest"])


def test_health_capabilities_and_keyless_youtube_analyze_with_server_fallback(monkeypatch):
    # 1. /api/health reports structured capabilities dict
    rh = client.get("/api/health")
    assert rh.status_code == 200
    caps = rh.json().get("capabilities")
    assert isinstance(caps, dict)
    assert caps["multitrack"] is True
    assert isinstance(caps["youtube_keyless"], bool)

    # 2. Keyless YouTube analyze & discover without user API key
    from youtube_tracks import ChapterMarker, HeatmapBin, TrackBundle

    def _fake_keyless(*args, **kwargs):
        return TrackBundle(
            video_id="dQw4w9WgXcQ",
            title="Acoustic Guitar Demo",
            duration_sec=120.0,
            transcript=[(10.0, "Warm acoustic intro haha"), (65.0, "Fast fingerstyle solo wow")],
            timestamped_comments=[(65.0, "01:05 insane guitar tone!")],
            heatmap=[HeatmapBin(0.0, 60.0, 0.5), HeatmapBin(60.0, 120.0, 1.0)],
            chapters=[ChapterMarker(0.0, 60.0, "Intro"), ChapterMarker(60.0, 120.0, "Solo")],
            primary_track_name="comments",
            secondary_track_name="transcript",
        )

    monkeypatch.setattr("api.fetch_youtube_keyless", _fake_keyless)
    r_keyless = client.post(
        "/api/analyze",
        data={
            "source_type": "youtube",
            "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "taxonomy_id": "en_stream_emotions",
            "bin_sec": "30",
        },
    )
    assert r_keyless.status_code == 200
    dk = r_keyless.json()
    assert dk["meta"]["source_type"] == "youtube"
    assert dk["meta"]["source_format"] == "youtube_keyless"
    assert dk["comparison_track"]["track_name"] == "transcript"
    assert len(dk["heatmap"]["bin_values"]) == dk["timeline"]["n_bins"]
    assert len(dk["chapters"]) == 2

    r_disc = client.post(
        "/api/discover",
        data={"source_type": "youtube", "url": "https://youtu.be/dQw4w9WgXcQ", "backend": "rule"},
    )
    assert r_disc.status_code == 200
    assert r_disc.json()["source"]["source_format"] == "youtube_keyless"

    # Defensive backend normalization: source_type="bilibili" + YouTube URL routes to youtube
    r_norm = client.post(
        "/api/analyze",
        data={
            "source_type": "bilibili",
            "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "taxonomy_id": "en_stream_emotions",
            "bin_sec": "30",
        },
    )
    assert r_norm.status_code == 200
    assert r_norm.json()["meta"]["source_type"] == "youtube"

    # 3. Transparent fallback to server-side DANMAKUCURVE_YOUTUBE_API_KEY when keyless fails
    class _FakeFallbackYtResp:
        status_code = 200

        def json(self):
            return {
                "items": [
                    {
                        "snippet": {
                            "topLevelComment": {
                                "snippet": {
                                    "textOriginal": "00:35 haha amazing acoustic fingerstyle!",
                                    "likeCount": 8,
                                    "publishedAt": "2026-03-01T12:00:00Z",
                                }
                            }
                        }
                    }
                ]
            }

    monkeypatch.setattr("api.fetch_youtube_keyless", lambda *a, **kw: (_ for _ in ()).throw(RuntimeError("IP blocked")))
    server_secret = "AIzaServerSecretKey777"
    monkeypatch.setenv("DANMAKUCURVE_YOUTUBE_API_KEY", server_secret)
    monkeypatch.setattr("youtube_tracks.requests.get", lambda url, params=None, timeout=15: _FakeFallbackYtResp())
    r_fb = client.post(
        "/api/analyze",
        data={
            "source_type": "youtube",
            "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "taxonomy_id": "en_stream_emotions",
            "bin_sec": "30",
        },
    )
    assert r_fb.status_code == 200
    assert server_secret not in r_fb.text
    assert server_secret not in json.dumps(r_fb.json()["manifest"])


def test_youtube_untimestamped_comments_fallback_to_wallclock_timeline(monkeypatch):
    from youtube_tracks import ChapterMarker, HeatmapBin, TrackBundle

    def _fake_untimestamped(*args, **kwargs):
        return TrackBundle(
            video_id="4QO1Io4IrOE",
            title="Documentary Without Captions",
            duration_sec=600.0,
            heatmap=[HeatmapBin(0.0, 300.0, 0.5), HeatmapBin(300.0, 600.0, 1.0)],
            chapters=[
                ChapterMarker(0.0, 120.0, "Chapter 1"),
                ChapterMarker(120.0, 360.0, "Chapter 2"),
                ChapterMarker(360.0, 600.0, "Chapter 3"),
            ],
            untimestamped_comments=[
                {"text": "哈哈太真实了", "published_at": 1700000000},
                {"text": "为什么会这样？", "published_at": 1700005000},
                {"text": "感动破防了", "published_at": 1700010000},
            ],
            warnings=["字幕抓取跳过: 该视频未开启公开字幕"],
        )

    monkeypatch.setattr("api.fetch_youtube_keyless", _fake_untimestamped)
    resp = client.post(
        "/api/analyze",
        data={
            "source_type": "youtube",
            "url": "https://www.youtube.com/watch?v=4QO1Io4IrOE",
            "taxonomy_id": "zh_danmaku_5",
            "backend": "rule",
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["meta"]["relative_progress"] is True
    assert data["meta"]["duration_str"] == "10:00"
    assert "chapters" not in data
    assert "heatmap" not in data
    assert data["timeline"]["n_bins"] == 20
    assert data["timeline"]["axis_labels"][0].endswith("%")
    assert data["manifest"]["multitrack"]["primary_track"] == "comments_wallclock"
    assert data["comments"][0]["time_str"].endswith("%")
    assert any("发布先后顺序" in w for w in data["manifest"]["multitrack"]["warnings"])


def test_batch_endpoint_samples_and_partial_failure(monkeypatch):
    def _fail_bili(*args, **kwargs):
        raise ValueError("not found")

    monkeypatch.setattr("api.fetch_xml", _fail_bili)
    r = client.post(
        "/api/batch",
        data={
            "sample_ids": "BV1614y197xJ,BV1JjZsYHEHE",
            "urls_text": "https://www.bilibili.com/video/BV1INVALID000",
            "taxonomy_id": "zh_danmaku_5",
            "backend": "rule",
            "youtube_api_key": "AIzaBatchDummySecret999",
        },
    )
    assert r.status_code == 200
    body = r.json()
    agg = body["corpus_aggregate"]
    assert agg["n_total"] == 3
    assert agg["n_succeeded"] == 2
    assert agg["n_failed"] == 1
    assert len(agg["series"]["__total__"]["mean"]) == 20
    assert len(agg["series"]["__total__"]["p25"]) == 20
    assert len(agg["series"]["__total__"]["p75"]) == 20
    assert "AIzaBatchDummySecret999" not in json.dumps(body["manifest"])


def test_bilibili_fetch_xml_cdn_fallback_on_412(monkeypatch):
    import io
    import danmaku
    import requests

    monkeypatch.setattr(danmaku.time, "sleep", lambda _s: None)
    seen_urls = []

    class _Resp:
        def __init__(self, status_code: int, payload: bytes, url: str):
            self.status_code = status_code
            self.raw = io.BytesIO(payload)
            self.raw.read = lambda decode_content=False: payload
            self._url = url

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def raise_for_status(self):
            if self.status_code >= 400:
                raise requests.HTTPError(
                    f"{self.status_code} Client Error: Precondition Failed for url: {self._url}"
                )

    def _fake_get(url, params=None, headers=None, timeout=15, stream=True):
        seen_urls.append(url)
        if "pagelist" in url:
            return _Resp(200, json.dumps({"code": 0, "data": [{"cid": 987654, "part": "P1"}]}).encode("utf-8"), url)
        if "web-interface/view" in url:
            return _Resp(200, json.dumps({"code": 0, "data": {"title": "Fallback Title"}}).encode("utf-8"), url)
        if "dm/list.so" in url:
            return _Resp(412, b"", url)
        if "comment.bilibili.com/987654.xml" in url:
            return _Resp(200, b'<i><d p="1.5,1,25,16777215,1700000000,0,abc,1">ok</d></i>', url)
        raise AssertionError(f"Unexpected url: {url}")

    monkeypatch.setattr(requests, "get", _fake_get)
    title, xml_text = danmaku.fetch_xml("https://www.bilibili.com/video/BV1JjZsYHEHE")
    assert title == "Fallback Title"
    assert "<d p=" in xml_text
    assert any("comment.bilibili.com/987654.xml" in u for u in seen_urls)


def test_format_bilibili_fetch_error_412():
    from api import _format_bilibili_fetch_error

    msg = _format_bilibili_fetch_error(
        RuntimeError("412 Client Error: Precondition Failed for url: https://api.bilibili.com/x/player/pagelist")
    )
    assert "412" in msg
    assert "风控" in msg
    assert "xml" in msg.lower()

    other = _format_bilibili_fetch_error(ValueError("not found"))
    assert other == "Failed to fetch Bilibili danmaku: not found"


def test_health_reports_corpus_discover_capability():
    r = client.get("/api/health")
    assert r.status_code == 200
    caps = r.json().get("capabilities", {})
    assert caps.get("batch") is True
    assert caps.get("corpus_discover") is True


def test_api_discover_corpus():
    r = client.post(
        "/api/discover/corpus",
        data={
            "sample_ids": "sample_cat_house,sample_mountain_water",
            "max_categories": "4",
            "backend": "rule",
        },
    )
    assert r.status_code == 200
    body = r.json()
    assert body["engine"] in {"rule", "semantic"}
    assert 3 <= len(body["categories"]) <= 5
    assert body["categories"][-1]["is_default"] is True
    assert body["source"]["source_type"] == "corpus"
    assert body["source"]["n_videos"] == 2
    assert body["source"]["total_pooled"] > 0


def test_api_batch_auto_discover():
    r = client.post(
        "/api/batch",
        data={
            "sample_ids": "sample_cat_house,sample_mountain_water",
            "taxonomy_id": "__auto__",
            "max_categories": "4",
            "backend": "rule",
        },
    )
    assert r.status_code == 200
    body = r.json()
    assert body["meta"]["taxonomy"]["id"] == "auto_discovered_corpus"
    labels = body["meta"]["taxonomy"]["labels"]
    assert 3 <= len(labels) <= 5
    assert body["discovered_taxonomy"] is not None
    assert body["discovered_taxonomy"]["source"]["n_videos"] == 2

    agg = body["corpus_aggregate"]
    assert agg["n_total"] == 2
    assert agg["n_succeeded"] == 2
    assert agg["n_failed"] == 0
    assert "__total__" in agg["series"]
    for lab in labels:
        assert lab in agg["series"]
    for vid in body["videos"]:
        assert vid["status"] == "ok"
        for lab in labels:
            assert lab in vid["series"]


def test_health_reports_batch_stream_capability():
    r = client.get("/api/health")
    assert r.status_code == 200
    caps = r.json().get("capabilities", {})
    assert caps.get("batch_stream") is True


def test_api_batch_stream_sse_events():
    events = []
    with client.stream(
        "POST",
        "/api/batch/stream",
        data={
            "sample_ids": "BV1JjZsYHEHE,BV1YNZvYzELw",
            "taxonomy_id": "zh_danmaku_5",
            "backend": "rule",
        },
    ) as r:
        assert r.status_code == 200
        assert "text/event-stream" in r.headers.get("content-type", "")
        raw_text = "".join(r.iter_text())

    for chunk in raw_text.strip().split("\n\n"):
        ev_name = "message"
        data_lines = []
        for line in chunk.splitlines():
            if line.startswith("event:"):
                ev_name = line[len("event:") :].strip()
            elif line.startswith("data:"):
                data_lines.append(line[len("data:") :].strip())
        if data_lines:
            events.append((ev_name, json.loads("\n".join(data_lines))))

    phases = [d.get("phase") for name, d in events if name == "progress"]
    assert "init" in phases
    assert "fetch" in phases
    assert "score" in phases
    complete_events = [d for name, d in events if name == "complete"]
    assert len(complete_events) == 1
    body = complete_events[0]
    assert body["corpus_aggregate"]["n_total"] == 2
    assert body["corpus_aggregate"]["n_succeeded"] == 2
    assert body["corpus_aggregate"]["n_failed"] == 0













