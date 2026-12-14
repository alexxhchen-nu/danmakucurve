import type { AnalyzeResponse, CompareVideoSlot, CustomTaxonomyRow } from "../types";
import { computeSlotSummary } from "../lib/compareUtils";

export function sanitizeStem(name: string, fallback = "danmakucurve"): string {
  const cleaned = name
    .replace(/[^\w\u4e00-\u9fff-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
  return cleaned || fallback;
}

function sanitizeFormulaPrefix(s: string): string {
  const trimmed = s.trimStart();
  if (
    trimmed.startsWith("=") ||
    trimmed.startsWith("+") ||
    trimmed.startsWith("@") ||
    /^-[A-Za-z0-9=@(]/.test(trimmed)
  ) {
    return `'${s}`;
  }
  return s;
}

export function escapeCsvCell(val: string | number, sanitizeFormula = false): string {
  const raw = String(val ?? "");
  const s = sanitizeFormula ? sanitizeFormulaPrefix(raw) : raw;
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function downloadCsv(result: AnalyzeResponse): void {
  const labels = result.meta.taxonomy.labels;
  const hasProbs = result.comments.some((c) => c.probs && Object.keys(c.probs).length > 0);
  const header = ["video_sec", "time_mmss", "text", "label"];
  if (hasProbs) {
    for (const lab of labels) header.push(`prob_${lab}`);
  }

  const lines: string[] = [header.map((h) => escapeCsvCell(h, true)).join(",")];
  for (const c of result.comments) {
    const cells: string[] = [
      escapeCsvCell(c.sec, false),
      escapeCsvCell(c.time_str, false),
      escapeCsvCell(c.text, true),
      escapeCsvCell(c.label, true),
    ];
    if (hasProbs) {
      for (const lab of labels) {
        cells.push(escapeCsvCell(c.probs?.[lab] ?? "", false));
      }
    }
    lines.push(cells.join(","));
  }

  // UTF-8 BOM for clean Excel opening on Windows/macOS
  const bom = "\uFEFF";
  const blob = new Blob([bom + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
  triggerDownload(blob, `${sanitizeStem(result.meta.title)}_labels.csv`);
}

export function downloadManifest(result: AnalyzeResponse): void {
  const json = JSON.stringify(result.manifest, null, 2);
  const blob = new Blob([json], { type: "application/json;charset=utf-8;" });
  triggerDownload(blob, `${sanitizeStem(result.meta.title)}_manifest.json`);
}

export function downloadCompareCsv(slots: CompareVideoSlot[]): void {
  if (slots.length === 0) return;

  const emotionLabels: string[] = [];
  const seen = new Set<string>();
  for (const s of slots) {
    const tax = s.result.meta.taxonomy;
    for (const label of tax.labels) {
      if (label === tax.default_label || seen.has(label)) continue;
      seen.add(label);
      emotionLabels.push(label);
    }
  }

  const header = [
    "title",
    "source_type",
    "source_ref",
    "duration",
    "total_comments",
    "dominant_emotion",
    "dominant_pct",
    "peak_time",
    "peak_progress_pct",
    "peak_quote",
    ...emotionLabels.map((l) => `pct_${l}`),
  ];

  const lines: string[] = [header.map((h) => escapeCsvCell(h, true)).join(",")];
  for (const s of slots) {
    const summary = computeSlotSummary(s);
    const cells: string[] = [
      escapeCsvCell(s.result.meta.title, true),
      escapeCsvCell(s.result.meta.source_type, true),
      escapeCsvCell(s.result.meta.source_ref, true),
      escapeCsvCell(summary.durationStr, true),
      escapeCsvCell(summary.total, false),
      escapeCsvCell(summary.dominantLabel || "", true),
      escapeCsvCell(summary.dominantPct, false),
      escapeCsvCell(summary.peakTimeLabel, true),
      escapeCsvCell(summary.peakProgressPct, false),
      escapeCsvCell(summary.peakQuote, true),
    ];
    for (const lab of emotionLabels) {
      const dist = s.result.distribution.find((d) => d.label === lab);
      cells.push(escapeCsvCell(dist ? (dist.ratio * 100).toFixed(1) : "0.0", false));
    }
    lines.push(cells.join(","));
  }

  const bom = "\uFEFF";
  const blob = new Blob([bom + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
  triggerDownload(blob, `danmakucurve_compare_${slots.length}videos.csv`);
}

function yamlQuote(val: string): string {
  return JSON.stringify(val ?? "");
}

export function downloadTaxonomyYaml(rows: CustomTaxonomyRow[], title = "discovered_taxonomy"): void {
  const valid = rows.filter((r) => r.label.trim().length > 0);
  if (valid.length < 2) return;
  const defaultRow = valid.find((r) => r.is_default) || valid[valid.length - 1];
  const lines: string[] = [
    `name: ${yamlQuote(sanitizeStem(title, "discovered_taxonomy"))}`,
    `description: ${yamlQuote(`Custom / auto-discovered taxonomy (${title})`)}`,
    `default_label: ${yamlQuote(defaultRow.label.trim())}`,
    `use_dutir: false`,
    `labels:`,
  ];
  for (const r of valid) {
    const exList = r.examples
      .split(/[,，、;；]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    lines.push(`  - name: ${yamlQuote(r.label.trim())}`);
    lines.push(`    description: ${yamlQuote(r.description.trim())}`);
    lines.push(`    examples: [${exList.map(yamlQuote).join(", ")}]`);
    lines.push(`    color: ${yamlQuote(r.color || "#71717a")}`);
  }
  lines.push(`keyword_rules:`);
  for (const r of valid) {
    if (r.label.trim() === defaultRow.label.trim()) continue;
    const exList = r.examples
      .split(/[,，、;；]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (exList.length === 0) continue;
    lines.push(`  ${yamlQuote(r.label.trim())}:`);
    for (const w of exList) {
      const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      lines.push(`    - ${yamlQuote(escaped)}`);
    }
  }
  const blob = new Blob([lines.join("\n") + "\n"], { type: "text/yaml;charset=utf-8;" });
  triggerDownload(blob, `${sanitizeStem(title, "discovered")}_taxonomy.yaml`);
}

export function downloadDataUrl(dataUrl: string, filename: string): void {
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
