"""基于 vLLM 自动前缀缓存与单 token logprobs 的高吞吐批量软概率推理后端。

严格懒加载 vllm：未安装 vllm 时导入本模块不报错，仅实例化 VLLMLabeler 时抛出带安装指引的异常，绝不静默回退。
"""
from label import LABELS
from llm_label import (
    CommentContext,
    DEFAULT_MODEL,
    SYSTEM,
    _fixed,
    build_user_message,
    compute_context_hash,
    softmax_from_logprobs,
    validate_first_tokens,
)


def _import_vllm():
    try:
        import vllm
    except ImportError as e:
        raise RuntimeError(
            "未安装 vllm，无法使用 --backend vllm / --vllm 推理引擎。"
            "请在 Linux + CUDA 环境下先运行：pip install -e \".[vllm]\"（或 pip install vllm），"
            "或改用 --backend hf / --backend rule。"
        ) from e
    return vllm


def _extract_logprob_value(entry):
    if hasattr(entry, "logprob"):
        return entry.logprob
    return entry


class VLLMLabeler:
    """高吞吐 vLLM 软概率标注器，复用 taxonomy.system_prompt 前缀缓存与单 token logprobs。"""

    def __init__(self, model_name=DEFAULT_MODEL, taxonomy=None, enable_prefix_caching=True, **llm_kwargs):
        vllm = _import_vllm()
        self._vllm = vllm
        self.model_name = model_name
        self.backend_id = f"vllm:{model_name}"
        self.taxonomy = taxonomy

        kwargs = dict(llm_kwargs)
        if enable_prefix_caching:
            try:
                self.llm = vllm.LLM(model=model_name, enable_prefix_caching=True, **kwargs)
                self.prefix_caching_enabled = True
            except TypeError:
                self.llm = vllm.LLM(model=model_name, **kwargs)
                self.prefix_caching_enabled = False
        else:
            self.llm = vllm.LLM(model=model_name, **kwargs)
            self.prefix_caching_enabled = False

        self.tok = self.llm.get_tokenizer()
        labels = list(taxonomy.labels) if taxonomy is not None else LABELS
        self.first_ids = validate_first_tokens(self.tok, labels)

    def _prompt(self, text, taxonomy=None, context=None):
        tax = taxonomy if taxonomy is not None else getattr(self, "taxonomy", None)
        sys_prompt = tax.system_prompt if tax is not None else SYSTEM
        user_msg = build_user_message(text, ctx=context)
        msgs = [{"role": "system", "content": sys_prompt}, {"role": "user", "content": user_msg}]
        return self.tok.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True)

    def _make_sampling_params(self, first_ids):
        top_k = max(len(first_ids), 20)
        sp_cls = self._vllm.SamplingParams
        try:
            return sp_cls(
                max_tokens=1,
                temperature=0.0,
                logprobs=top_k,
                allowed_token_ids=list(first_ids),
            )
        except TypeError:
            return sp_cls(
                max_tokens=1,
                temperature=0.0,
                logprobs=top_k,
            )

    def label_texts_with_probs(
        self,
        texts,
        batch_size=256,
        progress=None,
        taxonomy=None,
        cache=None,
        cache_stats=None,
        contexts=None,
        bypass_fixed=False,
    ):
        """[文本] -> [(情绪, {情绪: 概率})]，严格使用 backend_id = f'vllm:{model_name}' 隔离缓存。"""
        if contexts is not None and len(contexts) != len(texts):
            raise ValueError(f"contexts 长度 ({len(contexts)}) 与 texts ({len(texts)}) 不一致")

        tax = taxonomy if taxonomy is not None else getattr(self, "taxonomy", None)
        labels = list(tax.labels) if tax is not None else LABELS
        default_label = tax.default_label if tax is not None else "无感"
        first_ids = (
            validate_first_tokens(self.tok, labels)
            if tax is not None and tax is not getattr(self, "taxonomy", None)
            else self.first_ids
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
        tax_hash = tax.config_hash if tax is not None else "zh_danmaku_5_default"

        if cache is not None and uniq_keys:
            if hasattr(cache, "get_labels_bulk_ctx"):
                cached = cache.get_labels_bulk_ctx(self.backend_id, tax_hash, uniq_keys)
            else:
                hits_flat = cache.get_labels_bulk(self.backend_id, tax_hash, [t for _, t in uniq_keys])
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
            sp = self._make_sampling_params(first_ids)
            step = max(1, int(batch_size or 256))
            for i in range(0, len(uniq_keys), step):
                chunk = uniq_keys[i:i + step]
                prompts = [self._prompt(t, taxonomy=tax, context=key_to_ctx[(ctx_h, t)]) for ctx_h, t in chunk]
                outputs = self.llm.generate(prompts, sp)
                if len(outputs) != len(chunk):
                    raise RuntimeError(f"vLLM 返回条数 ({len(outputs)}) 与输入条数 ({len(chunk)}) 不一致")
                for (ctx_h, t), req_out in zip(chunk, outputs):
                    if not req_out.outputs or not req_out.outputs[0].logprobs:
                        raise RuntimeError("vLLM 输出缺少单 token logprobs 字段")
                    lp_dict = req_out.outputs[0].logprobs[0]
                    missing = [
                        (lab, fid) for lab, fid in zip(labels, first_ids) if fid not in lp_dict
                    ]
                    if missing:
                        desc = ", ".join(f"{lab}(id={fid})" for lab, fid in missing)
                        raise RuntimeError(
                            f"vLLM 返回的 logprobs 缺失标签首字 token，拒绝静默补零：{desc}"
                        )
                    vals = [_extract_logprob_value(lp_dict[fid]) for fid in first_ids]
                    probs_row = softmax_from_logprobs(vals)
                    best_idx = max(range(len(labels)), key=lambda idx_k: probs_row[idx_k])
                    prob_dict = {lab: float(p) for lab, p in zip(labels, probs_row)}
                    out[(ctx_h, t)] = (labels[best_idx], prob_dict)
                    newly_scored.append((ctx_h, t, labels[best_idx], prob_dict))
                if progress:
                    progress(min(i + step, len(uniq_keys)), len(uniq_keys))
            if cache is not None and newly_scored:
                cache.put_labels_bulk(self.backend_id, tax_hash, newly_scored)

        fallback_probs = {l: (1.0 if l == default_label else 0.0) for l in labels}
        results = []
        for k in keys:
            if k in out:
                lab, probs = out[k]
                results.append((lab, dict(probs)))
            else:
                results.append((default_label, dict(fallback_probs)))
        return results

    def label_texts(self, texts, batch_size=256, progress=None, taxonomy=None, contexts=None, bypass_fixed=False):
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
