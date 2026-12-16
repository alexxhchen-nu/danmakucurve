"""外部 YAML 标签体系（Taxonomy）加载、校验、哈希计算与序列化。"""
from dataclasses import dataclass
import hashlib
import json
import os
import re

import yaml

from danmakucurve._paths import get_project_root
HERE = get_project_root()
BUILTIN_DIR = os.path.join(HERE, "taxonomies")

DEFAULT_PALETTE = [
    "#f17b1e",  # retro nectarine
    "#07a4f6",  # fresh blue
    "#32b39b",  # turquoise fantasies
    "#f1280a",  # rage red
    "#eab814",  # pot of gold
    "#e52484",  # pop magenta
    "#6b47ff",  # pop indigo
    "#1fb355",  # signal green
]
DEFAULT_NEUTRAL_COLOR = "#71717a"

BUILTIN_NAMES = (
    "zh_danmaku_5",
    "en_stream_emotions",
    "classroom_feedback",
)


def _compile_regex(pattern, field_name):
    if not isinstance(pattern, str) or not pattern:
        raise ValueError(f"字段 {field_name} 的正则表达式必须为非空字符串")
    try:
        re.compile(pattern, re.I)
    except re.error as e:
        raise ValueError(f"字段 {field_name} 包含无法编译的正则表达式 {pattern!r}: {e}") from e
    return pattern


def _auto_system_prompt(name, labels, descriptions, examples):
    joined = ", ".join(labels)
    lines = [
        f"You are a text classifier for taxonomy '{name}'.",
        f"Classify each input into exactly one label from: {joined}.",
        "Reply with ONLY the single label name and nothing else.",
    ]
    for lab in labels:
        desc = descriptions.get(lab, "").strip()
        exs = examples.get(lab, ())
        parts = []
        if desc:
            parts.append(desc)
        if exs:
            parts.append("examples: " + ", ".join(exs))
        if parts:
            lines.append(f"- {lab}: " + " | ".join(parts))
    return "\n".join(lines)


@dataclass(frozen=True)
class Taxonomy:
    name: str
    description: str
    labels: tuple
    default_label: str
    descriptions: dict
    examples: dict
    colors: dict
    system_prompt: str
    priority: tuple
    spam_pattern: str | None
    fixed_rules: tuple
    keyword_rules: dict
    use_dutir: bool
    config_hash: str

    def compiled_spam(self):
        return re.compile(self.spam_pattern, re.I) if self.spam_pattern else None

    def compiled_fixed_rules(self):
        return [(lab, re.compile(pat, re.I)) for lab, pat in self.fixed_rules]

    def compiled_keyword_rules(self):
        return {
            lab: [re.compile(pat, re.I) for pat in pats]
            for lab, pats in self.keyword_rules.items()
        }

    def to_dict(self):
        data = {
            "name": self.name,
            "description": self.description,
            "default_label": self.default_label,
            "use_dutir": self.use_dutir,
            "labels": [
                {
                    "name": lab,
                    "description": self.descriptions.get(lab, ""),
                    "examples": list(self.examples.get(lab, ())),
                    "color": self.colors.get(lab, DEFAULT_NEUTRAL_COLOR),
                }
                for lab in self.labels
            ],
            "priority": list(self.priority),
            "system_prompt": self.system_prompt,
        }
        if self.spam_pattern:
            data["spam_pattern"] = self.spam_pattern
        if self.fixed_rules:
            data["fixed_rules"] = [
                {"label": lab, "pattern": pat} for lab, pat in self.fixed_rules
            ]
        if self.keyword_rules:
            data["keyword_rules"] = {
                lab: list(pats) for lab, pats in self.keyword_rules.items() if pats
            }
        return data

    def to_yaml(self):
        return yaml.safe_dump(
            self.to_dict(),
            allow_unicode=True,
            sort_keys=False,
            width=100,
        )


def _compute_config_hash(canonical_dict):
    blob = json.dumps(
        canonical_dict,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    return hashlib.sha256(blob).hexdigest()


def taxonomy_from_dict(raw):
    """解析并严格校验 YAML 字典，返回不可变 Taxonomy 对象。"""
    if not isinstance(raw, dict):
        raise ValueError("YAML 标签配置顶层必须是映射对象（dict）")

    name = str(raw.get("name") or "").strip()
    if not name:
        raise ValueError("YAML 标签配置缺少必填字段 name")

    description = str(raw.get("description") or "").strip()

    raw_labels = raw.get("labels")
    if not isinstance(raw_labels, list) or len(raw_labels) < 2:
        raise ValueError("YAML 标签配置字段 labels 必须包含至少 2 个标签")

    labels = []
    descriptions = {}
    examples = {}
    colors = {}
    for idx, item in enumerate(raw_labels):
        if isinstance(item, str):
            lab = item.strip()
            desc = ""
            exs = ()
            col = None
        elif isinstance(item, dict):
            lab = str(item.get("name") or "").strip()
            desc = str(item.get("description") or "").strip()
            raw_exs = item.get("examples") or []
            if isinstance(raw_exs, str):
                raw_exs = [s.strip() for s in re.split(r"[,，、;；]+", raw_exs) if s.strip()]
            elif isinstance(raw_exs, list):
                raw_exs = [str(s).strip() for s in raw_exs if s is not None and str(s).strip()]
            else:
                raise ValueError(f"labels[{idx}].examples 必须为列表或字符串")
            exs = tuple(raw_exs)
            col = str(item.get("color") or "").strip() or None
        else:
            raise ValueError(f"labels[{idx}] 必须为字符串或映射对象")
        if not lab:
            raise ValueError(f"labels[{idx}] 缺少有效标签名称")
        if lab in labels:
            raise ValueError(f"YAML 标签配置存在重复标签: {lab!r}")
        labels.append(lab)
        descriptions[lab] = desc
        examples[lab] = exs
        if col:
            colors[lab] = col

    labels_tuple = tuple(labels)

    default_label = str(raw.get("default_label") or "").strip()
    if not default_label:
        raise ValueError("YAML 标签配置缺少必填字段 default_label")
    if default_label not in labels_tuple:
        raise ValueError(
            f"default_label={default_label!r} 不在 labels 列表 {list(labels_tuple)} 中"
        )

    # 补充默认配色
    raw_colors = raw.get("colors") or {}
    if isinstance(raw_colors, dict):
        for k, v in raw_colors.items():
            if k in labels_tuple and v is not None and str(v).strip():
                colors[k] = str(v).strip()
    pal_idx = 0
    for lab in labels_tuple:
        if lab not in colors:
            if lab == default_label:
                colors[lab] = DEFAULT_NEUTRAL_COLOR
            else:
                colors[lab] = DEFAULT_PALETTE[pal_idx % len(DEFAULT_PALETTE)]
                pal_idx += 1

    # 优先级
    raw_priority = raw.get("priority")
    if raw_priority is None:
        priority = tuple(lab for lab in labels_tuple if lab != default_label)
    else:
        if not isinstance(raw_priority, list):
            raise ValueError("字段 priority 必须为列表")
        priority_list = []
        for lab in raw_priority:
            s = str(lab).strip()
            if s not in labels_tuple:
                raise ValueError(f"priority 包含未在 labels 中定义的标签: {s!r}")
            if s not in priority_list:
                priority_list.append(s)
        for lab in labels_tuple:
            if lab != default_label and lab not in priority_list:
                priority_list.append(lab)
        priority = tuple(priority_list)

    # 刷屏正则
    raw_spam = raw.get("spam_pattern")
    spam_pattern = _compile_regex(raw_spam, "spam_pattern") if raw_spam else None

    # 强制规则
    fixed_rules_list = []
    raw_fixed = raw.get("fixed_rules") or []
    if not isinstance(raw_fixed, list):
        raise ValueError("字段 fixed_rules 必须为列表")
    for idx, rule in enumerate(raw_fixed):
        if not isinstance(rule, dict):
            raise ValueError(f"fixed_rules[{idx}] 必须为包含 label 和 pattern 的对象")
        rlab = str(rule.get("label") or "").strip()
        if rlab not in labels_tuple:
            raise ValueError(f"fixed_rules[{idx}].label={rlab!r} 不在 labels 中")
        rpat = _compile_regex(rule.get("pattern"), f"fixed_rules[{idx}].pattern")
        fixed_rules_list.append((rlab, rpat))
    fixed_rules = tuple(fixed_rules_list)

    # 关键词正则规则
    keyword_rules = {}
    raw_kw = raw.get("keyword_rules") or {}
    if not isinstance(raw_kw, dict):
        raise ValueError("字段 keyword_rules 必须为映射对象")
    for k, pats in raw_kw.items():
        klab = str(k).strip()
        if klab not in labels_tuple:
            raise ValueError(f"keyword_rules 包含未定义的标签: {klab!r}")
        if not isinstance(pats, list):
            raise ValueError(f"keyword_rules[{klab!r}] 必须为正则列表")
        compiled_pats = tuple(
            _compile_regex(p, f"keyword_rules[{klab!r}][{i}]")
            for i, p in enumerate(pats)
        )
        if compiled_pats:
            keyword_rules[klab] = compiled_pats

    use_dutir = bool(raw.get("use_dutir", False))

    system_prompt = str(raw.get("system_prompt", "") or "").strip()
    if not system_prompt:
        system_prompt = _auto_system_prompt(name, labels_tuple, descriptions, examples)

    canonical = {
        "name": name,
        "description": description,
        "labels": list(labels_tuple),
        "default_label": default_label,
        "descriptions": {lab: descriptions[lab] for lab in labels_tuple},
        "examples": {lab: list(examples[lab]) for lab in labels_tuple},
        "colors": {lab: colors[lab] for lab in labels_tuple},
        "system_prompt": system_prompt,
        "priority": list(priority),
        "spam_pattern": spam_pattern,
        "fixed_rules": [[lab, pat] for lab, pat in fixed_rules],
        "keyword_rules": {lab: list(keyword_rules.get(lab, ())) for lab in labels_tuple},
        "use_dutir": use_dutir,
    }
    config_hash = _compute_config_hash(canonical)

    return Taxonomy(
        name=name,
        description=description,
        labels=labels_tuple,
        default_label=default_label,
        descriptions=descriptions,
        examples=examples,
        colors=colors,
        system_prompt=system_prompt,
        priority=priority,
        spam_pattern=spam_pattern,
        fixed_rules=fixed_rules,
        keyword_rules=keyword_rules,
        use_dutir=use_dutir,
        config_hash=config_hash,
    )


def parse_taxonomy_yaml(yaml_text):
    """解析 YAML 字符串为 Taxonomy。"""
    try:
        data = yaml.safe_load(yaml_text)
    except yaml.YAMLError as e:
        raise ValueError(f"YAML 语法解析失败: {e}") from e
    return taxonomy_from_dict(data)


def list_builtin_taxonomies():
    """列出所有内置模板名称。"""
    found = []
    if os.path.isdir(BUILTIN_DIR):
        for fn in sorted(os.listdir(BUILTIN_DIR)):
            if fn.endswith(".yaml"):
                stem = fn[:-5]
                if stem not in found:
                    found.append(stem)
    # 保证标准三套顺序在前
    ordered = [n for n in BUILTIN_NAMES if n in found]
    for n in found:
        if n not in ordered:
            ordered.append(n)
    return ordered


def load_taxonomy(name_or_path=None):
    """加载标签体系：支持 None（默认 zh_danmaku_5）、Taxonomy 实例、内置模板名或 YAML 文件路径。"""
    if name_or_path is None:
        name_or_path = "zh_danmaku_5"
    if isinstance(name_or_path, Taxonomy):
        return name_or_path

    target = str(name_or_path).strip()
    if not target:
        target = "zh_danmaku_5"

    if os.path.isfile(target):
        with open(target, encoding="utf-8-sig") as f:
            return parse_taxonomy_yaml(f.read())

    stem = target[:-5] if target.endswith(".yaml") else target
    builtin_path = os.path.join(BUILTIN_DIR, f"{stem}.yaml")
    if os.path.isfile(builtin_path):
        with open(builtin_path, encoding="utf-8-sig") as f:
            return parse_taxonomy_yaml(f.read())

    avail = list_builtin_taxonomies()
    raise FileNotFoundError(
        f"找不到标签体系 {name_or_path!r}（既不是存在的文件路径，也不是内置模板 {avail}）"
    )


def build_taxonomy_from_rows(name, rows, default_label=None, description="网页端自定义标签体系"):
    """从简易表格行 [[标签名, 说明, 示例词, 颜色], ...] 构建 Taxonomy，供网页端免手写 YAML 使用。"""
    labels_spec = []
    keyword_rules = {}
    for row in rows or []:
        if not row:
            continue
        lab = str(row[0]).strip() if len(row) > 0 and row[0] is not None else ""
        if not lab:
            continue
        desc = str(row[1]).strip() if len(row) > 1 and row[1] is not None else ""
        raw_ex = str(row[2]).strip() if len(row) > 2 and row[2] is not None else ""
        color = str(row[3]).strip() if len(row) > 3 and row[3] is not None else ""
        exs = [s.strip() for s in re.split(r"[,，、;；]+", raw_ex) if s.strip()]
        entry = {"name": lab, "description": desc, "examples": exs}
        if color:
            entry["color"] = color
        labels_spec.append(entry)
        if exs:
            keyword_rules[lab] = [re.escape(w) for w in exs]

    if len(labels_spec) < 2:
        raise ValueError("自定义标签体系至少需要填写 2 个非空分类")

    resolved_default = (default_label or "").strip() or labels_spec[-1]["name"]
    if resolved_default not in [x["name"] for x in labels_spec]:
        resolved_default = labels_spec[-1]["name"]
    # 默认兜底标签不需要关键词规则，以免误抢
    keyword_rules.pop(resolved_default, None)

    return taxonomy_from_dict({
        "name": (name or "custom_taxonomy").strip() or "custom_taxonomy",
        "description": description,
        "default_label": resolved_default,
        "use_dutir": False,
        "labels": labels_spec,
        "keyword_rules": keyword_rules,
    })
