import {
  Flame,
  MessageSquare,
  PanelRightClose,
  PanelRightOpen,
  PieChart,
} from "lucide-react";
import type {
  AnalyzeResponse,
  CustomTaxonomyRow,
  Lang,
  PresetsResponse,
} from "../types";
import { getCopy } from "../i18n";
import { getContentUnitLabels } from "../lib/studioHelpers";
import { CommentInspector } from "./CommentInspector";
import { PeakCards } from "./PeakCards";
import { EmotionDonutCard } from "./EmotionDonutCard";

export interface RightInspectorRailProps {
  result: AnalyzeResponse;
  lang: Lang;
  dark: boolean;
  presets: PresetsResponse;
  customRows: CustomTaxonomyRow[];
  inspectorCollapsed: boolean;
  inspectorTab: "comments" | "peaks" | "breakdown";
  selectedBin: number | null;
  emotionalTotal: number;
  onSetInspectorCollapsed: (collapsed: boolean) => void;
  onSetInspectorTab: (tab: "comments" | "peaks" | "breakdown") => void;
  onSelectBin: (idx: number | null) => void;
}

export function RightInspectorRail({
  result,
  lang,
  dark,
  presets,
  customRows,
  inspectorCollapsed,
  inspectorTab,
  selectedBin,
  emotionalTotal,
  onSetInspectorCollapsed,
  onSetInspectorTab,
  onSelectBin,
}: RightInspectorRailProps) {
  const t = getCopy(lang);
  const unitLabels = getContentUnitLabels(result, lang);

  return (
    <aside
      className={`rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden lg:sticky lg:top-[70px] flex flex-col ${
        inspectorCollapsed
          ? "lg:overflow-y-hidden lg:h-auto lg:self-start"
          : "lg:h-full lg:min-h-0"
      }`}
    >
      {inspectorCollapsed ? (
        <>
          {/* Desktop Collapsed 56px Right Icon Rail */}
          <div className="hidden lg:flex flex-col items-center gap-2 py-2.5 px-1">
            <button
              type="button"
              onClick={() => onSetInspectorCollapsed(false)}
              title={t.expandInspector}
              aria-label={t.expandInspector}
              className="pressable w-9 h-9 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              <PanelRightOpen className="w-4 h-4" strokeWidth={1.8} />
            </button>

            <div className="w-5 h-px bg-[var(--border-hairline)] my-0.5" />

            <button
              type="button"
              onClick={() => {
                onSetInspectorTab("comments");
                onSetInspectorCollapsed(false);
              }}
              title={`${unitLabels.tabName} (${result.meta.total.toLocaleString()})`}
              aria-label={unitLabels.tabName}
              className={`relative pressable w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${
                inspectorTab === "comments"
                  ? "bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              }`}
            >
              <MessageSquare className="w-4 h-4" strokeWidth={1.8} />
              {selectedBin !== null && (
                <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[var(--accent-primary)]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                onSetInspectorTab("peaks");
                onSetInspectorCollapsed(false);
              }}
              title={`${t.tabPeaks} · ${result.peaks.length}`}
              aria-label={t.tabPeaks}
              className={`pressable w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${
                inspectorTab === "peaks"
                  ? "bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              }`}
            >
              <Flame className="w-4 h-4" strokeWidth={1.8} />
            </button>

            <button
              type="button"
              onClick={() => {
                onSetInspectorTab("breakdown");
                onSetInspectorCollapsed(false);
              }}
              title={`${t.tabBreakdown} · ${emotionalTotal.toLocaleString()}`}
              aria-label={t.tabBreakdown}
              className={`pressable w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${
                inspectorTab === "breakdown"
                  ? "bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              }`}
            >
              <PieChart className="w-4 h-4" strokeWidth={1.8} />
            </button>
          </div>

          {/* Mobile / Tablet Compact Collapsed Bar */}
          <div className="flex lg:hidden items-center justify-between gap-2 px-3.5 py-2.5">
            <span className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-primary)] truncate">
              <MessageSquare className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" strokeWidth={1.8} />
              <span className="truncate">
                {unitLabels.tabName} ({result.meta.total.toLocaleString()}) · {t.tabPeaks} · {t.tabBreakdown}
              </span>
            </span>
            <button
              type="button"
              onClick={() => onSetInspectorCollapsed(false)}
              title={t.expandInspector}
              aria-label={t.expandInspector}
              className="pressable min-h-[40px] px-2.5 rounded-lg inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer shrink-0"
            >
              <PanelRightOpen className="w-4 h-4" strokeWidth={1.8} />
              <span>{t.inspectorTitle}</span>
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="flex items-stretch border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] shrink-0">
            <div
              role="tablist"
              aria-label={t.inspectorTitle}
              className="flex-1 grid grid-cols-3 min-w-0"
            >
              <button
                type="button"
                role="tab"
                aria-selected={inspectorTab === "comments"}
                onClick={() => onSetInspectorTab("comments")}
                className={`pressable min-h-[44px] sm:min-h-[40px] px-2 py-2 text-xs truncate cursor-pointer ${
                  inspectorTab === "comments"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-[inset_0_-2px_0_var(--accent-primary)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {unitLabels.tabName} {result.meta.total.toLocaleString()}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inspectorTab === "peaks"}
                onClick={() => onSetInspectorTab("peaks")}
                className={`pressable min-h-[44px] sm:min-h-[40px] px-2 py-2 text-xs truncate cursor-pointer ${
                  inspectorTab === "peaks"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-[inset_0_-2px_0_var(--accent-primary)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {t.tabPeaks}
                {result.peaks.length > 0 ? ` ${result.peaks.length}` : ""}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inspectorTab === "breakdown"}
                onClick={() => onSetInspectorTab("breakdown")}
                className={`pressable min-h-[44px] sm:min-h-[40px] px-2 py-2 text-xs truncate cursor-pointer ${
                  inspectorTab === "breakdown"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-[inset_0_-2px_0_var(--accent-primary)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {t.tabBreakdown}
              </button>
            </div>
            <button
              type="button"
              onClick={() => onSetInspectorCollapsed(true)}
              title={t.collapseInspector}
              aria-label={t.collapseInspector}
              className="pressable inline-flex items-center justify-center w-11 sm:w-9 shrink-0 border-l border-[var(--border-hairline)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] cursor-pointer"
            >
              <PanelRightClose className="w-4 h-4" strokeWidth={1.8} />
            </button>
          </div>

          {inspectorTab === "comments" ? (
            <div className="min-h-0 flex-1 flex flex-col overflow-hidden">
              <CommentInspector
                docked
                result={result}
                lang={lang}
                dark={dark}
                selectedBin={selectedBin}
                onClearBin={() => onSelectBin(null)}
              />
            </div>
          ) : inspectorTab === "peaks" ? (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <PeakCards
                embedded
                hideSparsity
                result={result}
                lang={lang}
                dark={dark}
                selectedBin={selectedBin}
                onSelectBin={(idx) => {
                  const next = idx === selectedBin ? null : idx;
                  onSelectBin(next);
                  if (next !== null) {
                    onSetInspectorTab("comments");
                    onSetInspectorCollapsed(false);
                  }
                }}
              />
            </div>
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <EmotionDonutCard
                embedded
                result={result}
                lang={lang}
                dark={dark}
                presets={presets}
                customRows={customRows}
              />
            </div>
          )}
        </>
      )}
    </aside>
  );
}
