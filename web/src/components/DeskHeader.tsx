import type { RefObject } from "react";
import {
  AlertTriangle,
  ChevronDown,
  Download,
  FileJson,
  FileSpreadsheet,
  Pencil,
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
            {hasSparsity && (
              <>
                <span className="text-[var(--border-strong)]">·</span>
                <span
                  title={result.sparsity.warnings.join(" ")}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/12 border border-amber-500/30 text-[11px] font-medium text-amber-800 cursor-help"
                >
                  <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                  <span>{unitLabels.sparsityTitle}</span>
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
    </>
  );
}
