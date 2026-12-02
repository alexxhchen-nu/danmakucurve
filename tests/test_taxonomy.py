"""外部 YAML 标签体系（taxonomy.py）离线单元测试。"""
import pytest

from taxonomy import (
    build_taxonomy_from_rows,
    list_builtin_taxonomies,
    load_taxonomy,
    parse_taxonomy_yaml,
)


def test_builtin_templates_load_and_have_valid_structure():
    builtins = list_builtin_taxonomies()
    assert {"zh_danmaku_5", "en_stream_emotions", "classroom_feedback"}.issubset(set(builtins))

    zh = load_taxonomy()
    assert zh.name == "zh_danmaku_5"
    assert zh.labels == ("开心", "惊讶", "感动", "愤怒", "无感")
    assert zh.default_label == "无感"
    assert zh.use_dutir is True
    assert len(zh.config_hash) == 64

    en = load_taxonomy("en_stream_emotions")
    assert en.labels == ("Joy", "Surprise", "Moved", "Anger", "Neutral")
    assert en.default_label == "Neutral"
    assert en.use_dutir is False

    cls = load_taxonomy("classroom_feedback")
    assert cls.labels == ("Confused", "Insight", "Question", "Engagement", "Neutral")
    assert cls.default_label == "Neutral"


def test_invalid_yaml_configs_raise_clear_errors():
    # Missing labels / fewer than 2 labels
    with pytest.raises(ValueError, match="至少 2 个标签"):
        parse_taxonomy_yaml("name: bad\ndefault_label: A\nlabels: [A]\n")

    # Duplicate labels
    with pytest.raises(ValueError, match="重复标签"):
        parse_taxonomy_yaml("name: dup\ndefault_label: A\nlabels: [A, A]\n")

    # default_label not in labels
    with pytest.raises(ValueError, match="default_label"):
        parse_taxonomy_yaml("name: bad_def\ndefault_label: C\nlabels: [A, B]\n")

    # Uncompilable regex
    with pytest.raises(ValueError, match="无法编译的正则表达式"):
        parse_taxonomy_yaml(
            "name: bad_re\ndefault_label: B\nlabels: [A, B]\n"
            "keyword_rules:\n  A: ['[unclosed']\n"
        )


def test_config_hash_is_deterministic_and_roundtrip_yaml():
    en = load_taxonomy("en_stream_emotions")
    dumped = en.to_yaml()
    reloaded = parse_taxonomy_yaml(dumped)
    assert reloaded.config_hash == en.config_hash
    assert reloaded.labels == en.labels

    # Different YAML formatting/key order gives identical hash
    yaml_a = "name: t\ndefault_label: B\nlabels: [A, B]\n"
    yaml_b = "labels:\n  - A\n  - B\nname: t\ndefault_label: B\n"
    assert parse_taxonomy_yaml(yaml_a).config_hash == parse_taxonomy_yaml(yaml_b).config_hash


def test_build_taxonomy_from_rows():
    tax = build_taxonomy_from_rows(
        "debate_stance",
        [
            ["Support", "Agrees with speaker", "agree, yes, support", "#7c3aed"],
            ["Oppose", "Disagrees with speaker", "disagree, no, wrong", "#d97706"],
            ["Neutral", "No clear stance", "", "#a1a1aa"],
        ],
    )
    assert tax.labels == ("Support", "Oppose", "Neutral")
    assert tax.default_label == "Neutral"
    assert "Support" in tax.keyword_rules
    assert "Neutral" not in tax.keyword_rules
    assert parse_taxonomy_yaml(tax.to_yaml()).config_hash == tax.config_hash


def test_lexicon_and_csv_probs_with_taxonomy(tmp_path):
    import csv
    from curve import plot
    from label import label, label_all, write_csv

    # zh_danmaku_5 matches legacy taxonomy=None behavior
    zh = load_taxonomy("zh_danmaku_5")
    for sample in ["哈哈哈笑死", "卧槽绝了", "泪目了", "太气人了", "前排打卡"]:
        assert label(sample, taxonomy=zh) == label(sample)

    # English livestream taxonomy
    en = load_taxonomy("en_stream_emotions")
    rows = [(1.0, "lol that was hilarious"), (4.0, "omg insane play"), (8.0, "first")]
    labeled = label_all(rows, taxonomy=en)
    assert [lab for _, _, lab in labeled] == ["Joy", "Surprise", "Neutral"]

    # Classroom feedback taxonomy
    cls = load_taxonomy("classroom_feedback")
    c_rows = [(2.0, "没听懂，能再讲一遍吗"), (6.0, "原来如此，懂了"), (10.0, "签到")]
    c_labeled = label_all(c_rows, taxonomy=cls)
    assert [lab for _, _, lab in c_labeled] == ["Confused", "Insight", "Neutral"]

    # write_csv exports 概率_<label> in taxonomy order
    probs = [{k: (0.8 if k == lab else 0.05) for k in cls.labels} for _, _, lab in c_labeled]
    csv_out = tmp_path / "cls.csv"
    write_csv(str(csv_out), c_labeled, probs=probs, taxonomy=cls)
    with open(csv_out, encoding="utf-8-sig") as f:
        header = next(csv.reader(f))
    assert header == ["秒", "弹幕", "情绪"] + [f"概率_{lab}" for lab in cls.labels]

    # curve.plot works with custom taxonomy
    png_out = tmp_path / "cls.png"
    plot(c_labeled, str(png_out), bin_sec=5, proportion=True, taxonomy=cls)
    assert png_out.is_file() and png_out.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"


def test_llm_first_token_collision_lists_conflicting_pair():
    from llm_label import validate_first_tokens

    class _FakeTok:
        def encode(self, text, add_special_tokens=False):
            # Map first character to token id so "开心"/"开朗" collide
            return [ord(text[0])]

    tok = _FakeTok()
    # Non-colliding succeeds
    assert len(validate_first_tokens(tok, ["Joy", "Surprise", "Moved", "Anger", "Neutral"])) == 5

    # Colliding raises explicit RuntimeError naming both labels
    with pytest.raises(RuntimeError) as exc_info:
        validate_first_tokens(tok, ["开心", "开朗", "无感"])
    msg = str(exc_info.value)
    assert "开心" in msg and "开朗" in msg


def test_yaml_null_fields_do_not_become_literal_none():
    with pytest.raises(ValueError, match="name"):
        parse_taxonomy_yaml("name: null\ndefault_label: B\nlabels: [A, B]\n")
    with pytest.raises(ValueError, match="标签名称"):
        parse_taxonomy_yaml("name: t\ndefault_label: B\nlabels:\n  - name: null\n  - name: B\n")
    with pytest.raises(ValueError, match="default_label"):
        parse_taxonomy_yaml("name: t\ndefault_label: null\nlabels: [A, B]\n")
    with pytest.raises(ValueError, match="fixed_rules"):
        parse_taxonomy_yaml(
            "name: t\ndefault_label: B\nlabels: [A, B]\n"
            "fixed_rules:\n  - label: null\n    pattern: 'abc'\n"
        )


