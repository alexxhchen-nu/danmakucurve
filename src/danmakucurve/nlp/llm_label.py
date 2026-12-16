"""用免费开源小模型（默认 Qwen2.5-1.5B-Instruct，Apache 2.0）给弹幕标 5 类或自定义情绪。

不用 key、不用注册。需要 GPU（Colab 免费 T4 就够）。
做法：让模型读一条弹幕，只比较各标签第一个字的概率，挑最大的，
所以输出一定是标签体系之一，不会胡写。
支持可选轻量视频语境（CommentContext）、防注入清洗、确定性长度截断与前缀缓存友好拼装。
"""
from dataclasses import dataclass
import hashlib
import json
import math
import re

from danmakucurve.nlp.label import LABELS, LAUGH, SPAM

DEFAULT_MODEL = "Qwen/Qwen2.5-1.5B-Instruct"
PROMPT_TEMPLATE_VERSION = "stage2.v1"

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

_CONTROL_TOKEN_RE = re.compile(
    r"<\|(?:im_start|im_end|endoftext|system|user|assistant|eot_id|start_header_id|end_header_id|[^|>]{1,40})\|>",
    re.I,
)
_WHITESPACE_RE = re.compile(r"[\r\n\t]+|\s{2,}")


@dataclass(frozen=True)
class CommentContext:
    video_title: str = ""
    genre: str = ""
    prev_texts: tuple = ()
    next_texts: tuple = ()
    bypass_fixed: bool = False


def sanitize_context_text(text):
    """防提示词注入清洗：剥离常见聊天控制 token，折叠换行为单空格。"""
    if text is None:
        return ""
    cleaned = _CONTROL_TOKEN_RE.sub(" ", str(text))
    cleaned = _WHITESPACE_RE.sub(" ", cleaned)
    return cleaned.strip()


def _format_user_parts(title, genre, prev_texts, next_texts, target_text):
    lines = []
    info_parts = []
    if title:
        info_parts.append(f"标题：{title}")
    if genre:
        info_parts.append(f"题材：{genre}")
    if info_parts:
        lines.append("[视频信息] " + " | ".join(info_parts))
    if prev_texts:
        lines.append("[前文弹幕] " + " ; ".join(prev_texts))
    if next_texts:
        lines.append("[后文弹幕] " + " ; ".join(next_texts))
    lines.append(f"弹幕：{target_text}")
    return "\n".join(lines)


def truncate_context(
    text,
    ctx=None,
    max_title_chars=80,
    max_neighbor_chars=60,
    max_total_chars=600,
):
    """确定性长度预算与三级裁剪：
    1. 由外向内成对丢弃最远邻近弹幕；
    2. 截断剩余邻近文本与视频标题；
    3. 最后保护目标弹幕，仅当目标弹幕单独超限时截断。
    返回 (safe_text, trimmed_CommentContext_or_None)。
    """
    if ctx is None:
        return str(text), None

    title = sanitize_context_text(ctx.video_title)[:max_title_chars]
    genre = sanitize_context_text(ctx.genre)[:40]
    prev_list = [sanitize_context_text(p)[:max_neighbor_chars] for p in (ctx.prev_texts or ()) if sanitize_context_text(p)]
    next_list = [sanitize_context_text(n)[:max_neighbor_chars] for n in (ctx.next_texts or ()) if sanitize_context_text(n)]
    safe_text = sanitize_context_text(text)

    orig_has_ctx = bool(ctx.video_title or ctx.genre or ctx.prev_texts or ctx.next_texts)
    if not (title or genre or prev_list or next_list):
        if ctx.bypass_fixed or orig_has_ctx:
            if len(f"弹幕：{safe_text}") > max_total_chars:
                budget = max(1, max_total_chars - len("弹幕："))
                safe_text = safe_text[:budget]
            return safe_text, (CommentContext(bypass_fixed=True) if ctx.bypass_fixed else None)
        return str(text), None

    def _cur_len():
        return len(_format_user_parts(title, genre, prev_list, next_list, safe_text))

    # 阶段 1：由外向内成对丢弃最外层邻近弹幕
    while _cur_len() > max_total_chars and (prev_list or next_list):
        if len(prev_list) >= len(next_list) and prev_list:
            prev_list.pop(0)
            if _cur_len() > max_total_chars and next_list:
                next_list.pop(-1)
        elif next_list:
            next_list.pop(-1)

    # 阶段 2：裁剪剩余标题与题材
    if _cur_len() > max_total_chars and title:
        overflow = _cur_len() - max_total_chars
        new_len = max(0, len(title) - overflow)
        title = title[:new_len].strip()
    if _cur_len() > max_total_chars and genre:
        overflow = _cur_len() - max_total_chars
        new_len = max(0, len(genre) - overflow)
        genre = genre[:new_len].strip()

    # 阶段 3：最后保护目标弹幕，仅在自身仍超限时截断
    if _cur_len() > max_total_chars:
        budget = max(1, max_total_chars - len("弹幕："))
        safe_text = safe_text[:budget]

    trimmed = CommentContext(
        video_title=title,
        genre=genre,
        prev_texts=tuple(prev_list),
        next_texts=tuple(next_list),
        bypass_fixed=bool(ctx.bypass_fixed),
    )
    return safe_text, trimmed


def compute_context_hash(ctx):
    """计算语境的确定性 SHA-256 哈希；默认关闭态返回空字符串 ""。"""
    if ctx is None:
        return ""
    title = sanitize_context_text(ctx.video_title)
    genre = sanitize_context_text(ctx.genre)
    prev_t = [sanitize_context_text(p) for p in (ctx.prev_texts or ()) if sanitize_context_text(p)]
    next_t = [sanitize_context_text(n) for n in (ctx.next_texts or ()) if sanitize_context_text(n)]
    bypass = bool(ctx.bypass_fixed)
    if not (title or genre or prev_t or next_t or bypass):
        return ""
    payload = {
        "prompt_template_version": PROMPT_TEMPLATE_VERSION,
        "video_title": title,
        "genre": genre,
        "prev_texts": prev_t,
        "next_texts": next_t,
        "bypass_fixed": bypass,
    }
    blob = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(blob).hexdigest()


def build_user_message(
    text,
    ctx=None,
    max_title_chars=80,
    max_neighbor_chars=60,
    max_total_chars=600,
):
    """构造 user 角色消息。无语境时逐字节等价于 v1.0.0 的 '弹幕：{text}'。"""
    if ctx is None:
        return f"弹幕：{text}"
    orig_has_ctx = bool(ctx.video_title or ctx.genre or ctx.prev_texts or ctx.next_texts)
    safe_text, trimmed = truncate_context(
        text,
        ctx=ctx,
        max_title_chars=max_title_chars,
        max_neighbor_chars=max_neighbor_chars,
        max_total_chars=max_total_chars,
    )
    if trimmed is None or not (trimmed.video_title or trimmed.genre or trimmed.prev_texts or trimmed.next_texts):
        if not orig_has_ctx and safe_text == str(text):
            return f"弹幕：{text}"
        return f"弹幕：{safe_text}"
    return _format_user_parts(
        trimmed.video_title,
        trimmed.genre,
        trimmed.prev_texts,
        trimmed.next_texts,
        safe_text,
    )


def build_comment_contexts(
    rows,
    video_title="",
    genre="",
    context_window=0,
    bypass_fixed=False,
):
    """为排序后的 [(sec, text), ...] 构造对齐的 CommentContext 列表；未启用语境时返回 None。"""
    win = int(context_window or 0)
    if win < 0:
        raise ValueError(f"context_window 必须为非负整数，当前为: {context_window!r}")
    title_clean = sanitize_context_text(video_title)
    genre_clean = sanitize_context_text(genre)
    if win == 0 and not title_clean and not genre_clean and not bypass_fixed:
        return None
    texts = [r[1] for r in rows]
    n = len(texts)
    out = []
    for i in range(n):
        prev_t = tuple(texts[max(0, i - win):i]) if win > 0 else ()
        next_t = tuple(texts[i + 1:min(n, i + 1 + win)]) if win > 0 else ()
        out.append(
            CommentContext(
                video_title=title_clean,
                genre=genre_clean,
                prev_texts=prev_t,
                next_texts=next_t,
                bypass_fixed=bool(bypass_fixed),
            )
        )
    return out


def softmax_from_logprobs(values):
    """数值稳定的 float32 log-sum-exp softmax，校验有限值，供 HF 与 vLLM 共享。"""
    floats = [float(v) for v in values]
    if not floats or not all(math.isfinite(v) for v in floats):
        raise ValueError("模型输出的 logits/logprobs 包含非有限值（NaN/Inf）")
    m = max(floats)
    exps = [math.exp(v - m) for v in floats]
    s = sum(exps)
    if not math.isfinite(s) or s <= 0.0:
        raise ValueError("模型输出的 softmax 归一分母非法")
    probs = [e / s for e in exps]
    if not all(math.isfinite(p) for p in probs):
        raise ValueError("模型输出的 softmax 概率包含非有限值（NaN/Inf）")
    return probs


def _fixed(texts, taxonomy=None, bypass_fixed=False):
    """不用问模型的弹幕：SPAM 始终短路为兜底标签；LAUGH/fixed_rules 默认短路，bypass_fixed=True 时跳过。"""
    out = {}
    if taxonomy is None:
        for t in texts:
            if SPAM.search(t):
                out[t] = "无感"
            elif not bypass_fixed and LAUGH.search(t):
                out[t] = "开心"
        return out

    spam_re = taxonomy.compiled_spam()
    fixed_rules = () if bypass_fixed else taxonomy.compiled_fixed_rules()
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


_DEFAULT_TAXONOMY_HASH = None


def _resolve_taxonomy_hash(tax):
    """解析用于缓存键的 taxonomy_hash；taxonomy=None 时复用默认 zh_danmaku_5 的 config_hash。"""
    if tax is not None:
        return tax.config_hash
    global _DEFAULT_TAXONOMY_HASH
    if _DEFAULT_TAXONOMY_HASH is None:
        from danmakucurve.nlp.taxonomy import load_taxonomy

        _DEFAULT_TAXONOMY_HASH = load_taxonomy("zh_danmaku_5").config_hash
    return _DEFAULT_TAXONOMY_HASH


def format_chat_prompt(tok, text, taxonomy=None, context=None):
    """构造单条弹幕的聊天模板字符串，供 HF 与 vLLM 共享。"""
    sys_prompt = taxonomy.system_prompt if taxonomy is not None else SYSTEM
    user_msg = build_user_message(text, ctx=context)
    msgs = [{"role": "system", "content": sys_prompt}, {"role": "user", "content": user_msg}]
    return tok.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True)


def orchestrate_label_texts_with_probs(
    texts,
    *,
    score_chunk,
    backend_id,
    tok,
    default_first_ids,
    default_taxonomy=None,
    taxonomy=None,
    batch_size=None,
    default_batch_size=32,
    progress=None,
    cache=None,
    cache_stats=None,
    contexts=None,
    bypass_fixed=False,
):
    """共享的软概率标注编排：语境哈希、(context_hash, text) 去重、固定规则短路、SQLite 缓存与分块推理。"""
    if contexts is not None and len(contexts) != len(texts):
        raise ValueError(f"contexts 长度 ({len(contexts)}) 与 texts ({len(texts)}) 不一致")

    tax = taxonomy if taxonomy is not None else default_taxonomy
    labels = list(tax.labels) if tax is not None else list(LABELS)
    default_label = tax.default_label if tax is not None else "无感"
    default_labels = list(default_taxonomy.labels) if default_taxonomy is not None else list(LABELS)
    first_ids = (
        validate_first_tokens(tok, labels)
        if labels != default_labels
        else default_first_ids
    )

    keys = []
    key_to_ctx = {}
    key_to_bypass = {}
    for idx, t in enumerate(texts):
        ctx = contexts[idx] if contexts is not None else None
        eff_bypass = bool(bypass_fixed or (ctx.bypass_fixed if ctx is not None else False))
        if ctx is not None and eff_bypass and not ctx.bypass_fixed:
            ctx = CommentContext(
                video_title=ctx.video_title,
                genre=ctx.genre,
                prev_texts=ctx.prev_texts,
                next_texts=ctx.next_texts,
                bypass_fixed=True,
            )
        elif ctx is None and eff_bypass:
            ctx = CommentContext(bypass_fixed=True)
        ctx_h = compute_context_hash(ctx)
        k = (ctx_h, t)
        keys.append(k)
        if k not in key_to_ctx:
            key_to_ctx[k] = ctx
            key_to_bypass[k] = eff_bypass

    out = {}
    for flag in (False, True):
        sub_keys = [k for k in key_to_ctx if key_to_bypass[k] is flag]
        if not sub_keys:
            continue
        fixed_map = _fixed([t for _, t in sub_keys], taxonomy=tax, bypass_fixed=flag)
        for k in sub_keys:
            _, t = k
            if t in fixed_map:
                lab = fixed_map[t]
                out[k] = (lab, {l: (1.0 if l == lab else 0.0) for l in labels})

    uniq_keys = [k for k in dict.fromkeys(keys) if k not in out]
    tax_hash = _resolve_taxonomy_hash(tax)

    if cache is not None and uniq_keys:
        if hasattr(cache, "get_labels_bulk_ctx"):
            cached = cache.get_labels_bulk_ctx(backend_id, tax_hash, uniq_keys)
        else:
            hits_flat = cache.get_labels_bulk(backend_id, tax_hash, [t for _, t in uniq_keys])
            cached = {k: hits_flat[k[1]] for k in uniq_keys if k[0] == "" and k[1] in hits_flat}
        for k, val in cached.items():
            out[k] = val
        if cache_stats is not None:
            cache_stats["label_hits"] = cache_stats.get("label_hits", 0) + len(cached)
        uniq_keys = [k for k in uniq_keys if k not in cached]
        if cache_stats is not None:
            cache_stats["label_misses"] = cache_stats.get("label_misses", 0) + len(uniq_keys)

    newly_scored = []
    if uniq_keys:
        step = max(1, int(batch_size or default_batch_size))
        for i in range(0, len(uniq_keys), step):
            chunk = uniq_keys[i:i + step]
            probs_batch = score_chunk(chunk, key_to_ctx, tax, labels, first_ids)
            for (ctx_h, t), probs_row in zip(chunk, probs_batch):
                if not all(math.isfinite(p) for p in probs_row):
                    raise ValueError("模型输出的 softmax 概率包含非有限值（NaN/Inf）")
                best_idx = max(range(len(labels)), key=lambda idx_k: probs_row[idx_k])
                prob_dict = {lab: float(p) for lab, p in zip(labels, probs_row)}
                out[(ctx_h, t)] = (labels[best_idx], prob_dict)
                newly_scored.append((ctx_h, t, labels[best_idx], prob_dict))
            if progress:
                progress(min(i + step, len(uniq_keys)), len(uniq_keys))
        if cache is not None and newly_scored:
            cache.put_labels_bulk(backend_id, tax_hash, newly_scored)

    fallback_probs = {l: (1.0 if l == default_label else 0.0) for l in labels}
    results = []
    for k in keys:
        if k in out:
            lab, probs = out[k]
            results.append((lab, dict(probs)))
        else:
            results.append((default_label, dict(fallback_probs)))
    return results


class LLMLabeler:
    def __init__(self, model_name=DEFAULT_MODEL, device=None, taxonomy=None):
        import torch
        from transformers import AutoModelForCausalLM, AutoTokenizer

        self.model_name = model_name
        self.backend_id = model_name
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

    def _prompt(self, text, taxonomy=None, context=None):
        tax = taxonomy if taxonomy is not None else getattr(self, "taxonomy", None)
        return format_chat_prompt(self.tok, text, taxonomy=tax, context=context)

    def label_texts_with_probs(
        self,
        texts,
        batch_size=32,
        progress=None,
        taxonomy=None,
        cache=None,
        cache_stats=None,
        contexts=None,
        bypass_fixed=False,
    ):
        """[文本] -> [(情绪, {情绪: 概率})]，键顺序与当前标签体系一致。支持可选语境与联合键缓存。"""
        backend_id = getattr(self, "backend_id", getattr(self, "model_name", DEFAULT_MODEL))
        ids_holder = [None]

        def _score_chunk(chunk, key_to_ctx, tax_eff, _labels_eff, fids_eff):
            if ids_holder[0] is None:
                ids_holder[0] = self.torch.tensor(fids_eff, device=self.device)
            prompts = [self._prompt(t, taxonomy=tax_eff, context=key_to_ctx[(ctx_h, t)]) for ctx_h, t in chunk]
            enc = self.tok(prompts, return_tensors="pt", padding=True).to(self.device)
            with self.torch.no_grad():
                logits = self.model(**enc).logits[:, -1, :]
            selected = logits.index_select(1, ids_holder[0]).float()
            if hasattr(self.torch, "isfinite"):
                finite_mask = self.torch.isfinite(selected).all()
                is_finite = bool(finite_mask.item() if hasattr(finite_mask, "item") else finite_mask)
            else:
                is_finite = all(math.isfinite(v) for row in selected.tolist() for v in row)
            if not is_finite:
                raise ValueError("模型输出的 logits 包含非有限值（NaN/Inf）")
            return self.torch.softmax(selected, dim=1).tolist()

        return orchestrate_label_texts_with_probs(
            texts,
            score_chunk=_score_chunk,
            backend_id=backend_id,
            tok=self.tok,
            default_first_ids=self.first_ids,
            default_taxonomy=getattr(self, "taxonomy", None),
            taxonomy=taxonomy,
            batch_size=batch_size,
            default_batch_size=32,
            progress=progress,
            cache=cache,
            cache_stats=cache_stats,
            contexts=contexts,
            bypass_fixed=bypass_fixed,
        )

    def label_texts(self, texts, batch_size=32, progress=None, taxonomy=None, contexts=None, bypass_fixed=False):
        """[文本] -> [情绪]。"""
        return [
            lab
            for lab, _ in self.label_texts_with_probs(
                texts,
                batch_size=batch_size,
                progress=progress,
                taxonomy=taxonomy,
                contexts=contexts,
                bypass_fixed=bypass_fixed,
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
    import requests

    texts = [txt for _, txt in rows]
    out = _fixed(texts)
    uniq = [t for t in dict.fromkeys(texts) if t not in out]
    step = max(1, int(batch_size or 40))
    for i in range(0, len(uniq), step):
        chunk = uniq[i:i + step]
        listing = "\n".join(f"{j + 1}. {sanitize_context_text(t)}" for j, t in enumerate(chunk))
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
        content = r.json()["choices"][0]["message"]["content"] or ""
        lines = [ln.strip() for ln in content.splitlines() if ln.strip()]
        if len(lines) != len(chunk):
            for t in chunk:
                out[t] = "无感"
            continue
        for t, line in zip(chunk, lines):
            m = re.search("|".join(LABELS), line)
            out[t] = m.group(0) if m else "无感"
    return [(t, txt, out.get(txt, "无感")) for t, txt in rows]
