"""Offline TDD tests for two-stage dynamic category auto-discovery (discover.py & run.py)."""
import json
import os
import tempfile

import pytest

import discover
from importers import load_corpus
from label import label_all
import run
from taxonomy import parse_taxonomy_yaml

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, "data")


def test_discover_builtin_samples_produce_distinct_tailored_taxonomies():
    hajimi_items, _ = load_corpus(os.path.join(DATA_DIR, "sample_BV1JjZsYHEHE.xml"))
    cat_items, _ = load_corpus(os.path.join(DATA_DIR, "sample_BV1614y197xJ.xml"))
    water_items, _ = load_corpus(os.path.join(DATA_DIR, "sample_BV1YNZvYzELw.xml"))

    res_hajimi = discover.discover_taxonomy(
        hajimi_items, title="哈基米：我无怨无悔", max_categories=5
    )
    res_cat = discover.discover_taxonomy(
        cat_items, title="我花了半年时间给猫做了个房子", max_categories=5
    )
    res_water = discover.discover_taxonomy(
        water_items, title="在山上放一盆水，让动物们喝上水", max_categories=5
    )

    for res, items in (
        (res_hajimi, hajimi_items),
        (res_cat, cat_items),
        (res_water, water_items),
    ):
        assert res["lang"] == "zh"
        assert res["engine"] == "rule"
        assert res["total_comments"] == len(items)
        assert 3 <= len(res["categories"]) <= 5
        default_cats = [c for c in res["categories"] if c["is_default"]]
        assert len(default_cats) == 1
        assert default_cats[0]["label"] == res["default_label"]

        non_defaults = [c for c in res["categories"] if not c["is_default"]]
        for cat in non_defaults:
            assert cat["label"]
            assert cat["description"]
            assert len(cat["examples"]) >= 2
            assert cat["color"].startswith("#")
            assert cat["estimated_hits"] > 0
            assert 0.0 < cat["estimated_ratio"] <= 1.0
            assert len(cat["sample_quotes"]) >= 1

        # Generated YAML must parse into a valid Taxonomy and score the corpus cleanly
        tax = parse_taxonomy_yaml(res["yaml"])
        labeled = label_all(items[:40], taxonomy=tax)
        assert len(labeled) == 40
        assert any(r[2] != tax.default_label for r in labeled)

    # Different video genres should not produce identical category + keyword sets
    sig_hajimi = (
        tuple(c["label"] for c in res_hajimi["categories"]),
        tuple(res_hajimi["categories"][0]["examples"][:3]),
    )
    sig_cat = (
        tuple(c["label"] for c in res_cat["categories"]),
        tuple(res_cat["categories"][0]["examples"][:3]),
    )
    sig_water = (
        tuple(c["label"] for c in res_water["categories"]),
        tuple(res_water["categories"][0]["examples"][:3]),
    )
    assert len({sig_hajimi, sig_cat, sig_water}) == 3


def test_discover_english_livestream_corpus():
    en_items = [
        (1.0, "LMAO that jump was hilarious hahaha"),
        (2.5, "hahaha dead lolol"),
        (4.0, "insane clutch!! pogchamp goat skill"),
        (5.5, "holy cow insane mechanics wtf"),
        (8.0, "how did you configure that shader? what mod is this?"),
        (10.0, "wait why did the boss reset?"),
        (12.0, "so wholesome much love thank you streamer"),
        (15.0, "first here watching from london"),
    ]
    res = discover.discover_taxonomy(en_items, title="Speedrun Final", max_categories=5)
    assert res["lang"] == "en"
    assert len(res["categories"]) >= 3
    tax = parse_taxonomy_yaml(res["yaml"])
    labeled = label_all(en_items, taxonomy=tax)
    non_default_count = sum(1 for _, _, lab in labeled if lab != tax.default_label)
    assert non_default_count >= 5


def test_discover_enforces_pure_emotions_and_never_synthesizes_entity_topics():
    # 1. Domain-heavy lecture comments: discovers pure cognitive emotions (好奇疑惑 / 顿悟认同), never noun entities
    lecture_items = [
        (2.0, "这里的特征值分解为什么是对称的"),
        (5.0, "求问特征值和奇异值的区别是什么"),
        (9.0, "矩阵求导那一步没看懂"),
        (12.0, "正定矩阵的特征值一定大于零"),
        (15.0, "奇异值分解在降维里太好用了"),
        (18.0, "矩阵秩和特征值个数怎么对应"),
        (22.0, "老师讲得太清楚了终于悟了"),
        (25.0, "恍然大悟原来几何意义是旋转缩放"),
        (30.0, "打卡学习"),
    ]
    res_lec = discover.discover_taxonomy(lecture_items, title="线性代数第8讲", max_categories=4)
    lec_labels = [c["label"] for c in res_lec["categories"] if not c["is_default"]]
    assert "好奇疑惑" in lec_labels
    assert "顿悟认同" in lec_labels
    assert all(not lab.startswith("热议") for lab in lec_labels)

    # 2. International commentary / news danmaku: never invents "热议美国" or entity clusters
    news_items = [
        (2.0, "美国又不行了哈哈哈笑死(doge)"),
        (11.0, "怎么全和美国有关啊？？"),
        (14.0, "大家好，他是陪我们一起看世界的王骁"),
        (14.5, "全是美国新闻"),
        (50.0, "为什么不转化为普通人的生活改善？"),
        (95.0, "我也是，谢谢骁哥，太暖心致敬了"),
        (98.0, "感谢王骁，感动泪目"),
    ]
    res_news = discover.discover_taxonomy(news_items, title="国际观察周报", max_categories=5)
    news_labels = [c["label"] for c in res_news["categories"] if not c["is_default"]]
    assert all("美国" not in lab and not lab.startswith("热议") for lab in news_labels)
    tax_news = parse_taxonomy_yaml(res_news["yaml"])
    scored_news = dict((txt, lab) for _, txt, lab in label_all(news_items, taxonomy=tax_news))
    # Purely factual/entity statements without emotion words must stay in fallback "其他"
    assert scored_news["全是美国新闻"] == tax_news.default_label
    assert scored_news["大家好，他是陪我们一起看世界的王骁"] == tax_news.default_label


def test_discover_openai_backend_parses_llm_and_never_leaks_key(monkeypatch):
    class _FakeResp:
        status_code = 200
        text = ""

        def json(self):
            payload = [
                {
                    "label": "厨艺惊叹",
                    "description": "夸赞刀工与火候",
                    "examples": ["刀工", "火候", "大厨"],
                },
                {
                    "label": "深夜看饿",
                    "description": "表示想吃、流口水",
                    "examples": ["看饿了", "流口水", "下饭"],
                },
                {
                    "label": "求教程配方",
                    "description": "询问调料比例与做法",
                    "examples": ["配方", "几勺", "教程"],
                },
                {
                    "label": "其他",
                    "description": "中性日常打卡",
                    "examples": [],
                    "is_default": True,
                },
            ]
            return {"choices": [{"message": {"content": json.dumps(payload, ensure_ascii=False)}}]}

    monkeypatch.setattr("requests.post", lambda *a, **kw: _FakeResp())
    secret_key = "sk-secret-discovery-key-do-not-leak"
    items = [
        (1.0, "这刀工和火候真是顶级大厨"),
        (3.0, "半夜刷到看饿了狂流口水"),
        (6.0, "求酱汁配方放几勺生抽"),
        (9.0, "路过打卡"),
    ]
    res = discover.discover_taxonomy(
        items,
        title="深夜红烧肉教程",
        max_categories=4,
        backend="openai",
        api_base_url="https://api.deepseek.com/v1",
        api_key=secret_key,
        model_name="deepseek-chat",
    )
    assert res["engine"] == "openai"
    assert [c["label"] for c in res["categories"]] == ["厨艺惊叹", "深夜看饿", "求教程配方", "其他"]
    assert res["categories"][0]["estimated_hits"] == 1
    assert res["categories"][1]["estimated_hits"] == 1
    assert secret_key not in json.dumps(res, ensure_ascii=False)

    # SSRF private/link-local host blocked
    with pytest.raises(ValueError, match="https|Blocked|host"):
        discover.discover_taxonomy(
            items,
            backend="openai",
            api_base_url="http://169.254.169.254/v1",
            api_key=secret_key,
            model_name="deepseek-chat",
        )


def test_discover_validation_errors():
    with pytest.raises(ValueError):
        discover.discover_taxonomy([], max_categories=5)
    with pytest.raises(ValueError):
        discover.discover_taxonomy([(1.0, "哈哈")], max_categories=1)


def test_cli_two_stage_discover_only_and_full_run():
    xml_path = os.path.join(DATA_DIR, "sample_BV1JjZsYHEHE.xml")
    with tempfile.TemporaryDirectory() as d:
        yaml_out = os.path.join(d, "discovered.yaml")
        # Stage 1 only: discover and save YAML
        disc_res = run.main(
            [
                "--xml",
                xml_path,
                "--discover-taxonomy",
                "--discover-only",
                "--discover-out",
                yaml_out,
                "--no-cache",
            ]
        )
        assert os.path.isfile(yaml_out)
        tax = parse_taxonomy_yaml(open(yaml_out, encoding="utf-8").read())
        assert len(tax.labels) >= 3
        assert isinstance(disc_res, dict) and "categories" in disc_res

        # Stage 1 + Stage 2 automatic run
        png_out = os.path.join(d, "curve.png")
        csv_out = os.path.join(d, "labels.csv")
        yaml_out2 = os.path.join(d, "auto_stage12.yaml")
        labeled = run.main(
            [
                "--xml",
                xml_path,
                "--discover-taxonomy",
                "--discover-out",
                yaml_out2,
                "--out",
                png_out,
                "--csv",
                csv_out,
                "--no-cache",
            ]
        )
        assert len(labeled) > 100
        assert os.path.isfile(png_out)
        assert os.path.isfile(csv_out)
        assert os.path.isfile(yaml_out2)


class _DeterministicSemanticEmbedder:
    """Offline deterministic unit-norm embedder mimicking BGE/E5 semantic clusters."""

    def __init__(self, dim=16):
        self.dim = dim
        self.calls = []

    def embed_texts(self, texts, role="query"):
        import hashlib
        import numpy as np

        self.calls.append((role, list(texts)))
        vecs = []
        for raw in texts:
            t = str(raw).lower()
            v = np.zeros(self.dim, dtype=np.float32)
            # Semantic cluster 0: cooking / food craving (synonyms with zero literal overlap!)
            if any(k in t for k in ("深夜放毒", "咽口水", "看饿", "红烧肉", "下饭", "馋", "美食", "mouthwatering", "hungry")):
                v[0] = 3.0
            # Semantic cluster 1: craft / culinary skill awe
            if any(k in t for k in ("刀工", "火候", "大厨", "手艺", "厨神", "牛逼", "skill", "chef")):
                v[1] = 3.0
            # Semantic cluster 2: recipe / question
            if any(k in t for k in ("配方", "几勺", "教程", "生抽", "怎么", "recipe", "how")):
                v[2] = 3.0
            # Deterministic tiny hash jitter on remaining dims so unrelated texts have low cosine (~0.05)
            digest = hashlib.sha256(f"{role}:{t}".encode("utf-8")).digest()
            for j in range(3, self.dim):
                v[j] = ((digest[j] / 255.0) - 0.5) * 0.25
            norm = float(np.linalg.norm(v))
            if norm > 0:
                v /= norm
            vecs.append(v)
        return np.vstack(vecs)


def test_ac4_sqlite_embedding_cache_prefix_isolation_and_chunking():
    import numpy as np
    from cache import DanmakuCache

    with tempfile.TemporaryDirectory() as d:
        db_path = os.path.join(d, "emb_test.sqlite")
        with DanmakuCache(db_path) as cache:
            # 1. Prefix isolation: E5 'query: ' vs 'passage: ' on identical text must NOT collide
            q_vec = np.array([1.0, 0.0, 0.0, 0.0], dtype=np.float32)
            p_vec = np.array([0.0, 1.0, 0.0, 0.0], dtype=np.float32)
            cache.put_embeddings_bulk(
                "intfloat/multilingual-e5-small",
                [("hello world", q_vec)],
                prefix="query: ",
            )
            cache.put_embeddings_bulk(
                "intfloat/multilingual-e5-small",
                [("hello world", p_vec)],
                prefix="passage: ",
            )
            got_q = cache.get_embeddings_bulk(
                "intfloat/multilingual-e5-small", ["hello world"], prefix="query: "
            )
            got_p = cache.get_embeddings_bulk(
                "intfloat/multilingual-e5-small", ["hello world"], prefix="passage: "
            )
            assert np.allclose(got_q["hello world"], q_vec, atol=1e-3)
            assert np.allclose(got_p["hello world"], p_vec, atol=1e-3)
            assert abs(float(np.linalg.norm(got_q["hello world"])) - 1.0) < 1e-5

            # 2. Chunking > 450 items (520 unique texts) without SQLite variable-limit error
            many_items = []
            for i in range(520):
                vec = np.array([1.0, float(i % 7), 0.5, 0.2], dtype=np.float32)
                vec /= np.linalg.norm(vec)
                many_items.append((f"弹幕文本_{i}", vec))
            cache.put_embeddings_bulk("BAAI/bge-small-zh-v1.5", many_items, prefix="")
            fetched = cache.get_embeddings_bulk(
                "BAAI/bge-small-zh-v1.5", [t for t, _ in many_items], prefix=""
            )
            assert len(fetched) == 520


def test_ac1_ac3_semantic_nmf_discovery_and_calibrated_prototype_probs():
    import math
    from cache import DanmakuCache
    from label import write_csv

    fake_emb = _DeterministicSemanticEmbedder(dim=16)
    items = [
        (1.0, "半夜刷到真是深夜放毒狂咽口水"),
        (2.0, "这碗红烧肉太下饭了看饿了"),
        (3.5, "减脂期看到这美食太馋了"),
        (5.0, "大师级刀工和火候真是顶级厨神"),
        (6.5, "大厨这手艺太牛逼了"),
        (8.0, "求问红烧肉配方放几勺生抽"),
        (9.5, "请问酱汁教程怎么调"),
        (11.0, "正在看"),
        (12.5, "今天天气阴天"),
    ]
    with tempfile.TemporaryDirectory() as d:
        cache_db = os.path.join(d, "sem.sqlite")
        with DanmakuCache(cache_db) as cache:
            res = discover.discover_taxonomy(
                items,
                title="红烧肉教程",
                max_categories=4,
                engine="semantic",
                embedder=fake_emb,
                cache=cache,
            )
            assert res["engine"] == "semantic"
            assert res["embedding_model"] == "BAAI/bge-small-zh-v1.5"
            assert len(res["categories"]) == 4
            calls_after_stage1 = len(fake_emb.calls)

            # Stage 2: score corpus with prototypes — comment embeddings must hit SQLite cache!
            tax = parse_taxonomy_yaml(res["yaml"])
            scored = discover.score_corpus_semantic(
                items,
                taxonomy=tax,
                embedder=fake_emb,
                cache=cache,
                lang=res["lang"],
            )
            assert len(scored) == len(items)
            # Only prototype passages should be newly encoded; all 9 comments hit cache!
            new_calls = fake_emb.calls[calls_after_stage1:]
            assert all(role == "passage" for role, _ in new_calls)

            for sec, txt, lab, probs in scored:
                assert math.isclose(sum(probs.values()), 1.0, rel_tol=1e-4, abs_tol=1e-4)
                # Crucial invariant from Pro cross-check #16: argmax(probs) MUST equal hard label!
                best_prob_lab = max(probs, key=probs.get)
                assert best_prob_lab == lab, f"Inverted probs for {txt!r}: lab={lab}, probs={probs}"

            # Spam ("正在看") and unrelated ("今天天气阴天") must fall into default_label
            assert scored[7][2] == tax.default_label
            assert scored[7][3][tax.default_label] == 1.0
            assert scored[8][2] == tax.default_label

            # CSV export works & sanitizes dangerous formula prefixes (AC-6)
            evil_scored = list(scored) + [
                (15.0, "=CMD|' /C calc'!A0", tax.default_label, {k: (1.0 if k == tax.default_label else 0.0) for k in tax.labels})
            ]
            csv_out = os.path.join(d, "sem_labels.csv")
            write_csv(csv_out, evil_scored, taxonomy=tax)
            raw_csv = open(csv_out, encoding="utf-8-sig").read()
            assert "'=CMD" in raw_csv


def test_ac2_ac6_kana_routing_and_missing_fastembed_graceful_fallback(monkeypatch):
    # Japanese Niconico comments with hiragana/katakana must route to multilingual E5, not zh BGE
    jp_texts = ["すごい職人技ですね！", "かわいい猫ちゃん", "なるほど勉強になります"]
    assert discover.detect_semantic_lang(jp_texts, lang="auto") == "multilingual"
    assert discover.SEMANTIC_MODEL_SPECS["multilingual"]["model_id"] == "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"

    # Simulate missing fastembed: engine="auto" falls back cleanly to "rule", while engine="semantic" raises RuntimeError
    monkeypatch.setattr(discover, "_load_fastembed_embedder", lambda *a, **kw: (_ for _ in ()).throw(ImportError("No module named 'fastembed'")))
    items = [(1.0, "哈哈哈哈笑死我了"), (3.0, "太厉害了牛逼"), (5.0, "打卡")]
    res_auto = discover.discover_taxonomy(items, engine="auto")
    assert res_auto["engine"] == "rule"

    with pytest.raises(RuntimeError, match="fastembed|discover"):
        discover.discover_taxonomy(items, engine="semantic")


def test_python_and_frontend_lexicon_and_colab_cells_sync():
    import make_notebook

    ts_path = os.path.join(ROOT, "web", "src", "utils", "clientCustomScore.ts")
    ts_src = open(ts_path, encoding="utf-8").read()
    pkg_json = open(os.path.join(ROOT, "web", "package.json"), encoding="utf-8").read()

    # 1. Frontend stays pure thin-client (no browser @huggingface/transformers bloat) and avoids JS-hostile \W
    assert "@huggingface/transformers" not in pkg_json
    assert r"\W" not in discover.SHARED_SPAM_REGEX
    assert r"\W" not in ts_src
    assert not discover._SPAM_RE.search("给猫做房子太牛逼了")
    assert not discover._SPAM_RE.search("666")
    assert not discover._SPAM_RE.search("2333")
    assert discover._SPAM_RE.search("正在看")
    assert discover._SPAM_RE.search("...")

    # 2. Modal serverless entrypoint and Dockerfile exist and compile cleanly
    modal_path = os.path.join(ROOT, "modal_app.py")
    assert os.path.isfile(modal_path)
    assert os.path.isfile(os.path.join(ROOT, "Dockerfile"))
    compile(open(modal_path, encoding="utf-8").read(), "<modal_app>", "exec")

    # 3. All Colab notebook Python cells compile cleanly and bundle discover.py + api.py
    assert "discover.py" in make_notebook.MODULES
    assert "api.py" in make_notebook.MODULES
    for cell_name, src in (
        ("SETTINGS", make_notebook.SETTINGS),
        ("API", make_notebook.API),
        ("RUN", make_notebook.RUN),
        ("WEB_UI", make_notebook.WEB_UI),
        ("STUDIO_TUNNEL", make_notebook.STUDIO_TUNNEL),
    ):
        compile(src, f"<colab_{cell_name}>", "exec")


def test_modal_app_snapshot_uses_whitelisted_embedder_key():
    import ast

    modal_path = os.path.join(ROOT, "modal_app.py")
    tree = ast.parse(open(modal_path, encoding="utf-8").read(), filename=modal_path)
    calls = [
        node
        for node in ast.walk(tree)
        if isinstance(node, ast.Call)
        and isinstance(node.func, ast.Attribute)
        and node.func.attr == "_load_fastembed_embedder"
    ]
    assert calls, "Expected modal_app.py to pre-warm fastembed embedder in memory snapshot"
    for call in calls:
        assert call.args and isinstance(call.args[0], ast.Constant)
        assert call.args[0].value in discover.SEMANTIC_MODEL_SPECS



