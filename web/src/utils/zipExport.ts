import type { BatchAnalyzeResponse } from "../types";
import { escapeCsvCell, triggerDownload } from "./export";

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/** Build a standard PKZIP archive (Store method 0) with zero third-party dependencies. */
export function buildZipBlob(entries: { name: string; content: string }[]): Blob {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = enc.encode(entry.name);
    const dataBytes = enc.encode(entry.content);
    const sum = crc32(dataBytes);
    const size = dataBytes.length;

    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // Store
    lv.setUint32(14, sum, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(16, sum, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);

    localParts.push(local, dataBytes);
    centralParts.push(central);
    offset += local.length + size;
  }

  let cdSize = 0;
  for (const c of centralParts) cdSize += c.length;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  const blobParts: BlobPart[] = [
    ...localParts.map((u) => new Uint8Array(u).buffer),
    ...centralParts.map((u) => new Uint8Array(u).buffer),
    new Uint8Array(eocd).buffer,
  ];
  return new Blob(blobParts, { type: "application/zip" });
}

export function downloadBatchCorpusZip(batch: BatchAnalyzeResponse): void {
  const bom = "\uFEFF";
  const labels = batch.meta.taxonomy.labels;

  // 1. corpus_summary.csv
  const sumHeader = [
    "rank",
    "title",
    "platform",
    "status",
    "total_items",
    "duration",
    "dominant_emotion",
    "dominant_pct",
    "peak_progress_pct",
    "peak_quote",
    ...labels.map((l) => `pct_${l}`),
    "error",
  ];
  const sumLines = [sumHeader.map((h) => escapeCsvCell(h, true)).join(",")];
  batch.videos.forEach((v, i) => {
    const row = [
      escapeCsvCell(i + 1, false),
      escapeCsvCell(v.title, true),
      escapeCsvCell(v.platform, true),
      escapeCsvCell(v.status, true),
      escapeCsvCell(v.total, false),
      escapeCsvCell(v.duration_str, true),
      escapeCsvCell(v.dominant_label || "", true),
      escapeCsvCell(v.dominant_pct, false),
      escapeCsvCell(v.peak_progress_pct, false),
      escapeCsvCell(v.peak_quote || "", true),
      ...labels.map((l) => escapeCsvCell(v.ratios[l] ?? 0, false)),
      escapeCsvCell(v.error || "", true),
    ];
    sumLines.push(row.join(","));
  });

  // 2. corpus_mean_curve.csv
  const agg = batch.corpus_aggregate;
  const curveHeader = [
    "progress_bin",
    "activity_mean",
    "activity_std",
    "activity_p25",
    "activity_p75",
    ...labels.flatMap((l) => [`${l}_mean`, `${l}_std`, `${l}_p25`, `${l}_p75`]),
  ];
  const curveLines = [curveHeader.map((h) => escapeCsvCell(h, true)).join(",")];
  for (let b = 0; b < agg.n_bins; b++) {
    const act = agg.series.__total__;
    const row = [
      escapeCsvCell(agg.progress_labels[b] || `${b}`, false),
      escapeCsvCell(act?.mean[b] ?? 0, false),
      escapeCsvCell(act?.std[b] ?? 0, false),
      escapeCsvCell(act?.p25[b] ?? 0, false),
      escapeCsvCell(act?.p75[b] ?? 0, false),
      ...labels.flatMap((l) => {
        const s = agg.series[l];
        return [
          escapeCsvCell(s?.mean[b] ?? 0, false),
          escapeCsvCell(s?.std[b] ?? 0, false),
          escapeCsvCell(s?.p25[b] ?? 0, false),
          escapeCsvCell(s?.p75[b] ?? 0, false),
        ];
      }),
    ];
    curveLines.push(row.join(","));
  }

  // 3. corpus_manifest.json
  const manifestJson = JSON.stringify(
    {
      manifest: batch.manifest,
      corpus_aggregate: {
        n_total: agg.n_total,
        n_succeeded: agg.n_succeeded,
        n_failed: agg.n_failed,
        total_comments: agg.total_comments,
        platform_breakdown: agg.platform_breakdown,
        mean_ratios: agg.mean_ratios,
        dominant_label: agg.dominant_label,
        dominant_pct: agg.dominant_pct,
        peak_progress_label: agg.peak_progress_label,
      },
    },
    null,
    2
  );

  const zipBlob = buildZipBlob([
    { name: "corpus_summary.csv", content: bom + sumLines.join("\r\n") },
    { name: "corpus_mean_curve.csv", content: bom + curveLines.join("\r\n") },
    { name: "corpus_manifest.json", content: manifestJson },
  ]);
  triggerDownload(zipBlob, `danmakucurve_corpus_${agg.n_succeeded}videos.zip`);
}
