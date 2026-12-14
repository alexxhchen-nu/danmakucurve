import { useEffect, useState } from "react";
import {
  Activity,
  Check,
  ChevronRight,
  Clock,
  Database,
  Flame,
  GitBranch,
  Info,
  Link2,
  MessageSquare,
  PanelRightClose,
  PanelRightOpen,
  PieChart,
  SlidersHorizontal,
  Sparkles,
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

  const [copiedLink, setCopiedLink] = useState(false);
  const [expandedDiag, setExpandedDiag] = useState<{ density: boolean; source: boolean }>({
    density: false,
    source: false,
  });

  useEffect(() => {
    setExpandedDiag({ density: false, source: false });
  }, [result]);

  const overviewLabel = lang === "zh" ? "概览" : "Overview";

  const rawRef = (result.meta.source_ref || "").trim();
  const copyableUrl = /^https?:\/\//i.test(rawRef)
    ? rawRef
    : result.meta.source_type === "bilibili" && /^BV[0-9A-Za-z]+$/i.test(rawRef)
    ? `https://www.bilibili.com/video/${rawRef}`
    : result.meta.source_type === "youtube" && /^[A-Za-z0-9_-]{11}$/.test(rawRef)
    ? `https://www.youtube.com/watch?v=${rawRef}`
    : null;

  const handleCopyLink = () => {
    if (!copyableUrl) return;
    navigator.clipboard?.writeText(copyableUrl).catch(() => {});
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 1800);
  };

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
              className="pressable w-9 h-9 rounded-lg border border-[var(--border-strong)]/80 bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--accent-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-ink)] flex items-center justify-center cursor-pointer transition-colors"
            >
              <PanelRightOpen className="w-4 h-4" strokeWidth={1.9} />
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
            <div className="flex items-center px-1.5 border-l border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => onSetInspectorCollapsed(true)}
                title={t.collapseInspector}
                aria-label={t.collapseInspector}
                className="pressable inline-flex items-center justify-center w-8 h-8 sm:w-7 sm:h-7 rounded-lg border border-[var(--border-strong)]/80 bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--accent-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-ink)] cursor-pointer shrink-0 transition-colors"
              >
                <PanelRightClose className="w-4 h-4" strokeWidth={1.9} />
              </button>
            </div>
          </div>

          {inspectorTab === "overview" ? (
            <div className="min-h-0 flex-1 overflow-y-auto p-3.5 space-y-3.5 text-xs">
              <div>
                <div className="text-[11px] font-medium text-[var(--text-muted)]">
                  {lang === "zh" ? "完整标题" : "Title"}
                </div>
                <div className="text-sm font-semibold text-[var(--text-primary)] leading-snug break-words mt-1">
                  {result.meta.title || t.chartTitle}
                </div>
                {copyableUrl && (
                  <div className="mt-2 flex items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] overflow-hidden">
                    <span
                      title={copyableUrl}
                      className="flex-1 min-w-0 px-2.5 py-1.5 text-[11px] font-mono text-[var(--text-secondary)] truncate"
                    >
                      {copyableUrl}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyLink}
                      className={`shrink-0 border-l border-[var(--border-hairline)] px-2.5 py-1.5 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                        copiedLink
                          ? "bg-emerald-500/12 text-emerald-700"
                          : "bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                      }`}
                    >
                      {copiedLink ? (
                        <>
                          <Check className="w-3 h-3" />
                          <span>{lang === "zh" ? "已复制" : "Copied"}</span>
                        </>
                      ) : (
                        <>
                          <Link2 className="w-3 h-3" />
                          <span>{lang === "zh" ? "复制" : "Copy"}</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>

              <div className="border-t border-[var(--border-hairline)] pt-2.5 space-y-0.5">
                <div className="text-[11px] font-medium text-[var(--text-muted)] px-1.5 pb-1">
                  {lang === "zh" ? "核心指标" : "Core Metrics"}
                </div>
                <div className="flex items-center justify-between gap-2 px-1.5 py-1.5 rounded-lg hover:bg-[var(--bg-subtle)] transition-colors">
                  <span className="inline-flex items-center gap-2 text-[var(--text-muted)]">
                    <MessageSquare className="w-3.5 h-3.5 text-[#0069A8] shrink-0" />
                    <span>{unitLabels.tabName}</span>
                  </span>
                  <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                    {Math.round(animatedTotal).toLocaleString()}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 px-1.5 py-1.5 rounded-lg hover:bg-[var(--bg-subtle)] transition-colors">
                  <span className="inline-flex items-center gap-2 text-[var(--text-muted)]">
                    <Clock className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
                    <span>{t.kpiDuration}</span>
                  </span>
                  <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                    {result.meta.duration_str}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 px-1.5 py-1.5 rounded-lg hover:bg-[var(--bg-subtle)] transition-colors">
                  <span className="inline-flex items-center gap-2 text-[var(--text-muted)]">
                    <Flame className="w-3.5 h-3.5 text-[#B34D00] shrink-0" />
                    <span>{t.kpiDominant}</span>
                  </span>
                  <span
                    className="inline-flex items-center gap-1.5 font-semibold tabular-nums truncate"
                    style={{ color: dominantNonNeutral?.color || "var(--text-primary)" }}
                    title={
                      dominantNonNeutral
                        ? `${localizeLabel(dominantNonNeutral.label, lang)} ${animatedDominantPct.toFixed(1)}%`
                        : ""
                    }
                  >
                    {dominantNonNeutral ? (
                      <>
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: dominantNonNeutral.color }}
                        />
                        <span>
                          {localizeLabel(dominantNonNeutral.label, lang)}{" "}
                          {animatedDominantPct.toFixed(0)}%
                        </span>
                      </>
                    ) : (
                      "—"
                    )}
                  </span>
                </div>
              </div>

              <div className="border-t border-[var(--border-hairline)] pt-2.5 space-y-0.5">
                <div className="text-[11px] font-medium text-[var(--text-muted)] px-1.5 pb-1">
                  {lang === "zh" ? "运行参数" : "Run Parameters"}
                </div>
                <div className="flex items-center justify-between gap-2 px-1.5 py-1.5 rounded-lg hover:bg-[var(--bg-subtle)] transition-colors">
                  <span className="inline-flex items-center gap-2 text-[var(--text-muted)]">
                    <Database className="w-3.5 h-3.5 shrink-0" />
                    <span>{lang === "zh" ? "来源格式" : "Source"}</span>
                  </span>
                  <span className="font-mono text-[11px] font-medium px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-primary)]">
                    {result.meta.source_format || result.meta.source_type}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 px-1.5 py-1.5 rounded-lg hover:bg-[var(--bg-subtle)] transition-colors">
                  <span className="inline-flex items-center gap-2 text-[var(--text-muted)]">
                    <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                    <span>{lang === "zh" ? "分箱策略" : "Binning"}</span>
                  </span>
                  <span className="font-mono text-[11px] font-medium px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-primary)] tabular-nums">
                    {result.meta.relative_progress
                      ? `${result.timeline.n_bins} ${lang === "zh" ? "段进度" : "progress bins"}`
                      : `${result.meta.bin_sec}s × ${result.timeline.n_bins}`}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 px-1.5 py-1.5 rounded-lg hover:bg-[var(--bg-subtle)] transition-colors">
                  <span className="inline-flex items-center gap-2 text-[var(--text-muted)]">
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    <span>{lang === "zh" ? "计分方式" : "Scoring"}</span>
                  </span>
                  <span className="font-mono text-[11px] font-medium px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-primary)]">
                    {result.meta.backend}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 px-1.5 py-1.5 rounded-lg hover:bg-[var(--bg-subtle)] transition-colors">
                  <span className="inline-flex items-center gap-2 text-[var(--text-muted)]">
                    <GitBranch className="w-3.5 h-3.5 shrink-0" />
                    <span>{lang === "zh" ? "时间轴" : "Timeline"}</span>
                  </span>
                  <span className="font-medium text-[var(--text-primary)] text-right">
                    {isWallclock
                      ? lang === "zh"
                        ? "发布顺序 0%–100%"
                        : "Posted order 0%–100%"
                      : lang === "zh"
                      ? "视频播放秒数"
                      : "Playback seconds"}
                  </span>
                </div>

                {/* Expandable Row 1: Sample Density */}
                {hasSparsity ? (
                  <div>
                    <button
                      type="button"
                      aria-expanded={expandedDiag.density}
                      onClick={() =>
                        setExpandedDiag((prev) => ({ ...prev, density: !prev.density }))
                      }
                      className="w-full flex items-center justify-between gap-2 px-1.5 py-1.5 rounded-lg hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer text-left"
                    >
                      <span className="inline-flex items-center gap-2 text-[var(--text-muted)]">
                        <Activity className="w-3.5 h-3.5 shrink-0" />
                        <span>{lang === "zh" ? "样本充足度" : "Sample Density"}</span>
                      </span>
                      <span className="inline-flex items-center gap-1 shrink-0">
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-amber-500/12 text-amber-800 text-[11px] font-medium tabular-nums">
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                          <span>
                            {lang === "zh"
                              ? `偏少 · ${result.sparsity.mean_per_bin.toFixed(1)} 条/段`
                              : `Sparse · ${result.sparsity.mean_per_bin.toFixed(1)}/bin`}
                          </span>
                        </span>
                        <ChevronRight
                          className={`w-3.5 h-3.5 text-[var(--text-muted)] transition-transform duration-150 ${
                            expandedDiag.density ? "rotate-90" : ""
                          }`}
                        />
                      </span>
                    </button>
                    {expandedDiag.density && (
                      <div className="mt-1 mb-1.5 ml-5 pl-2.5 pr-2 py-2 rounded-lg bg-[var(--bg-subtle)]/80 border-l-2 border-amber-400/80 text-[11px] text-[var(--text-secondary)] leading-relaxed">
                        <ul className="list-disc pl-3.5 space-y-1">
                          {result.sparsity.warnings.map((w, i) => (
                            <li key={`s-${i}`}>{w}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2 px-1.5 py-1.5 rounded-lg hover:bg-[var(--bg-subtle)] transition-colors">
                    <span className="inline-flex items-center gap-2 text-[var(--text-muted)]">
                      <Activity className="w-3.5 h-3.5 shrink-0" />
                      <span>{lang === "zh" ? "样本充足度" : "Sample Density"}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 text-[11px] font-medium tabular-nums">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                      <span>
                        {lang === "zh"
                          ? `充足 · ${result.sparsity.mean_per_bin.toFixed(1)} 条/段`
                          : `Healthy · ${result.sparsity.mean_per_bin.toFixed(1)}/bin`}
                      </span>
                    </span>
                  </div>
                )}

                {/* Expandable Row 2: Fetch Channel / Notes (when warnings present) */}
                {warnings.length > 0 && (
                  <div>
                    <button
                      type="button"
                      aria-expanded={expandedDiag.source}
                      onClick={() =>
                        setExpandedDiag((prev) => ({ ...prev, source: !prev.source }))
                      }
                      className="w-full flex items-center justify-between gap-2 px-1.5 py-1.5 rounded-lg hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer text-left"
                    >
                      <span className="inline-flex items-center gap-2 text-[var(--text-muted)]">
                        <Link2 className="w-3.5 h-3.5 shrink-0" />
                        <span>{lang === "zh" ? "抓取通道" : "Fetch Notes"}</span>
                      </span>
                      <span className="inline-flex items-center gap-1 shrink-0">
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[var(--text-secondary)] text-[11px] font-medium">
                          <span className="w-1.5 h-1.5 rounded-full bg-sky-500 shrink-0" />
                          <span>
                            {warnings.some((w) => /API|回退/i.test(w))
                              ? lang === "zh"
                                ? "API 备用通道"
                                : "API Fallback"
                              : lang === "zh"
                              ? "抓取提示"
                              : "Notes"}
                          </span>
                        </span>
                        <ChevronRight
                          className={`w-3.5 h-3.5 text-[var(--text-muted)] transition-transform duration-150 ${
                            expandedDiag.source ? "rotate-90" : ""
                          }`}
                        />
                      </span>
                    </button>
                    {expandedDiag.source && (
                      <div className="mt-1 mb-1.5 ml-5 pl-2.5 pr-2 py-2 rounded-lg bg-[var(--bg-subtle)]/80 border-l-2 border-sky-400/80 text-[11px] text-[var(--text-secondary)] leading-relaxed">
                        <ul className="list-disc pl-3.5 space-y-1">
                          {warnings.map((w, i) => (
                            <li key={`w-${i}`}>{w}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </div>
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
