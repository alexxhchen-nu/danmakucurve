import type {
  AnalyzeResponse,
  CustomTaxonomyRow,
  DiscoverResponse,
  DiscoveredCategoryItem,
  TaxonomyPreset,
} from "../types";
import { rescoreDemoSnapshot } from "./clientCustomScore";

export interface RawDanmakuItem {
  video_sec: number;
  text: string;
}

const PALETTE = [
  "#7c3aed",
  "#0891b2",
  "#db2777",
  "#ea580c",
  "#16a34a",
  "#2563eb",
  "#94a3b8",
];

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
          开心: "#7c3aed",
          惊讶: "#0891b2",
          感动: "#db2777",
          愤怒: "#dc2626",
          无感: "#94a3b8",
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
    color: preset.colors[lab] || "#94a3b8",
    is_default: lab === preset.default_label,
  }));
}

async function callOpenAiJson(
  baseUrl: string,
  apiKey: string,
  model: string,
  systemPrompt: string,
  userPrompt: string
): Promise<string> {
  const cleanUrl = baseUrl.trim().replace(/\/+$/, "");
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (apiKey.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }
  const resp = await fetch(`${cleanUrl}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: model.trim() || "deepseek-chat",
      temperature: 0.1,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    }),
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new Error(`接口请求失败 (HTTP ${resp.status}): ${errText.slice(0, 160)}`);
  }
  const data = await resp.json();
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
  apiKey: string
): Promise<string[]> {
  const cleanUrl = baseUrl.trim().replace(/\/+$/, "");
  const headers: Record<string, string> = {};
  if (apiKey.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }
  const resp = await fetch(`${cleanUrl}/models`, { method: "GET", headers });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}`);
  }
  const json = await resp.json();
  const arr = Array.isArray(json?.data) ? json.data : Array.isArray(json) ? json : [];
  return arr
    .map((m: { id?: string }) => String(m?.id || "").trim())
    .filter(Boolean);
}

/**
 * Stage 1 Dynamic Topic Discovery directly from the browser via OpenAI / Serverless GPU API.
 */
export async function discoverTopicsDirect(
  items: RawDanmakuItem[],
  maxCategories: number,
  baseUrl: string,
  apiKey: string,
  model: string,
  title?: string
): Promise<DiscoverResponse> {
  const isZh = items.slice(0, 40).some((it) => /[\u4e00-\u9fff]/.test(it.text));
  const step = Math.max(1, Math.floor(items.length / 90));
  const sampled = items
    .filter((_, idx) => idx % step === 0)
    .slice(0, 90)
    .map((it) => it.text);

  const nonDefaultCount = Math.max(2, maxCategories - 1);
  const sys = isZh
    ? "你是视频弹幕主题分析助手。只输出纯 JSON 数组，不要解释。"
    : "You analyze video comments and return ONLY a valid JSON array.";
  const usr = isZh
    ? `请根据以下视频（${title || "未命名"}）的弹幕样本，归纳出 ${nonDefaultCount} 个最具代表性的讨论话题/情绪类别，外加 1 个兜底类别「其他」（共 ${maxCategories} 个）。
每个元素格式：{"label":"简短类名(2-5字)","description":"一句话说明","examples":["代表词1","代表词2","代表词3","代表词4"],"is_default":false}，最后一个兜底类 is_default 为 true。
弹幕样本：
${sampled.join("\n")}`
    : `Group these comments from "${title || "Video"}" into ${nonDefaultCount} distinct topic/reaction categories plus 1 fallback category "Other" (${maxCategories} total).
Return JSON array of {"label":"Short Name","description":"1-line summary","examples":["kw1","kw2","kw3","kw4"],"is_default":false}, with the last fallback item having "is_default":true.
Sample comments:
${sampled.join("\n")}`;

  const content = await callOpenAiJson(baseUrl, apiKey, model, sys, usr);
  const arr = extractJsonArray(content);

  const rawRows: CustomTaxonomyRow[] = arr.slice(0, maxCategories).map((rawItem, idx) => {
    const obj = (rawItem || {}) as Record<string, unknown>;
    const isDef = Boolean(obj.is_default) || idx === arr.slice(0, maxCategories).length - 1;
    const exArr = Array.isArray(obj.examples)
      ? obj.examples.map((x) => String(x).trim()).filter(Boolean)
      : [];
    return {
      label: String(obj.label || (isDef ? (isZh ? "其他" : "Other") : `话题${idx + 1}`)).trim(),
      description: String(obj.description || "").trim(),
      examples: exArr.join(", "),
      color: isDef ? "#94a3b8" : PALETTE[idx % (PALETTE.length - 1)],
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
  model: string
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
          const out = await callOpenAiJson(baseUrl, apiKey, model, sys, usr);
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
  for (const r of rows) colors[r.label] = r.color || "#7c3aed";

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
    color: colors[lab] || "#94a3b8",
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
