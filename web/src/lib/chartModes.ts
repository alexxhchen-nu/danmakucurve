import type { AnalyzeResponse } from "../types";

export type ChartViewMode = "kde" | "swimlane" | "lollipop" | "beeswarm" | "rug";
export type ChartHeightPreset = "auto" | "compact" | "standard" | "tall";

export interface SmartChartRecommendation {
  mode: ChartViewMode;
  autoHeightPx: number | null;
  reasonZh: string;
  reasonEn: string;
}

export function recommendChartMode(result: AnalyzeResponse): SmartChartRecommendation {
  const total = result.meta.total;
  const nonEmpty = result.sparsity.non_empty_ratio;
  const maxBin = result.timeline.totals.reduce((acc, v) => (v > acc ? v : acc), 0);

  if (total <= 12 || nonEmpty < 0.2) {
    return {
      mode: "rug",
      autoHeightPx: 340,
      reasonZh: `仅 ${total} 条，已自动切换色带地毯`,
      reasonEn: `${total} items — auto Rug view`,
    };
  }

  if (total <= 50 || maxBin <= 3 || nonEmpty < 0.35) {
    return {
      mode: "swimlane",
      autoHeightPx: 360,
      reasonZh: `离散分布（${total} 条），已自动切换情绪泳道`,
      reasonEn: `Sparse (${total} items) — auto Swimlane`,
    };
  }

  return {
    mode: "kde",
    autoHeightPx: null,
    reasonZh: `${total.toLocaleString()} 条高频序列，已启用平滑山丘`,
    reasonEn: `${total.toLocaleString()} items — Smooth Hills`,
  };
}

/**
 * Smooth discrete bin counts/ratios with a 1D Gaussian kernel so sparse bins
 * form gentle rolling hills instead of 0->1->0 needles, preserving peak scale.
 */
export function smoothSeriesGaussian(values: number[], sigmaBins = 1.25): number[] {
  const n = values.length;
  if (n <= 2 || sigmaBins <= 0) return values.slice();

  const radius = Math.max(1, Math.ceil(sigmaBins * 2.5));
  const raw = new Array<number>(n).fill(0);
  let rawMax = 0;
  let origMax = 0;

  for (let i = 0; i < n; i++) {
    if (values[i] > origMax) origMax = values[i];
    let sum = 0;
    let wSum = 0;
    const lo = Math.max(0, i - radius);
    const hi = Math.min(n - 1, i + radius);
    for (let j = lo; j <= hi; j++) {
      const d = (j - i) / sigmaBins;
      const w = Math.exp(-0.5 * d * d);
      sum += values[j] * w;
      wSum += w;
    }
    const smoothed = wSum > 0 ? sum / wSum : values[i];
    raw[i] = smoothed;
    if (smoothed > rawMax) rawMax = smoothed;
  }

  if (origMax <= 0 || rawMax <= 0) return raw;
  const scale = origMax / rawMax;
  return raw.map((v) => Number((v * scale).toFixed(2)));
}

export function formatSecLabel(sec: number): string {
  const clamped = Math.max(0, Math.round(sec));
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = clamped % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}
