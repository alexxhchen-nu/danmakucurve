import {
  AlertTriangle,
  Clock,
  Flame,
  Info,
  MessageSquare,
  PanelRightClose,
  PanelRightOpen,
  PieChart,
} from "lucide-react";
import type {
  AnalyzeResponse,
  CustomTaxonomyRow,
  DistributionItem,
  Lang,
  PresetsResponse,
} from "../types";
import { getCopy, localizeLabel } from "../i18n";
import { getContentUnitLabels } from "../lib/studioHelpers";
import { CommentInspector } from "./CommentInspector";
import { PeakCards } from "./PeakCards";
import { EmotionDonutCard } from "./EmotionDonutCard";

export type InspectorTab = "overview" | "comments" | "peaks" | "breakdown";

export interface RightInspectorRailProps {
  result: AnalyzeResponse;
  lang: Lang;
  dark: boolean;
  presets: PresetsResponse;
  customRows: CustomTaxonomyRow[];
  inspectorCollapsed: boolean;
  inspectorTab: InspectorTab;
  selectedBin: number | null;
  animatedTotal: number;
  animatedDominantPct: number;
  dominantNonNeutral: DistributionItem | null;
  onSetInspectorCollapsed: (collapsed: boolean) => void;
  onSetInspectorTab: (tab: InspectorTab) => void;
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
  animatedTotal,
  animatedDominantPct,
  dominantNonNeutral,
  onSetInspectorCollapsed,
  onSetInspectorTab,
  onSelectBin,
}: RightInspectorRailProps) {
  const t = getCopy(lang);
  const unitLabels = getContentUnitLabels(result, lang);
  const isWallclock = unitLabels.primaryTrack === "comments_wallclock";
  const hasSparsity = result.sparsity.is_sparse && result.sparsity.warnings.length > 0;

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

  const overviewLabel = lang === "zh" ? "概览" : "Overview";

  return (
    <aside
      className={`rounded-xl border border-[var(--border-hairline)] overflow-hidden lg:sticky lg:top-3.5 flex flex-col ${
        inspectorCollapsed
          ? "bg-[var(--bg-surface)] lg:bg-[var(--bg-subtle)] lg:h-full lg:w-[56px]"
          : "bg-[var(--bg-surface)] lg:h-full lg:min-h-0"
      }`}
    >
      {inspectorCollapsed ? (
        <>
          {/* Desktop Collapsed 56px Recessed-Gray SPEED Rail (No text labels) */}
          <div className="hidden lg:flex flex-col items-center gap-2 py-2.5 px-1 h-full">
            <button
              type="button"
              onClick={() => onSetInspectorCollapsed(false)}
              title={t.expandInspector}
              aria-label={t.expandInspector}
              className="pressable w-9 h-9 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] cursor-pointer"
            >
              <PanelRightOpen className="w-4 h-4" strokeWidth={1.8} />
            </button>

            <div className="w-5 h-px bg-[var(--border-strong)]/60 my-0.5" />

            <button
              type="button"
              onClick={() => {
                onSetInspectorTab("overview");
                onSetInspectorCollapsed(false);
              }}
              title={overviewLabel}
              aria-label={overviewLabel}
              className={`relative pressable w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${
                inspectorTab === "overview"
                  ? "bg-[#6B47FF]/15 text-[#4924D9] ring-1 ring-[#6B47FF]/45"
                  : "text-[#4924D9]/85 hover:bg-[#6B47FF]/12 hover:text-[#4924D9]"
              }`}
            >
              <Info className="w-4 h-4" strokeWidth={1.9} />
              {hasSparsity && (
                <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-amber-500" />
              )}
            </button>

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
                  ? "bg-[#07A4F6]/18 text-[#0069A8] ring-1 ring-[#07A4F6]/45"
                  : "text-[#0069A8]/85 hover:bg-[#07A4F6]/12 hover:text-[#0069A8]"
              }`}
            >
              <MessageSquare className="w-4 h-4" strokeWidth={1.9} />
              {selectedBin !== null && (
                <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#07A4F6]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                onSetInspectorTab("peaks");
                onSetInspectorCollapsed(false);
              }}
              title={`${t.tabPeaks} (${result.peaks.length})`}
              aria-label={t.tabPeaks}
              className={`pressable w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${
                inspectorTab === "peaks"
                  ? "bg-[#F17B1E]/18 text-[#B34D00] ring-1 ring-[#F17B1E]/45"
                  : "text-[#B34D00]/85 hover:bg-[#F17B1E]/12 hover:text-[#B34D00]"
              }`}
            >
              <Flame className="w-4 h-4" strokeWidth={1.9} />
            </button>

            <button
              type="button"
              onClick={() => {
                onSetInspectorTab("breakdown");
                onSetInspectorCollapsed(false);
              }}
              title={t.tabBreakdown}
              aria-label={t.tabBreakdown}
              className={`pressable w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${
                inspectorTab === "breakdown"
                  ? "bg-[#32B39B]/18 text-[#0E7563] ring-1 ring-[#32B39B]/45"
                  : "text-[#0E7563]/85 hover:bg-[#32B39B]/12 hover:text-[#0E7563]"
              }`}
            >
              <PieChart className="w-4 h-4" strokeWidth={1.9} />
            </button>
          </div>

          {/* Mobile / Tablet Compact Collapsed Bar */}
          <div className="flex lg:hidden items-center justify-between gap-2 px-3.5 py-2.5">
            <span className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-primary)] truncate">
              <MessageSquare className="w-3.5 h-3.5 text-[#0069A8] shrink-0" strokeWidth={1.8} />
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
              className="flex-1 grid grid-cols-4 min-w-0"
            >
              <button
                type="button"
                role="tab"
                aria-selected={inspectorTab === "overview"}
                onClick={() => onSetInspectorTab("overview")}
                className={`pressable min-h-[44px] sm:min-h-[40px] px-1.5 py-2 text-xs truncate cursor-pointer ${
                  inspectorTab === "overview"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-[inset_0_-2px_0_var(--accent-primary)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {overviewLabel}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inspectorTab === "comments"}
                onClick={() => onSetInspectorTab("comments")}
                className={`pressable min-h-[44px] sm:min-h-[40px] px-1.5 py-2 text-xs truncate cursor-pointer ${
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
                className={`pressable min-h-[44px] sm:min-h-[40px] px-1.5 py-2 text-xs truncate cursor-pointer ${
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
                className={`pressable min-h-[44px] sm:min-h-[40px] px-1.5 py-2 text-xs truncate cursor-pointer ${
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

          {inspectorTab === "overview" ? (
            <div className="min-h-0 flex-1 overflow-y-auto p-3.5 space-y-3.5 text-xs">
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-[var(--text-muted)]">
                  {lang === "zh" ? "完整标题" : "Title"}
                </div>
                <div className="text-sm font-semibold text-[var(--text-primary)] leading-snug break-words">
                  {result.meta.title || t.chartTitle}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="p-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] space-y-1">
                  <div className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                    <MessageSquare className="w-3 h-3 text-[#0069A8] shrink-0" />
                    <span className="truncate">{unitLabels.tabName}</span>
                  </div>
                  <div className="font-semibold text-sm text-[var(--text-primary)] tabular-nums">
                    {Math.round(animatedTotal).toLocaleString()}
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] space-y-1">
                  <div className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                    <Clock className="w-3 h-3 text-[var(--text-secondary)] shrink-0" />
                    <span className="truncate">{t.kpiDuration}</span>
                  </div>
                  <div className="font-semibold text-sm text-[var(--text-primary)] tabular-nums">
                    {result.meta.duration_str}
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] space-y-1">
                  <div className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                    <Flame className="w-3 h-3 text-[#B34D00] shrink-0" />
                    <span className="truncate">{t.kpiDominant}</span>
                  </div>
                  <div
                    className="font-semibold text-xs leading-tight truncate tabular-nums"
                    style={{ color: dominantNonNeutral?.color || "var(--text-primary)" }}
                    title={
                      dominantNonNeutral
                        ? `${localizeLabel(dominantNonNeutral.label, lang)} ${animatedDominantPct.toFixed(1)}%`
                        : ""
                    }
                  >
                    {dominantNonNeutral
                      ? `${localizeLabel(dominantNonNeutral.label, lang)} ${animatedDominantPct.toFixed(0)}%`
                      : "—"}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 p-3 grid grid-cols-2 gap-x-3 gap-y-2 text-[11px]">
                <div>
                  <div className="text-[var(--text-muted)]">{lang === "zh" ? "来源格式" : "Source"}</div>
                  <div className="font-medium text-[var(--text-primary)] mt-0.5">
                    {result.meta.source_format || result.meta.source_type}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-muted)]">{lang === "zh" ? "分箱策略" : "Binning"}</div>
                  <div className="font-medium text-[var(--text-primary)] mt-0.5">
                    {result.meta.relative_progress
                      ? `${result.timeline.n_bins} ${lang === "zh" ? "段进度" : "progress bins"}`
                      : `${result.meta.bin_sec}s × ${result.timeline.n_bins}`}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-muted)]">{lang === "zh" ? "计分方式" : "Scoring"}</div>
                  <div className="font-medium text-[var(--text-primary)] mt-0.5">
                    {result.meta.backend}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-muted)]">{lang === "zh" ? "时间轴" : "Timeline"}</div>
                  <div className="font-medium text-[var(--text-primary)] mt-0.5">
                    {isWallclock
                      ? lang === "zh"
                        ? "发布顺序 0%–100%"
                        : "Posted order 0%–100%"
                      : lang === "zh"
                      ? "视频播放秒数"
                      : "Playback seconds"}
                  </div>
                </div>
              </div>

              {warnings.length > 0 && (
                <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 p-3 space-y-1.5 text-[11px] text-[var(--text-secondary)]">
                  {warnings.map((w, i) => (
                    <div key={`w-${i}`} className="leading-relaxed">
                      • {w}
                    </div>
                  ))}
                </div>
              )}

              {hasSparsity && (
                <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 space-y-1 text-[11px] text-amber-900">
                  <div className="flex items-center gap-1.5 font-semibold text-amber-800">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>{unitLabels.sparsityTitle}</span>
                  </div>
                  {result.sparsity.warnings.map((w, i) => (
                    <div key={`s-${i}`} className="leading-relaxed">
                      {w}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : inspectorTab === "comments" ? (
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
