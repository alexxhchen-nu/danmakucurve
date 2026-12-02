"""用免费开源小模型（默认 Qwen2.5-1.5B-Instruct，Apache 2.0）给弹幕标 5 类情绪。

不用 key、不用注册。需要 GPU（Colab 免费 T4 就够）。
做法：让模型读一条弹幕，只比较 5 个标签第一个字的概率，挑最大的，
所以输出一定是 5 类之一，不会胡写。
广告和模板刷屏先判成无感；没绷住、难绷、笑死这类笑的说法先判成开心（词表优先），都不进模型。
"""
import math

from label import LABELS, LAUGH, SPAM

DEFAULT_MODEL = "Qwen/Qwen2.5-1.5B-Instruct"

SYSTEM = (
    "你是 B 站弹幕情绪标注员。每次给你一条弹幕，只回答一个词：开心、惊讶、感动、愤怒、无感。\n"
    "开心：好笑、玩梗、可爱、喜欢、调侃。\n"
    "惊讶：意外、震惊、佩服、没想到。\n"
    "感动：泪目、暖心、感谢、致敬、心疼。\n"
    "愤怒：生气、嫌弃、骂人、数落。\n"
    "无感：只是陈述、提问、刷屏，看不出情绪。\n"
    "注意 B 站说法：没绷住、绷不住、难绷、憋不住、憋笑、气笑了、笑死、笑喘不上气、2333、hhh 都是在笑，算开心，不是惊讶。\n"
    "例子：\n"
    "弹幕：没绷住，上来就溜达了 → 开心\n"
    "弹幕：气笑了 → 开心\n"
    "弹幕：给我笑的喘不上气了哥 → 开心\n"
    "弹幕：居然是他？？ → 惊讶\n"
    "弹幕：今天下雨了 → 无感"
)


def _fixed(texts, taxonomy=None):
    """不用问模型的弹幕：默认刷屏 -> 无感，笑类说法 -> 开心；自定义 taxonomy 时按其规则。"""
    out = {}
    if taxonomy is None:
        for t in texts:
            if SPAM.search(t):
                out[t] = "无感"
            elif LAUGH.search(t):
                out[t] = "开心"
        return out

    spam_re = taxonomy.compiled_spam()
    fixed_rules = taxonomy.compiled_fixed_rules()
    for t in texts:
        if spam_re and spam_re.search(t):
            out[t] = taxonomy.default_label
            continue
        for flab, fre in fixed_rules:
            if fre.search(t):
                out[t] = flab
                break
    return out


def validate_first_tokens(tok, labels):
    """校验所有标签在当前分词器下的首字 token 互不相同，返回 first_ids 列表。

    若存在冲突，明确列出冲突标签对与改名建议，拒绝静默误标。
    """
    first_ids = []
    by_id = {}
    for lab in labels:
        ids = tok.encode(lab, add_special_tokens=False)
        if not ids:
            raise RuntimeError(f"标签 {lab!r} 在当前模型分词器下编码为空，无法用于首字 logits 评分")
        fid = ids[0]
        first_ids.append(fid)
        by_id.setdefault(fid, []).append(lab)

    conflicts = []
    for fid, group in by_id.items():
        if len(group) > 1:
            for i in range(len(group)):
                for j in range(i + 1, len(group)):
                    conflicts.append(f"({group[i]!r} vs {group[j]!r}, token_id={fid})")
    if conflicts:
        joined = "、".join(conflicts)
        raise RuntimeError(
            f"标签首字 token 冲突，拒绝静默误标：{joined}。"
            f"请修改其中一个冲突标签的首字（或更换模型）以保证各标签首字 token 唯一。"
        )
    return first_ids


class LLMLabeler:
    def __init__(self, model_name=DEFAULT_MODEL, device=None, taxonomy=None):
        import torch
        from transformers import AutoModelForCausalLM, AutoTokenizer

        self.model_name = model_name
        self.taxonomy = taxonomy
        self.torch = torch
        self.device = device or ("cuda" if torch.cuda.is_available() else "cpu")
        self.tok = AutoTokenizer.from_pretrained(model_name)
        self.tok.padding_side = "left"
        if self.tok.pad_token is None:
            self.tok.pad_token = self.tok.eos_token
        dtype = torch.float16 if self.device == "cuda" else torch.float32
        load_kw = {"low_cpu_mem_usage": True}
        use_device_map = False
        if self.device == "cuda":
            try:
                import accelerate  # noqa: F401
                load_kw["device_map"] = {"": self.device}
                use_device_map = True
            except ImportError:
                pass
        try:
            self.model = AutoModelForCausalLM.from_pretrained(model_name, dtype=dtype, **load_kw)
        except TypeError:
            self.model = AutoModelForCausalLM.from_pretrained(model_name, torch_dtype=dtype, **load_kw)
        if not use_device_map:
            self.model = self.model.to(self.device)
        self.model = self.model.eval()
        labels = list(taxonomy.labels) if taxonomy is not None else LABELS
        self.first_ids = validate_first_tokens(self.tok, labels)

    def _prompt(self, text, taxonomy=None):
        tax = taxonomy if taxonomy is not None else getattr(self, "taxonomy", None)
        sys_prompt = tax.system_prompt if tax is not None else SYSTEM
        msgs = [{"role": "system", "content": sys_prompt}, {"role": "user", "content": f"弹幕：{text}"}]
        return self.tok.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True)

    def label_texts_with_probs(self, texts, batch_size=32, progress=None, taxonomy=None, cache=None, cache_stats=None):
        """[文本] -> [(情绪, {情绪: 概率})]，键顺序与当前标签体系一致。重复弹幕只算一次。"""
        tax = taxonomy if taxonomy is not None else getattr(self, "taxonomy", None)
        labels = list(tax.labels) if tax is not None else LABELS
        default_label = tax.default_label if tax is not None else "无感"
        first_ids = (
            validate_first_tokens(self.tok, labels)
            if tax is not None and tax is not getattr(self, "taxonomy", None)
            else self.first_ids
        )

        fixed = _fixed(texts, taxonomy=tax)
        out = {
            t: (lab, {l: (1.0 if l == lab else 0.0) for l in labels})
            for t, lab in fixed.items()
        }
        uniq = [t for t in dict.fromkeys(texts) if t not in out]

        backend_id = getattr(self, "model_name", DEFAULT_MODEL)
        tax_hash = tax.config_hash if tax is not None else "zh_danmaku_5_default"
        if cache is not None and uniq:
            cached = cache.get_labels_bulk(backend_id, tax_hash, uniq)
            for t, val in cached.items():
                out[t] = val
            if cache_stats is not None:
                cache_stats["label_hits"] = cache_stats.get("label_hits", 0) + len(cached)
            uniq = [t for t in uniq if t not in cached]
            if cache_stats is not None:
                cache_stats["label_misses"] = cache_stats.get("label_misses", 0) + len(uniq)

        newly_scored = []
        if uniq:
            ids = self.torch.tensor(first_ids, device=self.device)
            for i in range(0, len(uniq), batch_size):
                chunk = uniq[i:i + batch_size]
                enc = self.tok([self._prompt(t, taxonomy=tax) for t in chunk], return_tensors="pt", padding=True).to(self.device)
                with self.torch.no_grad():
                    logits = self.model(**enc).logits[:, -1, :]  # 左侧补齐，最后一位就是下一个字
                selected = logits.index_select(1, ids).float()
                if hasattr(self.torch, "isfinite"):
                    finite_mask = self.torch.isfinite(selected).all()
                    is_finite = bool(finite_mask.item() if hasattr(finite_mask, "item") else finite_mask)
                else:
                    is_finite = all(math.isfinite(v) for row in selected.tolist() for v in row)
                if not is_finite:
                    raise ValueError("模型输出的 logits 包含非有限值（NaN/Inf）")
                probs_batch = self.torch.softmax(selected, dim=1).tolist()
                for t, probs_row in zip(chunk, probs_batch):
                    if not all(math.isfinite(p) for p in probs_row):
                        raise ValueError("模型输出的 softmax 概率包含非有限值（NaN/Inf）")
                    best_idx = max(range(len(labels)), key=lambda k: probs_row[k])
                    prob_dict = {lab: float(p) for lab, p in zip(labels, probs_row)}
                    out[t] = (labels[best_idx], prob_dict)
                    newly_scored.append((t, labels[best_idx], prob_dict))
                if progress:
                    progress(min(i + batch_size, len(uniq)), len(uniq))
            if cache is not None and newly_scored:
                cache.put_labels_bulk(backend_id, tax_hash, newly_scored)
        fallback_probs = {l: (1.0 if l == default_label else 0.0) for l in labels}
        results = []
        for t in texts:
            if t in out:
                lab, probs = out[t]
                results.append((lab, dict(probs)))
            else:
                results.append((default_label, dict(fallback_probs)))
        return results

    def label_texts(self, texts, batch_size=32, progress=None, taxonomy=None):
        """[文本] -> [情绪]。重复的弹幕只算一次。"""
        return [
            lab
            for lab, _ in self.label_texts_with_probs(
                texts, batch_size=batch_size, progress=progress, taxonomy=taxonomy
            )
        ]


def label_all_llm(rows, labeler, return_probs=False, **kw):
    """[(t, text)] -> [(t, text, 情绪)] 或 [(t, text, 情绪, 概率字典)]"""
    texts = [row[1] for row in rows]
    if return_probs:
        pairs = labeler.label_texts_with_probs(texts, **kw)
        return [(row[0], row[1], lab, probs) for row, (lab, probs) in zip(rows, pairs)]
    labs = labeler.label_texts(texts, **kw)
    return [(row[0], row[1], lab) for row, lab in zip(rows, labs)]


def label_all_api(rows, api_key, base_url, model, batch_size=40):
    """可选：用 OpenAI 兼容接口（Together、Z.ai 等）标注。key 从 Colab Secrets 读，不写进代码。"""
    import re

    import requests

    texts = [txt for _, txt in rows]
    out = _fixed(texts)
    uniq = [t for t in dict.fromkeys(texts) if t not in out]
    for i in range(0, len(uniq), batch_size):
        chunk = uniq[i:i + batch_size]
        listing = "\n".join(f"{j + 1}. {t}" for j, t in enumerate(chunk))
        body = {
            "model": model,
            "temperature": 0,
            "messages": [
                {"role": "system", "content": SYSTEM},
                {"role": "user", "content": f"下面有 {len(chunk)} 条弹幕。按顺序每行只写一个情绪词，共 {len(chunk)} 行，不要编号。\n{listing}"},
            ],
        }
        r = requests.post(base_url.rstrip("/") + "/chat/completions", json=body, timeout=120,
                          headers={"Authorization": f"Bearer {api_key}"})
        r.raise_for_status()
        lines = r.json()["choices"][0]["message"]["content"].strip().splitlines()
        for t, line in zip(chunk, lines):
            m = re.search("|".join(LABELS), line)
            out[t] = m.group(0) if m else "无感"
    return [(t, txt, out.get(txt, "无感")) for t, txt in rows]
