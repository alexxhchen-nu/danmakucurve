"""基于 vLLM 自动前缀缓存与单 token logprobs 的高吞吐批量软概率推理后端。

严格懒加载 vllm：未安装 vllm 时导入本模块不报错，仅实例化 VLLMLabeler 时抛出带安装指引的异常，绝不静默回退。
"""
from danmakucurve.nlp.label import LABELS
from danmakucurve.nlp.llm_label import (
    DEFAULT_MODEL,
    format_chat_prompt,
    orchestrate_label_texts_with_probs,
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
        return format_chat_prompt(self.tok, text, taxonomy=tax, context=context)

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
        sp_holder = [None]

        def _score_chunk(chunk, key_to_ctx, tax_eff, labels_eff, fids_eff):
            if sp_holder[0] is None:
                sp_holder[0] = self._make_sampling_params(fids_eff)
            prompts = [self._prompt(t, taxonomy=tax_eff, context=key_to_ctx[(ctx_h, t)]) for ctx_h, t in chunk]
            outputs = self.llm.generate(prompts, sp_holder[0])
            if len(outputs) != len(chunk):
                raise RuntimeError(f"vLLM 返回条数 ({len(outputs)}) 与输入条数 ({len(chunk)}) 不一致")
            probs_batch = []
            for req_out in outputs:
                if not req_out.outputs or not req_out.outputs[0].logprobs:
                    raise RuntimeError("vLLM 输出缺少单 token logprobs 字段")
                lp_dict = req_out.outputs[0].logprobs[0]
                missing = [
                    (lab, fid) for lab, fid in zip(labels_eff, fids_eff) if fid not in lp_dict
                ]
                if missing:
                    desc = ", ".join(f"{lab}(id={fid})" for lab, fid in missing)
                    raise RuntimeError(
                        f"vLLM 返回的 logprobs 缺失标签首字 token，拒绝静默补零：{desc}"
                    )
                vals = [_extract_logprob_value(lp_dict[fid]) for fid in fids_eff]
                probs_batch.append(softmax_from_logprobs(vals))
            return probs_batch

        return orchestrate_label_texts_with_probs(
            texts,
            score_chunk=_score_chunk,
            backend_id=self.backend_id,
            tok=self.tok,
            default_first_ids=self.first_ids,
            default_taxonomy=getattr(self, "taxonomy", None),
            taxonomy=taxonomy,
            batch_size=batch_size,
            default_batch_size=256,
            progress=progress,
            cache=cache,
            cache_stats=cache_stats,
            contexts=contexts,
            bypass_fixed=bypass_fixed,
        )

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
