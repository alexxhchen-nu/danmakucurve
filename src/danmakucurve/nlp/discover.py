"""两阶段动态类别自动探测与零样本句向量原型打分（Dynamic Category Auto-Discovery & Semantic Scoring）。

遵循 docs/specs/0001-dynamic-category-discovery.md：
- 阶段 1：支持基于 FastEmbed ONNX 句向量 + 加权语义关键词 NMF 的真语义发现（engine='semantic'，在 Colab GPU 上自动启用 CUDA 加速），
          未装可选依赖时在 engine='auto' 下平滑回退至毫秒级离线词面+词性名词聚类（engine='rule'），亦支持 OpenAI 兼容接口归纳（engine='openai'）。
- 阶段 2：复用同一句向量空间与 SQLite embedding_cache 执行分模型标定的保序余弦原型软概率打分（score_corpus_semantic），
          严格满足 sum(probs) == 1.0 与 argmax(probs) == label。
"""
from __future__ import annotations

from collections import Counter
import ipaddress
import json
import math
import os
import re
import threading
import unicodedata
from urllib.parse import urlparse
import warnings

import numpy as np

with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    import jieba
    import jieba.posseg as pseg

from danmakucurve.nlp.label import label_all
from danmakucurve.nlp.taxonomy import (
    DEFAULT_NEUTRAL_COLOR,
    DEFAULT_PALETTE,
    taxonomy_from_dict,
)

jieba.setLogLevel(60)

SHARED_SPAM_REGEX = (
    r"藩茄|富豪股神|全款购|"
    r"^(?:正在看|正在刷弹幕|弹幕飞过|学到了|打卡|前排|路过|来了|第一|沙发|入站必刷|first|here|watching|[\s_.!?,;:'\"~…·。，！？、；：\-]+)$"
)
_SPAM_PATTERN_STR = SHARED_SPAM_REGEX
_SPAM_RE = re.compile(SHARED_SPAM_REGEX, re.I)

SEMANTIC_MODEL_SPECS = {
    "zh": {
        "model_id": "BAAI/bge-small-zh-v1.5",
        "onnx_id": "Xenova/bge-small-zh-v1.5",
        "dim": 512,
        "pooling": "cls",
        "query_prefix": "",
        "passage_prefix": "",
        "theta": 0.38,
        "tau": 0.06,
    },
    "multilingual": {
        "model_id": "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2",
        "onnx_id": "Xenova/paraphrase-multilingual-MiniLM-L12-v2",
        "dim": 384,
        "pooling": "mean",
        "query_prefix": "",
        "passage_prefix": "",
        "theta": 0.42,
        "tau": 0.06,
    },
}

ZH_STOPWORDS = frozenset(
    {
        "这个", "那个", "什么", "怎么", "为什么", "不是", "没有", "可以", "就是", "还是",
        "一个", "一下", "一样", "一直", "已经", "自己", "我们", "你们", "他们", "它们",
        "这么", "那么", "觉得", "感觉", "知道", "看到", "出来", "起来", "进去",
        "真的", "真是", "其实", "而且", "因为", "所以", "如果", "但是", "然后", "或者",
        "视频", "弹幕", "里面", "后面", "前面", "上面", "下面", "今天", "现在", "时候",
        "这里", "那里", "这种", "那种", "有点", "一些", "一点", "完全", "居然", "竟然",
        "哈哈哈", "哈哈", "正在", "应该", "可能", "不会", "不能", "不要", "只是", "还有",
        "半夜", "刷到", "一碗", "请问", "看到", "大师级", "顶级", "天气",
    }
)
_ZH_STOPWORDS = ZH_STOPWORDS

EN_STOPWORDS = frozenset(
    {
        "the", "and", "for", "that", "this", "with", "you", "are", "was", "were",
        "have", "has", "had", "not", "but", "what", "when", "where", "who", "why",
        "how", "from", "they", "them", "their", "there", "here", "just", "like",
        "about", "into", "out", "can", "will", "would", "could", "should", "been",
        "very", "much", "more", "some", "any", "all", "one", "two", "watching", "first",
    }
)
_EN_STOPWORDS = EN_STOPWORDS

_ZH_ALLOWED_POS = frozenset({"n", "nr", "ns", "nt", "nz", "vn", "an", "s"})
_SEMANTIC_TOKEN_POS = frozenset({"n", "nr", "ns", "nt", "nz", "vn", "v", "vd", "a", "ad", "an", "i", "l"})

# Fine-grained Affective Ontology grounded in:
# 1. GoEmotions (Demszky et al., Google Research, ACL 2020 — 27 fine-grained comment emotions)
# 2. Cowen & Keltner (PNAS 2017 — 27 video-evoked emotions)
# 3. DLUT Chinese Emotion Ontology (大连理工大学中文情感词汇本体库 — 7 classes / 21 subcategories)
# Every entry is strictly an emotional/affective state — never a subject-matter noun or entity cluster.
_ZH_FACETS = (
    {
        "label": "欢乐爆笑",
        "description": "被逗乐大笑、玩梗开心或忍俊不禁（GoEmotions: Amusement/Joy · DLUT: PA快乐）",
        "triggers": (
            "笑死", "哈哈", "没绷住", "绷不住", "难绷", "气笑", "笑炸",
            "笑疯", "2333", "hhh", "好笑", "乐死", "笑不行", "憋不住", "笑喘", "doge", "狗头", "滑稽",
        ),
    },
    {
        "label": "敬佩赞叹",
        "description": "由衷佩服实力、惊叹高超手艺或夸赞神仙水准（GoEmotions: Admiration · DLUT: PH赞扬/PD尊敬）",
        "triggers": (
            "厉害", "牛逼", "太强", "天才", "细节", "精致", "手搓",
            "天花板", "666", "全能", "神了", "绝了", "顶级", "大师", "大厨", "厨神", "手艺", "刀工", "火候", "人才",
        ),
    },
    {
        "label": "震惊意外",
        "description": "出乎意料、反差震撼或感到不可思议（GoEmotions: Surprise · DLUT: PC惊奇）",
        "triggers": (
            "卧槽", "我去", "居然", "竟然", "没想到", "离谱", "震惊",
            "起猛了", "不可思议", "恍惚", "这么大", "分不清", "以为",
        ),
    },
    {
        "label": "喜爱治愈",
        "description": "觉得可爱温馨、内心放松治愈或心生喜爱（GoEmotions: Love · DLUT: PB喜爱/PE安心）",
        "triggers": (
            "可爱", "喜欢", "好乖", "爱了", "治愈", "幸福", "太酷",
            "羡慕", "好看", "宝宝", "乖乖", "好听", "豪庭", "贴贴", "萌化",
        ),
    },
    {
        "label": "感动致敬",
        "description": "热泪盈眶、感恩善举或致以敬意与祝福（GoEmotions: Gratitude/Caring · DLUT: PD尊敬/PK祝愿）",
        "triggers": (
            "感动", "泪目", "破防", "哭了", "暖心", "好心人", "功德",
            "谢谢", "感谢", "加油", "致敬", "善良", "豪人", "伟大",
        ),
    },
    {
        "label": "兴奋高能",
        "description": "热血沸腾、期待高潮名场面或情绪高涨（GoEmotions: Excitement · Cowen & Keltner: Excitement）",
        "triggers": (
            "高能", "燃起来", "起飞", "刺激", "过瘾", "炸裂", "名场面", "沸腾", "太爽",
        ),
    },
    {
        "label": "怀旧感慨",
        "description": "触景生情、追忆青春往事或感慨时光（Cowen & Keltner: Nostalgia · DLUT: NI思念）",
        "triggers": (
            "爷青回", "梦开始的地方", "回忆", "童年", "考古", "怀念", "时代眼泪", "泪奔", "故事的开始",
        ),
    },
    {
        "label": "顿悟认同",
        "description": "恍然大悟、听懂受教或深表赞同（GoEmotions: Realization/Approval · DLUT: PG相信）",
        "triggers": (
            "原来如此", "悟了", "懂了", "恍然大悟", "太清楚", "省流",
            "太好用了", "学到了", "学废了", "确实", "没毛病", "一针见血", "真实",
        ),
    },
    {
        "label": "好奇疑惑",
        "description": "心生好奇、不解追问或请教原因做法（GoEmotions: Curiosity/Confusion · DLUT: NM怀疑）",
        "triggers": (
            "为什么", "怎么", "请问", "求问", "哪里", "是不是", "难道",
            "没看懂", "啥意思", "区别", "配方", "教程", "几勺", "？？",
        ),
    },
    {
        "label": "渴望向往",
        "description": "强烈渴望拥有、看馋向往或心动期待（GoEmotions: Desire · Cowen & Keltner: Craving）",
        "triggers": (
            "看饿", "饿了", "好吃", "好喝", "想吃", "流口水", "咽口水",
            "深夜放毒", "下饭", "太馋", "馋了", "想住", "想要", "想拥有",
        ),
    },
    {
        "label": "紧张担忧",
        "description": "替人捏把汗、紧张害怕或担心安危（GoEmotions: Fear/Nervousness · DLUT: NC慌张/NG恐惧）",
        "triggers": (
            "害怕", "吓死", "紧张", "慌了", "危险", "恐怖", "恐惧", "汗流浃背", "窒息", "救命",
        ),
    },
    {
        "label": "伤感惋惜",
        "description": "心疼难过、遗憾叹息或失望低落（GoEmotions: Sadness/Disappointment · DLUT: NB悲伤/NJ失望）",
        "triggers": (
            "难过", "心疼", "可惜", "遗憾", "扎心", "叹气", "失望", "意难平", "悲哀",
        ),
    },
    {
        "label": "不满吐槽",
        "description": "反感嫌弃、气愤批评或无语吐槽（GoEmotions: Disapproval/Annoyance/Anger · DLUT: NK贬责/NA愤怒）",
        "triggers": (
            "无语", "气死", "吐槽", "嫌弃", "拉胯", "不讲究", "浪费",
            "差评", "糊弄", "素质", "扒拉", "划拉", "洗脚", "就这",
        ),
    },
)

_EN_FACETS = (
    {
        "label": "Amusement",
        "description": "Laughter, funny reactions, and playful humor (GoEmotions: amusement/joy)",
        "triggers": ("lmao", "lol", "haha", "hilarious", "dead", "rofl", "funny", "kekw"),
    },
    {
        "label": "Admiration & Awe",
        "description": "Amazement at skill, craftsmanship, or standout talent (GoEmotions: admiration/pride)",
        "triggers": ("insane", "pog", "goat", "clutch", "amazing", "masterpiece", "genius", "skill", "chef"),
    },
    {
        "label": "Surprise & Shock",
        "description": "Startled reactions, plot twists, or disbelief (GoEmotions: surprise)",
        "triggers": ("holy", "wtf", "crazy", "unreal", "wow", "no way", "unexpected"),
    },
    {
        "label": "Love & Wholesome",
        "description": "Warmth, affection, adoration, and comfort (GoEmotions: love/caring)",
        "triggers": ("wholesome", "much love", "love", "cute", "sweet", "adorable", "blessed"),
    },
    {
        "label": "Gratitude & Moved",
        "description": "Thankfulness, deep empathy, or being emotionally moved (GoEmotions: gratitude)",
        "triggers": ("thank", "thanks", "appreciate", "respect", "tears", "crying", "chills"),
    },
    {
        "label": "Curiosity & Confusion",
        "description": "Puzzlement, curiosity, or asking how/why something works (GoEmotions: curiosity/confusion)",
        "triggers": ("how did", "what is", "what mod", "why did", "where", "anyone know", "shader", "confused", "wait what", "huh", "recipe", "?"),
    },
    {
        "label": "Realization",
        "description": "Sudden understanding, insight, or strong agreement (GoEmotions: realization/approval)",
        "triggers": ("makes sense", "finally get it", "true", "facts", "exactly", "spot on"),
    },
    {
        "label": "Excitement & Hype",
        "description": "High-energy anticipation and enthusiasm (GoEmotions: excitement)",
        "triggers": ("lets go", "hype", "fire", "peak", "cant wait", "pumped"),
    },
    {
        "label": "Desire & Craving",
        "description": "Strong longing, appetite, or wanting something shown (GoEmotions: desire)",
        "triggers": ("mouthwatering", "hungry", "need this", "want this", "craving"),
    },
    {
        "label": "Disapproval & Critique",
        "description": "Frustration, annoyance, or critical displeasure (GoEmotions: disapproval/annoyance)",
        "triggers": ("terrible", "broken", "unfair", "annoying", "worst", "rigged", "bruh", "awful"),
    },
)

_EMBEDDER_CACHE: dict[str, object] = {}
_EMBEDDER_LOCK = threading.Lock()


_FORBIDDEN_CUSTOM_HEADERS = frozenset(
    {"host", "content-length", "transfer-encoding", "connection", "keep-alive", "upgrade"}
)


def infer_provider_from_key(api_key: str) -> tuple[str, str, str]:
    """根据常见密钥前缀自动推断 (base_url, protocol, default_model)，方便用户只粘密钥即用。"""
    k = (api_key or "").strip()
    if k.startswith("sk-ant-"):
        return ("https://api.anthropic.com/v1", "anthropic", "claude-3-5-haiku-latest")
    if k.startswith("AIza"):
        return ("https://generativelanguage.googleapis.com/v1beta/openai", "openai", "gemini-2.5-flash")
    if k.startswith("hf_"):
        return ("https://router.huggingface.co/v1", "openai", "Qwen/Qwen2.5-7B-Instruct")
    if k.startswith("gsk_"):
        return ("https://api.groq.com/openai/v1", "openai", "llama-3.3-70b-versatile")
    if k.startswith("sk-or-"):
        return ("https://openrouter.ai/api/v1", "openai", "qwen/qwen-2.5-7b-instruct")
    if k.startswith("fw_"):
        return (
            "https://api.fireworks.ai/inference/v1",
            "openai",
            "accounts/fireworks/models/qwen2p5-7b-instruct",
        )
    if k.startswith("csk-"):
        return ("https://api.cerebras.ai/v1", "openai", "llama3.1-8b")
    return ("", "auto", "")


def normalize_modal_key_str(raw_key: str) -> str:
    trimmed = (raw_key or "").strip()
    m = re.match(r"^(wk-[A-Za-z0-9_-]+)[\s.:,/]+(ws-[A-Za-z0-9_-]+)$", trimmed)
    return f"{m.group(1)}.{m.group(2)}" if m else trimmed


def parse_custom_headers(raw: str | dict | None) -> dict[str, str]:
    """解析用户自定义请求头（支持 JSON 对象或每行 'Key: Value'），过滤危险跳段头。"""
    if not raw:
        return {}
    out: dict[str, str] = {}
    if isinstance(raw, dict):
        items = list(raw.items())
    else:
        txt = str(raw).strip()
        if not txt:
            return {}
        if txt.startswith("{"):
            parsed = json.loads(txt)
            if not isinstance(parsed, dict):
                raise ValueError("custom_headers 必须是 JSON 对象或 Key: Value 文本")
            items = list(parsed.items())
        else:
            items = []
            for line in txt.splitlines():
                line = line.strip()
                if not line or ":" not in line:
                    continue
                k, v = line.split(":", 1)
                items.append((k, v))
    for k, v in items:
        ks = str(k).strip()
        vs = str(v).strip()
        if not ks or ks.lower() in _FORBIDDEN_CUSTOM_HEADERS or "\r" in ks or "\n" in ks or "\r" in vs or "\n" in vs:
            continue
        out[ks] = vs
    return out


def validate_external_api_base(url: str) -> str:
    """校验通用外部模型接口地址并拦截内网/云元数据 SSRF 目标（放行 localhost 供 Ollama / LM Studio 使用）。"""
    cleaned = (url or "").strip().rstrip("/")
    parsed = urlparse(cleaned)
    if parsed.scheme not in {"https", "http"} or not parsed.hostname:
        raise ValueError("api_base_url 必须是合法的 http(s) URL")
    host = parsed.hostname.lower()
    allow_lan = os.environ.get("DANMAKUCURVE_ALLOW_LAN_ENDPOINTS", "").strip() in {"1", "true", "yes"}
    if parsed.scheme == "http" and host not in {"localhost", "127.0.0.1"} and not allow_lan:
        raise ValueError("外部 API 地址必须使用 https://（localhost 除外）")
    try:
        ip = ipaddress.ip_address(host)
        if (
            ip.is_link_local
            or ip.is_multicast
            or ip.is_reserved
            or (ip.is_private and host not in {"localhost", "127.0.0.1"} and not allow_lan)
        ):
            raise ValueError("已拦截不可路由或内网私有 API 主机地址")
    except ValueError as exc:
        if "已拦截" in str(exc):
            raise
    return cleaned


def resolve_universal_endpoint(
    api_base_url: str,
    api_key: str,
    model_name: str,
    api_protocol: str = "auto",
    auth_header: str = "auto",
    custom_headers: str | dict | None = None,
) -> dict:
    """将任意服务地址、密钥、协议与请求头统一解析为可直接调用的标准请求描述。"""
    raw_key = normalize_modal_key_str(api_key or "")
    inferred_base, inferred_proto, inferred_model = infer_provider_from_key(raw_key)
    raw_base = (api_base_url or "").strip() or inferred_base
    if not raw_base:
        raise ValueError("请提供接口地址 api_base_url 或可自动识别的 API 密钥")

    base = validate_external_api_base(raw_base)
    parsed = urlparse(base)
    host = (parsed.hostname or "").lower()
    is_local = host in {"localhost", "127.0.0.1"}

    proto = (api_protocol or "auto").strip().lower()
    if proto not in {"auto", "openai", "anthropic", "ollama"}:
        raise ValueError(f"不支持的 api_protocol: {proto!r}")
    if proto == "auto":
        if "anthropic.com" in host or base.endswith("/messages"):
            proto = "anthropic"
        elif base.endswith("/api/chat") or base.endswith("/api/generate"):
            proto = "ollama"
        elif inferred_proto != "auto" and not (api_base_url or "").strip():
            proto = inferred_proto
        else:
            proto = "openai"

    eff_model = (model_name or "").strip() or inferred_model
    if not eff_model:
        eff_model = "claude-3-5-haiku-latest" if proto == "anthropic" else "gpt-4o-mini"

    extra_hdrs = parse_custom_headers(custom_headers)
    if not raw_key and not is_local and not extra_hdrs:
        raise ValueError("调用远程 API 时需提供 api_key 或自定义鉴权请求头（本地 localhost 服务可留空）")

    # Construct chat endpoint & models endpoint cleanly (auto-appending /v1 when bare root host is given)
    path = (parsed.path or "").rstrip("/")
    if proto == "anthropic":
        if base.endswith("/messages"):
            chat_url = base
            root_v1 = base[: -len("/messages")]
        elif path.endswith("/v1"):
            chat_url = f"{base}/messages"
            root_v1 = base
        else:
            chat_url = f"{base}/v1/messages"
            root_v1 = f"{base}/v1"
        models_url = f"{root_v1}/models"
    elif proto == "ollama":
        root = re.sub(r"/api/(?:chat|generate|tags)$", "", base)
        chat_url = f"{root}/api/chat"
        models_url = f"{root}/api/tags"
    else:
        if base.endswith("/chat/completions"):
            chat_url = base
            v1_base = base[: -len("/chat/completions")]
        elif not path:
            v1_base = f"{base}/v1"
            chat_url = f"{v1_base}/chat/completions"
        else:
            v1_base = base
            chat_url = f"{v1_base}/chat/completions"
        models_url = v1_base if v1_base.endswith("/models") else f"{v1_base}/models"

    headers: dict[str, str] = {"Content-Type": "application/json"}
    ah = (auth_header or "auto").strip().lower()
    if raw_key and ah != "none":
        if ah == "x-api-key" or (ah == "auto" and proto == "anthropic"):
            headers["x-api-key"] = raw_key
        elif ah == "api-key" or (ah == "auto" and "openai.azure.com" in host):
            headers["api-key"] = raw_key
        elif ah == "modal" and "." in raw_key and raw_key.startswith("wk-"):
            k_id, k_sec = raw_key.split(".", 1)
            headers["Modal-Key"] = k_id
            headers["Modal-Secret"] = k_sec
        else:
            headers["Authorization"] = f"Bearer {raw_key}"
    if proto == "anthropic":
        headers.setdefault("anthropic-version", "2023-06-01")
    headers.update(extra_hdrs)

    return {
        "protocol": proto,
        "base": base,
        "host": host,
        "is_local": is_local,
        "chat_url": chat_url,
        "models_url": models_url,
        "headers": headers,
        "model": eff_model,
    }


def call_universal_llm(
    *,
    system_prompt: str,
    user_prompt: str,
    api_base_url: str,
    api_key: str,
    model_name: str,
    temperature: float = 0.1,
    api_protocol: str = "auto",
    auth_header: str = "auto",
    custom_headers: str | dict | None = None,
    timeout: int = 45,
) -> str:
    """统一调用任意协议（OpenAI 兼容 / Anthropic Messages / Ollama Native）并返回纯文本回复。"""
    import requests

    spec = resolve_universal_endpoint(
        api_base_url=api_base_url,
        api_key=api_key,
        model_name=model_name,
        api_protocol=api_protocol,
        auth_header=auth_header,
        custom_headers=custom_headers,
    )
    proto = spec["protocol"]
    if proto == "anthropic":
        payload = {
            "model": spec["model"],
            "max_tokens": 2048,
            "temperature": temperature,
            "system": system_prompt,
            "messages": [{"role": "user", "content": user_prompt}],
        }
    elif proto == "ollama":
        payload = {
            "model": spec["model"],
            "stream": False,
            "options": {"temperature": temperature},
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }
    else:
        payload = {
            "model": spec["model"],
            "temperature": temperature,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }

    resp = requests.post(spec["chat_url"], headers=spec["headers"], json=payload, timeout=timeout)
    if resp.status_code >= 400:
        snippet = (resp.text or "")[:200]
        raise RuntimeError(f"External API returned HTTP {resp.status_code}: {snippet}")

    body = resp.json()
    if proto == "anthropic":
        blocks = body.get("content") or []
        texts = [str(b.get("text") or "") for b in blocks if isinstance(b, dict)]
        return "".join(texts).strip()
    if proto == "ollama" and isinstance(body.get("message"), dict):
        return str(body["message"].get("content") or "").strip()
    return str(body["choices"][0]["message"]["content"] or "").strip()


def list_universal_models(
    *,
    api_base_url: str,
    api_key: str,
    api_protocol: str = "auto",
    auth_header: str = "auto",
    custom_headers: str | dict | None = None,
    timeout: int = 15,
) -> list[str]:
    """统一探测可用模型列表（支持 /v1/models、Anthropic /v1/models 与本地 Ollama /api/tags 自动回退）。"""
    import requests

    spec = resolve_universal_endpoint(
        api_base_url=api_base_url,
        api_key=api_key,
        model_name="probe",
        api_protocol=api_protocol,
        auth_header=auth_header,
        custom_headers=custom_headers,
    )
    get_headers = {k: v for k, v in spec["headers"].items() if k.lower() != "content-type"}
    resp = requests.get(spec["models_url"], headers=get_headers, timeout=timeout)
    # Local Ollama convenience: if user entered http://localhost:11434 and /v1/models failed, try /api/tags
    if resp.status_code >= 400 and spec["is_local"] and spec["protocol"] == "openai":
        parsed = urlparse(spec["base"])
        ollama_tags = f"{parsed.scheme}://{parsed.netloc}/api/tags"
        alt = requests.get(ollama_tags, headers=get_headers, timeout=timeout)
        if alt.status_code < 400:
            resp = alt
    if resp.status_code >= 400:
        raise RuntimeError(f"Provider returned HTTP {resp.status_code}: {(resp.text or '')[:200]}")

    payload = resp.json()
    raw_list = (
        payload.get("data")
        or payload.get("models")
        or (payload if isinstance(payload, list) else [])
    )
    models = sorted(
        {
            str(item.get("id") or item.get("name") or "").strip()
            for item in raw_list
            if isinstance(item, dict) and (item.get("id") or item.get("name"))
        }
    )
    return models


def _normalize_items(items) -> list[tuple[float, str]]:
    out: list[tuple[float, str]] = []
    for idx, row in enumerate(items or []):
        if isinstance(row, (list, tuple)) and len(row) >= 2:
            sec = float(row[0])
            txt = unicodedata.normalize("NFKC", str(row[1])).strip()
        elif isinstance(row, str):
            sec = float(idx)
            txt = unicodedata.normalize("NFKC", row).strip()
        else:
            continue
        if txt:
            out.append((sec, txt))
    return out


def detect_semantic_lang(texts: list[str], lang: str = "auto") -> str:
    """确定性判定语义路由键 ('zh' -> BGE-zh, 'multilingual' -> E5-multilingual)。

    含日文假名比例 >= 5% 或汉字占比 < 15% 时自动切多语 E5，避免假名与外语误入中文单语模型。
    """
    if lang == "zh":
        return "zh"
    if lang in {"en", "multilingual"}:
        return "multilingual"
    non_spam = [unicodedata.normalize("NFKC", t) for t in texts[:300] if not _SPAM_RE.search(t)]
    sample = " ".join(non_spam or texts[:300])
    compact = re.sub(r"\s+", "", sample)
    if not compact:
        return "zh"
    kana = len(re.findall(r"[\u3040-\u30ff]", compact))
    if (kana / float(len(compact))) >= 0.05:
        return "multilingual"
    cjk = len(re.findall(r"[\u4e00-\u9fff]", compact))
    alnum_cjk = len(re.findall(r"[A-Za-z0-9\u4e00-\u9fff\u3040-\u30ff]", compact))
    if alnum_cjk == 0 or (cjk / float(alnum_cjk)) < 0.15:
        return "multilingual"
    return "zh"


def _detect_lang(texts: list[str], lang: str = "auto") -> str:
    if lang in {"zh", "en"}:
        return lang
    sem_key = detect_semantic_lang(texts, lang="auto")
    return "zh" if sem_key == "zh" else "en"


class _FastEmbedAdapter:
    """线程安全的 FastEmbed ONNX 句向量包装器（在 Colab GPU 环境自动启用 CUDAExecutionProvider）。"""

    def __init__(self, spec_key: str):
        from fastembed import TextEmbedding  # type: ignore

        spec = SEMANTIC_MODEL_SPECS[spec_key]
        self.spec = spec
        self.model_id = spec["model_id"]
        cache_dir = os.environ.get("FASTEMBED_CACHE_PATH") or os.environ.get("HF_HOME") or None
        providers = None
        try:
            import onnxruntime as ort  # type: ignore

            avail = ort.get_available_providers()
            if "CUDAExecutionProvider" in avail:
                providers = ["CUDAExecutionProvider", "CPUExecutionProvider"]
        except Exception:
            providers = None

        kwargs = {}
        if cache_dir:
            kwargs["cache_dir"] = cache_dir
        if providers:
            kwargs["providers"] = providers
        self._model = TextEmbedding(model_name=self.model_id, **kwargs)

    def embed_texts(self, texts: list[str], role: str = "query") -> np.ndarray:
        prefix = self.spec["passage_prefix"] if role == "passage" else self.spec["query_prefix"]
        prepared = [f"{prefix}{unicodedata.normalize('NFKC', t).strip()[:512]}" for t in texts]
        raw_vecs = list(self._model.embed(prepared, batch_size=64))
        mat = np.asarray(raw_vecs, dtype=np.float32)
        if mat.ndim == 1:
            mat = mat.reshape(1, -1)
        norms = np.linalg.norm(mat, axis=1, keepdims=True)
        norms = np.maximum(norms, 1e-12)
        return mat / norms


def _load_fastembed_embedder(spec_key: str):
    if spec_key not in SEMANTIC_MODEL_SPECS:
        raise ValueError(f"非白名单语义模型键: {spec_key!r}")
    with _EMBEDDER_LOCK:
        cached = _EMBEDDER_CACHE.get(spec_key)
        if cached is not None:
            return cached
        inst = _FastEmbedAdapter(spec_key)
        _EMBEDDER_CACHE[spec_key] = inst
        return inst


def _encode_texts_cached(
    texts: list[str],
    *,
    embedder,
    model_id: str,
    prefix: str,
    role: str,
    cache=None,
) -> np.ndarray:
    """结合 SQLite embedding_cache 编码去重文本，命中缓存项零重复推理。"""
    if not texts:
        return np.zeros((0, 1), dtype=np.float32)
    unique_texts = list(dict.fromkeys(texts))
    hit_map: dict[str, np.ndarray] = {}
    if cache is not None and hasattr(cache, "get_embeddings_bulk"):
        hit_map = cache.get_embeddings_bulk(model_id, unique_texts, prefix=prefix)

    misses = [t for t in unique_texts if t not in hit_map]
    if misses:
        miss_mat = embedder.embed_texts(misses, role=role)
        miss_pairs = []
        for idx, t in enumerate(misses):
            vec = np.asarray(miss_mat[idx], dtype=np.float32).reshape(-1)
            norm = float(np.linalg.norm(vec))
            if norm > 0:
                vec = vec / norm
            hit_map[t] = vec
            miss_pairs.append((t, vec))
        if cache is not None and hasattr(cache, "put_embeddings_bulk"):
            cache.put_embeddings_bulk(model_id, miss_pairs, prefix=prefix)

    return np.vstack([hit_map[t] for t in texts]).astype(np.float32)


def _tokenize_for_semantic_nmf(text: str, sem_lang: str) -> list[str]:
    if _SPAM_RE.search(text):
        return []
    if sem_lang == "zh":
        out = []
        for pair in pseg.cut(text):
            w = pair.word.strip()
            if len(w) < 2 or len(w) > 6:
                continue
            if pair.flag not in _SEMANTIC_TOKEN_POS:
                continue
            if not re.search(r"[\u4e00-\u9fff]", w):
                continue
            if w in ZH_STOPWORDS:
                continue
            out.append(w)
        return out
    words = re.findall(r"[A-Za-z]{3,16}|[\u3040-\u30ff\u4e00-\u9fff]{2,8}", text.lower())
    return [w for w in words if w not in EN_STOPWORDS and w not in ZH_STOPWORDS]


def _nmf_factorize(mat: np.ndarray, n_components: int) -> tuple[np.ndarray, np.ndarray]:
    """优先调用 scikit-learn NMF(init='nndsvd', random_state=42)，缺失时回退确定性纯 NumPy NNDSVD 乘法更新。"""
    try:
        from sklearn.decomposition import NMF  # type: ignore

        model = NMF(
            n_components=n_components,
            init="nndsvd",
            random_state=42,
            max_iter=200,
        )
        w_mat = model.fit_transform(mat)
        h_mat = model.components_
        return np.asarray(w_mat, dtype=np.float32), np.asarray(h_mat, dtype=np.float32)
    except ImportError:
        pass

    # 确定性 SVD (NNDSVD) 初始化 + 乘法更新（纯 NumPy 零编译依赖）
    v = np.maximum(np.asarray(mat, dtype=np.float64), 0.0)
    n_rows, n_cols = v.shape
    u, s, vt = np.linalg.svd(v, full_matrices=False)
    w = np.zeros((n_rows, n_components), dtype=np.float64)
    h = np.zeros((n_components, n_cols), dtype=np.float64)
    k_svd = min(n_components, len(s))
    if k_svd > 0:
        w[:, 0] = np.sqrt(s[0]) * np.abs(u[:, 0])
        h[0, :] = np.sqrt(s[0]) * np.abs(vt[0, :])
    for j in range(1, k_svd):
        x = u[:, j]
        y = vt[j, :]
        xp, xn = np.maximum(x, 0.0), np.abs(np.minimum(x, 0.0))
        yp, yn = np.maximum(y, 0.0), np.abs(np.minimum(y, 0.0))
        mp = np.linalg.norm(xp) * np.linalg.norm(yp)
        mn = np.linalg.norm(xn) * np.linalg.norm(yn)
        if mp >= mn and mp > 1e-12:
            w[:, j] = np.sqrt(s[j] * mp) * (xp / max(np.linalg.norm(xp), 1e-12))
            h[j, :] = np.sqrt(s[j] * mp) * (yp / max(np.linalg.norm(yp), 1e-12))
        elif mn > 1e-12:
            w[:, j] = np.sqrt(s[j] * mn) * (xn / max(np.linalg.norm(xn), 1e-12))
            h[j, :] = np.sqrt(s[j] * mn) * (yn / max(np.linalg.norm(yn), 1e-12))
    rng = np.random.default_rng(42)
    w = np.where(w > 1e-8, w, rng.uniform(1e-4, 1e-2, size=w.shape))
    h = np.where(h > 1e-8, h, rng.uniform(1e-4, 1e-2, size=h.shape))
    eps = 1e-12
    for _ in range(120):
        h *= (w.T @ v) / (w.T @ w @ h + eps)
        w *= (v @ h.T) / (w @ (h @ h.T) + eps)
    return w.astype(np.float32), h.astype(np.float32)


def _discover_candidates_semantic(
    texts: list[str],
    sem_lang: str,
    max_categories: int,
    *,
    embedder,
    cache=None,
) -> list[dict]:
    """零样本句向量情感本体对齐（Zero-Shot Affective Prototype Selection）：
    在 GoEmotions × Cowen & Keltner × 大连理工情感本体候选空间中，用句向量余弦亲和度选出本视频最显著的纯情绪维度。
    """
    spec = SEMANTIC_MODEL_SPECS[sem_lang]
    model_id = getattr(embedder, "model_id", spec["model_id"])
    ui_lang = "zh" if sem_lang == "zh" else "en"
    facets = _ZH_FACETS if ui_lang == "zh" else _EN_FACETS
    theta = float(spec["theta"])

    clean_docs = []
    seen_docs = set()
    for t in texts:
        if _SPAM_RE.search(t) or t in seen_docs:
            continue
        seen_docs.add(t)
        clean_docs.append(t)

    if not clean_docs:
        return []

    # 1. 将全量非重复弹幕以 query 角色编码写入 SQLite 缓存，阶段 2 100% 命中零重算
    all_unique_texts = list(dict.fromkeys(texts))
    all_vecs = _encode_texts_cached(
        all_unique_texts,
        embedder=embedder,
        model_id=model_id,
        prefix=spec["query_prefix"],
        role="query",
        cache=cache,
    )
    vec_by_text = {t: all_vecs[i] for i, t in enumerate(all_unique_texts)}
    doc_vecs = np.vstack([vec_by_text[d] for d in clean_docs])

    # 2. 编码标准细粒度情绪本体原型（passage 角色），杜绝将视频里的实体名词误聚为非情绪标签
    proto_texts = [
        build_prototype_text(f["label"], f["description"], f["triggers"][:10], lang=ui_lang)
        for f in facets
    ]
    proto_vecs = _encode_texts_cached(
        proto_texts,
        embedder=embedder,
        model_id=model_id,
        prefix=spec["passage_prefix"],
        role="passage",
        cache=cache,
    )

    sims = (doc_vecs @ proto_vecs.T).astype(np.float64)
    lower_clean = [d.lower() for d in clean_docs]

    facet_candidates = []
    for f_idx, facet in enumerate(facets):
        f_sims = sims[:, f_idx]
        matched_docs: set[int] = set()
        for d_i in range(len(clean_docs)):
            # 句向量语义超越模型校准阈值 theta 且位居该句最相近情绪，或命中明确情感触发词
            is_top_sem = float(f_sims[d_i]) >= theta and int(np.argmax(sims[d_i])) == f_idx
            has_lex = any(trig.lower() in lower_clean[d_i] for trig in facet["triggers"])
            if is_top_sem or has_lex:
                matched_docs.add(d_i)

        if not matched_docs:
            continue

        # 优先收集本视频真实出现过的情感表达词，不足时用该情绪本体代表词补齐（绝不混入实体名词）
        trigger_hits = []
        for trig in facet["triggers"]:
            t_low = trig.lower()
            cnt = sum(1 for d_i in matched_docs if t_low in lower_clean[d_i])
            if cnt > 0:
                trigger_hits.append((trig, cnt))
        trigger_hits.sort(key=lambda kv: (-kv[1], kv[0]))
        examples = [t for t, _ in trigger_hits[:6]]
        for fallback_t in facet["triggers"]:
            if len(examples) >= 5:
                break
            if fallback_t not in examples:
                examples.append(fallback_t)

        sem_mass = float(np.maximum(0.0, f_sims[list(matched_docs)] - theta * 0.85).sum())
        facet_candidates.append(
            {
                "label": facet["label"],
                "description": facet["description"],
                "examples": examples[:6],
                "docs": matched_docs,
                "sem_mass": sem_mass,
            }
        )

    target_k = max(1, max_categories - 1)
    covered: set[int] = set()
    selected: list[dict] = []
    remaining = list(facet_candidates)

    while remaining and len(selected) < target_k:
        best_idx = -1
        best_score = -1.0
        for idx, cand in enumerate(remaining):
            new_hits = len(cand["docs"] - covered)
            score = new_hits * 1.0 + len(cand["docs"]) * 0.25 + cand["sem_mass"] * 0.35
            if score > best_score:
                best_score = score
                best_idx = idx
        if best_idx < 0 or best_score <= 0:
            break
        picked = remaining.pop(best_idx)
        if len(picked["docs"] - covered) == 0 and len(selected) >= 2:
            continue
        covered |= picked["docs"]
        selected.append(
            {
                "label": picked["label"],
                "description": picked["description"],
                "examples": picked["examples"],
            }
        )

    return selected[:target_k]


def build_prototype_text(label: str, description: str, examples: list[str] | tuple[str, ...], lang: str = "zh") -> str:
    """按语种构造无语言污染的分类原型描述句，供阶段 2 余弦原型编码使用。"""
    exs = [str(x).strip() for x in (examples or ()) if str(x).strip()]
    if lang == "zh":
        ex_part = f"。代表表达：{', '.join(exs)}" if exs else ""
        desc_part = f"：{description}" if description else ""
        return f"{label}{desc_part}{ex_part}"
    ex_part = f". Examples: {', '.join(exs)}" if exs else ""
    desc_part = f": {description}" if description else ""
    return f"{label}{desc_part}{ex_part}"


def score_corpus_semantic(
    items,
    *,
    taxonomy,
    embedder=None,
    cache=None,
    lang: str = "auto",
) -> list[tuple[float, str, str, dict[str, float]]]:
    """阶段 2：用确认后的分类原型计算温度缩放保序余弦软概率。

    返回 [(sec, text, label, probs_dict), ...]，严格保证 sum(probs) == 1.0 且 argmax(probs) == label。
    """
    norm_items = _normalize_items(items)
    if not norm_items:
        return []

    texts = [txt for _, txt in norm_items]
    sem_lang = detect_semantic_lang(texts, lang=lang)
    ui_lang = "zh" if sem_lang == "zh" else "en"
    spec = SEMANTIC_MODEL_SPECS[sem_lang]

    active_embedder = embedder if embedder is not None else _load_fastembed_embedder(sem_lang)
    model_id = getattr(active_embedder, "model_id", spec["model_id"])
    theta = float(spec["theta"])
    tau = float(spec["tau"])

    all_labels = list(taxonomy.labels)
    default_label = taxonomy.default_label
    active_labels = [lab for lab in all_labels if lab != default_label]
    if not active_labels:
        return [
            (sec, txt, default_label, {lab: (1.0 if lab == default_label else 0.0) for lab in all_labels})
            for sec, txt in norm_items
        ]

    proto_texts = [
        build_prototype_text(
            lab,
            taxonomy.descriptions.get(lab, ""),
            taxonomy.examples.get(lab, ()),
            lang=ui_lang,
        )
        for lab in active_labels
    ]
    proto_vecs = _encode_texts_cached(
        proto_texts,
        embedder=active_embedder,
        model_id=model_id,
        prefix=spec["passage_prefix"],
        role="passage",
        cache=cache,
    )

    non_spam_texts = [txt for _, txt in norm_items if not _SPAM_RE.search(txt)]
    comment_vec_map: dict[str, np.ndarray] = {}
    if non_spam_texts:
        unique_ns = list(dict.fromkeys(non_spam_texts))
        ns_vecs = _encode_texts_cached(
            unique_ns,
            embedder=active_embedder,
            model_id=model_id,
            prefix=spec["query_prefix"],
            role="query",
            cache=cache,
        )
        for idx, t in enumerate(unique_ns):
            comment_vec_map[t] = ns_vecs[idx]

    spam_re = taxonomy.compiled_spam() or _SPAM_RE
    results: list[tuple[float, str, str, dict[str, float]]] = []
    for sec, txt in norm_items:
        if spam_re.search(txt) or txt not in comment_vec_map:
            one_hot = {lab: (1.0 if lab == default_label else 0.0) for lab in all_labels}
            results.append((sec, txt, default_label, one_hot))
            continue

        c_vec = comment_vec_map[txt]
        sims = (proto_vecs @ c_vec).astype(np.float64)
        max_idx = int(np.argmax(sims))
        max_sim = float(sims[max_idx])

        # Softmax over active categories
        scaled = (sims - max_sim) / max(tau, 1e-6)
        exps = np.exp(np.clip(scaled, -50.0, 50.0))
        p_act = exps / max(float(exps.sum()), 1e-12)

        # Logistic margin gate around model-calibrated theta
        logit = max(-40.0, min(40.0, (max_sim - theta) / max(tau, 1e-6)))
        raw_def = 1.0 / (1.0 + math.exp(logit))

        if max_sim < theta:
            chosen_label = default_label
            p_def = max(0.60, raw_def)
            rem = max(0.0, 1.0 - p_def)
            probs_map = {active_labels[i]: float(rem * p_act[i]) for i in range(len(active_labels))}
            probs_map[default_label] = float(p_def)
        else:
            chosen_label = active_labels[max_idx]
            max_p_act = float(p_act[max_idx])
            # Clamp p_def strictly below the winning active probability so argmax(probs) == chosen_label always holds!
            p_def = min(raw_def, 0.40 * max_p_act)
            scale_act = 1.0 - p_def
            probs_map = {active_labels[i]: float(scale_act * p_act[i]) for i in range(len(active_labels))}
            probs_map[default_label] = float(p_def)

        # Final precision normalization to guarantee sum == 1.0
        total_p = sum(probs_map.values())
        if total_p > 0:
            probs_map = {lab: round(probs_map.get(lab, 0.0) / total_p, 6) for lab in all_labels}
            diff = round(1.0 - sum(probs_map.values()), 6)
            probs_map[chosen_label] = round(probs_map[chosen_label] + diff, 6)

        results.append((sec, txt, chosen_label, probs_map))

    return results


def _extract_salient_terms(texts: list[str], lang: str, exclude_substrings: set[str], top_n: int = 10) -> list[tuple[str, set[int]]]:
    """统计语料中高频且具区分度的名词/实体短语及其出现的弹幕下标集合（供离线 rule 引擎使用）。"""
    term_docs: dict[str, set[int]] = {}
    for idx, txt in enumerate(texts):
        if _SPAM_RE.search(txt):
            continue
        if lang == "zh":
            seen_in_doc = set()
            for pair in pseg.cut(txt):
                w = pair.word.strip()
                flag = pair.flag
                if len(w) < 2 or len(w) > 6:
                    continue
                if flag not in _ZH_ALLOWED_POS:
                    continue
                if not re.search(r"[\u4e00-\u9fff]", w):
                    continue
                if w in _ZH_STOPWORDS:
                    continue
                if any(w in ex or ex in w for ex in exclude_substrings if len(ex) >= 2):
                    continue
                seen_in_doc.add(w)
            for w in seen_in_doc:
                term_docs.setdefault(w, set()).add(idx)
        else:
            words = re.findall(r"[A-Za-z]{3,15}", txt.lower())
            for w in set(words):
                if w in _EN_STOPWORDS:
                    continue
                if any(w in ex.lower() for ex in exclude_substrings if len(ex) >= 3):
                    continue
                term_docs.setdefault(w, set()).add(idx)

    min_df = 2 if len(texts) >= 6 else 1
    ranked = [
        (term, docs)
        for term, docs in term_docs.items()
        if len(docs) >= min_df
    ]
    ranked.sort(key=lambda kv: (-len(kv[1]), -len(kv[0]), kv[0]))
    return ranked[:top_n]


def _ensure_unique_first_char(labels: list[str], lang: str) -> list[str]:
    """确保标签名称互不重复且尽量避免首字符完全冲突（兼容本地 LLM 首字 logits）。"""
    used = set()
    used_first = set()
    result = []
    zh_prefixes = ("深层·", "共鸣·", "高能·", "强烈·", "集体·", "瞬间·")
    en_prefixes = ("Deep ", "Strong ", "Shared ", "Sudden ", "Pure ")
    p_idx = 0
    for raw in labels:
        cand = raw.strip()
        if not cand:
            continue
        first_tok = cand[0].lower() if lang == "zh" else cand.split()[0].lower()
        if cand in used or first_tok in used_first:
            prefixes = zh_prefixes if lang == "zh" else en_prefixes
            while p_idx < len(prefixes):
                alt = f"{prefixes[p_idx]}{cand}"
                alt_first = alt[0].lower() if lang == "zh" else alt.split()[0].lower()
                p_idx += 1
                if alt not in used and alt_first not in used_first:
                    cand = alt
                    first_tok = alt_first
                    break
        used.add(cand)
        used_first.add(first_tok)
        result.append(cand)
    return result


def _discover_candidates_offline(
    texts: list[str],
    lang: str,
    max_categories: int,
) -> list[dict]:
    facets = _ZH_FACETS if lang == "zh" else _EN_FACETS
    lower_texts = [t.lower() for t in texts]
    non_spam_indices = {i for i, t in enumerate(texts) if not _SPAM_RE.search(t)}

    facet_candidates = []
    all_matched_triggers: set[str] = set()

    for facet in facets:
        trigger_hits: list[tuple[str, set[int]]] = []
        matched_docs: set[int] = set()
        for trig in facet["triggers"]:
            t_low = trig.lower()
            hits = {
                i
                for i in non_spam_indices
                if t_low in lower_texts[i]
            }
            if hits:
                trigger_hits.append((trig, hits))
                matched_docs |= hits
        if not matched_docs:
            continue
        trigger_hits.sort(key=lambda kv: (-len(kv[1]), kv[0]))
        chosen_examples = [t for t, _ in trigger_hits[:6]]
        if len(chosen_examples) < 3:
            for fallback_t in facet["triggers"]:
                if fallback_t not in chosen_examples:
                    chosen_examples.append(fallback_t)
                if len(chosen_examples) >= 4:
                    break

        all_matched_triggers.update(chosen_examples)
        facet_candidates.append(
            {
                "label": facet["label"],
                "description": facet["description"],
                "examples": chosen_examples[:7],
                "docs": matched_docs,
            }
        )

    target_k = max(1, max_categories - 1)
    covered: set[int] = set()
    selected: list[dict] = []
    remaining = list(facet_candidates)

    while remaining and len(selected) < target_k:
        best_idx = -1
        best_score = -1.0
        for idx, cand in enumerate(remaining):
            new_hits = len(cand["docs"] - covered)
            total_hits = len(cand["docs"])
            score = new_hits * 1.0 + total_hits * 0.25
            if score > best_score:
                best_score = score
                best_idx = idx
        if best_idx < 0 or best_score <= 0:
            break
        picked = remaining.pop(best_idx)
        if len(picked["docs"] - covered) == 0 and len(selected) >= 2:
            continue
        covered |= picked["docs"]
        selected.append(picked)

    if not selected:
        for f in facets[: min(2, target_k)]:
            selected.append(
                {
                    "label": f["label"],
                    "description": f["description"],
                    "examples": list(f["triggers"][:4]),
                    "docs": set(),
                }
            )
    return selected


def _stratified_sample_texts(norm_items: list[tuple[float, str]], max_samples: int = 100) -> list[str]:
    cleaned = [txt for _, txt in norm_items if not _SPAM_RE.search(txt)]
    seen = set()
    unique = []
    for t in cleaned:
        if t not in seen:
            seen.add(t)
            unique.append(t)
    if len(unique) <= max_samples:
        return unique
    step = len(unique) / float(max_samples)
    return [unique[min(int(i * step), len(unique) - 1)] for i in range(max_samples)]


def _discover_candidates_openai(
    norm_items: list[tuple[float, str]],
    title: str | None,
    lang: str,
    max_categories: int,
    api_base_url: str,
    api_key: str,
    model_name: str,
    api_protocol: str = "auto",
    auth_header: str = "auto",
    custom_headers: str | dict | None = None,
) -> tuple[list[dict], str | None]:
    sample_texts = _stratified_sample_texts(norm_items, max_samples=100)
    target_non_default = max(1, max_categories - 1)
    default_hint = "其他" if lang == "zh" else "Other"
    lang_hint = "Simplified Chinese (2-5 chars per label)" if lang == "zh" else "concise English (1-3 words per label)"

    sys_prompt = (
        "You are an affective computing researcher grounded in GoEmotions (ACL 2020), Cowen & Keltner (PNAS 2017), and the DLUT Chinese Emotion Ontology.\n"
        f"Propose {target_non_default} distinct, mutually exclusive FINE-GRAINED EMOTION categories actually evoked in viewers by this video's comments, "
        f"plus 1 neutral/non-emotional fallback category named '{default_hint}' (with is_default=true).\n"
        "STRICT AFFECTIVE-ONLY RULE: Every non-default category MUST be a psychological emotion or affective attitude "
        "(e.g., Amusement/Joy, Admiration/Awe, Surprise/Shock, Love/Wholesome, Gratitude/Moved, Excitement, Nostalgia, Realization, Curiosity/Confusion, Desire/Craving, Tension/Fear, Sadness, Disapproval/Annoyance). "
        "NEVER create subject-matter, entity, country, person, or noun-topic labels (e.g., NEVER '热议美国', '猫咪日常', 'Topic: Politics'), "
        "and NEVER put bare proper nouns or neutral subject words into 'examples' — 'examples' must only contain 4 to 8 literal emotional expressions/phrases from the comments.\n"
        f"Write labels and descriptions in {lang_hint}.\n"
        "Return ONLY a JSON array of objects with keys: label, description, examples (array of strings), is_default (boolean)."
    )
    user_payload = {
        "video_title": title or "",
        "sample_comments": sample_texts,
    }
    raw_content = call_universal_llm(
        system_prompt=sys_prompt,
        user_prompt=json.dumps(user_payload, ensure_ascii=False),
        api_base_url=api_base_url,
        api_key=api_key,
        model_name=model_name,
        temperature=0.2,
        api_protocol=api_protocol,
        auth_header=auth_header,
        custom_headers=custom_headers,
        timeout=45,
    )

    try:
        content = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw_content, flags=re.I | re.S).strip()
        parsed = json.loads(content)
        if isinstance(parsed, dict):
            parsed = next((v for v in parsed.values() if isinstance(v, list)), [])
    except Exception:
        return [], None

    if not isinstance(parsed, list):
        return [], None

    non_default = []
    detected_default = None
    for item in parsed:
        if not isinstance(item, dict):
            continue
        lab = str(item.get("label") or "").strip()
        if not lab:
            continue
        desc = str(item.get("description") or "").strip()
        raw_ex = item.get("examples") or []
        if isinstance(raw_ex, str):
            exs = [s.strip() for s in re.split(r"[,，、;；]+", raw_ex) if s.strip()]
        elif isinstance(raw_ex, list):
            exs = [str(s).strip() for s in raw_ex if s is not None and str(s).strip()]
        else:
            exs = []
        if bool(item.get("is_default")):
            detected_default = lab
            continue
        if exs:
            non_default.append(
                {
                    "label": lab,
                    "description": desc or lab,
                    "examples": exs[:8],
                }
            )
    return non_default[:target_non_default], detected_default


def discover_taxonomy(
    items,
    *,
    title: str | None = None,
    max_categories: int = 5,
    engine: str | None = None,
    backend: str = "rule",
    api_base_url: str | None = None,
    api_key: str | None = None,
    model_name: str | None = None,
    api_protocol: str = "auto",
    auth_header: str = "auto",
    custom_headers: str | dict | None = None,
    lang: str = "auto",
    embedder=None,
    cache=None,
) -> dict:
    """从语料自动探测候选情绪/主题分类并返回可直接预览、微调与复用的分类体系字典。

    支持 engine='auto' | 'semantic' | 'rule' | 'openai'（兼容旧调用方传 backend=...）。
    """
    if isinstance(max_categories, bool) or not isinstance(max_categories, int) or not (2 <= max_categories <= 10):
        raise ValueError("max_categories 必须为 2 到 10 之间的整数")

    norm_items = _normalize_items(items)
    if not norm_items:
        raise ValueError("输入语料为空，无法自动探测分类")

    texts = [txt for _, txt in norm_items]
    sem_lang = detect_semantic_lang(texts, lang=lang)
    resolved_lang = "zh" if sem_lang == "zh" else "en"
    default_label = "其他" if resolved_lang == "zh" else "Other"
    default_desc = (
        "日常打卡、中性陈述或未归入以上维度的弹幕"
        if resolved_lang == "zh"
        else "Neutral remarks, check-ins, or comments outside active categories"
    )

    chosen_mode = (engine if engine is not None else backend or "rule").strip().lower()
    if chosen_mode not in {"auto", "semantic", "rule", "openai", "hf", "vllm"}:
        raise ValueError(f"不支持的探测引擎: {chosen_mode!r}")

    selected_non_default: list[dict] = []
    engine_used = "rule"
    embedding_model_id: str | None = None
    active_embedder = embedder

    if chosen_mode == "openai":
        llm_cats, llm_default = _discover_candidates_openai(
            norm_items=norm_items,
            title=title,
            lang=resolved_lang,
            max_categories=max_categories,
            api_base_url=api_base_url or "",
            api_key=api_key or "",
            model_name=model_name or "",
            api_protocol=api_protocol,
            auth_header=auth_header,
            custom_headers=custom_headers,
        )
        if llm_cats:
            selected_non_default = llm_cats
            if llm_default:
                default_label = llm_default
            engine_used = "openai"

    elif chosen_mode in {"auto", "semantic"}:
        try:
            if active_embedder is None:
                active_embedder = _load_fastembed_embedder(sem_lang)
            sem_cats = _discover_candidates_semantic(
                texts=texts,
                sem_lang=sem_lang,
                max_categories=max_categories,
                embedder=active_embedder,
                cache=cache,
            )
            if sem_cats:
                selected_non_default = sem_cats
                engine_used = "semantic"
                embedding_model_id = getattr(
                    active_embedder, "model_id", SEMANTIC_MODEL_SPECS[sem_lang]["model_id"]
                )
        except (ImportError, OSError, RuntimeError) as exc:
            if chosen_mode == "semantic":
                raise RuntimeError(
                    f"语义探测引擎 (fastembed) 未就绪: {exc}。请运行 pip install \"danmakucurve[discover]\" 安装轻量句向量支持。"
                ) from exc
            active_embedder = None

    if not selected_non_default:
        selected_non_default = _discover_candidates_offline(
            texts=texts,
            lang=resolved_lang,
            max_categories=max_categories,
        )
        engine_used = "openai" if engine_used == "openai" else "rule"

    raw_names = [c["label"] for c in selected_non_default] + [default_label]
    unique_names = _ensure_unique_first_char(raw_names, resolved_lang)
    resolved_default = unique_names[-1]

    labels_spec = []
    keyword_rules = {}
    cat_specs = []
    for idx, cand in enumerate(selected_non_default):
        lab = unique_names[idx]
        color = DEFAULT_PALETTE[idx % len(DEFAULT_PALETTE)]
        exs = [str(x).strip() for x in cand.get("examples", []) if str(x).strip()]
        desc = str(cand.get("description") or "").strip()
        proto = build_prototype_text(lab, desc, exs, lang=resolved_lang)
        labels_spec.append(
            {
                "name": lab,
                "description": desc,
                "examples": exs,
                "color": color,
            }
        )
        if exs:
            keyword_rules[lab] = [re.escape(w) for w in exs]
        cat_specs.append(
            {
                "label": lab,
                "description": desc,
                "examples": exs,
                "prototype_text": proto,
                "color": color,
                "is_default": False,
            }
        )

    labels_spec.append(
        {
            "name": resolved_default,
            "description": default_desc,
            "examples": [],
            "color": DEFAULT_NEUTRAL_COLOR,
        }
    )
    cat_specs.append(
        {
            "label": resolved_default,
            "description": default_desc,
            "examples": [],
            "prototype_text": build_prototype_text(resolved_default, default_desc, (), lang=resolved_lang),
            "color": DEFAULT_NEUTRAL_COLOR,
            "is_default": True,
        }
    )

    tax_desc = (
        f"基于《{title}》弹幕自动探测生成的分类体系"
        if title and resolved_lang == "zh"
        else (
            f"Auto-discovered taxonomy for '{title}'"
            if title
            else (
                "基于当前语料自动探测生成的分类体系"
                if resolved_lang == "zh"
                else "Auto-discovered corpus taxonomy"
            )
        )
    )
    tax = taxonomy_from_dict(
        {
            "name": "discovered_taxonomy",
            "description": tax_desc,
            "default_label": resolved_default,
            "use_dutir": False,
            "labels": labels_spec,
            "spam_pattern": SHARED_SPAM_REGEX,
            "keyword_rules": keyword_rules,
        }
    )

    # 预估命中统计：若本轮使用 semantic 引擎则直接用原型余弦统计命中数，保证阶段 1 与阶段 2 一致！
    if engine_used == "semantic" and active_embedder is not None:
        scored_preview = score_corpus_semantic(
            norm_items,
            taxonomy=tax,
            embedder=active_embedder,
            cache=cache,
            lang=sem_lang,
        )
        preview_labeled = [(sec, txt, lab) for sec, txt, lab, _ in scored_preview]
    else:
        preview_labeled = label_all(norm_items, taxonomy=tax)

    total_count = len(preview_labeled)
    counts = Counter(lab for _, _, lab in preview_labeled)
    quotes_by_label: dict[str, list[str]] = {lab: [] for lab in tax.labels}
    seen_quotes: set[str] = set()
    for _, txt, lab in preview_labeled:
        if _SPAM_RE.search(txt) or txt in seen_quotes:
            continue
        if len(quotes_by_label[lab]) < 3:
            quotes_by_label[lab].append(txt)
            seen_quotes.add(txt)

    categories_out = []
    for spec_row in cat_specs:
        lab = spec_row["label"]
        cnt = counts.get(lab, 0)
        categories_out.append(
            {
                "label": lab,
                "description": spec_row["description"],
                "examples": spec_row["examples"],
                "prototype_text": spec_row["prototype_text"],
                "color": spec_row["color"],
                "estimated_hits": cnt,
                "estimated_ratio": round(cnt / total_count, 4) if total_count > 0 else 0.0,
                "sample_quotes": quotes_by_label.get(lab, []),
                "is_default": spec_row["is_default"],
            }
        )

    non_spam_unique = len({txt for txt in texts if not _SPAM_RE.search(txt)})
    return {
        "name": tax.name,
        "description": tax.description,
        "lang": resolved_lang,
        "semantic_lang": sem_lang,
        "engine": engine_used,
        "embedding_model": embedding_model_id,
        "sample_size": non_spam_unique,
        "total_comments": total_count,
        "default_label": resolved_default,
        "categories": categories_out,
        "unmatched_quotes": quotes_by_label.get(resolved_default, []),
        "taxonomy": tax.to_dict(),
        "yaml": tax.to_yaml(),
    }
