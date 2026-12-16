import type { BatchAnalyzeResponse, BatchSeriesStats, BatchVideoItem } from "../types";

function extractNormalizedRefKey(sourceRef: string): string {
  const s = (sourceRef || "").trim();
  if (!s) return "";
  const bv = s.match(/BV[0-9A-Za-z]{6,}/i);
  if (bv) return `bv:${bv[0]}`;
  const ytWatch = s.match(/[?&]v=([0-9A-Za-z_-]{11})/);
  if (ytWatch) return `yt:${ytWatch[1]}`;
  const ytShort = s.match(/(?:youtu\.be|youtube\.com\/(?:shorts|live|embed))\/([0-9A-Za-z_-]{11})/);
  if (ytShort) return `yt:${ytShort[1]}`;
  if (/^[0-9A-Za-z_-]{11}$/.test(s)) return `yt:${s}`;
  return `raw:${s}`;
}

function linearPercentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const idx = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  const weight = idx - lo;
  return sorted[lo] * (1 - weight) + sorted[hi] * weight;
}

export function mergeBatchResults(
  prev: BatchAnalyzeResponse,
  retried: BatchAnalyzeResponse
): BatchAnalyzeResponse {
  const retriedByExact = new Map<string, BatchVideoItem>();
  const retriedByNorm = new Map<string, BatchVideoItem>();

  for (const item of retried.videos) {
    if (item.source_ref) {
      retriedByExact.set(item.source_ref, item);
      const norm = extractNormalizedRefKey(item.source_ref);
      if (norm) retriedByNorm.set(norm, item);
    }
  }

  const mergedVideos: BatchVideoItem[] = prev.videos.map((v) => {
    if (v.status === "ok") return v;
    const match =
      retriedByExact.get(v.source_ref) ||
      retriedByNorm.get(extractNormalizedRefKey(v.source_ref));
    if (!match) return v;
    return {
      ...match,
      index: v.index,
    };
  });

  const okVideos = mergedVideos.filter((v) => v.status === "ok");
  const failedVideos = mergedVideos.filter((v) => v.status !== "ok");
  const taxonomy = prev.meta.taxonomy;
  const labels = taxonomy.labels;
  const nBins = prev.corpus_aggregate.n_bins || 20;
  const step = 100.0 / nBins;

  const platformBreakdown: Record<string, number> = {};
  for (const v of mergedVideos) {
    platformBreakdown[v.platform] = (platformBreakdown[v.platform] || 0) + 1;
  }
  const totalComments = okVideos.reduce((acc, v) => acc + (v.total || 0), 0);

  const metricKeys = ["__total__", ...labels];
  const aggSeries: Record<string, BatchSeriesStats> = {};
  for (const mk of metricKeys) {
    if (okVideos.length > 0) {
      const mean: number[] = [];
      const std: number[] = [];
      const p25: number[] = [];
      const p75: number[] = [];
      for (let i = 0; i < nBins; i++) {
        const vals = okVideos.map((v) => Number(v.series?.[mk]?.[i] ?? 0));
        const m = vals.reduce((a, b) => a + b, 0) / vals.length;
        const variance =
          vals.reduce((a, b) => a + (b - m) * (b - m), 0) / vals.length;
        const sorted = [...vals].sort((a, b) => a - b);
        mean.push(Math.round(m * 100) / 100);
        std.push(Math.round(Math.sqrt(variance) * 100) / 100);
        p25.push(Math.round(linearPercentile(sorted, 25) * 100) / 100);
        p75.push(Math.round(linearPercentile(sorted, 75) * 100) / 100);
      }
      aggSeries[mk] = { mean, std, p25, p75 };
    } else {
      const zeros = new Array<number>(nBins).fill(0);
      aggSeries[mk] = { mean: zeros, std: zeros, p25: zeros, p75: zeros };
    }
  }

  const meanRatios: Record<string, number> = {};
  for (const lab of labels) {
    if (okVideos.length > 0) {
      const sum = okVideos.reduce((a, v) => a + Number(v.ratios?.[lab] ?? 0), 0);
      meanRatios[lab] = Math.round((sum / okVideos.length) * 100) / 100;
    } else {
      meanRatios[lab] = 0;
    }
  }

  const nonDefault = labels.filter((l) => l !== taxonomy.default_label);
  const candidates = nonDefault.length > 0 ? nonDefault : labels;
  let dominantLabel = "";
  let bestVal = -1;
  if (okVideos.length > 0 && candidates.length > 0) {
    for (const c of candidates) {
      const val = meanRatios[c] ?? 0;
      if (val > bestVal) {
        bestVal = val;
        dominantLabel = c;
      }
    }
  }
  const dominantPct = dominantLabel
    ? Math.round((meanRatios[dominantLabel] ?? 0) * 10) / 10
    : 0;

  const actMean = aggSeries["__total__"]?.mean || [];
  let peakIdx = 0;
  let maxAct = -1;
  for (let i = 0; i < actMean.length; i++) {
    if (actMean[i] > maxAct) {
      maxAct = actMean[i];
      peakIdx = i;
    }
  }
  const peakProgressLabel =
    okVideos.length > 0
      ? `${Math.round(peakIdx * step)}%–${Math.round(Math.min(100, (peakIdx + 1) * step))}%`
      : "-";

  const totalElapsed =
    Math.round(((prev.meta.elapsed_sec || 0) + (retried.meta.elapsed_sec || 0)) * 1000) / 1000;

  return {
    ...prev,
    meta: {
      ...prev.meta,
      elapsed_sec: totalElapsed,
    },
    corpus_aggregate: {
      ...prev.corpus_aggregate,
      n_total: mergedVideos.length,
      n_succeeded: okVideos.length,
      n_failed: failedVideos.length,
      total_comments: totalComments,
      platform_breakdown: platformBreakdown,
      mean_ratios: meanRatios,
      dominant_label: dominantLabel,
      dominant_pct: dominantPct,
      peak_progress_label: peakProgressLabel,
      series: aggSeries,
    },
    videos: mergedVideos,
    manifest: {
      ...prev.manifest,
      n_total: mergedVideos.length,
      n_succeeded: okVideos.length,
      n_failed: failedVideos.length,
      elapsed_sec: totalElapsed,
    },
  };
}
