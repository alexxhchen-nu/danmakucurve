"""SQLite 持久化缓存（cache.py）单元测试。"""
from cache import DanmakuCache


def test_fetch_cache_hit_and_date_isolation(tmp_path):
    db = tmp_path / "cache.sqlite"
    with DanmakuCache(db) as c:
        assert c.get_fetch("BV1JjZsYHEHE", page=1, fetched_date="2026-12-01") is None
        c.put_fetch("BV1JjZsYHEHE", "测试标题", "<i><d p='1,1'>hi</d></i>", page=1, fetched_date="2026-12-01")
        assert c.get_fetch("BV1JjZsYHEHE", page=1, fetched_date="2026-12-01") == (
            "测试标题",
            "<i><d p='1,1'>hi</d></i>",
        )
        # Different date or page does not collide
        assert c.get_fetch("BV1JjZsYHEHE", page=1, fetched_date="2026-12-02") is None
        assert c.get_fetch("BV1JjZsYHEHE", page=2, fetched_date="2026-12-01") is None


def test_label_cache_hit_and_taxonomy_or_model_isolation(tmp_path):
    db = tmp_path / "cache.sqlite"
    with DanmakuCache(db) as c:
        probs_a = {"开心": 0.9, "惊讶": 0.025, "感动": 0.025, "愤怒": 0.025, "无感": 0.025}
        c.put_labels_bulk("Qwen2.5-1.5B", "hash_v1", [("哈哈哈", "开心", probs_a)])

        hit = c.get_labels_bulk("Qwen2.5-1.5B", "hash_v1", ["哈哈哈", "未缓存"])
        assert "哈哈哈" in hit
        assert "未缓存" not in hit
        assert hit["哈哈哈"] == ("开心", probs_a)

        # Changing taxonomy_hash isolates cache
        assert c.get_labels_bulk("Qwen2.5-1.5B", "hash_v2", ["哈哈哈"]) == {}
        # Changing backend_id/model isolates cache
        assert c.get_labels_bulk("Qwen2.5-7B", "hash_v1", ["哈哈哈"]) == {}


def test_llm_labeler_uses_cache_and_no_cache_bypass(tmp_path):
    """验证 LLMLabeler 命中缓存跳过推理，且 cache=None 时绕过缓存。"""
    import types
    from llm_label import LLMLabeler
    from taxonomy import load_taxonomy

    db = tmp_path / "llm_cache.sqlite"
    tax = load_taxonomy("en_stream_emotions")

    call_counter = {"n": 0}

    class _FakeTensor:
        def __init__(self, data):
            self.data = data

        def index_select(self, dim, ids):
            return self

        def float(self):
            return self

        def tolist(self):
            return self.data

    class _FakeTorch:
        def tensor(self, data, device=None):
            return data

        def no_grad(self):
            class _Ctx:
                def __enter__(self):
                    return None
                def __exit__(self, *a):
                    return False
            return _Ctx()

        def softmax(self, selected, dim=1):
            return _FakeTensor([[0.7, 0.1, 0.1, 0.05, 0.05] for _ in selected.data])

    class _FakeEnc(dict):
        def to(self, device):
            return self

    class _FakeTok:
        def apply_chat_template(self, msgs, tokenize=False, add_generation_prompt=True):
            return msgs[-1]["content"]

        def __call__(self, prompts, return_tensors="pt", padding=True):
            return _FakeEnc({"prompts": prompts})

        def encode(self, text, add_special_tokens=False):
            return [ord(text[0])]

    class _FakeLogits:
        def __init__(self, val):
            self.val = val

        def __getitem__(self, idx):
            return self.val

    class _FakeModel:
        def __call__(self, **enc):
            call_counter["n"] += len(enc["prompts"])
            logits = _FakeTensor([[1.0, 0.0, 0.0, 0.0, 0.0] for _ in enc["prompts"]])
            return types.SimpleNamespace(logits=_FakeLogits(logits))

    labeler = object.__new__(LLMLabeler)
    labeler.model_name = "mock-model"
    labeler.taxonomy = tax
    labeler.torch = _FakeTorch()
    labeler.device = "cpu"
    labeler.tok = _FakeTok()
    labeler.model = _FakeModel()
    labeler.first_ids = [ord(l[0]) for l in tax.labels]

    with DanmakuCache(db) as c:
        res1 = labeler.label_texts_with_probs(["interesting point", "nice talk"], taxonomy=tax, cache=c)
        assert call_counter["n"] == 2

        # Second call hits SQLite cache -> 0 new model calls and identical numerical results
        res2 = labeler.label_texts_with_probs(["interesting point", "nice talk"], taxonomy=tax, cache=c)
        assert call_counter["n"] == 2
        assert res2 == res1

        # Bypassing cache (cache=None, equivalent to --no-cache) calls model again
        res3 = labeler.label_texts_with_probs(["interesting point"], taxonomy=tax, cache=None)
        assert call_counter["n"] == 3
        assert res3[0] == res1[0]


def test_label_cache_v2_legacy_fallback_context_and_vllm_isolation(tmp_path):
    """验证 v1.0.0 旧 label_cache 只读回退、context_hash 隔离与 vllm: 命名空间隔离。"""
    import json
    import sqlite3

    db = tmp_path / "legacy_v1.sqlite"
    # 模拟仅含 v1.0.0 label_cache 的既有数据库
    conn = sqlite3.connect(db)
    conn.execute(
        """
        CREATE TABLE label_cache (
            backend_id TEXT NOT NULL,
            taxonomy_hash TEXT NOT NULL,
            text TEXT NOT NULL,
            label TEXT NOT NULL,
            probs_json TEXT NOT NULL,
            created_at TEXT NOT NULL,
            PRIMARY KEY (backend_id, taxonomy_hash, text)
        )
        """
    )
    legacy_probs = {"开心": 0.85, "惊讶": 0.05, "感动": 0.04, "愤怒": 0.03, "无感": 0.03}
    conn.execute(
        "INSERT INTO label_cache VALUES (?, ?, ?, ?, ?, ?)",
        ("Qwen/Qwen2.5-1.5B-Instruct", "tax_h1", "老弹幕", "开心", json.dumps(legacy_probs), "2026-12-01T00:00:00Z"),
    )
    conn.commit()
    conn.close()

    with DanmakuCache(db) as c:
        # 无语境 (context_hash == "") 命中旧表只读回退
        hit_no_ctx = c.get_labels_bulk("Qwen/Qwen2.5-1.5B-Instruct", "tax_h1", ["老弹幕"], context_hash="")
        assert hit_no_ctx["老弹幕"] == ("开心", legacy_probs)

        # 带语境 (context_hash != "") 绝不误命中旧表
        miss_with_ctx = c.get_labels_bulk("Qwen/Qwen2.5-1.5B-Instruct", "tax_h1", ["老弹幕"], context_hash="ctx_abc")
        assert miss_with_ctx == {}

        # vllm: 命名空间与 HF 严格隔离
        miss_vllm = c.get_labels_bulk("vllm:Qwen/Qwen2.5-1.5B-Instruct", "tax_h1", ["老弹幕"], context_hash="")
        assert miss_vllm == {}

        # 写入 label_cache_v2 支持 4 元组 (context_hash, text, label, probs)
        ctx_probs = {"开心": 0.1, "惊讶": 0.1, "感动": 0.1, "愤怒": 0.6, "无感": 0.1}
        c.put_labels_bulk(
            "vllm:Qwen/Qwen2.5-1.5B-Instruct",
            "tax_h1",
            [("ctx_abc", "老弹幕", "愤怒", ctx_probs)],
        )
        hits = c.get_labels_bulk_ctx(
            "vllm:Qwen/Qwen2.5-1.5B-Instruct",
            "tax_h1",
            [("ctx_abc", "老弹幕"), ("ctx_other", "老弹幕")],
        )
        assert hits == {("ctx_abc", "老弹幕"): ("愤怒", ctx_probs)}


def test_get_labels_bulk_ctx_batches_over_400_pairs_and_legacy_fallback(tmp_path):
    """验证 get_labels_bulk_ctx 按 ~400 对分块查询（而非每 context_hash 一条 SQL）且兼容旧表回退。"""
    import json
    import sqlite3

    db = tmp_path / "bulk_ctx.sqlite"
    with DanmakuCache(db) as c:
        probs = {"开心": 0.8, "惊讶": 0.05, "感动": 0.05, "愤怒": 0.05, "无感": 0.05}
        # Seed 850 distinct context_hashes in label_cache_v2
        items = [(f"ctx_{i}", f"text_{i}", "开心", probs) for i in range(850)]
        c.put_labels_bulk("mock-m", "tax_h", items)

        # Also seed 1 legacy row in label_cache (empty context_hash)
        with c._conn:
            c._conn.execute(
                "INSERT INTO label_cache VALUES (?, ?, ?, ?, ?, ?)",
                ("mock-m", "tax_h", "legacy_txt", "感动", json.dumps(probs), "2026-12-01T00:00:00Z"),
            )

        sql_count = {"n": 0}
        c._conn.set_trace_callback(lambda _sql: sql_count.__setitem__("n", sql_count["n"] + 1))

        pairs = [(f"ctx_{i}", f"text_{i}") for i in range(850)] + [("", "legacy_txt"), ("ctx_missing", "nope")]
        hits = c.get_labels_bulk_ctx("mock-m", "tax_h", pairs)
        c._conn.set_trace_callback(None)

        assert len(hits) == 851
        assert hits[("ctx_0", "text_0")] == ("开心", probs)
        assert hits[("ctx_849", "text_849")] == ("开心", probs)
        assert hits[("", "legacy_txt")] == ("感动", probs)
        assert ("ctx_missing", "nope") not in hits
        # 852 pairs -> ceil(852/400) = 3 v2 queries + 1 legacy v1 query = 4 queries (far below 850!)
        assert sql_count["n"] <= 6


def test_default_taxonomy_none_shares_zh_danmaku_5_cache_key(tmp_path):
    """验证 taxonomy=None 时缓存键与 load_taxonomy('zh_danmaku_5').config_hash 一致。"""
    import types
    from llm_label import LLMLabeler
    from taxonomy import load_taxonomy

    tax = load_taxonomy("zh_danmaku_5")
    call_counter = {"n": 0}

    class _FakeTensor:
        def __init__(self, data):
            self.data = data
        def index_select(self, dim, ids):
            return self
        def float(self):
            return self
        def tolist(self):
            return self.data

    class _FakeTorch:
        def tensor(self, data, device=None):
            return data
        def no_grad(self):
            class _Ctx:
                def __enter__(self): return None
                def __exit__(self, *a): return False
            return _Ctx()
        def softmax(self, selected, dim=1):
            return _FakeTensor([[0.6, 0.1, 0.1, 0.1, 0.1] for _ in selected.data])

    class _FakeEnc(dict):
        def to(self, device): return self

    class _FakeTok:
        def apply_chat_template(self, msgs, tokenize=False, add_generation_prompt=True):
            return msgs[-1]["content"]
        def __call__(self, prompts, return_tensors="pt", padding=True):
            return _FakeEnc({"prompts": prompts})
        def encode(self, text, add_special_tokens=False):
            return [ord(text[0])]

    class _FakeLogits:
        def __init__(self, val):
            self.val = val
        def __getitem__(self, idx):
            return self.val

    class _FakeModel:
        def __call__(self, **enc):
            call_counter["n"] += len(enc["prompts"])
            return types.SimpleNamespace(logits=_FakeLogits(_FakeTensor([[1.0, 0, 0, 0, 0] for _ in enc["prompts"]])))

    labeler = object.__new__(LLMLabeler)
    labeler.model_name = "mock-shared"
    labeler.backend_id = "mock-shared"
    labeler.taxonomy = None
    labeler.torch = _FakeTorch()
    labeler.device = "cpu"
    labeler.tok = _FakeTok()
    labeler.model = _FakeModel()
    labeler.first_ids = [ord(l[0]) for l in tax.labels]

    db = tmp_path / "shared_tax.sqlite"
    with DanmakuCache(db) as c:
        res1 = labeler.label_texts_with_probs(["有意思"], taxonomy=None, cache=c)
        assert call_counter["n"] == 1
        # Querying with explicit zh_danmaku_5 taxonomy MUST hit the same cache entry
        res2 = labeler.label_texts_with_probs(["有意思"], taxonomy=tax, cache=c)
        assert call_counter["n"] == 1
        assert res2 == res1
        # Verify stored directly under tax.config_hash in label_cache_v2
        direct = c.get_labels_bulk("mock-shared", tax.config_hash, ["有意思"])
        assert "有意思" in direct


