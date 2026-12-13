import type { RefObject } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Download,
  FileJson,
  FileSpreadsheet,
  Flame,
  Pencil,
} from "lucide-react";
import type { AnalyzeResponse, DiscoverResponse, DistributionItem, Lang } from "../types";
import { getCopy, localizeLabel } from "../i18n";
import { resolveSeriesColor } from "../lib/palette";
import { getContentUnitLabels } from "../lib/studioHelpers";
import { downloadCsv, downloadManifest } from "../utils/export";

export interface DeskHeaderProps {
  result: AnalyzeResponse;
  lang: Lang;
  dark: boolean;
  taxonomyId: string;
  discoveryResult: DiscoverResponse | null;
  animatedTotal: number;
  animatedDominantPct: number;
  dominantNonNeutral: DistributionItem | null;
  selectedBin: number | null;
  inspectorCollapsed: boolean;
  inspectorTab: "comments" | "peaks" | "breakdown";
  exportMenuOpen: boolean;
  exportMenuRef: RefObject<HTMLDivElement | null>;
  chartExportRef: RefObject<(() => void) | null>;
  onOpenDiscoveryReview: () => void;
  onToggleExportMenu: () => void;
  onCloseExportMenu: () => void;
  onSelectPeakBin: (binIndex: number) => void;
  onOpenPeaksTab: () => void;
}

export function DeskHeader({
  result,
  lang,
  dark,
  taxonomyId,
  discoveryResult,
  animatedTotal,
  animatedDominantPct,
  dominantNonNeutral,
  selectedBin,
  inspectorCollapsed,
  inspectorTab,
  exportMenuOpen,
  exportMenuRef,
  chartExportRef,
  onOpenDiscoveryReview,
  onToggleExportMenu,
  onCloseExportMenu,
  onSelectPeakBin,
  onOpenPeaksTab,
}: DeskHeaderProps) {
  const t = getCopy(lang);
  const unitLabels = getContentUnitLabels(result, lang);
  const isWallclock = unitLabels.primaryTrack === "comments_wallclock";

  return (
    <>
      {/* Compact Desk Header: Title + Inline Metrics + Unified Export Dropdown */}
      <div className="shrink-0 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h1 className="font-display text-xl text-[var(--text-primary)] leading-tight truncate">
            {result.meta.title || t.chartTitle}
          </h1>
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
                className="animate-stage-enter absolute right-0 mt-1.5 w-52 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-lg py-1 z-20"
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

      {/* Compact Sparsity Warning Strip when needed */}
      {result.sparsity.is_sparse && result.sparsity.warnings.length > 0 && (
        <div className="shrink-0 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 flex items-center gap-2 text-xs text-amber-900 dark:text-amber-200">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
          <span className="font-semibold shrink-0">{unitLabels.sparsityTitle}:</span>
          <span className="truncate">{result.sparsity.warnings.join(" ")}</span>
        </div>
      )}

      {/* 1-Line Top 3 Highlights Quick-Jump Strip */}
      {result.peaks.length > 0 && (
        <div className="shrink-0 flex items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5">
          <div
            data-testid="peak-strip-scroll"
            className="flex items-center gap-1.5 min-w-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            <span
              title={t.peaksQuickLabel}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--text-secondary)] shrink-0"
            >
              <Flame className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
              <span className="hidden 2xl:inline">{t.peaksQuickLabel}</span>
            </span>
            {result.peaks.slice(0, 3).map((peak, idx) => {
              const isSelected = selectedBin === peak.bin_index;
              const dotColor = resolveSeriesColor(
                result.meta.taxonomy.colors[peak.dominant_label],
                dark,
                peak.dominant_label === result.meta.taxonomy.default_label
              );
              const startTime = peak.time_label.split(/[–-]/)[0].trim();
              const localized = localizeLabel(peak.dominant_label, lang);
              return (
                <button
                  key={`${peak.bin_index}-${idx}`}
                  type="button"
                  title={`${peak.time_label} · ${localized} (${peak.total_count})`}
                  onClick={() => onSelectPeakBin(peak.bin_index)}
                  className={`pressable shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] tabular-nums cursor-pointer ${
                    isSelected
                      ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)] font-medium"
                      : "border-[var(--border-hairline)] bg-[var(--bg-subtle)]/65 hover:border-[var(--border-strong)] text-[var(--text-primary)]"
                  }`}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: dotColor }}
                  />
                  <span className="font-mono-num font-semibold">#{idx + 1}</span>
                  <span className="font-mono-num">{startTime}</span>
                  <span className="hidden sm:inline text-[var(--text-secondary)]">
                    {localized}
                  </span>
                  <span className="text-[var(--text-muted)]">({peak.total_count})</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onOpenPeaksTab}
            className={`pressable shrink-0 inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg cursor-pointer whitespace-nowrap ${
              !inspectorCollapsed && inspectorTab === "peaks"
                ? "bg-[var(--accent-soft)] text-[var(--accent-primary)] font-medium"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
            }`}
          >
            <span>{t.peaksOpenTab}</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </>
  );
}
