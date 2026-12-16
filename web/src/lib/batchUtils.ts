import type {
  AnalyzeResponse,
  BatchAnalyzeResponse,
  BatchCorpusAggregate,
  BatchSeriesStats,
  BatchVideoItem,
} from "../types";
import { resampleToProgressGrid } from "./compareUtils";

type BatchTaxonomyMeta = BatchAnalyzeResponse["meta"]["taxonomy"];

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

function computeCorpusAggregate(
  videos: BatchVideoItem[],
  taxonomy: BatchTaxonomyMeta,
  nBins: number
): BatchCorpusAggregate {
  const okVideos = videos.filter((v) => v.status === "ok");
  const failedVideos = videos.filter((v) => v.status !== "ok");
  const labels = taxonomy.labels;
  const step = 100.0 / nBins;
  const progressLabels = Array.from(
    { length: nBins },
    (_, i) => `${Math.round(i * step)}%`
  );

  const platformBreakdown: Record<string, number> = {};
  for (const v of videos) {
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

  return {
    n_total: videos.length,
    n_succeeded: okVideos.length,
    n_failed: failedVideos.length,
    total_comments: totalComments,
    platform_breakdown: platformBreakdown,
    n_bins: nBins,
    progress_labels: progressLabels,
    mean_ratios: meanRatios,
    dominant_label: dominantLabel,
    dominant_pct: dominantPct,
    peak_progress_label: peakProgressLabel,
    series: aggSeries,
  };
}

export function buildOfflineBatchFromSnapshots(
  entries: Array<{ sampleId: string; data: AnalyzeResponse }>,
  nBins = 20
): BatchAnalyzeResponse {
  if (entries.length === 0) {
    throw new Error("No demo snapshots available for batch analysis");
  }
  const taxonomy = entries[0].data.meta.taxonomy;
  const labels = taxonomy.labels;

  const videos: BatchVideoItem[] = entries.map(({ sampleId, data }, index) => {
    const totals = data.timeline?.totals || [];
    const maxTotal = totals.reduce((acc, v) => (v > acc ? v : acc), 0);
    const totalPct =
      maxTotal > 0
        ? totals.map((v) => Math.round((v / maxTotal) * 10000) / 100)
        : [];
    const series: Record<string, number[]> = {
      __total__: resampleToProgressGrid(totalPct, nBins).map(
        (v) => Math.round(v * 100) / 100
      ),
    };

    for (const lab of labels) {
      const rawProps = data.timeline?.proportions?.[lab];
      const pctArr =
        rawProps && rawProps.length > 0
          ? rawProps.map((v) => Math.round(v * 10000) / 100)
          : totals.map((tot, i) => {
              const cnt = data.timeline?.counts?.[lab]?.[i] || 0;
              return tot > 0 ? Math.round((cnt / tot) * 10000) / 100 : 0;
            });
      series[lab] = resampleToProgressGrid(pctArr, nBins).map(
        (v) => Math.round(v * 100) / 100
      );
    }

    const counts: Record<string, number> = {};
    const ratios: Record<string, number> = {};
    for (const lab of labels) {
      const dist = (data.distribution || []).find((d) => d.label === lab);
      counts[lab] = dist?.count || 0;
      ratios[lab] = Math.round((dist?.ratio || 0) * 10000) / 100;
    }

    const nonDefault = labels.filter((l) => l !== taxonomy.default_label);
    const candidates = nonDefault.length > 0 ? nonDefault : labels;
    let dominantLabel = candidates[0] || "";
    let bestRatio = -1;
    for (const c of candidates) {
      if ((ratios[c] ?? 0) > bestRatio) {
        bestRatio = ratios[c] ?? 0;
        dominantLabel = c;
      }
    }
    const dominantPct = dominantLabel
      ? Math.round((ratios[dominantLabel] ?? 0) * 10) / 10
      : 0;

    let peakIdx = 0;
    let peakVal = -1;
    for (let i = 0; i < totals.length; i++) {
      if (totals[i] > peakVal) {
        peakVal = totals[i];
        peakIdx = i;
      }
    }
    const peakProgressPct =
      totals.length > 0 ? Math.round(((peakIdx + 0.5) / totals.length) * 100) : 0;
    const peakTimeLabel = data.timeline?.axis_labels?.[peakIdx] || "00:00";
    const peakQuote = data.timeline?.bin_samples?.[peakIdx]?.[0]?.text || "";

    return {
      index,
      status: "ok",
      title: data.meta.title,
      platform: "sample",
      source_ref: sampleId,
      source_format: "demo_snapshot",
      total: data.meta.total,
      duration_sec: data.meta.duration_sec,
      duration_str: data.meta.duration_str,
      counts,
      ratios,
      dominant_label: dominantLabel,
      dominant_pct: dominantPct,
      peak_progress_pct: peakProgressPct,
      peak_time_label: peakTimeLabel,
      peak_quote: peakQuote,
      series,
      error: null,
    };
  });

  const elapsedSec =
    Math.round(
      entries.reduce((acc, e) => acc + (e.data.meta.elapsed_sec || 0), 0) * 1000
    ) / 1000;
  const corpusAggregate = computeCorpusAggregate(videos, taxonomy, nBins);

  return {
    meta: {
      taxonomy,
      backend: "rule",
      elapsed_sec: elapsedSec,
    },
    corpus_aggregate: corpusAggregate,
    videos,
    manifest: {
      mode: "demo_snapshot",
      n_total: corpusAggregate.n_total,
      n_succeeded: corpusAggregate.n_succeeded,
      n_failed: corpusAggregate.n_failed,
      elapsed_sec: elapsedSec,
    },
  };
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

  const nBins = prev.corpus_aggregate.n_bins || 20;
  const corpusAggregate = computeCorpusAggregate(mergedVideos, prev.meta.taxonomy, nBins);
  const totalElapsed =
    Math.round(((prev.meta.elapsed_sec || 0) + (retried.meta.elapsed_sec || 0)) * 1000) / 1000;

  return {
    ...prev,
    meta: {
      ...prev.meta,
      elapsed_sec: totalElapsed,
    },
    corpus_aggregate: corpusAggregate,
    videos: mergedVideos,
    manifest: {
      ...prev.manifest,
      n_total: corpusAggregate.n_total,
      n_succeeded: corpusAggregate.n_succeeded,
      n_failed: corpusAggregate.n_failed,
      elapsed_sec: totalElapsed,
    },
  };
}
