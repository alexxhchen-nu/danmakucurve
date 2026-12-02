"""Offline tests for CSS research improvements R1–R5."""
import csv
import json
import math
import os
import sys
import tempfile
from unittest import mock

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

import curve  # noqa: E402
import danmaku  # noqa: E402
import label  # noqa: E402
import llm_label  # noqa: E402
import make_notebook  # noqa: E402
import run  # noqa: E402
import validate  # noqa: E402


class _FakeTensor:
    def __init__(self, data, dtype="float32"):
        self.data = data
        self.dtype = dtype

    def to(self, _device):
        return self

    def float(self):
        if isinstance(self.data[0], list):
            return _FakeTensor([[float(x) for x in row] for row in self.data], dtype="float32")
        return _FakeTensor([float(x) for x in self.data], dtype="float32")

    def index_select(self, dim, ids):
        assert dim == 1
        idx_list = ids.data
        return _FakeTensor([[row[i] for i in idx_list] for row in self.data], dtype=self.dtype)

    def __getitem__(self, item):
        # Support logits[:, -1, :]
        assert isinstance(item, tuple) and len(item) == 3
        return _FakeTensor([seq[-1] for seq in self.data], dtype=self.dtype)

    def tolist(self):
        return [list(row) for row in self.data]

    def all(self):
        if self.data and isinstance(self.data[0], list):
            return all(bool(x) for row in self.data for x in row)
        return all(bool(x) for x in self.data)


class _FakeNoGrad:
    def __enter__(self):
        return None

    def __exit__(self, exc_type, exc, tb):
        return False


class _FakeTorch:
    @staticmethod
    def tensor(values, device=None):
        return _FakeTensor(list(values), dtype="int64")

    @staticmethod
    def no_grad():
        return _FakeNoGrad()

    @staticmethod
    def isfinite(tensor):
        if tensor.data and isinstance(tensor.data[0], list):
            return _FakeTensor([[math.isfinite(x) for x in row] for row in tensor.data], dtype="bool")
        return _FakeTensor([math.isfinite(x) for x in tensor.data], dtype="bool")

    @staticmethod
    def softmax(tensor, dim=1):
        assert dim == 1
        assert tensor.dtype == "float32"
        out = []
        for row in tensor.data:
            m = max(row)
            exps = [math.exp(x - m) for x in row]
            s = sum(exps)
            out.append([e / s for e in exps])
        return _FakeTensor(out, dtype="float32")


class _FakeBatch(dict):
    def to(self, _device):
        return self


class _FakeTok:
    def __call__(self, prompts, return_tensors="pt", padding=True):
        return _FakeBatch({"prompts": prompts})

    @staticmethod
    def apply_chat_template(msgs, tokenize=False, add_generation_prompt=True):
        return msgs[-1]["content"]


class _FakeOutput:
    def __init__(self, logits):
        self.logits = logits


class _FakeModel:
    def __init__(self, prompt_to_logits):
        self.prompt_to_logits = prompt_to_logits
        self.calls = 0

    def __call__(self, **enc):
        self.calls += 1
        seq_logits = []
        for prompt in enc["prompts"]:
            row = self.prompt_to_logits.get(prompt, [0.0, 0.0, 0.0, 0.0, 2.0])
            seq_logits.append([[0.0] * 5, row])
        return _FakeOutput(_FakeTensor(seq_logits, dtype="float16"))


def _build_fake_labeler(prompt_to_logits):
    labeler = object.__new__(llm_label.LLMLabeler)
    labeler.torch = _FakeTorch()
    labeler.device = "cpu"
    labeler.tok = _FakeTok()
    labeler.first_ids = [0, 1, 2, 3, 4]
    labeler.model = _FakeModel(prompt_to_logits)
    return labeler


# ---------------------------------------------------------------------------
# R1: Five-class soft probabilities & CSV output
# ---------------------------------------------------------------------------


def test_r1_soft_probs_fixed_dedup_and_fp16_cast():
    labeler = _build_fake_labeler({
        "弹幕：居然是他": [0.0, 100.0, 1.0, -50.0, 0.0],
        "弹幕：太感动了": [0.5, 0.5, 4.0, -1.0, 0.0],
    })
    texts = ["笑死", "居然是他", "正在看", "居然是他", "太感动了"]
    scored = labeler.label_texts_with_probs(texts, batch_size=2)
    assert len(scored) == len(texts)
    assert labeler.model.calls == 1  # "居然是他" deduplicated, _fixed items skipped

    # _fixed LAUGH -> 开心 one-hot
    lab0, p0 = scored[0]
    assert lab0 == "开心"
    assert list(p0.keys()) == label.LABELS
    assert p0 == {"开心": 1.0, "惊讶": 0.0, "感动": 0.0, "愤怒": 0.0, "无感": 0.0}

    # _fixed SPAM -> 无感 one-hot
    lab2, p2 = scored[2]
    assert lab2 == "无感"
    assert p2 == {"开心": 0.0, "惊讶": 0.0, "感动": 0.0, "愤怒": 0.0, "无感": 1.0}

    # Model-scored items: sum to 1.0, finite even with large fp16-like logit 100.0
    lab1, p1 = scored[1]
    lab3, p3 = scored[3]
    assert lab1 == "惊讶"
    assert lab3 == "惊讶"
    assert math.isclose(sum(p1.values()), 1.0, abs_tol=1e-6)
    assert all(math.isfinite(v) and 0.0 <= v <= 1.0 for v in p1.values())
    assert max(p1, key=p1.get) == lab1
    # Returned dicts are independent copies
    p1["开心"] = 999.0
    assert p3["开心"] != 999.0

    # Backward-compatible label_texts
    labs_only = labeler.label_texts(texts)
    assert labs_only == ["开心", "惊讶", "无感", "惊讶", "感动"]


def test_r1_all_fixed_skips_model_and_label_all_llm_compat():
    labeler = _build_fake_labeler({})
    rows = [(1.0, "笑死"), (2.0, "正在看")]
    res_default = llm_label.label_all_llm(rows, labeler)
    assert res_default == [(1.0, "笑死", "开心"), (2.0, "正在看", "无感")]
    assert labeler.model.calls == 0

    res_probs = llm_label.label_all_llm(rows, labeler, return_probs=True)
    assert len(res_probs) == 2
    assert len(res_probs[0]) == 4
    assert res_probs[0][2] == "开心"
    assert res_probs[0][3]["开心"] == 1.0


def test_r1_write_csv_and_run_llm_cli():
    labeler = _build_fake_labeler({"弹幕：普通句子": [0.1, 0.2, 0.3, 0.4, 2.0]})
    xml = '<i ><d p="1.5,1,25,16777215">笑死</d><d p="3.0,1,25,16777215">普通句子</d></i>'
    with tempfile.TemporaryDirectory() as d:
        xml_path = os.path.join(d, "sample.xml")
        csv_path = os.path.join(d, "out.csv")
        png_path = os.path.join(d, "out.png")
        with open(xml_path, "w", encoding="utf-8") as f:
            f.write(xml)
        with mock.patch.object(llm_label, "LLMLabeler", return_value=labeler):
            labeled = run.main(["--xml", xml_path, "--llm", "--csv", csv_path, "--out", png_path])
        assert labeled == [(1.5, "笑死", "开心"), (3.0, "普通句子", "无感")]
        with open(csv_path, encoding="utf-8-sig", newline="") as f:
            rows = list(csv.reader(f))
        assert rows[0] == [
            "秒", "弹幕", "情绪",
            "概率_开心", "概率_惊讶", "概率_感动", "概率_愤怒", "概率_无感",
        ]
        assert rows[1][:3] == ["1.5", "笑死", "开心"]
        assert rows[1][3:] == ["1.000000", "0.000000", "0.000000", "0.000000", "0.000000"]
        probs_row2 = [float(x) for x in rows[2][3:]]
        assert math.isclose(sum(probs_row2), 1.0, abs_tol=1e-5)


# ---------------------------------------------------------------------------
# R2: Proportion view & neutral baseline toggle
# ---------------------------------------------------------------------------


def test_r2_bin_proportions_and_validation():
    labeled_4tuple = [
        (0.5, "a", "开心", {"开心": 1.0}),
        (2.0, "b", "无感", {"无感": 1.0}),
        (35.0, "c", "感动", {"感动": 1.0}),
        (36.0, "d", "感动", {"感动": 1.0}),
    ]
    starts, props = curve.bin_proportions(labeled_4tuple, bin_sec=10)
    assert starts == [0, 10, 20, 30]
    assert math.isclose(props["开心"][0], 0.5)
    assert math.isclose(props["无感"][0], 0.5)
    # Empty middle bins [10, 20) and [20, 30) yield 0.0 across all classes
    for lab in label.LABELS:
        assert props[lab][1] == 0.0
        assert props[lab][2] == 0.0
    assert math.isclose(props["感动"][3], 1.0)
    for i in (0, 3):
        assert math.isclose(sum(props[lab][i] for lab in label.LABELS), 1.0)

    with pytest.raises(ValueError):
        curve.bin_counts(labeled_4tuple, bin_sec=0)
    with pytest.raises(ValueError):
        curve.bin_proportions(labeled_4tuple, bin_sec=-5)
    with pytest.raises(ValueError):
        curve.plot(labeled_4tuple, "unused.png", bin_sec=0)


def test_r2_plot_proportion_twinx_and_neutral_toggle():
    labeled = [(1.0, "a", "开心"), (2.0, "b", "无感"), (12.0, "c", "惊讶")]
    with tempfile.TemporaryDirectory() as d:
        p1 = os.path.join(d, "prop_no_neutral.png")
        p2 = os.path.join(d, "prop_with_neutral.png")
        p3 = os.path.join(d, "empty_prop.png")
        curve.plot(labeled, p1, bin_sec=10, show_neutral=False, proportion=True)
        curve.plot(labeled, p2, bin_sec=10, show_neutral=True, proportion=True)
        curve.plot([], p3, bin_sec=10, show_neutral=True, proportion=True)
        for p in (p1, p2, p3):
            with open(p, "rb") as f:
                assert f.read(8) == b"\x89PNG\r\n\x1a\n"

        # Verify twin axis & legend entries directly via matplotlib Figure
        created_figs = []
        orig_subplots = curve.plt.subplots

        def capture_subplots(*args, **kwargs):
            fig, ax = orig_subplots(*args, **kwargs)
            created_figs.append(fig)
            return fig, ax

        with mock.patch.object(curve.plt, "subplots", side_effect=capture_subplots):
            curve.plot(labeled, p1, bin_sec=10, show_neutral=False, proportion=True)
            curve.plot(labeled, p2, bin_sec=10, show_neutral=True, proportion=True)

        fig_no, fig_yes = created_figs
        assert len(fig_no.axes) == 2
        assert fig_no.axes[0].get_ylabel() == "情绪占比"
        assert fig_no.axes[0].get_ylim() == (0.0, 1.05)
        assert fig_no.axes[1].get_ylabel() == "全部弹幕条数"
        legend_no = [t.get_text() for t in fig_no.axes[0].get_legend().get_texts()]
        legend_yes = [t.get_text() for t in fig_yes.axes[0].get_legend().get_texts()]
        assert "无感" not in legend_no and "全部弹幕" in legend_no
        assert "无感" in legend_yes and "全部弹幕" in legend_yes


def test_r2_run_cli_proportion_and_show_neutral():
    sample_xml = os.path.join(ROOT, "data", "sample_BV1YNZvYzELw.xml")
    with tempfile.TemporaryDirectory() as d:
        png = os.path.join(d, "c.png")
        csv_path = os.path.join(d, "l.csv")
        labeled = run.main([
            "--xml", sample_xml,
            "--out", png,
            "--csv", csv_path,
            "--proportion",
            "--show-neutral",
        ])
        assert len(labeled) == 332
        with open(png, "rb") as f:
            assert f.read(8) == b"\x89PNG\r\n\x1a\n"


# ---------------------------------------------------------------------------
# R3: Cross-genre validation sampling & agreement tooling
# ---------------------------------------------------------------------------


def test_r3_sampling_reproducible_and_blind_template():
    inputs = [
        (os.path.join(ROOT, "data", "sample_BV1614y197xJ.xml"), "house"),
        (os.path.join(ROOT, "data", "sample_BV1JjZsYHEHE.xml"), "meme"),
        (os.path.join(ROOT, "data", "sample_BV1YNZvYzELw.xml"), "animals"),
    ]
    s1 = validate.sample_datasets(inputs, n_per_video=15, seed=42)
    s2 = validate.sample_datasets(inputs, n_per_video=15, seed=42)
    s3 = validate.sample_datasets(inputs, n_per_video=15, seed=99)
    assert s1 == s2
    assert s1 != s3
    assert len(s1) == 45
    assert [r["genre"] for r in s1[:15]] == ["house"] * 15
    assert [r["genre"] for r in s1[15:30]] == ["meme"] * 15
    assert [r["genre"] for r in s1[30:]] == ["animals"] * 15

    # Requests larger than video count clamp cleanly
    small = validate.sample_datasets([inputs[2]], n_per_video=500, seed=7)
    assert len(small) == 332

    with tempfile.TemporaryDirectory() as d:
        tpl_csv = os.path.join(d, "template.csv")
        validate.export_annotation_template(s1, tpl_csv)
        with open(tpl_csv, encoding="utf-8-sig", newline="") as f:
            rows = list(csv.DictReader(f))
        assert len(rows) == 45
        for row in rows:
            assert row["annotator_1"] == ""
            assert row["annotator_2"] == ""
            assert row["adjudicated"] == ""


def test_r3_cohen_kappa_and_krippendorff_alpha_exact():
    # Exact hand-calculated Cohen's kappa:
    # 10 paired items + 1 missing item (ignored)
    a = ["开心", "开心", "惊讶", "惊讶", "感动", "感动", "愤怒", "愤怒", "无感", "无感", ""]
    b = ["开心", "惊讶", "惊讶", "惊讶", "感动", "感动", "愤怒", "无感", "无感", "无感", "开心"]
    # Paired (N=10): agreements = 8 => po = 0.8
    # Marginal A: 开心=2, 惊讶=2, 感动=2, 愤怒=2, 无感=2
    # Marginal B: 开心=1, 惊讶=3, 感动=2, 愤怒=1, 无感=3
    # pe = (2*1 + 2*3 + 2*2 + 2*1 + 2*3) / 100 = 20 / 100 = 0.20
    # kappa = (0.8 - 0.2) / (1 - 0.2) = 0.75
    assert math.isclose(validate.cohen_kappa(a, b), 0.75, abs_tol=1e-12)

    # Zero-variance complete agreement (1 - pe == 0)
    assert validate.cohen_kappa(["开心", "开心", "开心"], ["开心", "开心", "开心"]) == 1.0

    # Invalid label raises ValueError
    with pytest.raises(ValueError):
        validate.cohen_kappa(["快乐"], ["开心"])

    # Exact hand-calculated Krippendorff's alpha (nominal, 3 coders, missing allowed):
    # Unit 1: ["开心", "开心", ""] (m=2, agrees)
    # Unit 2: ["惊讶", "惊讶", "惊讶"] (m=3, agrees)
    # Unit 3: ["感动", "愤怒", ""] (m=2, disagrees: (4 - 2)/1 = 2)
    # Unit 4: ["无感", "", ""] (m=1, skipped)
    # Total pairable n = 2 + 3 + 2 = 7
    # Do = (0 + 0 + 2) / 7 = 2/7
    # Marginals: 开心=2, 惊讶=3, 感动=1, 愤怒=1 => sum(n_c^2) = 4+9+1+1 = 15
    # De = (49 - 15) / (7 * 6) = 34 / 42 = 17 / 21
    # alpha = 1 - (2/7) / (17/21) = 1 - 6/17 = 11/17
    units = [
        ["开心", "开心", ""],
        ["惊讶", "惊讶", "惊讶"],
        ["感动", "愤怒", ""],
        ["无感", "", ""],
    ]
    assert math.isclose(validate.krippendorff_alpha(units), 11.0 / 17.0, abs_tol=1e-12)
    assert validate.krippendorff_alpha([["开心", "开心"], ["开心", "开心"]]) == 1.0
    with pytest.raises(ValueError):
        validate.krippendorff_alpha([["开心", "", ""]])


def test_r3_per_class_metrics_and_cli_e2e():
    y_true = ["开心", "开心", "惊讶", "感动"]
    y_pred = ["开心", "惊讶", "惊讶", "无感"]
    m = validate.per_class_metrics(y_true, y_pred)
    assert math.isclose(m["accuracy"], 0.5)
    assert math.isclose(m["per_class"]["开心"]["precision"], 1.0)
    assert math.isclose(m["per_class"]["开心"]["recall"], 0.5)
    assert math.isclose(m["per_class"]["惊讶"]["precision"], 0.5)
    assert math.isclose(m["per_class"]["惊讶"]["recall"], 1.0)
    assert m["per_class"]["愤怒"]["precision"] == 0.0
    assert m["per_class"]["愤怒"]["recall"] == 0.0
    assert m["per_class"]["愤怒"]["support"] == 0

    with tempfile.TemporaryDirectory() as d:
        tpl = os.path.join(d, "tpl.csv")
        ann = os.path.join(d, "ann.csv")
        rep_json = os.path.join(d, "report.json")
        rc = validate.main([
            "sample",
            "--inputs", os.path.join(ROOT, "data", "sample_BV1YNZvYzELw.xml"),
            "--genres", "animals",
            "--n-per-video", "4",
            "--seed", "42",
            "--out", tpl,
        ])
        assert rc == 0
        with open(tpl, encoding="utf-8-sig", newline="") as f:
            rows = list(csv.DictReader(f))
        assert all(r["annotator_1"] == "" and r["annotator_2"] == "" for r in rows)

        # Synthetic fixture annotations (not real human labels)
        synth_labels = [
            ("开心", "开心", ""),
            ("惊讶", "惊讶", ""),
            ("感动", "愤怒", "感动"),
            ("无感", "无感", ""),
        ]
        for row, (a1, a2, adj) in zip(rows, synth_labels):
            row["annotator_1"] = a1
            row["annotator_2"] = a2
            row["adjudicated"] = adj
        with open(ann, "w", encoding="utf-8-sig", newline="") as f:
            w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
            w.writeheader()
            w.writerows(rows)

        rc2 = validate.main(["evaluate", "--csv", ann, "--json-out", rep_json])
        assert rc2 == 0
        with open(rep_json, encoding="utf-8") as f:
            rep = json.load(f)
        assert rep["n_rows"] == 4
        assert rep["n_paired"] == 4
        assert rep["n_evaluated"] == 4
        assert rep["n_skipped"] == 0


# ---------------------------------------------------------------------------
# R4: Privacy-preserving structural metadata retention
# ---------------------------------------------------------------------------


def test_r4_bucket_timestamp_and_anonymize_sender():
    # 1700001234 -> 2023-11-14T22:33:54Z -> floored to hour: 2023-11-14T22:00:00Z
    assert danmaku.bucket_timestamp("1700001234", bucket_sec=3600) == "2023-11-14T22:00:00Z"
    assert danmaku.bucket_timestamp(1700001234, bucket_sec=60) == "2023-11-14T22:33:00Z"
    for bad in (None, "", "   ", "not-a-ts", "-1", True):
        assert danmaku.bucket_timestamp(bad, bucket_sec=3600) is None
    for bad_bucket in (1, 0, -60, True):
        with pytest.raises(ValueError):
            danmaku.bucket_timestamp(1700001234, bucket_sec=bad_bucket)

    h1 = danmaku.anonymize_sender("deadbeef", "salt1", "salt2_a")
    h1_repeat = danmaku.anonymize_sender("deadbeef", "salt1", "salt2_a")
    h2 = danmaku.anonymize_sender("deadbeef", "salt1", "salt2_b")
    assert h1 == h1_repeat
    assert h1 != h2
    assert len(h1) == 16
    assert "deadbeef" not in h1 and "salt1" not in h1 and "salt2_a" not in h1
    assert danmaku.anonymize_sender(None, "s1", "s2") is None
    assert danmaku.anonymize_sender("   ", "s1", "s2") is None


def test_r4_parse_xml_with_metadata_synthetic_and_sample():
    raw_ts_1 = "1700001234"
    raw_ts_2 = "1700001500"
    raw_sender = "a1b2c3d4"
    xml = (
        f'<i>'
        f'<d p="12.0,1,25,16777215,{raw_ts_1},0,{raw_sender},1001">太好笑了</d>'
        f'<d p="5.0,1,25,16777215,{raw_ts_2},0,{raw_sender},1002">第一条</d>'
        f'<d p="20.0,1,25,16777215">缺省字段</d>'
        f'</i>'
    )
    # Default parse_xml still returns 2-tuples
    assert danmaku.parse_xml(xml) == [(5.0, "第一条"), (12.0, "太好笑了"), (20.0, "缺省字段")]

    run1 = danmaku.parse_xml_with_metadata(xml, bucket_sec=3600)
    run2 = danmaku.parse_xml_with_metadata(xml, bucket_sec=3600)
    assert [r[:2] for r in run1] == [(5.0, "第一条"), (12.0, "太好笑了"), (20.0, "缺省字段")]
    # Same sender within one call links consistently; ephemeral salts unlink across calls
    assert run1[0][3] is not None and run1[0][3] == run1[1][3]
    assert run1[0][3] != run2[0][3]
    # Missing metadata fields return None, never hashing empty strings
    assert run1[2][2] is None and run1[2][3] is None
    # Raw timestamp and raw sender never appear
    joined = repr(run1)
    assert raw_ts_1 not in joined and raw_ts_2 not in joined and raw_sender not in joined

    # Real 4-field sample XML handles missing p[4]/p[6] gracefully
    sample_xml = open(os.path.join(ROOT, "data", "sample_BV1614y197xJ.xml"), encoding="utf-8").read()
    sample_meta = danmaku.parse_xml_with_metadata(sample_xml)
    assert len(sample_meta) == 1200
    assert all(tb is None and anon is None for _, _, tb, anon in sample_meta)

    # CLI --include-meta writes anonymized columns and omits raw timestamp/sender/salt
    with tempfile.TemporaryDirectory() as d:
        xml_path = os.path.join(d, "meta.xml")
        csv_path = os.path.join(d, "meta.csv")
        png_path = os.path.join(d, "meta.png")
        with open(xml_path, "w", encoding="utf-8") as f:
            f.write(xml)
        secret_salt = "my_private_salt_987"
        labeled = run.main([
            "--xml", xml_path,
            "--csv", csv_path,
            "--out", png_path,
            "--include-meta",
            "--meta-bucket-sec", "3600",
            "--meta-salt", secret_salt,
        ])
        assert len(labeled) == 3
        content = open(csv_path, encoding="utf-8-sig").read()
        assert raw_ts_1 not in content and raw_ts_2 not in content
        assert raw_sender not in content and secret_salt not in content
        with open(csv_path, encoding="utf-8-sig", newline="") as f:
            csv_rows = list(csv.reader(f))
        assert csv_rows[0] == ["秒", "弹幕", "情绪", "发送时间桶", "匿名发送者"]
        assert csv_rows[1][3] == "2023-11-14T22:00:00Z"
        assert csv_rows[1][4] == csv_rows[2][4] and len(csv_rows[1][4]) == 16
        assert csv_rows[3][3:] == ["", ""]


# ---------------------------------------------------------------------------
# R5: Documentation & Notebook Sync
# ---------------------------------------------------------------------------


def test_r5_docs_and_notebook_sync():
    zh_doc = os.path.join(ROOT, "docs", "css-implications.md")
    en_doc = os.path.join(ROOT, "docs", "css-implications-en.md")
    readme_path = os.path.join(ROOT, "README.md")
    nb_path = os.path.join(ROOT, "DanmakuCurve.ipynb")

    assert os.path.isfile(zh_doc)
    assert os.path.isfile(en_doc)
    en_text = open(en_doc, encoding="utf-8").read()
    for sec in ("1.1", "1.2", "1.3", "1.4", "3.1", "3.2", "3.3", "3.4", "3.5"):
        assert sec in en_text

    readme = open(readme_path, encoding="utf-8").read()
    en_idx = readme.index("## 🌍 English")
    zh_idx = readme.index("## 🌏 简体中文")
    files_idx = readme.index("## 📁 Files / 文件")
    en_section = readme[en_idx:zh_idx]
    zh_section = readme[zh_idx:files_idx]
    assert "docs/css-implications-en.md" in en_section
    assert "docs/css-implications.md" in zh_section

    for mod in make_notebook.MODULES:
        src = open(os.path.join(ROOT, mod), encoding="utf-8").read()
        assert "'''" not in src, mod

    with tempfile.TemporaryDirectory() as d:
        tmp_nb = os.path.join(d, "gen.ipynb")
        make_notebook.build(tmp_nb)
        disk_nb = json.load(open(nb_path, encoding="utf-8"))
        gen_nb = json.load(open(tmp_nb, encoding="utf-8"))
        assert disk_nb["cells"] == gen_nb["cells"]


# ---------------------------------------------------------------------------
# Iteration 2 regression tests for edge-case hardening
# ---------------------------------------------------------------------------


def test_iter2_bucket_timestamp_out_of_range_returns_none():
    for bad_large in ("1700001234000", 1700001234000, 1e30, 10**18):
        assert danmaku.bucket_timestamp(bad_large, bucket_sec=3600) is None


def test_iter2_evaluate_annotations_gold_col_blank_annotators():
    with tempfile.TemporaryDirectory() as d:
        tpl_csv = os.path.join(d, "gold_only_tpl.csv")
        no_ann_csv = os.path.join(d, "gold_only_no_ann.csv")
        with open(tpl_csv, "w", encoding="utf-8-sig", newline="") as f:
            w = csv.writer(f)
            w.writerow(["sample_id", "video_id", "genre", "sec", "text", "annotator_1", "annotator_2", "adjudicated"])
            w.writerow(["0001", "BV1", "g", "1.0", "笑死", "", "", "开心"])
            w.writerow(["0002", "BV1", "g", "2.0", "正在看", "", "", "无感"])

        rep = validate.evaluate_annotations(tpl_csv, gold_col="adjudicated")
        assert rep["cohen_kappa"] is None
        assert rep["krippendorff_alpha"] is None
        assert rep["n_paired"] == 0
        assert rep["n_alpha_units"] == 0
        assert rep["n_evaluated"] == 2
        assert math.isclose(rep["metrics"]["accuracy"], 1.0)
        assert validate.main(["evaluate", "--csv", tpl_csv, "--gold-col", "adjudicated"]) == 0

        with open(no_ann_csv, "w", encoding="utf-8-sig", newline="") as f:
            w = csv.writer(f)
            w.writerow(["sample_id", "text", "gold"])
            w.writerow(["0001", "笑死", "开心"])
        rep_no_ann = validate.evaluate_annotations(no_ann_csv, gold_col="gold")
        assert rep_no_ann["cohen_kappa"] is None
        assert rep_no_ann["krippendorff_alpha"] is None
        assert rep_no_ann["n_evaluated"] == 1

        # Default consensus mode (gold_col=None) still requires valid annotations
        with pytest.raises(ValueError):
            validate.evaluate_annotations(tpl_csv)


def test_iter2_curve_non_finite_bin_sec_and_negative_timestamps():
    labeled = [(1.0, "a", "开心")]
    for bad_bin in (float("inf"), float("-inf"), float("nan")):
        with pytest.raises(ValueError):
            curve.bin_counts(labeled, bin_sec=bad_bin)
        with pytest.raises(ValueError):
            curve.bin_proportions(labeled, bin_sec=bad_bin)
        with pytest.raises(ValueError):
            curve.plot(labeled, "unused.png", bin_sec=bad_bin)

    for bad_rows in (
        [(-5.0, "a", "开心"), (15.0, "b", "惊讶")],
        [(-0.1, "a", "开心")],
        [(float("nan"), "a", "开心")],
        [(float("inf"), "a", "开心")],
    ):
        with pytest.raises(ValueError):
            curve.bin_counts(bad_rows, bin_sec=10)

    for bad_dur in (-1.0, float("nan"), float("inf"), True):
        with pytest.raises(ValueError):
            curve.bin_counts(labeled, bin_sec=10, duration=bad_dur)


def test_iter2_write_csv_mixed_tuple_shapes_raise_value_error():
    p_dict = {"开心": 1.0, "惊讶": 0.0, "感动": 0.0, "愤怒": 0.0, "无感": 0.0}
    with tempfile.TemporaryDirectory() as d:
        out_csv = os.path.join(d, "mixed.csv")
        with pytest.raises(ValueError):
            label.write_csv(out_csv, [(1.0, "a", "开心"), (2.0, "b", "惊讶", p_dict)])
        with pytest.raises(ValueError):
            label.write_csv(out_csv, [(1.0, "a", "开心", p_dict), (2.0, "b", "惊讶")])
        with pytest.raises(ValueError):
            label.write_csv(out_csv, [(1.0, "a", "开心"), (2.0, "b", "惊讶", "extra")])
        assert not os.path.exists(out_csv)

        good_csv = os.path.join(d, "good4.csv")
        label.write_csv(good_csv, [(1.0, "a", "开心", p_dict), (2.0, "b", "开心", p_dict)])
        with open(good_csv, encoding="utf-8-sig", newline="") as f:
            rows = list(csv.reader(f))
        assert len(rows) == 3
        assert rows[0][3:] == ["概率_开心", "概率_惊讶", "概率_感动", "概率_愤怒", "概率_无感"]


def test_iter2_llm_non_finite_logits_raise_value_error():
    for bad_logits in (
        [float("nan"), 1.0, 0.0, 0.0, 0.0],
        [float("inf"), 0.0, 0.0, 0.0, 0.0],
        [float("-inf"), 0.0, 0.0, 0.0, 0.0],
    ):
        labeler = _build_fake_labeler({"弹幕：普通句子": bad_logits})
        with pytest.raises(ValueError):
            labeler.label_texts_with_probs(["普通句子"])

    # Also verify fallback path when torch mock lacks .isfinite
    class _MinimalTorch:
        tensor = staticmethod(_FakeTorch.tensor)
        no_grad = staticmethod(_FakeTorch.no_grad)
        softmax = staticmethod(_FakeTorch.softmax)

    labeler_min = _build_fake_labeler({"弹幕：普通句子": [float("nan"), 0.0, 0.0, 0.0, 0.0]})
    labeler_min.torch = _MinimalTorch()
    with pytest.raises(ValueError):
        labeler_min.label_texts_with_probs(["普通句子"])


def test_audit_danmaku_xml_security_timestamps_and_fetch_validation():
    # 1. Reject DOCTYPE / ENTITY in both parse_xml and parse_xml_with_metadata
    for bad_xml in (
        '<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY x "lol">]><i><d p="1.0,1">hi</d></i>',
        '<!doctype html><i><d p="1.0,1">hi</d></i>',
        '<!ENTITY a "b"><i><d p="1.0,1">hi</d></i>',
    ):
        with pytest.raises(ValueError, match="DOCTYPE|ENTITY"):
            danmaku.parse_xml(bad_xml)
        with pytest.raises(ValueError, match="DOCTYPE|ENTITY"):
            danmaku.parse_xml_with_metadata(bad_xml)

    # 2. Skip non-numeric / negative / NaN / Inf timestamps
    mixed_xml = (
        '<i>'
        '<d p="abc,1,25,16777215,1700001234,0,deadbeef,1">non_num</d>'
        '<d p="-5.0,1,25,16777215,1700001234,0,deadbeef,2">neg</d>'
        '<d p="nan,1,25,16777215,1700001234,0,deadbeef,3">nan_ts</d>'
        '<d p="inf,1,25,16777215,1700001234,0,deadbeef,4">inf_ts</d>'
        '<d p="2.5,1,25,16777215,1700001234,0,deadbeef,5">valid</d>'
        '</i>'
    )
    assert danmaku.parse_xml(mixed_xml) == [(2.5, "valid")]
    meta_rows = danmaku.parse_xml_with_metadata(mixed_xml)
    assert [(r[0], r[1]) for r in meta_rows] == [(2.5, "valid")]

    # 3. fetch_xml validates page bounds and closes requests.get via context manager
    for bad_page in (0, -1, True):
        with pytest.raises(ValueError):
            danmaku.fetch_xml("BV1JjZsYHEHE", page=bad_page)

    exited = []

    class _FakeRaw:
        def __init__(self, payload):
            self._payload = payload

        def read(self, decode_content=False):
            return self._payload

    class _FakeResp:
        def __init__(self, payload):
            self.raw = _FakeRaw(payload)

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            exited.append(True)
            return False

        def raise_for_status(self):
            return None

    pagelist_bytes = json.dumps({"code": 0, "data": [{"cid": 123, "part": "P1"}]}).encode("utf-8")
    with mock.patch("requests.get", return_value=_FakeResp(pagelist_bytes)):
        with pytest.raises(ValueError, match="超出范围"):
            danmaku.fetch_xml("BV1JjZsYHEHE", page=2)
    assert exited == [True]


def test_audit_notebook_bundles_all_required_modules_and_taxonomies():
    required = {
        "danmaku.py", "label.py", "curve.py", "llm_label.py", "batch.py",
        "cache.py", "importers.py", "manifest.py", "taxonomy.py",
        "app.py", "adapters.py", "calibrate.py", "distill.py", "validate.py", "vllm_label.py",
    }
    assert required.issubset(set(make_notebook.MODULES))

    cell_src = "".join(make_notebook.setup_cell()["source"])
    # Execute only the Python bundling lines (skip !pip / !apt-get magics) into a temp WORKDIR
    with tempfile.TemporaryDirectory() as d:
        py_lines = [
            line for line in cell_src.splitlines()
            if not line.lstrip().startswith("!") and not line.lstrip().startswith("#@")
        ]
        patched = "\n".join(py_lines).replace(f'WORKDIR = "{make_notebook.WORKDIR}"', f"WORKDIR = {d!r}")
        exec(compile(patched, "<setup_cell>", "exec"), {})
        for mod in required:
            assert os.path.isfile(os.path.join(d, mod)), mod
        for tax_name in ("zh_danmaku_5.yaml", "en_stream_emotions.yaml", "classroom_feedback.yaml"):
            assert os.path.isfile(os.path.join(d, "taxonomies", tax_name)), tax_name
