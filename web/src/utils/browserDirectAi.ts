import type {
  AnalyzeResponse,
  CustomTaxonomyRow,
  DiscoverResponse,
  DiscoveredCategoryItem,
  TaxonomyPreset,
} from "../types";
import { rescoreDemoSnapshot } from "./clientCustomScore";
import { FLEXOKI_NEUTRAL_LIGHT, FLEXOKI_SERIES_LIGHT } from "../lib/palette";

export interface RawDanmakuItem {
  video_sec: number;
  text: string;
}

const PALETTE = [...FLEXOKI_SERIES_LIGHT, FLEXOKI_NEUTRAL_LIGHT];

function formatMmSs(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

/**
 * Parse Bilibili/Niconico XML, CSV, JSON, or JSONL directly in the browser
 * (zero dependencies, rejects XML DTD/ENTITY declarations matching Python security rules).
 */
export async function parseUploadedDanmakuFile(file: File): Promise<RawDanmakuItem[]> {
  const raw = await file.text();
  const name = file.name.toLowerCase();

  if (name.endsWith(".xml") || raw.trimStart().startsWith("<")) {
    const head = raw.slice(0, 4096).toUpperCase();
    if (head.includes("<!DOCTYPE") || head.includes("<!ENTITY")) {
      throw new Error("XML DTD / ENTITY declarations are rejected for security.");
    }
    const doc = new DOMParser().parseFromString(raw, "text/xml");
    const items: RawDanmakuItem[] = [];
    // Bilibili <d p="12.34,...">text</d>
    const dNodes = Array.from(doc.getElementsByTagName("d"));
    for (const node of dNodes) {
      const p = node.getAttribute("p") || "";
      const sec = Number(p.split(",")[0]);
      const text = (node.textContent || "").trim();
      if (Number.isFinite(sec) && sec >= 0 && text) {
        items.push({ video_sec: sec, text });
      }
    }
    if (items.length > 0) return items.sort((a, b) => a.video_sec - b.video_sec);
    // Niconico <chat vpos="1234">text</chat> (vpos is 1/100 sec)
    const chatNodes = Array.from(doc.getElementsByTagName("chat"));
    for (const node of chatNodes) {
      const vpos = Number(node.getAttribute("vpos") || "0");
      const text = (node.textContent || "").trim();
      if (Number.isFinite(vpos) && text) {
        items.push({ video_sec: Math.max(0, vpos / 100), text });
      }
    }
    return items.sort((a, b) => a.video_sec - b.video_sec);
  }

  if (name.endsWith(".json")) {
    const parsed = JSON.parse(raw);
    const arr = Array.isArray(parsed) ? parsed : parsed.comments || parsed.data || [];
    const items: RawDanmakuItem[] = [];
    for (const row of arr) {
      if (!row || typeof row !== "object") continue;
      const sec = Number(row.video_sec ?? row.time ?? row.sec ?? row.offset ?? 0);
      const text = String(row.text ?? row.content ?? row.message ?? "").trim();
      if (Number.isFinite(sec) && text) items.push({ video_sec: Math.max(0, sec), text });
    }
    return items.sort((a, b) => a.video_sec - b.video_sec);
  }

  if (name.endsWith(".jsonl") || name.endsWith(".ndjson")) {
    const items: RawDanmakuItem[] = [];
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const row = JSON.parse(trimmed);
      const sec = Number(row.video_sec ?? row.time ?? row.sec ?? 0);
      const text = String(row.text ?? row.content ?? "").trim();
      if (Number.isFinite(sec) && text) items.push({ video_sec: Math.max(0, sec), text });
    }
    return items.sort((a, b) => a.video_sec - b.video_sec);
  }

  // CSV fallback
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];
  const header = lines[0].split(",").map((h) => h.trim().toLowerCase());
  const hasHeader =
    header.some((h) => ["video_sec", "time", "sec", "timestamp"].includes(h)) ||
    Number.isNaN(Number(header[0]));
  const secIdx = Math.max(
    0,
    header.findIndex((h) => ["video_sec", "time", "sec", "timestamp"].includes(h))
  );
  const txtIdx =
    header.findIndex((h) => ["text", "content", "comment", "danmaku", "message"].includes(h)) >= 0
      ? header.findIndex((h) => ["text", "content", "comment", "danmaku", "message"].includes(h))
      : Math.min(1, Math.max(0, header.length - 1));

  const items: RawDanmakuItem[] = [];
  for (let i = hasHeader ? 1 : 0; i < lines.length; i++) {
    const cols = lines[i].split(",");
    if (cols.length < 2) continue;
    const sec = Number(cols[secIdx]?.trim());
    const text = cols
      .slice(txtIdx)
      .join(",")
      .trim()
      .replace(/^"(.*)"$/, "$1");
    if (Number.isFinite(sec) && text) {
      items.push({ video_sec: Math.max(0, sec), text });
    }
  }
  return items.sort((a, b) => a.video_sec - b.video_sec);
}

/**
 * Build a base AnalyzeResponse shell from raw (video_sec, text) items so it can be scored
 * by either lexicon rules (`rescoreDemoSnapshot`) or direct OpenAI/Serverless GPU calls.
 */
export function buildBaseAnalyzeShell(
  items: RawDanmakuItem[],
  title: string,
  binMode: "auto" | "custom",
  customBinSec: number,
  relativeProgress: boolean
): AnalyzeResponse {
  if (items.length === 0) {
    throw new Error("未解析到有效弹幕或评论内容 / No valid comments found");
  }
  const maxSec = Math.max(10, ...items.map((c) => c.video_sec));
  const autoBin =
    maxSec <= 120 ? 5 : maxSec <= 600 ? 10 : maxSec <= 1800 ? 20 : maxSec <= 3600 ? 30 : 60;
  const binSec = binMode === "custom" && customBinSec >= 1 ? customBinSec : autoBin;
  const nBins = Math.max(1, Math.min(240, Math.ceil((maxSec + 0.001) / binSec)));

  const starts = Array.from({ length: nBins }, (_, i) => i * binSec);
  const axisLabels = starts.map((st, i) =>
    relativeProgress ? `${Math.round(((i + 0.5) / nBins) * 100)}%` : formatMmSs(st)
  );

  const comments = items.map((it, idx) => {
    const bIdx = Math.min(nBins - 1, Math.max(0, Math.floor(it.video_sec / binSec)));
    return {
      index: idx,
      sec: Number(it.video_sec.toFixed(2)),
      time_str: formatMmSs(it.video_sec),
      bin_index: bIdx,
      text: it.text,
      label: "无感",
    };
  });

  return {
    meta: {
      title,
      source_type: "upload",
      source_ref: title,
      source_format: "local",
      total: comments.length,
      duration_sec: maxSec,
      duration_str: formatMmSs(maxSec),
      bin_sec: binSec,
      auto_bin: binMode === "auto",
      relative_progress: relativeProgress,
      backend: "rule",
      model_name: "browser-lexicon",
      elapsed_sec: 0.01,
      taxonomy: {
        id: "zh_danmaku_5",
        name: "zh_danmaku_5",
        labels: ["开心", "惊讶", "感动", "愤怒", "无感"],
        default_label: "无感",
        colors: {
          开心: "#8e6a00",
          惊讶: "#1d7870",
          感动: "#205ea6",
          愤怒: "#af3029",
          无感: "#878580",
        },
      },
    },
    timeline: {
      n_bins: nBins,
      axis_labels: axisLabels,
      starts,
      totals: new Array(nBins).fill(0),
      counts: {},
      proportions: {},
      bin_samples: Array.from({ length: nBins }, () => []),
    },
    peaks: [],
    summary_markdown: "",
    sparsity: {
      n_bins: nBins,
      total_items: comments.length,
      mean_per_bin: Number((comments.length / nBins).toFixed(2)),
      non_empty_ratio: 1,
      is_sparse: comments.length < 20,
      warnings: [],
    },
    distribution: [],
    comments,
    manifest: { mode: "browser" },
  };
}

export function presetToCustomRows(preset: TaxonomyPreset): CustomTaxonomyRow[] {
  return preset.labels.map((lab: string) => ({
    label: lab,
    description: preset.descriptions[lab] || "",
    examples: (preset.examples[lab] || []).join(", "),
    color: preset.colors[lab] || FLEXOKI_NEUTRAL_LIGHT,
    is_default: lab === preset.default_label,
  }));
}

export type ApiProtocol = "auto" | "openai" | "anthropic" | "ollama";
export type AuthHeaderStyle = "auto" | "bearer" | "x-api-key" | "api-key" | "modal" | "none";

export interface UniversalEndpointOptions {
  protocol?: ApiProtocol;
  authHeader?: AuthHeaderStyle;
  customHeaders?: string;
}

export function inferFromApiKey(rawKey: string): {
  baseUrl: string;
  protocol: ApiProtocol;
  defaultModel: string;
  providerLabel: string;
} | null {
  const k = rawKey.trim();
  if (!k) return null;
  if (k.startsWith("sk-ant-")) {
    return {
      baseUrl: "https://api.anthropic.com/v1",
      protocol: "anthropic",
      defaultModel: "claude-3-5-haiku-latest",
      providerLabel: "Anthropic Claude",
    };
  }
  if (k.startsWith("AIza")) {
    return {
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
      protocol: "openai",
      defaultModel: "gemini-2.5-flash",
      providerLabel: "Google Gemini",
    };
  }
  if (k.startsWith("hf_")) {
    return {
      baseUrl: "https://router.huggingface.co/v1",
      protocol: "openai",
      defaultModel: "Qwen/Qwen2.5-7B-Instruct",
      providerLabel: "Hugging Face",
    };
  }
  if (k.startsWith("gsk_")) {
    return {
      baseUrl: "https://api.groq.com/openai/v1",
      protocol: "openai",
      defaultModel: "llama-3.3-70b-versatile",
      providerLabel: "Groq",
    };
  }
  if (k.startsWith("sk-or-")) {
    return {
      baseUrl: "https://openrouter.ai/api/v1",
      protocol: "openai",
      defaultModel: "qwen/qwen-2.5-7b-instruct",
      providerLabel: "OpenRouter",
    };
  }
  if (k.startsWith("fw_")) {
    return {
      baseUrl: "https://api.fireworks.ai/inference/v1",
      protocol: "openai",
      defaultModel: "accounts/fireworks/models/qwen2p5-7b-instruct",
      providerLabel: "Fireworks AI",
    };
  }
  if (k.startsWith("csk-")) {
    return {
      baseUrl: "https://api.cerebras.ai/v1",
      protocol: "openai",
      defaultModel: "llama3.1-8b",
      providerLabel: "Cerebras",
    };
  }
  return null;
}

function normalizeModalKey(raw: string): string {
  const trimmed = raw.trim();
  const m = trimmed.match(/^(wk-[A-Za-z0-9_-]+)[\s.:,/]+(ws-[A-Za-z0-9_-]+)$/);
  return m ? `${m[1]}.${m[2]}` : trimmed;
}

function parseCustomHeaderLines(raw?: string): Record<string, string> {
  if (!raw || !raw.trim()) return {};
  const txt = raw.trim();
  const out: Record<string, string> = {};
  if (txt.startsWith("{")) {
    try {
      const obj = JSON.parse(txt);
      if (obj && typeof obj === "object") {
        for (const [k, v] of Object.entries(obj)) {
          if (k.trim()) out[k.trim()] = String(v ?? "").trim();
        }
      }
      return out;
    } catch {
      return out;
    }
  }
  for (const line of txt.split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx <= 0) continue;
    const k = line.slice(0, idx).trim();
    const v = line.slice(idx + 1).trim();
    if (k) out[k] = v;
  }
  return out;
}

export function resolveUniversalBrowserSpec(
  baseUrl: string,
  apiKey: string,
  model: string,
  opts?: UniversalEndpointOptions
) {
  const normKey = normalizeModalKey(apiKey);
  const inferred = inferFromApiKey(normKey);
  const cleanBase = (baseUrl.trim() || inferred?.baseUrl || "").replace(/\/+$/, "");
  if (!cleanBase) {
    throw new Error("请填写服务网址，或粘贴可自动识别的模型密钥");
  }

  let host = "";
  let path = "";
  try {
    const u = new URL(cleanBase);
    host = u.hostname.toLowerCase();
    path = u.pathname.replace(/\/+$/, "");
  } catch {
    host = cleanBase.toLowerCase();
  }

  let proto: "openai" | "anthropic" | "ollama" = "openai";
  const reqProto = opts?.protocol || "auto";
  if (reqProto !== "auto") {
    proto = reqProto;
  } else if (host.includes("anthropic.com") || cleanBase.endsWith("/messages")) {
    proto = "anthropic";
  } else if (cleanBase.endsWith("/api/chat") || cleanBase.endsWith("/api/generate")) {
    proto = "ollama";
  } else if (!baseUrl.trim() && inferred && inferred.protocol !== "auto") {
    proto = inferred.protocol;
  }

  let chatUrl = "";
  let modelsUrl = "";
  if (proto === "anthropic") {
    if (cleanBase.endsWith("/messages")) {
      chatUrl = cleanBase;
      modelsUrl = `${cleanBase.slice(0, -"/messages".length)}/models`;
    } else if (path.endsWith("/v1")) {
      chatUrl = `${cleanBase}/messages`;
      modelsUrl = `${cleanBase}/models`;
    } else {
      chatUrl = `${cleanBase}/v1/messages`;
      modelsUrl = `${cleanBase}/v1/models`;
    }
  } else if (proto === "ollama") {
    const root = cleanBase.replace(/\/api\/(?:chat|generate|tags)$/, "");
    chatUrl = `${root}/api/chat`;
    modelsUrl = `${root}/api/tags`;
  } else {
    if (cleanBase.endsWith("/chat/completions")) {
      chatUrl = cleanBase;
      modelsUrl = `${cleanBase.slice(0, -"/chat/completions".length)}/models`;
    } else if (!path) {
      chatUrl = `${cleanBase}/v1/chat/completions`;
      modelsUrl = `${cleanBase}/v1/models`;
    } else {
      chatUrl = `${cleanBase}/chat/completions`;
      modelsUrl = cleanBase.endsWith("/models") ? cleanBase : `${cleanBase}/models`;
    }
  }

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const ah = opts?.authHeader || "auto";
  if (normKey && ah !== "none") {
    if (ah === "x-api-key" || (ah === "auto" && proto === "anthropic")) {
      headers["x-api-key"] = normKey;
    } else if (ah === "api-key" || (ah === "auto" && host.includes("openai.azure.com"))) {
      headers["api-key"] = normKey;
    } else if (ah === "modal" && normKey.startsWith("wk-") && normKey.includes(".")) {
      const [kid, ksec] = normKey.split(".", 2);
      headers["Modal-Key"] = kid;
      headers["Modal-Secret"] = ksec;
    } else {
      headers.Authorization = `Bearer ${normKey}`;
    }
  }
  if (proto === "anthropic") {
    headers["anthropic-version"] = "2023-06-01";
    headers["anthropic-dangerous-direct-browser-access"] = "true";
  }
  Object.assign(headers, parseCustomHeaderLines(opts?.customHeaders));

  const effModel =
    model.trim() ||
    inferred?.defaultModel ||
    (proto === "anthropic" ? "claude-3-5-haiku-latest" : "deepseek-chat");

  return { proto, cleanBase, host, chatUrl, modelsUrl, headers, effModel };
}

async function callUniversalJson(
  baseUrl: string,
  apiKey: string,
  model: string,
  systemPrompt: string,
  userPrompt: string,
  opts?: UniversalEndpointOptions
): Promise<string> {
  const spec = resolveUniversalBrowserSpec(baseUrl, apiKey, model, opts);
  let bodyObj: Record<string, unknown>;
  if (spec.proto === "anthropic") {
    bodyObj = {
      model: spec.effModel,
      max_tokens: 2048,
      temperature: 0.1,
      system: systemPrompt,
      messages: [{ role: "user", content: userPrompt }],
    };
  } else if (spec.proto === "ollama") {
    bodyObj = {
      model: spec.effModel,
      stream: false,
      options: { temperature: 0.1 },
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    };
  } else {
    bodyObj = {
      model: spec.effModel,
      temperature: 0.1,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    };
  }

  const resp = await fetch(spec.chatUrl, {
    method: "POST",
    headers: spec.headers,
    body: JSON.stringify(bodyObj),
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new Error(`接口请求失败 (HTTP ${resp.status}): ${errText.slice(0, 160)}`);
  }
  const data = await resp.json();
  if (spec.proto === "anthropic") {
    const blocks = Array.isArray(data?.content) ? data.content : [];
    return blocks.map((b: { text?: string }) => String(b?.text || "")).join("").trim();
  }
  if (spec.proto === "ollama" && data?.message) {
    return String(data.message.content || "").trim();
  }
  return String(data?.choices?.[0]?.message?.content || "").trim();
}

function extractJsonArray(raw: string): unknown[] {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : raw).trim();
  const start = candidate.indexOf("[");
  const end = candidate.lastIndexOf("]");
  if (start >= 0 && end > start) {
    return JSON.parse(candidate.slice(start, end + 1));
  }
  const parsed = JSON.parse(candidate);
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === "object") {
    for (const val of Object.values(parsed as Record<string, unknown>)) {
      if (Array.isArray(val)) return val;
    }
  }
  throw new Error("模型未返回有效 JSON 列表");
}

/**
 * Fetch available model IDs directly from an OpenAI-compatible / Serverless GPU endpoint.
 */
export async function fetchModelsDirectFromBrowser(
  baseUrl: string,
  apiKey: string,
  opts?: UniversalEndpointOptions
): Promise<string[]> {
  const spec = resolveUniversalBrowserSpec(baseUrl, apiKey, "probe", opts);
  const getHeaders = { ...spec.headers };
  delete getHeaders["Content-Type"];

  let resp = await fetch(spec.modelsUrl, { method: "GET", headers: getHeaders });
  if (
    !resp.ok &&
    (spec.host === "localhost" || spec.host === "127.0.0.1") &&
    spec.proto === "openai"
  ) {
    try {
      const u = new URL(spec.cleanBase);
      const alt = await fetch(`${u.origin}/api/tags`, { method: "GET", headers: getHeaders });
      if (alt.ok) resp = alt;
    } catch {
      // ignore fallback error
    }
  }
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}`);
  }
  const json = await resp.json();
  const arr = Array.isArray(json?.data)
    ? json.data
    : Array.isArray(json?.models)
    ? json.models
    : Array.isArray(json)
    ? json
    : [];
  return arr
    .map((m: { id?: string; name?: string }) => String(m?.id || m?.name || "").trim())
    .filter(Boolean);
}

/**
 * Stage 1 Dynamic Topic Discovery directly from the browser via ANY Universal Endpoint.
 */
export async function discoverTopicsDirect(
  items: RawDanmakuItem[],
  maxCategories: number,
  baseUrl: string,
  apiKey: string,
  model: string,
  title?: string,
  opts?: UniversalEndpointOptions
): Promise<DiscoverResponse> {
  const isZh = items.slice(0, 40).some((it) => /[\u4e00-\u9fff]/.test(it.text));
  const step = Math.max(1, Math.floor(items.length / 90));
  const sampled = items
    .filter((_, idx) => idx % step === 0)
    .slice(0, 90)
    .map((it) => it.text);

  const nonDefaultCount = Math.max(2, maxCategories - 1);
  const sys = isZh
    ? "你是基于 GoEmotions 与大连理工情感本体库的细粒度情绪分析专家。每个非兜底类必须是纯粹的心理情绪反应（如欢乐爆笑、敬佩赞叹、震惊意外、感动致敬、喜爱治愈、怀旧感慨、顿悟认同、好奇疑惑、紧张担忧、不满吐槽），严禁以国家、人物、动物、事物等话题名词命名（严禁出现「热议XX」「XX讨论」），代表词也只能是情绪表达词。只输出纯 JSON 数组。"
    : "You are an affective computing expert grounded in GoEmotions and Cowen & Keltner. Every non-default category MUST be a pure viewer emotion (never a subject/entity/topic noun), and examples must only be emotional expressions. Return ONLY a JSON array.";
  const usr = isZh
    ? `请根据以下视频（${title || "未命名"}）的弹幕样本，自动识别出观众最突出的 ${nonDefaultCount} 种细分情绪类别，外加 1 个中性兜底类别「其他」（共 ${maxCategories} 个）。
严禁使用话题或实体名词作为类别名或代表词。每个元素格式：{"label":"纯情绪名(2-4字)","description":"一句话情绪定义","examples":["情绪词1","情绪词2","情绪词3","情绪词4"],"is_default":false}，最后一个兜底类 is_default 为 true。
弹幕样本：
${sampled.join("\n")}`
    : `Identify the ${nonDefaultCount} most prominent fine-grained viewer EMOTIONS in comments from "${title || "Video"}", plus 1 neutral fallback "Other" (${maxCategories} total).
Never use subject nouns or topics as category names or keywords. Return JSON array of {"label":"Emotion Name","description":"1-line emotion definition","examples":["expr1","expr2","expr3","expr4"],"is_default":false}, with the last fallback item having "is_default":true.
Sample comments:
${sampled.join("\n")}`;

  const content = await callUniversalJson(baseUrl, apiKey, model, sys, usr, opts);
  const arr = extractJsonArray(content);

  const rawRows: CustomTaxonomyRow[] = arr.slice(0, maxCategories).map((rawItem, idx) => {
    const obj = (rawItem || {}) as Record<string, unknown>;
    const isDef = Boolean(obj.is_default) || idx === arr.slice(0, maxCategories).length - 1;
    const exArr = Array.isArray(obj.examples)
      ? obj.examples.map((x) => String(x).trim()).filter(Boolean)
      : [];
    const cleanedLabel = String(
      obj.label || (isDef ? (isZh ? "其他" : "Other") : isZh ? `情绪${idx + 1}` : `Emotion ${idx + 1}`)
    )
      .trim()
      .replace(/^(?:热议|话题[:：·]?|讨论[:：·]?|Topic:\s*)/i, "");
    return {
      label: cleanedLabel || (isZh ? `情绪${idx + 1}` : `Emotion ${idx + 1}`),
      description: String(obj.description || "").trim(),
      examples: exArr.join(", "),
      color: isDef ? FLEXOKI_NEUTRAL_LIGHT : PALETTE[idx % (PALETTE.length - 1)],
      is_default: isDef,
    };
  });

  const shell = buildBaseAnalyzeShell(items, title || "Video", "auto", 10, false);
  const preview = rescoreDemoSnapshot(shell, rawRows);

  const categories: DiscoveredCategoryItem[] = rawRows.map((r) => {
    const distItem = preview.distribution.find((d) => d.label === r.label);
    const quotes = preview.comments
      .filter((c) => c.label === r.label)
      .slice(0, 3)
      .map((c) => c.text);
    return {
      label: r.label,
      description: r.description,
      examples: r.examples
        .split(/[,，、;；]+/)
        .map((s) => s.trim())
        .filter(Boolean),
      color: r.color,
      is_default: Boolean(r.is_default),
      estimated_hits: distItem?.count ?? 0,
      estimated_ratio: distItem?.ratio ?? 0,
      sample_quotes: quotes,
    };
  });

  const defCat = categories.find((c) => c.is_default) || categories[categories.length - 1];
  return {
    name: "discovered_topics",
    description: title || "Video",
    lang: isZh ? "zh" : "en",
    engine: "openai",
    embedding_model: model,
    sample_size: sampled.length,
    total_comments: items.length,
    default_label: defCat?.label || (isZh ? "其他" : "Other"),
    categories,
    unmatched_quotes: [],
    yaml: categories.map((c) => `- label: ${c.label}`).join("\n"),
  };
}

/**
 * Score comments directly from the browser via OpenAI / Serverless GPU endpoint
 * (for moderate comment counts <= 400 uses direct LLM batches; for huge files uses LLM-enriched keywords + batch sampling).
 */
export async function scoreCommentsDirectAi(
  baseShell: AnalyzeResponse,
  rows: CustomTaxonomyRow[],
  baseUrl: string,
  apiKey: string,
  model: string,
  opts?: UniversalEndpointOptions
): Promise<AnalyzeResponse> {
  const started = performance.now();
  const labels = rows.map((r) => r.label.trim()).filter(Boolean);
  const defaultRow = rows.find((r) => r.is_default) || rows[rows.length - 1];
  const defaultLabel = defaultRow?.label || labels[labels.length - 1] || "其他";

  // First run lexicon pass as baseline fallback for any unlabelled items
  const baseline = rescoreDemoSnapshot(baseShell, rows);

  // Batch up to 360 unique texts via the AI / Serverless GPU endpoint (60 per batch, 3 concurrent)
  const uniqueTexts = Array.from(new Set(baseline.comments.map((c) => c.text))).slice(0, 360);
  const batchSize = 60;
  const batches: string[][] = [];
  for (let i = 0; i < uniqueTexts.length; i += batchSize) {
    batches.push(uniqueTexts.slice(i, i + batchSize));
  }

  const labelDesc = rows
    .map((r) => `- ${r.label}: ${r.description || r.examples}`)
    .join("\n");
  const textToLabel = new Map<string, string>();

  const concurrency = 3;
  for (let i = 0; i < batches.length; i += concurrency) {
    const slice = batches.slice(i, i + concurrency);
    await Promise.all(
      slice.map(async (batch) => {
        const numbered = batch.map((txt, idx) => `${idx}: ${txt}`).join("\n");
        const sys = "只输出 JSON 数组，格式为 [{\"i\":0,\"label\":\"类名\"}]，类名必须严格来自给定列表。";
        const usr = `可选类别：\n${labelDesc}\n\n请为以下每条弹幕归类：\n${numbered}`;
        try {
          const out = await callUniversalJson(baseUrl, apiKey, model, sys, usr, opts);
          const arr = extractJsonArray(out);
          for (const item of arr) {
            const obj = (item || {}) as Record<string, unknown>;
            const idx = Number(obj.i);
            const lab = String(obj.label || "").trim();
            if (Number.isInteger(idx) && idx >= 0 && idx < batch.length && labels.includes(lab)) {
              textToLabel.set(batch[idx], lab);
            }
          }
        } catch {
          // Keep lexicon fallback on transient batch parse errors
        }
      })
    );
  }

  if (textToLabel.size === 0) {
    throw new Error("AI 接口未返回有效分类结果，请检查密钥或模型名称");
  }

  // Rebuild timeline counts with AI labels
  const nBins = baseline.timeline.n_bins;
  const colors: Record<string, string> = {};
  for (const r of rows) colors[r.label] = r.color || FLEXOKI_SERIES_LIGHT[0];

  const counts: Record<string, number[]> = {};
  const distMap: Record<string, number> = {};
  for (const lab of labels) {
    counts[lab] = new Array(nBins).fill(0);
    distMap[lab] = 0;
  }
  const binBuckets: Array<Array<{ time_str: string; text: string; label: string }>> =
    Array.from({ length: nBins }, () => []);

  const updatedComments = baseline.comments.map((c) => {
    const picked = textToLabel.get(c.text) || c.label || defaultLabel;
    const bIdx = Math.min(nBins - 1, Math.max(0, c.bin_index));
    counts[picked][bIdx] += 1;
    distMap[picked] = (distMap[picked] ?? 0) + 1;
    binBuckets[bIdx].push({ time_str: c.time_str, text: c.text, label: picked });
    return { ...c, label: picked };
  });

  const totals = Array.from({ length: nBins }, (_, i) =>
    labels.reduce((sum, lab) => sum + counts[lab][i], 0)
  );
  const proportions: Record<string, number[]> = {};
  for (const lab of labels) {
    proportions[lab] = counts[lab].map((cnt, i) =>
      totals[i] > 0 ? Number((cnt / totals[i]).toFixed(4)) : 0
    );
  }
  const binSamples = binBuckets.map((b) => b.slice(0, 6));

  const nonDefaultLabels = labels.filter((l) => l !== defaultLabel);
  const peaks = Array.from({ length: nBins }, (_, bIdx) => {
    let domLab = nonDefaultLabels[0] || defaultLabel;
    let domCnt = -1;
    let nonDefSum = 0;
    for (const lab of nonDefaultLabels) {
      const cnt = counts[lab][bIdx];
      nonDefSum += cnt;
      if (cnt > domCnt) {
        domCnt = cnt;
        domLab = lab;
      }
    }
    return { bIdx, nonDefSum, domLab, domCnt: Math.max(0, domCnt), total: totals[bIdx] };
  })
    .filter((b) => b.nonDefSum > 0)
    .sort((a, b) => b.nonDefSum - a.nonDefSum || b.total - a.total)
    .slice(0, 3)
    .map((b) => ({
      bin_index: b.bIdx,
      time_label: baseline.timeline.axis_labels[b.bIdx] || "00:00",
      start_sec: baseline.timeline.starts[b.bIdx] || 0,
      dominant_label: b.domLab,
      dominant_count: b.domCnt,
      total_count: b.total,
      quotes: binBuckets[b.bIdx]
        .filter((x) => x.label === b.domLab)
        .slice(0, 3)
        .map((x) => x.text),
    }));

  const totalCount = updatedComments.length;
  const distribution = labels.map((lab) => ({
    label: lab,
    count: distMap[lab] || 0,
    ratio: totalCount > 0 ? Number(((distMap[lab] || 0) / totalCount).toFixed(4)) : 0,
    color: colors[lab] || FLEXOKI_NEUTRAL_LIGHT,
    is_default: lab === defaultLabel,
  }));

  return {
    ...baseline,
    meta: {
      ...baseline.meta,
      backend: "openai",
      model_name: model,
      elapsed_sec: Number(((performance.now() - started) / 1000).toFixed(2)),
    },
    timeline: {
      ...baseline.timeline,
      totals,
      counts,
      proportions,
      bin_samples: binSamples,
    },
    peaks,
    distribution,
    comments: updatedComments,
  };
}
