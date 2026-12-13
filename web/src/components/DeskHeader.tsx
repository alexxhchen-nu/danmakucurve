import { useEffect, useRef, useState, type RefObject } from "react";
import {
  AlertTriangle,
  ChevronDown,
  Download,
  FileJson,
  FileSpreadsheet,
  Info,
  Pencil,
  X,
} from "lucide-react";
import type { AnalyzeResponse, DiscoverResponse, DistributionItem, Lang } from "../types";
import { getCopy, localizeLabel } from "../i18n";
import { getContentUnitLabels } from "../lib/studioHelpers";
import { downloadCsv, downloadManifest } from "../utils/export";

export interface DeskHeaderProps {
  result: AnalyzeResponse;
  lang: Lang;
  taxonomyId: string;
  discoveryResult: DiscoverResponse | null;
  animatedTotal: number;
  animatedDominantPct: number;
  dominantNonNeutral: DistributionItem | null;
  exportMenuOpen: boolean;
  exportMenuRef: RefObject<HTMLDivElement | null>;
  chartExportRef: RefObject<(() => void) | null>;
  onOpenDiscoveryReview: () => void;
  onToggleExportMenu: () => void;
  onCloseExportMenu: () => void;
}

export function DeskHeader({
  result,
  lang,
  taxonomyId,
  discoveryResult,
  animatedTotal,
  animatedDominantPct,
  dominantNonNeutral,
  exportMenuOpen,
  exportMenuRef,
  chartExportRef,
  onOpenDiscoveryReview,
  onToggleExportMenu,
  onCloseExportMenu,
}: DeskHeaderProps) {
  const t = getCopy(lang);
  const unitLabels = getContentUnitLabels(result, lang);
  const isWallclock = unitLabels.primaryTrack === "comments_wallclock";
  const hasSparsity = result.sparsity.is_sparse && result.sparsity.warnings.length > 0;
  const [overviewOpen, setOverviewOpen] = useState(false);
  const overviewRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setOverviewOpen(false);
  }, [result.meta.source_ref]);

  useEffect(() => {
    if (!overviewOpen) return;
    const onDown = (e: MouseEvent) => {
      if (overviewRef.current && !overviewRef.current.contains(e.target as Node)) {
        setOverviewOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOverviewOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [overviewOpen]);

  const multitrack =
    result.manifest &&
    typeof result.manifest === "object" &&
    "multitrack" in result.manifest &&
    result.manifest.multitrack &&
    typeof result.manifest.multitrack === "object"
      ? (result.manifest.multitrack as Record<string, unknown>)
      : null;
  const warnings =
    multitrack && Array.isArray(multitrack.warnings)
      ? (multitrack.warnings as string[]).filter((w) => typeof w === "string" && w.trim())
      : [];

  return (
    <div className="shrink-0 px-4 py-3 rounded-t-xl border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]">
      {/* Compact Video Overview Header Band */}
      <div className="flex items-start justify-between gap-4 flex-nowrap">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-1.5 min-w-0 relative" ref={overviewRef}>
            <h1
              title={result.meta.title || t.chartTitle}
              className="font-display text-lg text-[var(--text-primary)] leading-tight truncate min-w-0"
            >
              {result.meta.title || t.chartTitle}
            </h1>
            <button
              type="button"
              onClick={() => setOverviewOpen((v) => !v)}
              title={lang === "zh" ? "查看视频与数据概览" : "View video & track overview"}
              aria-label={lang === "zh" ? "视频概览" : "Video overview"}
              aria-expanded={overviewOpen}
              className={`pressable shrink-0 w-6 h-6 rounded-md inline-flex items-center justify-center cursor-pointer ${
                overviewOpen
                  ? "bg-[var(--accent-soft)] text-[var(--text-primary)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              }`}
            >
              <Info className="w-3.5 h-3.5" />
            </button>

            {overviewOpen && (
              <div className="animate-stage-enter absolute left-0 top-full mt-2 w-[min(440px,82vw)] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-xl p-3.5 z-30 space-y-2.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="font-semibold text-[var(--text-primary)] leading-snug">
                    {result.meta.title || t.chartTitle}
                  </div>
                  <button
                    type="button"
                    onClick={() => setOverviewOpen(false)}
                    className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
                    aria-label={lang === "zh" ? "关闭" : "Close"}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[var(--border-hairline)] text-[11px]">
                  <div>
                    <span className="text-[var(--text-muted)]">{lang === "zh" ? "来源格式" : "Source"}: </span>
                    <span className="font-medium text-[var(--text-primary)]">{result.meta.source_format || result.meta.source_type}</span>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)]">{lang === "zh" ? "分箱策略" : "Binning"}: </span>
                    <span className="font-medium text-[var(--text-primary)]">
                      {result.meta.relative_progress
                        ? `${result.timeline.n_bins} ${lang === "zh" ? "段进度" : "progress bins"}`
                        : `${result.meta.bin_sec}s × ${result.timeline.n_bins}`}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)]">{lang === "zh" ? "计分方式" : "Scoring"}: </span>
                    <span className="font-medium text-[var(--text-primary)]">{result.meta.backend}</span>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)]">{lang === "zh" ? "时间轴" : "Timeline"}: </span>
                    <span className="font-medium text-[var(--text-primary)]">
                      {isWallclock
                        ? lang === "zh"
                          ? "评论发布顺序 0%–100%"
                          : "Posted order 0%–100%"
                        : lang === "zh"
                        ? "视频播放秒数"
                        : "Playback seconds"}
                    </span>
                  </div>
                </div>

                {(warnings.length > 0 || hasSparsity) && (
                  <div className="pt-2 border-t border-[var(--border-hairline)] space-y-1 text-[11px] text-[var(--text-secondary)]">
                    {warnings.map((w, i) => (
                      <div key={`w-${i}`} className="leading-relaxed">• {w}</div>
                    ))}
                    {hasSparsity &&
                      result.sparsity.warnings.map((w, i) => (
                        <div key={`s-${i}`} className="text-amber-800 leading-relaxed">⚠ {w}</div>
                      ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--text-secondary)] tabular-nums">
            <span>
              <strong className="font-semibold text-[var(--text-primary)]">
                {Math.round(animatedTotal).toLocaleString()}
              </strong>{" "}
              {unitLabels.countUnit}
            </span>
            <span className="text-[var(--border-strong)]">·</span>
            <span>
              {t.kpiDuration}{" "}
              <strong className="font-semibold text-[var(--text-primary)]">
                {result.meta.duration_str}
              </strong>
            </span>
            {isWallclock && (
              <>
                <span className="text-[var(--border-strong)]">·</span>
                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[11px] text-[var(--text-secondary)]">
                  {lang === "zh" ? "按发布顺序 0%–100%" : "Posted order 0%–100%"}
                </span>
              </>
            )}
            {dominantNonNeutral && (
              <>
                <span className="text-[var(--border-strong)]">·</span>
                <span>
                  {t.kpiDominant}{" "}
                  <strong
                    className="font-semibold"
                    style={{ color: dominantNonNeutral.color }}
                  >
                    {localizeLabel(dominantNonNeutral.label, lang)}{" "}
                    {animatedDominantPct.toFixed(1)}%
                  </strong>
                </span>
              </>
            )}
            {hasSparsity && (
              <>
                <span className="text-[var(--border-strong)]">·</span>
                <button
                  type="button"
                  onClick={() => setOverviewOpen(true)}
                  title={result.sparsity.warnings.join(" ")}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/12 border border-amber-500/30 text-[11px] font-medium text-amber-800 cursor-pointer hover:bg-amber-500/20"
                >
                  <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                  <span>{unitLabels.sparsityTitle}</span>
                </button>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {(taxonomyId === "__auto__" ||
            taxonomyId === "__custom__" ||
            Boolean(discoveryResult)) && (
            <button
              type="button"
              onClick={onOpenDiscoveryReview}
              className="pressable min-h-[44px] sm:min-h-[34px] inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>{t.discoverEditAgain}</span>
            </button>
          )}

          <div ref={exportMenuRef} className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={exportMenuOpen}
              onClick={onToggleExportMenu}
              className="pressable min-h-[44px] sm:min-h-[34px] inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
              <span>{t.exportMenu}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-[var(--text-muted)] transition-transform duration-150 ${
                  exportMenuOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {exportMenuOpen && (
              <div
                role="menu"
                className="animate-stage-enter absolute right-0 mt-1.5 w-52 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-lg py-1 z-30"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onCloseExportMenu();
                    chartExportRef.current?.();
                  }}
                  className="w-full min-h-[40px] sm:min-h-[34px] px-3 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                  <span>{t.exportPng} (PNG)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onCloseExportMenu();
                    downloadCsv(result);
                  }}
                  className="w-full min-h-[40px] sm:min-h-[34px] px-3 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] flex items-center gap-2 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>{t.exportCsv} (CSV)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onCloseExportMenu();
                    downloadManifest(result);
                  }}
                  className="w-full min-h-[40px] sm:min-h-[34px] px-3 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] flex items-center gap-2 cursor-pointer"
                >
                  <FileJson className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                  <span>{t.exportManifest}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
