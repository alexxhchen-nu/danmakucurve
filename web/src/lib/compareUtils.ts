import type { CompareVideoSlot } from "../types";
import { smoothSeriesGaussian } from "./chartModes";

export const MAX_COMPARE_SLOTS = 5;

export const COMPARE_SLOT_COLORS = [
  "#F17B1E",
  "#07A4F6",
  "#32B39B",
  "#F1280A",
  "#EAB814",
] as const;

export const TOTAL_METRIC_KEY = "__total__";

export interface CompareSlotSummary {
  total: number;
  durationStr: string;
  dominantLabel: string | null;
  dominantPct: number;
  dominantColor: string;
  peakProgressPct: number;
  peakTimeLabel: string;
  peakQuote: string;
}

/**
 * Resample an arbitrary-length numeric curve onto a uniform 0%..100% grid
 * via piecewise linear interpolation, then apply light Gaussian KDE smoothing.
 */
export function resampleToProgressGrid(values: number[], gridSize = 21): number[] {
  const n = values.length;
  if (n === 0) return new Array<number>(gridSize).fill(0);
  if (n === 1) {
    return new Array<number>(gridSize).fill(Number((values[0] || 0).toFixed(1)));
  }

  const out: number[] = [];
  for (let i = 0; i < gridSize; i++) {
    const t = gridSize > 1 ? i / (gridSize - 1) : 0;
    const pos = t * (n - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(n - 1, lo + 1);
    const frac = pos - lo;
    const val = values[lo] * (1 - frac) + values[hi] * frac;
    out.push(Number(val.toFixed(2)));
  }
  return smoothSeriesGaussian(out, 1.0);
}

/**
 * Collect comparable metrics across pinned videos: starts with "__total__"
 * (normalized 0..100% relative interaction intensity per video), followed by
 * non-default emotion labels sorted by how many videos contain them.
 */
export function collectComparableMetrics(slots: CompareVideoSlot[]): string[] {
  const counts = new Map<string, number>();
  const totals = new Map<string, number>();

  for (const slot of slots) {
    const tax = slot.result.meta.taxonomy;
    const seenInSlot = new Set<string>();
    for (const label of tax.labels) {
      if (label === tax.default_label || seenInSlot.has(label)) continue;
      seenInSlot.add(label);
      counts.set(label, (counts.get(label) || 0) + 1);
      const distItem = slot.result.distribution.find((d) => d.label === label);
      totals.set(label, (totals.get(label) || 0) + (distItem?.ratio || 0));
    }
  }

  const sortedLabels = Array.from(counts.keys()).sort((a, b) => {
    const cDiff = (counts.get(b) || 0) - (counts.get(a) || 0);
    if (cDiff !== 0) return cDiff;
    return (totals.get(b) || 0) - (totals.get(a) || 0);
  });

  return [TOTAL_METRIC_KEY, ...sortedLabels];
}

export function getSlotSeriesOnGrid(
  slot: CompareVideoSlot,
  metricKey: string,
  gridSize = 21
): number[] {
  const { timeline } = slot.result;

  if (metricKey === TOTAL_METRIC_KEY) {
    const rawTotals = timeline.totals || [];
    const maxTotal = rawTotals.reduce((acc, v) => (v > acc ? v : acc), 0);
    if (maxTotal <= 0) return new Array<number>(gridSize).fill(0);
    const pctSeries = rawTotals.map((v) => Number(((v / maxTotal) * 100).toFixed(2)));
    return resampleToProgressGrid(pctSeries, gridSize);
  }

  const rawProps = timeline.proportions[metricKey];
  if (!rawProps || rawProps.length === 0) {
    return new Array<number>(gridSize).fill(0);
  }
  const pctSeries = rawProps.map((v) => Number((v * 100).toFixed(2)));
  return resampleToProgressGrid(pctSeries, gridSize);
}

export function computeSlotSummary(slot: CompareVideoSlot): CompareSlotSummary {
  const { result } = slot;
  const nonDefault = result.distribution
    .filter((d) => !d.is_default)
    .sort((a, b) => b.count - a.count);
  const topDist = nonDefault[0] || result.distribution[0] || null;

  const peaks = result.peaks || [];
  const topPeak =
    peaks.slice().sort((a, b) => b.total_count - a.total_count)[0] || null;
  const nBins = Math.max(1, result.timeline.n_bins || result.timeline.axis_labels.length || 1);
  const peakProgressPct = topPeak
    ? Math.round(((topPeak.bin_index + 0.5) / nBins) * 100)
    : 0;

  return {
    total: result.meta.total,
    durationStr: result.meta.duration_str || "0%–100%",
    dominantLabel: topDist ? topDist.label : null,
    dominantPct: topDist ? Math.round(topDist.ratio * 1000) / 10 : 0,
    dominantColor: topDist?.color || slot.color,
    peakProgressPct,
    peakTimeLabel: topPeak?.time_label || "-",
    peakQuote: topPeak?.quotes?.[0] || "",
  };
}

export function pickNextSlotColor(existing: CompareVideoSlot[]): string {
  const used = new Set(existing.map((s) => s.color.toUpperCase()));
  for (const c of COMPARE_SLOT_COLORS) {
    if (!used.has(c.toUpperCase())) return c;
  }
  return COMPARE_SLOT_COLORS[existing.length % COMPARE_SLOT_COLORS.length];
}

export function parseMultiVideoUrls(raw: string): string[] {
  const parts = raw
    .split(/[\r\n,，]+|\s+(?=https?:\/\/)/i)
    .map((s) => s.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const p of parts) {
    if (seen.has(p)) continue;
    seen.add(p);
    unique.push(p);
    if (unique.length >= MAX_COMPARE_SLOTS) break;
  }
  return unique;
}
