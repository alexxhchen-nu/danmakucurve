import type { AnalyzeResponse, CustomTaxonomyRow, PeakItem } from "../types";
import { FLEXOKI_NEUTRAL_LIGHT, FLEXOKI_SERIES_LIGHT } from "../lib/palette";

const SHARED_SPAM_RE =
  /藩茄|富豪股神|全款购|^(?:正在看|正在刷弹幕|弹幕飞过|学到了|打卡|前排|路过|来了|第一|沙发|入站必刷|first|here|watching|[\s_.!?,;:'"~…·。，！？、；：\-]+)$/i;

/**
 * Re-score a static demo AnalyzeResponse in-browser using user-confirmed CustomTaxonomyRows.
 * Used only in zero-backend Demo Mode on built-in samples so visitors can test the full
 * Two-Stage Dynamic Category Discovery -> Edit -> Curve Generation loop offline.
 */
export function rescoreDemoSnapshot(
  base: AnalyzeResponse,
  rawRows: CustomTaxonomyRow[]
): AnalyzeResponse {
  const validRows = rawRows
    .map((r) => ({
      label: r.label.trim(),
      description: r.description.trim(),
      examples: r.examples
        .split(/[,，、;；]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
      color: r.color || FLEXOKI_SERIES_LIGHT[0],
      is_default: Boolean(r.is_default),
    }))
    .filter((r) => r.label.length > 0);

  if (validRows.length < 2) return base;

  const defaultRow =
    validRows.find((r) => r.is_default) || validRows[validRows.length - 1];
  const defaultLabel = defaultRow.label;
  const labels = validRows.map((r) => r.label);
  const colors: Record<string, string> = {};
  for (const r of validRows) {
    colors[r.label] = r.color;
  }

  const activeRules = validRows.filter((r) => r.label !== defaultLabel);
  const nBins = base.timeline.n_bins;

  const counts: Record<string, number[]> = {};
  for (const lab of labels) {
    counts[lab] = new Array(nBins).fill(0);
  }

  const binBuckets: Array<Array<{ time_str: string; text: string; label: string }>> =
    Array.from({ length: nBins }, () => []);
  const distMap: Record<string, number> = {};
  for (const lab of labels) distMap[lab] = 0;

  const rescoredComments = base.comments.map((c) => {
    let picked = defaultLabel;
    if (!SHARED_SPAM_RE.test(c.text)) {
      const lower = c.text.toLowerCase();
      let bestScore = 0;
      for (const rule of activeRules) {
        let hits = 0;
        for (const kw of rule.examples) {
          if (kw && lower.includes(kw)) hits += 1;
        }
        if (hits > bestScore) {
          bestScore = hits;
          picked = rule.label;
        }
      }
    }
    const bIdx = Math.min(Math.max(0, c.bin_index), nBins - 1);
    counts[picked][bIdx] += 1;
    distMap[picked] = (distMap[picked] ?? 0) + 1;
    binBuckets[bIdx].push({ time_str: c.time_str, text: c.text, label: picked });
    return {
      ...c,
      label: picked,
      probs: undefined,
    };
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

  // Top-3 non-default peaks
  const nonDefaultLabels = labels.filter((l) => l !== defaultLabel);
  const binRanking = Array.from({ length: nBins }, (_, bIdx) => {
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
    .slice(0, 3);

  const peaks: PeakItem[] = binRanking.map((b) => {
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
      time_label: base.timeline.axis_labels[b.bIdx] || "00:00",
      start_sec: base.timeline.starts[b.bIdx] || 0,
      dominant_label: b.domLab,
      dominant_count: b.domCnt,
      total_count: b.total,
      quotes,
    };
  });

  const totalCount = rescoredComments.length;
  const distribution = labels.map((lab) => ({
    label: lab,
    count: distMap[lab] || 0,
    ratio: totalCount > 0 ? Number(((distMap[lab] || 0) / totalCount).toFixed(4)) : 0,
    color: colors[lab] || FLEXOKI_NEUTRAL_LIGHT,
    is_default: lab === defaultLabel,
  }));

  return {
    ...base,
    meta: {
      ...base.meta,
      elapsed_sec: 0.01,
      taxonomy: {
        id: "__custom__",
        name: "discovered_taxonomy",
        labels,
        default_label: defaultLabel,
        colors,
      },
    },
    timeline: {
      ...base.timeline,
      totals,
      counts,
      proportions,
      bin_samples: binSamples,
    },
    peaks,
    distribution,
    comments: rescoredComments,
  };
}
