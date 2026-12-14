import type { AnalyzeResponse } from "../types";

export type ChartHeightPreset = "auto" | "compact" | "standard" | "tall";

export function getAutoChartHeightPx(result: AnalyzeResponse): number | null {
  return result.sparsity.is_sparse ? 360 : null;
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
