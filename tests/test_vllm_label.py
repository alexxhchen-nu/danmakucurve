"""vLLM 前缀缓存推理后端（vllm_label.py）纯离线 mock 单元测试。"""
import math
import sys
import types
import pytest

from cache import DanmakuCache
from taxonomy import load_taxonomy
from vllm_label import VLLMLabeler


def _make_fake_vllm(logprob_fn):
    mod = types.ModuleType("vllm")

    class _FakeTok:
        def encode(self, text, add_special_tokens=False):
            return [ord(text[0])]

        def apply_chat_template(self, msgs, tokenize=False, add_generation_prompt=True):
            return f"SYS:{msgs[0]['content']}|USR:{msgs[1]['content']}"

    class _FakeSamplingParams:
        def __init__(self, **kwargs):
            self.kwargs = kwargs

    class _FakeLLM:
        def __init__(self, model, **kwargs):
            self.model = model
            self.init_kwargs = kwargs
            self.calls = []
            self._tok = _FakeTok()

        def get_tokenizer(self):
            return self._tok

        def generate(self, prompts, sampling_params):
            self.calls.append((list(prompts), sampling_params.kwargs))
            outs = []
            for p in prompts:
                lp = logprob_fn(p)
                outs.append(
                    types.SimpleNamespace(
                        outputs=[types.SimpleNamespace(logprobs=[lp])]
                    )
                )
            return outs

    mod.LLM = _FakeLLM
    mod.SamplingParams = _FakeSamplingParams
    return mod


def test_vllm_missing_raises_clear_install_hint(monkeypatch):
    monkeypatch.setitem(sys.modules, "vllm", None)
    with pytest.raises(RuntimeError, match="pip install"):
        VLLMLabeler("Qwen/Qwen2.5-1.5B-Instruct")


def test_vllm_prefix_caching_logprobs_and_cache_namespace_isolation(monkeypatch, tmp_path):
    tax = load_taxonomy("en_stream_emotions")
    fids = [ord(l[0]) for l in tax.labels]

    def _lp_ok(_prompt):
        # Return Logprob-like objects for all 5 first tokens (Joy highest)
        scores = [2.0, 0.5, 0.0, -0.5, -1.0]
        return {fid: types.SimpleNamespace(logprob=s) for fid, s in zip(fids, scores)}

    fake_vllm = _make_fake_vllm(_lp_ok)
    monkeypatch.setitem(sys.modules, "vllm", fake_vllm)

    labeler = VLLMLabeler("Qwen/Qwen2.5-7B-Instruct", taxonomy=tax)
    assert labeler.backend_id == "vllm:Qwen/Qwen2.5-7B-Instruct"
    assert labeler.prefix_caching_enabled is True
    assert labeler.llm.init_kwargs.get("enable_prefix_caching") is True

    db = tmp_path / "vllm_cache.sqlite"
    with DanmakuCache(db) as c:
        # Seed HF namespace with different label -> vllm must NOT read HF namespace
        c.put_labels_bulk(
            "Qwen/Qwen2.5-7B-Instruct",
            tax.config_hash,
            [("solid lecture", "Anger", {l: (1.0 if l == "Anger" else 0.0) for l in tax.labels})],
        )

        res1 = labeler.label_texts_with_probs(["solid lecture", "solid lecture"], taxonomy=tax, cache=c)
        assert len(labeler.llm.calls) == 1
        prompts, sp_kw = labeler.llm.calls[0]
        assert len(prompts) == 1
        assert sp_kw["max_tokens"] == 1
        assert sp_kw["temperature"] == 0.0
        assert sp_kw["allowed_token_ids"] == fids
        assert res1[0][0] == "Joy"
        assert math.isclose(sum(res1[0][1].values()), 1.0, rel_tol=1e-6)

        # Second call hits vllm:<model> cache -> 0 new calls
        res2 = labeler.label_texts_with_probs(["solid lecture"], taxonomy=tax, cache=c)
        assert len(labeler.llm.calls) == 1
        assert res2[0] == res1[0]


def test_vllm_missing_first_token_and_nan_logprob_raise(monkeypatch):
    tax = load_taxonomy("en_stream_emotions")
    fids = [ord(l[0]) for l in tax.labels]

    # Missing last token id
    monkeypatch.setitem(sys.modules, "vllm", _make_fake_vllm(lambda _p: {fids[0]: 1.0}))
    labeler = VLLMLabeler("mock-m", taxonomy=tax)
    with pytest.raises(RuntimeError, match="缺失标签首字 token"):
        labeler.label_texts_with_probs(["hello world"], taxonomy=tax)

    # NaN logprob
    nan_map = {fid: (float("nan") if i == 0 else 0.0) for i, fid in enumerate(fids)}
    monkeypatch.setitem(sys.modules, "vllm", _make_fake_vllm(lambda _p: nan_map))
    labeler2 = VLLMLabeler("mock-m", taxonomy=tax)
    with pytest.raises(ValueError, match="NaN/Inf"):
        labeler2.label_texts_with_probs(["hello world"], taxonomy=tax)


def test_cli_backend_conflicts_and_vllm_batch_context_dedup(monkeypatch, tmp_path):
    from batch import run_batch
    import run
    from taxonomy import load_taxonomy

    sample = "data/sample_BV1JjZsYHEHE.xml"
    # Conflicting backend flags must fail fast
    for bad_argv in [
        ["--xml", sample, "--llm", "--vllm"],
        ["--xml", sample, "--llm", "--backend", "rule"],
        ["--xml", sample, "--vllm", "--backend", "hf"],
    ]:
        with pytest.raises(SystemExit):
            run.main(bad_argv)

    # Missing vllm via CLI --vllm raises RuntimeError (no silent fallback)
    monkeypatch.setitem(sys.modules, "vllm", None)
    with pytest.raises(RuntimeError, match="pip install"):
        run.main(["--xml", sample, "--vllm", "--no-cache", "--out", str(tmp_path / "x.png"), "--csv", str(tmp_path / "x.csv")])

    # Mock vllm end-to-end batch with context_window=1
    tax = load_taxonomy("zh_danmaku_5")
    fids = [ord(l[0]) for l in tax.labels]
    fake_vllm = _make_fake_vllm(
        lambda _p: {fid: types.SimpleNamespace(logprob=s) for fid, s in zip(fids, [2.0, 0.5, 0.0, -0.5, -1.0])}
    )
    monkeypatch.setitem(sys.modules, "vllm", fake_vllm)

    csv_a = tmp_path / "a.csv"
    csv_a.write_text("video_sec,text\n1.0,前句A\n2.0,绝了\n", encoding="utf-8")
    csv_b = tmp_path / "b.csv"
    csv_b.write_text("video_sec,text\n1.0,前句B\n2.0,绝了\n", encoding="utf-8")

    out_dir = tmp_path / "vllm_batch"
    cache_db = tmp_path / "vllm_batch.sqlite"
    labeler = VLLMLabeler("Qwen/Qwen2.5-7B-Instruct", taxonomy=tax)
    report = run_batch(
        [str(csv_a), str(csv_b)],
        out_dir=str(out_dir),
        bin_sec=5,
        taxonomy=tax,
        labeler=labeler,
        backend_name="vllm:Qwen2.5-7B-Instruct+规则",
        cache_db=str(cache_db),
        context_window=1,
        genre="test_genre",
    )
    assert len(report["results"]) == 2
    assert report["errors"] == []
    # Same text "绝了" under two different video titles/contexts was NOT collapsed -> 4 unique (ctx_h, text) keys
    assert report["cache_stats"]["label_misses"] == 4


def test_vllm_batch_size_guard_and_default_taxonomy_hash(monkeypatch, tmp_path):
    """验证 VLLMLabeler 对 batch_size<=0 安全兜底，且 taxonomy=None 与 zh_danmaku_5 共享缓存键。"""
    tax = load_taxonomy("zh_danmaku_5")
    fids = [ord(l[0]) for l in tax.labels]
    fake_vllm = _make_fake_vllm(
        lambda _p: {fid: types.SimpleNamespace(logprob=s) for fid, s in zip(fids, [2.0, 0.5, 0.0, -0.5, -1.0])}
    )
    monkeypatch.setitem(sys.modules, "vllm", fake_vllm)

    labeler = VLLMLabeler("Qwen/Qwen2.5-1.5B-Instruct", taxonomy=None)
    db = tmp_path / "vllm_guard.sqlite"
    with DanmakuCache(db) as c:
        res1 = labeler.label_texts_with_probs(["句子一", "句子二"], batch_size=0, cache=c)
        assert len(res1) == 2
        assert len(labeler.llm.calls) == 1
        # Querying with explicit zh_danmaku_5 taxonomy hits cache -> 0 new calls
        res2 = labeler.label_texts_with_probs(["句子一", "句子二"], batch_size=-5, taxonomy=tax, cache=c)
        assert len(labeler.llm.calls) == 1
        assert res2 == res1


