import type { RefObject } from "react";
import {
  AlertTriangle,
  ChevronDown,
  Download,
  FileJson,
  FileSpreadsheet,
  Pencil,
} from "lucide-react";
import type { AnalyzeResponse, DiscoverResponse, Lang } from "../types";
import { getCopy } from "../i18n";
import { getContentUnitLabels } from "../lib/studioHelpers";
import { downloadCsv, downloadManifest } from "../utils/export";

export interface DeskHeaderProps {
  result: AnalyzeResponse;
  lang: Lang;
  taxonomyId: string;
  discoveryResult: DiscoverResponse | null;
  exportMenuOpen: boolean;
  exportMenuRef: RefObject<HTMLDivElement | null>;
  chartExportRef: RefObject<(() => void) | null>;
  onOpenOverview: () => void;
  onOpenDiscoveryReview: () => void;
  onToggleExportMenu: () => void;
  onCloseExportMenu: () => void;
}

export function DeskHeader({
  result,
  lang,
  taxonomyId,
  discoveryResult,
  exportMenuOpen,
  exportMenuRef,
  chartExportRef,
  onOpenOverview,
  onOpenDiscoveryReview,
  onToggleExportMenu,
  onCloseExportMenu,
}: DeskHeaderProps) {
  const t = getCopy(lang);
  const unitLabels = getContentUnitLabels(result, lang);
  const hasSparsity = result.sparsity.is_sparse && result.sparsity.warnings.length > 0;

  return (
    <div className="shrink-0 px-4 py-2.5 rounded-t-xl border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]">
      {/* Option A Ultra-Clean 1-Line Header: Truncated Title + Action Buttons */}
      <div className="flex items-center justify-between gap-4 flex-nowrap">
        <div className="min-w-0 flex-1 flex items-center gap-2">
          <h1
            onClick={onOpenOverview}
            title={result.meta.title || t.chartTitle}
            className="font-display text-lg text-[var(--text-primary)] leading-tight truncate min-w-0 cursor-pointer hover:opacity-80 transition-opacity"
          >
            {result.meta.title || t.chartTitle}
          </h1>
          {hasSparsity && (
            <button
              type="button"
              onClick={onOpenOverview}
              title={`${unitLabels.sparsityTitle} (${lang === "zh" ? "点击右侧看详情" : "View overview"})`}
              aria-label={unitLabels.sparsityTitle}
              className="pressable shrink-0 w-6 h-6 rounded-md inline-flex items-center justify-center bg-amber-500/12 text-amber-700 hover:bg-amber-500/20 cursor-pointer"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
            </button>
          )}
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
