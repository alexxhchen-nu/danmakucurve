/// <reference lib="webworker" />
import { pipeline } from "@huggingface/transformers";
import type {
  AnalyzeResponse,
  CustomTaxonomyRow,
  DiscoveredCategoryItem,
  DiscoverResponse,
  PeakItem,
  SourceType,
} from "../types";
import {
  EN_STOPWORDS,
  SEMANTIC_MODEL_SPECS,
  SHARED_SPAM_RE,
  ZH_STOPWORDS,
  detectSemanticLang,
  fmtMmss,
  resolveAutoBinSec,
  type SemanticLangKey,
} from "../utils/danmakuLexicon";

const PALETTE = [
  "#7c3aed",
  "#0891b2",
  "#db2777",
  "#d97706",
  "#2563eb",
  "#16a34a",
  "#dc2626",
];
const NEUTRAL_COLOR = "#a1a1aa";

interface DisposableExtractor {
  (
    texts: string | string[],
    options?: { pooling?: "cls" | "mean" | "none"; normalize?: boolean }
  ): Promise<{ data: Float32Array | number[]; dims: number[] }>;
  dispose?: () => Promise<void>;
}

let activeOnnxId: string | null = null;
let activePipe: DisposableExtractor | null = null;
const vecCache = new Map<string, Float32Array>();

function seededRng(seed = 42): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

async function hasWebGpu(): Promise<boolean> {
  try {
    const nav = self.navigator as unknown as {
      gpu?: { requestAdapter?: () => Promise<unknown | null> };
    };
    if (!nav?.gpu?.requestAdapter) return false;
    const adapter = await nav.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

async function getExtractor(
  specKey: SemanticLangKey,
  requestId: string
): Promise<DisposableExtractor> {
  const spec = SEMANTIC_MODEL_SPECS[specKey];
  if (activePipe && activeOnnxId === spec.onnx_id) {
    return activePipe;
  }
  if (activePipe?.dispose) {
    try {
      await activePipe.dispose();
    } catch {
      // ignore dispose errors
    }
    activePipe = null;
    activeOnnxId = null;
  }

  const fileProgress = new Map<string, { loaded: number; total: number }>();
  const onProgress = (ev: Record<string, unknown>) => {
    if (typeof ev?.file === "string" && typeof ev?.total === "number" && ev.total > 0) {
      const loaded = typeof ev.loaded === "number" ? ev.loaded : 0;
      fileProgress.set(ev.file, { loaded, total: ev.total });
      let sumLoaded = 0;
      let sumTotal = 0;
      for (const item of fileProgress.values()) {
        sumLoaded += item.loaded;
        sumTotal += item.total;
      }
      const pct = Math.min(99, Math.round((sumLoaded / Math.max(sumTotal, 1)) * 100));
      self.postMessage({
        type: "progress",
        requestId,
        pct,
        stage: "download",
        modelId: spec.onnx_id,
      });
    }
  };

  const preferGpu = await hasWebGpu();
  let pipeInstance: unknown = null;
  if (preferGpu) {
    try {
      pipeInstance = await (pipeline as unknown as (
        task: string,
        model: string,
        opts: Record<string, unknown>
      ) => Promise<unknown>)("feature-extraction", spec.onnx_id, {
        device: "webgpu",
        dtype: "fp16",
        progress_callback: onProgress,
      });
    } catch {
      pipeInstance = null;
    }
  }
  if (!pipeInstance) {
    pipeInstance = await (pipeline as unknown as (
      task: string,
      model: string,
      opts: Record<string, unknown>
    ) => Promise<unknown>)("feature-extraction", spec.onnx_id, {
      device: "wasm",
      dtype: "q8",
      progress_callback: onProgress,
    });
  }

  activePipe = pipeInstance as DisposableExtractor;
  activeOnnxId = spec.onnx_id;
  return activePipe;
}

async function encodeTextsCached(
  texts: string[],
  specKey: SemanticLangKey,
  role: "query" | "passage",
  requestId: string
): Promise<Float32Array[]> {
  if (texts.length === 0) return [];
  const spec = SEMANTIC_MODEL_SPECS[specKey];
  const prefix = role === "passage" ? spec.passage_prefix : spec.query_prefix;
  const extractor = await getExtractor(specKey, requestId);

  const unique = Array.from(new Set(texts));
  const misses: string[] = [];
  for (const t of unique) {
    const k = `${spec.onnx_id}|${prefix}|${t}`;
    if (!vecCache.has(k)) misses.push(t);
  }

  const batchSize = 32;
  for (let start = 0; start < misses.length; start += batchSize) {
    const chunk = misses.slice(start, start + batchSize);
    const inputs = chunk.map((t) => `${prefix}${t.normalize("NFKC").trim().slice(0, 256)}`);
    const out = await extractor(inputs, {
      pooling: spec.pooling,
      normalize: true,
    });
    const rawData = out.data;
    const dim = out.dims[out.dims.length - 1] || spec.dim;
    for (let i = 0; i < chunk.length; i++) {
      const slice = new Float32Array(dim);
      let normSq = 0;
      for (let d = 0; d < dim; d++) {
        const v = Number(rawData[i * dim + d] || 0);
        slice[d] = v;
        normSq += v * v;
      }
      const norm = Math.sqrt(normSq) || 1;
      for (let d = 0; d < dim; d++) slice[d] /= norm;
      vecCache.set(`${spec.onnx_id}|${prefix}|${chunk[i]}`, slice);
    }
    const pct = Math.min(99, Math.round(((start + chunk.length) / misses.length) * 100));
    self.postMessage({
      type: "progress",
      requestId,
      pct,
      stage: "encode",
      modelId: spec.onnx_id,
    });
  }

  return texts.map((t) => vecCache.get(`${spec.onnx_id}|${prefix}|${t}`)!);
}

function segmentTokens(text: string, semLang: SemanticLangKey): string[] {
  if (SHARED_SPAM_RE.test(text)) return [];
  const segGlobal = Intl as unknown as {
    Segmenter?: new (
      locale: string,
      opts: { granularity: "word" }
    ) => { segment: (s: string) => Iterable<{ segment: string; isWordLike?: boolean }> };
  };
  if (segGlobal.Segmenter) {
    const locale = semLang === "zh" ? "zh-CN" : "en";
    const seg = new segGlobal.Segmenter(locale, { granularity: "word" });
    const out: string[] = [];
    for (const part of seg.segment(text)) {
      const w = part.segment.trim();
      if (!w) continue;
      if (semLang === "zh") {
        if (w.length < 2 || w.length > 6 || !/[\u4e00-\u9fff]/.test(w)) continue;
        if (ZH_STOPWORDS.has(w)) continue;
        out.push(w);
      } else {
        const low = w.toLowerCase();
        if (low.length < 3 || EN_STOPWORDS.has(low) || ZH_STOPWORDS.has(low)) continue;
        if (!/[a-z\u3040-\u30ff\u4e00-\u9fff]/i.test(low)) continue;
        out.push(low);
      }
    }
    return out;
  }
  const matches = text.toLowerCase().match(/[a-z]{3,16}|[\u3040-\u30ff\u4e00-\u9fff]{2,5}/g) || [];
  return matches.filter((w) => !EN_STOPWORDS.has(w) && !ZH_STOPWORDS.has(w));
}

function dotProduct(a: Float32Array, b: Float32Array): number {
  let s = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) s += a[i] * b[i];
  return s;
}

function sphericalKMeans(vecs: Float32Array[], k: number): number[] {
  const n = vecs.length;
  const dim = vecs[0].length;
  const rng = seededRng(42);
  const centroids: Float32Array[] = [];

  // K-Means++ deterministic seeding
  centroids.push(new Float32Array(vecs[Math.floor(rng() * n)]));
  const minDist = new Float32Array(n).fill(2);
  for (let c = 1; c < k; c++) {
    let sumSq = 0;
    for (let i = 0; i < n; i++) {
      const d = Math.max(0, 1 - dotProduct(vecs[i], centroids[c - 1]));
      if (d < minDist[i]) minDist[i] = d;
      sumSq += minDist[i] * minDist[i];
    }
    let target = rng() * sumSq;
    let chosen = 0;
    for (let i = 0; i < n; i++) {
      target -= minDist[i] * minDist[i];
      if (target <= 0) {
        chosen = i;
        break;
      }
    }
    centroids.push(new Float32Array(vecs[chosen]));
  }

  const assign = new Array<number>(n).fill(0);
  for (let iter = 0; iter < 25; iter++) {
    let changed = false;
    for (let i = 0; i < n; i++) {
      let bestC = 0;
      let bestSim = -2;
      for (let c = 0; c < k; c++) {
        const sim = dotProduct(vecs[i], centroids[c]);
        if (sim > bestSim) {
          bestSim = sim;
          bestC = c;
        }
      }
      if (assign[i] !== bestC) {
        assign[i] = bestC;
        changed = true;
      }
    }
    if (!changed) break;

    for (let c = 0; c < k; c++) {
      const sum = new Float32Array(dim);
      let cnt = 0;
      for (let i = 0; i < n; i++) {
        if (assign[i] === c) {
          cnt++;
          for (let d = 0; d < dim; d++) sum[d] += vecs[i][d];
        }
      }
      if (cnt > 0) {
        let normSq = 0;
        for (let d = 0; d < dim; d++) normSq += sum[d] * sum[d];
        const norm = Math.sqrt(normSq) || 1;
        for (let d = 0; d < dim; d++) sum[d] /= norm;
        centroids[c] = sum;
      }
    }
  }
  return assign;
}

function buildPrototypeText(
  label: string,
  desc: string,
  examples: string[],
  uiLang: "zh" | "en"
): string {
  const cleanEx = examples.map((s) => s.trim()).filter(Boolean);
  if (uiLang === "zh") {
    const exPart = cleanEx.length > 0 ? `。代表表达：${cleanEx.join(", ")}` : "";
    const dPart = desc ? `：${desc}` : "";
    return `${label}${dPart}${exPart}`;
  }
  const exPart = cleanEx.length > 0 ? `. Examples: ${cleanEx.join(", ")}` : "";
  const dPart = desc ? `: ${desc}` : "";
  return `${label}${dPart}${exPart}`;
}

async function scoreCommentsInternal(
  items: Array<[number, string]>,
  rows: CustomTaxonomyRow[],
  semLang: SemanticLangKey,
  requestId: string
): Promise<{
  scored: Array<{ sec: number; text: string; label: string; probs: Record<string, number> }>;
  labels: string[];
  defaultLabel: string;
  colors: Record<string, string>;
}> {
  const spec = SEMANTIC_MODEL_SPECS[semLang];
  const uiLang: "zh" | "en" = semLang === "zh" ? "zh" : "en";
  const validRows = rows
    .map((r) => ({
      label: r.label.trim(),
      description: r.description.trim(),
      examples: r.examples
        .split(/[,，、;；]+/)
        .map((s) => s.trim())
        .filter(Boolean),
      color: r.color || "#7c3aed",
      is_default: Boolean(r.is_default),
    }))
    .filter((r) => r.label.length > 0);

  const defaultRow = validRows.find((r) => r.is_default) || validRows[validRows.length - 1];
  const defaultLabel = defaultRow.label;
  const labels = validRows.map((r) => r.label);
  const colors: Record<string, string> = {};
  for (const r of validRows) colors[r.label] = r.color;

  const activeRows = validRows.filter((r) => r.label !== defaultLabel);
  const protoTexts = activeRows.map((r) =>
    buildPrototypeText(r.label, r.description, r.examples, uiLang)
  );
  const protoVecs = await encodeTextsCached(protoTexts, semLang, "passage", requestId);

  const nonSpamTexts = items
    .map(([, txt]) => txt)
    .filter((txt) => !SHARED_SPAM_RE.test(txt));
  const uniqueNs = Array.from(new Set(nonSpamTexts));
  const nsVecs = await encodeTextsCached(uniqueNs, semLang, "query", requestId);
  const vecMap = new Map<string, Float32Array>();
  uniqueNs.forEach((t, i) => vecMap.set(t, nsVecs[i]));

  const { theta, tau } = spec;
  const scored = items.map(([sec, text]) => {
    if (SHARED_SPAM_RE.test(text) || !vecMap.has(text) || activeRows.length === 0) {
      const oneHot: Record<string, number> = {};
      for (const lab of labels) oneHot[lab] = lab === defaultLabel ? 1 : 0;
      return { sec, text, label: defaultLabel, probs: oneHot };
    }
    const cVec = vecMap.get(text)!;
    const sims = protoVecs.map((pv) => dotProduct(pv, cVec));
    let maxIdx = 0;
    let maxSim = sims[0];
    for (let i = 1; i < sims.length; i++) {
      if (sims[i] > maxSim) {
        maxSim = sims[i];
        maxIdx = i;
      }
    }
    const exps = sims.map((s) => Math.exp(Math.max(-50, Math.min(50, (s - maxSim) / tau))));
    const expSum = exps.reduce((a, b) => a + b, 0) || 1;
    const pAct = exps.map((e) => e / expSum);

    const logit = Math.max(-40, Math.min(40, (maxSim - theta) / tau));
    const rawDef = 1 / (1 + Math.exp(logit));
    const probs: Record<string, number> = {};
    let chosen = defaultLabel;

    if (maxSim < theta) {
      chosen = defaultLabel;
      const pDef = Math.max(0.6, rawDef);
      const rem = Math.max(0, 1 - pDef);
      activeRows.forEach((r, i) => {
        probs[r.label] = rem * pAct[i];
      });
      probs[defaultLabel] = pDef;
    } else {
      chosen = activeRows[maxIdx].label;
      const pDef = Math.min(rawDef, 0.4 * pAct[maxIdx]);
      const scale = 1 - pDef;
      activeRows.forEach((r, i) => {
        probs[r.label] = scale * pAct[i];
      });
      probs[defaultLabel] = pDef;
    }

    const totalP = Object.values(probs).reduce((a, b) => a + b, 0) || 1;
    let roundedSum = 0;
    for (const lab of labels) {
      probs[lab] = Number(((probs[lab] || 0) / totalP).toFixed(4));
      roundedSum += probs[lab];
    }
    probs[chosen] = Number((probs[chosen] + (1 - roundedSum)).toFixed(4));
    return { sec, text, label: chosen, probs };
  });

  return { scored, labels, defaultLabel, colors };
}

async function handleDiscover(payload: {
  requestId: string;
  items: Array<[number, string]>;
  title: string;
  maxCategories: number;
  lang: string;
}): Promise<DiscoverResponse> {
  const t0 = performance.now();
  const texts = payload.items.map(([, txt]) => txt);
  const semLang = detectSemanticLang(texts, payload.lang);
  const uiLang: "zh" | "en" = semLang === "zh" ? "zh" : "en";
  const spec = SEMANTIC_MODEL_SPECS[semLang];

  const cleanDocs = Array.from(
    new Set(texts.filter((t) => !SHARED_SPAM_RE.test(t)))
  );
  const targetK = Math.max(1, Math.min(payload.maxCategories - 1, Math.floor(cleanDocs.length / 2)));

  // Pre-encode all unique texts so Stage 2 hits cache immediately
  await encodeTextsCached(Array.from(new Set(texts)), semLang, "query", payload.requestId);
  const docVecs = await encodeTextsCached(cleanDocs, semLang, "query", payload.requestId);
  const assignments = sphericalKMeans(docVecs, targetK);

  // Compute c-TF-IDF per cluster
  const clusterTermFreqs: Array<Map<string, number>> = Array.from(
    { length: targetK },
    () => new Map()
  );
  const globalTermClusters = new Map<string, Set<number>>();
  const clusterSizes = new Array<number>(targetK).fill(0);

  cleanDocs.forEach((doc, idx) => {
    const c = assignments[idx];
    clusterSizes[c]++;
    const toks = segmentTokens(doc, semLang);
    for (const w of toks) {
      clusterTermFreqs[c].set(w, (clusterTermFreqs[c].get(w) || 0) + 1);
      if (!globalTermClusters.has(w)) globalTermClusters.set(w, new Set());
      globalTermClusters.get(w)!.add(c);
    }
  });

  const clusterOrder = Array.from({ length: targetK }, (_, i) => i).sort(
    (a, b) => clusterSizes[b] - clusterSizes[a]
  );

  const usedCore = new Set<string>();
  const rowsForPreview: CustomTaxonomyRow[] = [];
  let colorIdx = 0;

  for (const c of clusterOrder) {
    const tfMap = clusterTermFreqs[c];
    const scoredTerms = Array.from(tfMap.entries()).map(([term, tf]) => {
      const dfClusters = globalTermClusters.get(term)?.size || 1;
      const idf = Math.log(1 + targetK / dfClusters) + 0.5;
      return { term, score: tf * idf };
    });
    scoredTerms.sort((a, b) => b.score - a.score);
    const examples = scoredTerms.slice(0, 6).map((x) => x.term);
    if (examples.length < 2) continue;

    const corePair: string[] = [];
    for (const w of examples) {
      if (!usedCore.has(w) && !corePair.some((p) => p.includes(w) || w.includes(p))) {
        corePair.push(w);
      }
      if (corePair.length >= 2) break;
    }
    const pair = corePair.length > 0 ? corePair : examples.slice(0, 2);
    usedCore.add(pair[0]);

    const label =
      uiLang === "zh"
        ? pair.slice(0, 2).join("·")
        : pair
            .slice(0, 2)
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
            .join(" & ");
    const description =
      uiLang === "zh"
        ? `围绕「${examples.slice(0, 3).join("、")}」聚合的受众语义讨论`
        : `Viewer comments centered on ${examples.slice(0, 3).join(", ")}`;
    const color = PALETTE[colorIdx % PALETTE.length];
    colorIdx++;

    rowsForPreview.push({
      label,
      description,
      examples: examples.join(", "),
      color,
      is_default: false,
    });
  }

  const defaultLabel = uiLang === "zh" ? "其他" : "Other";
  const defaultDesc =
    uiLang === "zh"
      ? "日常打卡、中性陈述或未归入以上维度的弹幕"
      : "Neutral remarks or comments outside active categories";
  rowsForPreview.push({
    label: defaultLabel,
    description: defaultDesc,
    examples: "",
    color: NEUTRAL_COLOR,
    is_default: true,
  });

  const { scored } = await scoreCommentsInternal(
    payload.items,
    rowsForPreview,
    semLang,
    payload.requestId
  );

  const hitCounts = new Map<string, number>();
  const quotesMap = new Map<string, string[]>();
  const seenQuotes = new Set<string>();
  for (const item of scored) {
    hitCounts.set(item.label, (hitCounts.get(item.label) || 0) + 1);
    if (!SHARED_SPAM_RE.test(item.text) && !seenQuotes.has(item.text)) {
      const qList = quotesMap.get(item.label) || [];
      if (qList.length < 3) {
        qList.push(item.text);
        quotesMap.set(item.label, qList);
        seenQuotes.add(item.text);
      }
    }
  }

  const total = payload.items.length;
  const categories: DiscoveredCategoryItem[] = rowsForPreview.map((r) => {
    const exArr = r.examples
      .split(/[,，、;；]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const hits = hitCounts.get(r.label) || 0;
    return {
      label: r.label,
      description: r.description,
      examples: exArr,
      color: r.color,
      estimated_hits: hits,
      estimated_ratio: total > 0 ? Number((hits / total).toFixed(4)) : 0,
      sample_quotes: quotesMap.get(r.label) || [],
      is_default: Boolean(r.is_default),
    };
  });

  return {
    name: "discovered_taxonomy",
    description:
      uiLang === "zh"
        ? `基于《${payload.title}》浏览器句向量聚类生成的分类体系`
        : `Browser semantic taxonomy for '${payload.title}'`,
    lang: uiLang,
    engine: "semantic",
    embedding_model: spec.onnx_id,
    sample_size: cleanDocs.length,
    total_comments: total,
    default_label: defaultLabel,
    categories,
    unmatched_quotes: quotesMap.get(defaultLabel) || [],
    yaml: "",
    elapsed_sec: Number(((performance.now() - t0) / 1000).toFixed(2)),
  };
}

async function handleAnalyze(payload: {
  requestId: string;
  items: Array<[number, string]>;
  rows: CustomTaxonomyRow[];
  title: string;
  sourceType: SourceType;
  sourceRef: string;
  sourceFormat: string;
  binSec: string;
  relativeProgress: boolean;
  lang: string;
}): Promise<AnalyzeResponse> {
  const t0 = performance.now();
  const texts = payload.items.map(([, txt]) => txt);
  const semLang = detectSemanticLang(texts, payload.lang);
  const spec = SEMANTIC_MODEL_SPECS[semLang];

  const { scored, labels, defaultLabel, colors } = await scoreCommentsInternal(
    payload.items,
    payload.rows,
    semLang,
    payload.requestId
  );

  const durationSec = scored.reduce((m, r) => Math.max(m, r.sec), 0);
  const isAutoBin = payload.binSec === "auto" || !Number.isFinite(Number(payload.binSec));
  const actualBinSec = isAutoBin
    ? resolveAutoBinSec(durationSec)
    : Math.max(1, Number(payload.binSec));

  const nBinsRel = 20;
  const nBins = payload.relativeProgress
    ? nBinsRel
    : Math.max(1, Math.floor(durationSec / actualBinSec) + 1);

  const starts = Array.from({ length: nBins }, (_, i) =>
    payload.relativeProgress ? i * (100 / nBinsRel) : i * actualBinSec
  );
  const axisLabels = starts.map((s) =>
    payload.relativeProgress
      ? `${Math.round(s)}%–${Math.round(Math.min(100, s + 100 / nBinsRel))}%`
      : fmtMmss(s)
  );

  const counts: Record<string, number[]> = {};
  for (const lab of labels) counts[lab] = new Array(nBins).fill(0);
  const binBuckets: Array<Array<{ time_str: string; text: string; label: string }>> =
    Array.from({ length: nBins }, () => []);
  const distMap: Record<string, number> = {};
  for (const lab of labels) distMap[lab] = 0;

  const commentsPayload = scored.map((r, idx) => {
    const bIdx = payload.relativeProgress
      ? durationSec <= 0
        ? 0
        : Math.min(Math.floor((r.sec / durationSec) * nBinsRel), nBins - 1)
      : Math.min(Math.floor(r.sec / actualBinSec), nBins - 1);
    counts[r.label][bIdx] += 1;
    distMap[r.label] = (distMap[r.label] || 0) + 1;
    const timeStr = fmtMmss(r.sec);
    binBuckets[bIdx].push({ time_str: timeStr, text: r.text, label: r.label });
    return {
      index: idx,
      sec: Number(r.sec.toFixed(2)),
      time_str: timeStr,
      text: r.text,
      label: r.label,
      bin_index: bIdx,
      probs: r.probs,
    };
  });

  const totals = Array.from({ length: nBins }, (_, i) =>
    labels.reduce((sum, lab) => sum + counts[lab][i], 0)
  );
  const proportions: Record<string, number[]> = {};
  for (const lab of labels) {
    proportions[lab] = counts[lab].map((c, i) =>
      totals[i] > 0 ? Number((c / totals[i]).toFixed(4)) : 0
    );
  }

  const binSamples = binBuckets.map((bucket) => {
    const sorted = [...bucket].sort(
      (a, b) => (a.label === defaultLabel ? 1 : 0) - (b.label === defaultLabel ? 1 : 0)
    );
    const seen = new Set<string>();
    const picked: Array<{ time_str: string; text: string; label: string }> = [];
    for (const item of sorted) {
      if (seen.has(item.text)) continue;
      seen.add(item.text);
      picked.push(item);
      if (picked.length >= 6) break;
    }
    return picked;
  });

  const nonDefault = labels.filter((l) => l !== defaultLabel);
  const peaks: PeakItem[] = Array.from({ length: nBins }, (_, bIdx) => {
    let domLab = nonDefault[0] || defaultLabel;
    let domCnt = -1;
    let nonDefSum = 0;
    for (const lab of nonDefault) {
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
    .map((b) => {
      const quotes: string[] = [];
      const seen = new Set<string>();
      for (const item of binBuckets[b.bIdx]) {
        if (item.label !== b.domLab || seen.has(item.text)) continue;
        seen.add(item.text);
        quotes.push(item.text);
        if (quotes.length >= 3) break;
      }
      return {
        bin_index: b.bIdx,
        time_label: axisLabels[b.bIdx] || "00:00",
        start_sec: starts[b.bIdx] || 0,
        dominant_label: b.domLab,
        dominant_count: b.domCnt,
        total_count: b.total,
        quotes,
      };
    });

  const totalCount = commentsPayload.length;
  const nonEmptyBins = totals.filter((c) => c > 0).length;
  const meanPerBin = nBins > 0 ? Number((totalCount / nBins).toFixed(2)) : 0;
  const nonEmptyRatio = nBins > 0 ? Number((nonEmptyBins / nBins).toFixed(4)) : 0;
  const isSparse = meanPerBin < 3 || nonEmptyRatio < 0.5;
  const elapsedSec = Number(((performance.now() - t0) / 1000).toFixed(2));

  return {
    meta: {
      title: payload.title,
      source_type: payload.sourceType,
      source_ref: payload.sourceRef,
      source_format: payload.sourceFormat,
      total: totalCount,
      duration_sec: Number(durationSec.toFixed(2)),
      duration_str: fmtMmss(durationSec),
      bin_sec: actualBinSec,
      auto_bin: isAutoBin,
      relative_progress: payload.relativeProgress,
      backend: "semantic",
      model_name: spec.onnx_id,
      elapsed_sec: elapsedSec,
      taxonomy: {
        id: "__custom__",
        name: "browser_semantic_taxonomy",
        labels,
        default_label: defaultLabel,
        colors,
      },
    },
    timeline: {
      n_bins: nBins,
      starts: starts.map((s) => Number(s.toFixed(2))),
      axis_labels: axisLabels,
      totals,
      counts,
      proportions,
      bin_samples: binSamples,
    },
    peaks,
    summary_markdown: "",
    sparsity: {
      n_bins: nBins,
      total_items: totalCount,
      mean_per_bin: meanPerBin,
      non_empty_ratio: nonEmptyRatio,
      is_sparse: isSparse,
      warnings: isSparse ? ["Low comment density per bin; consider wider time bins."] : [],
    },
    distribution: labels.map((lab) => ({
      label: lab,
      count: distMap[lab] || 0,
      ratio: totalCount > 0 ? Number(((distMap[lab] || 0) / totalCount).toFixed(4)) : 0,
      color: colors[lab] || NEUTRAL_COLOR,
      is_default: lab === defaultLabel,
    })),
    comments: commentsPayload,
    manifest: {
      mode: "browser_semantic",
      embedding_model: spec.onnx_id,
      total_records: totalCount,
      elapsed_sec: elapsedSec,
    },
  };
}

self.onmessage = async (event: MessageEvent) => {
  const msg = event.data as Record<string, unknown>;
  const requestId = String(msg?.requestId || "");
  try {
    if (msg?.type === "dispose") {
      if (activePipe?.dispose) await activePipe.dispose();
      activePipe = null;
      activeOnnxId = null;
      vecCache.clear();
      self.postMessage({ type: "result", requestId, data: { disposed: true } });
      return;
    }
    if (msg?.type === "discover") {
      const res = await handleDiscover(msg as unknown as Parameters<typeof handleDiscover>[0]);
      self.postMessage({ type: "result", requestId, data: res });
      return;
    }
    if (msg?.type === "analyze") {
      const res = await handleAnalyze(msg as unknown as Parameters<typeof handleAnalyze>[0]);
      self.postMessage({ type: "result", requestId, data: res });
      return;
    }
  } catch (err) {
    self.postMessage({
      type: "error",
      requestId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
