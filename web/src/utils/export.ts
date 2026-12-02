import type { AnalyzeResponse } from "../types";

export function sanitizeStem(name: string, fallback = "danmakucurve"): string {
  const cleaned = name
    .replace(/[^\w\u4e00-\u9fff-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
  return cleaned || fallback;
}

function escapeCsvCell(val: string | number): string {
  const s = String(val ?? "");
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

  const lines: string[] = [header.map(escapeCsvCell).join(",")];
  for (const c of result.comments) {
    const row: (string | number)[] = [c.sec, c.time_str, c.text, c.label];
    if (hasProbs) {
      for (const lab of labels) {
        row.push(c.probs?.[lab] ?? "");
      }
    }
    lines.push(row.map(escapeCsvCell).join(","));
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

export function downloadDataUrl(dataUrl: string, filename: string): void {
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
