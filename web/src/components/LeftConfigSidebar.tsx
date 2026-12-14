import { useRef, type RefObject } from "react";
import {
  AlertTriangle,
  Cat,
  Check,
  CheckCircle2,
  ChevronDown,
  Database,
  Download,
  FileJson,
  FileSpreadsheet,
  Globe,
  Layers,
  Link2,
  Loader2,
  Music2,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Play,
  PlugZap,
  Plus,
  Server,
  SlidersHorizontal,
  Sparkles,
  Trees,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import type {
  AnalyzeResponse,
  BackendType,
  CompareInputDraft,
  CompareVideoSlot,
  CustomTaxonomyRow,
  DiscoverResponse,
  HealthResponse,
  Lang,
  PreflightReport,
  PresetsResponse,
  SourceType,
} from "../types";
import { getCopy, localizeLabel } from "../i18n";
import { resolveSeriesColor } from "../lib/palette";
import {
  cleanSampleTitle,
  isYoutubeUrl,
  providerShortName,
  TAXONOMY_DISPLAY,
} from "../lib/studioHelpers";
import { COMPARE_SLOT_COLORS, MAX_COMPARE_SLOTS } from "../lib/compareUtils";
import { downloadCsv, downloadManifest } from "../utils/export";
import { BrandMark } from "./BrandMark";

function SampleIcon({ id, active }: { id: string; active?: boolean }) {
  const cls = `w-4 h-4 ${active ? "text-[var(--accent-primary)]" : "text-[var(--text-secondary)]"}`;
  if (id === "sample_hajimi") return <Music2 className={cls} strokeWidth={1.8} />;
  if (id === "sample_cat_house") return <Cat className={cls} strokeWidth={1.8} />;
  if (id === "sample_mountain_water") return <Trees className={cls} strokeWidth={1.8} />;
  return <Sparkles className={cls} strokeWidth={1.8} />;
}

export interface LeftConfigSidebarProps {
  lang: Lang;
  dark: boolean;
  sidebarCollapsed: boolean;
  sourceType: SourceType;
  sampleId: string;
  bilibiliUrl: string;
  uploadedFile: File | null;
  extraFiles?: File[];
  alignComments?: boolean;
  presets: PresetsResponse;
  taxonomyId: string;
  customRows: CustomTaxonomyRow[];
  discoverMaxCategories: number;
  focusedTaxLabel: string | null;
  settingsOpen: boolean;
  binMode: "auto" | "custom";
  binSecInput: string;
  relativeProgress: boolean;
  titleOverride: string;
  backend: BackendType;
  modelName: string;
  extApiBaseUrl: string;
  extModelName: string;
  health: HealthResponse | null;
  connectionState: "checking" | "connected" | "demo";
  isUniversalAiActive: boolean;
  loading: boolean;
  discoverLoading: boolean;
  discoveryResult: DiscoverResponse | null;
  result: AnalyzeResponse | null;
  canAnalyze: boolean;
  preflight?: PreflightReport;
  hasPendingChanges: boolean;
  stagedSourceDiffersFromResult: boolean;
  apiBase?: string;
  latencyMs?: number | null;
  onReturnStartHome?: () => void;
  onToggleLang?: () => void;
  onSetSidebarCollapsed: (collapsed: boolean) => void;
  onSetSourceType: (src: SourceType) => void;
  onSelectSample: (sampleId: string) => void;
  onChangeBilibiliUrl: (url: string) => void;
  onSelectFile: (file: File | null) => void;
  onSelectFiles?: (files: File[]) => void;
  onRemoveExtraFile?: (idx: number) => void;
  onSetAlignComments?: (val: boolean) => void;
  onSetTaxonomyId: (taxId: string) => void;
  onSetDiscoverMaxCategories: (n: number) => void;
  onSetFocusedTaxLabel: (next: string | null | ((prev: string | null) => string | null)) => void;
  onSetDiscoveryReviewOpen: (open: boolean) => void;
  onToggleSettingsOpen: () => void;
  onSetBinMode: (mode: "auto" | "custom") => void;
  onSetBinSecInput: (val: string) => void;
  onSetRelativeProgress: (val: boolean) => void;
  onSetTitleOverride: (val: string) => void;
  onOpenBackendModal: () => void;
  onExecuteAnalyze: (override?: { sourceType?: SourceType; sampleId?: string }) => void;
  exportMenuOpen?: boolean;
  exportMenuRef?: RefObject<HTMLDivElement | null>;
  onToggleExportMenu?: () => void;
  onCloseExportMenu?: () => void;
  onExportPng?: () => void;
  compareSlots?: CompareVideoSlot[];
  compareMode?: boolean;
  activeCompareSlotId?: string | null;
  extraCompareDrafts?: CompareInputDraft[];
  onAddCompareDraft?: () => void;
  onUpdateCompareDraft?: (id: string, patch: Partial<CompareInputDraft>) => void;
  onRemoveCompareDraft?: (id: string) => void;
  onToggleCompareMode?: (enabled: boolean) => void;
  onFocusCompareSlot?: (slotId: string) => void;
  onRemoveCompareSlot?: (slotId: string) => void;
  onClearCompareSlots?: () => void;
}

export function LeftConfigSidebar({
  lang,
  dark,
  sidebarCollapsed,
  sourceType,
  sampleId,
  bilibiliUrl,
  uploadedFile,
  extraFiles = [],
  alignComments = false,
  presets,
  taxonomyId,
  customRows,
  discoverMaxCategories,
  focusedTaxLabel,
  settingsOpen,
  binMode,
  binSecInput,
  relativeProgress,
  titleOverride,
  backend,
  modelName,
  extApiBaseUrl,
  extModelName,
  health,
  connectionState,
  isUniversalAiActive,
  loading,
  discoverLoading,
  discoveryResult,
  result,
  canAnalyze,
  preflight,
  hasPendingChanges,
  stagedSourceDiffersFromResult,
  apiBase = "",
  latencyMs = null,
  onReturnStartHome,
  onToggleLang,
  onSetSidebarCollapsed,
  onSetSourceType,
  onSelectSample,
  onChangeBilibiliUrl,
  onSelectFile,
  onSelectFiles,
  onRemoveExtraFile,
  onSetAlignComments,
  onSetTaxonomyId,
  onSetDiscoverMaxCategories,
  onSetFocusedTaxLabel,
  onSetDiscoveryReviewOpen,
  onToggleSettingsOpen,
  onSetBinMode,
  onSetBinSecInput,
  onSetRelativeProgress,
  onSetTitleOverride,
  onOpenBackendModal,
  onExecuteAnalyze,
  exportMenuOpen = false,
  exportMenuRef,
  onToggleExportMenu,
  onCloseExportMenu,
  onExportPng,
  compareSlots = [],
  compareMode = false,
  activeCompareSlotId = null,
  extraCompareDrafts = [],
  onAddCompareDraft,
  onUpdateCompareDraft,
  onRemoveCompareDraft,
  onToggleCompareMode,
  onFocusCompareSlot,
  onRemoveCompareSlot,
  onClearCompareSlots,
}: LeftConfigSidebarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const t = getCopy(lang);
  const serviceBadgeLabel = isUniversalAiActive
    ? providerShortName(extApiBaseUrl)
    : connectionState === "connected"
    ? apiBase.includes("modal.run")
      ? "Modal"
      : lang === "zh"
      ? "已连服务"
      : "Connected"
    : lang === "zh"
    ? "接入模型与算力"
    : "Connect AI / GPU";

  const showEditTaxonomy =
    Boolean(result) &&
    (taxonomyId === "__auto__" || taxonomyId === "__custom__" || Boolean(discoveryResult));

  return (
    <div className="lg:sticky lg:top-3.5 lg:h-[calc(100vh-28px)] flex flex-col">
      <aside
        className={`rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] min-h-0 flex-1 flex flex-col overflow-x-hidden ${
          sidebarCollapsed
            ? "px-3.5 py-2.5 lg:py-2.5 lg:px-1 lg:overflow-y-hidden"
            : "p-4 overflow-y-auto overscroll-contain"
        }`}
      >
        {/* Mobile Compact Collapsed Bar */}
        {sidebarCollapsed && (
          <div className="flex lg:hidden items-center justify-between gap-2 w-full">
            <div className="flex items-center gap-2 min-w-0">
              {onReturnStartHome && (
                <button
                  type="button"
                  onClick={onReturnStartHome}
                  title={lang === "zh" ? "DanmakuCurve · 返回首页" : "DanmakuCurve · Back to Home"}
                  className="pressable shrink-0 rounded-lg cursor-pointer"
                >
                  <BrandMark className="w-7 h-7" />
                </button>
              )}
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-primary)] truncate">
                <Database className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" strokeWidth={1.8} />
                <span className="truncate">
                  {sourceType === "sample"
                    ? cleanSampleTitle(
                        (presets?.samples.find((s) => s.id === sampleId)?.[
                          lang === "zh" ? "title_zh" : "title_en"
                        ] || t.tabSample)
                      )
                    : sourceType === "bilibili" || sourceType === "youtube"
                    ? bilibiliUrl.trim() || t.tabBilibili
                    : uploadedFile?.name || t.tabUpload}
                </span>
              </span>
            </div>
            <button
              type="button"
              onClick={() => onSetSidebarCollapsed(false)}
              title={t.expandPanel}
              aria-label={t.expandPanel}
              className="pressable min-h-[40px] px-2.5 rounded-lg inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer shrink-0"
            >
              <PanelLeftOpen className="w-4 h-4" strokeWidth={1.8} />
              <span>{t.sourceHeading}</span>
            </button>
          </div>
        )}

        {/* Desktop Collapsed 56px Pure-White Monochrome Icon Rail */}
        {sidebarCollapsed && (
          <div className="hidden lg:flex flex-col items-center gap-2 h-full w-full">
            {onReturnStartHome && (
              <>
                <button
                  type="button"
                  onClick={onReturnStartHome}
                  title={lang === "zh" ? "DanmakuCurve · 返回首页" : "DanmakuCurve · Back to Home"}
                  aria-label={lang === "zh" ? "返回首页" : "Home"}
                  className="pressable w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer hover:scale-[1.03] transition-transform"
                >
                  <BrandMark className="w-8 h-8" />
                </button>
                <div className="w-5 h-px bg-[var(--border-hairline)] my-0.5" />
              </>
            )}

            <button
              type="button"
              onClick={() => onSetSidebarCollapsed(false)}
              title={t.expandPanel}
              aria-label={t.expandPanel}
              className="pressable w-9 h-9 rounded-lg border border-[var(--border-strong)]/80 bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--accent-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-ink)] flex items-center justify-center cursor-pointer transition-colors"
            >
              <PanelLeftOpen className="w-4 h-4" strokeWidth={1.9} />
            </button>

            <div className="w-5 h-px bg-[var(--border-hairline)] my-0.5" />

            {(
              [
                { id: "sample", label: t.tabSample, icon: Sparkles },
                { id: "bilibili", label: t.tabBilibili, icon: Link2 },
                { id: "upload", label: t.tabUpload, icon: Upload },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  onSetSourceType(id);
                  onSetSidebarCollapsed(false);
                }}
                title={label}
                aria-label={label}
                className={`pressable w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${
                  (id === "bilibili"
                    ? sourceType === "bilibili" || sourceType === "youtube"
                    : sourceType === id)
                    ? "bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                }`}
              >
                <Icon className="w-4 h-4" strokeWidth={1.8} />
              </button>
            ))}

            <div className="w-5 h-px bg-[var(--border-hairline)] my-0.5" />

            <button
              type="button"
              disabled={loading || !canAnalyze}
              onClick={() => onExecuteAnalyze()}
              title={
                !result || stagedSourceDiffersFromResult
                  ? t.runBtn
                  : hasPendingChanges
                  ? t.reanalyzeChangedBtn
                  : t.reanalyzeBtn
              }
              aria-label={t.runBtn}
              className="relative pressable w-9 h-9 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[var(--accent-ink)] flex items-center justify-center cursor-pointer disabled:cursor-not-allowed"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Play className="w-4 h-4 fill-current" />
              )}
              {hasPendingChanges && canAnalyze && !loading && (
                <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-amber-400 ring-2 ring-[var(--bg-surface)]" />
              )}
            </button>

            {showEditTaxonomy && (
              <button
                type="button"
                onClick={() => onSetDiscoveryReviewOpen(true)}
                title={t.discoverEditAgain}
                aria-label={t.discoverEditAgain}
                className="pressable w-9 h-9 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <Pencil className="w-4 h-4" strokeWidth={1.8} />
              </button>
            )}

            {result && onToggleExportMenu && (
              <button
                type="button"
                onClick={() => {
                  onSetSidebarCollapsed(false);
                  onToggleExportMenu();
                }}
                title={t.exportMenu}
                aria-label={t.exportMenu}
                className="pressable w-9 h-9 rounded-lg flex items-center justify-center bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] cursor-pointer"
              >
                <Download className="w-4 h-4" strokeWidth={1.9} />
              </button>
            )}

            {compareSlots.length >= 2 && onToggleCompareMode && (
              <button
                type="button"
                onClick={() => onToggleCompareMode(!compareMode)}
                title={
                  lang === "zh"
                    ? `同屏对比 (${compareSlots.length})`
                    : `Compare (${compareSlots.length})`
                }
                aria-label={lang === "zh" ? "多视频对比" : "Compare Videos"}
                className={`pressable w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${
                  compareMode
                    ? "bg-[var(--accent-soft)] text-[var(--accent-primary)] border border-[var(--border-strong)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                }`}
              >
                <Layers className="w-4 h-4" strokeWidth={1.8} />
              </button>
            )}

            <div className="mt-auto w-full flex flex-col items-center gap-2 pt-2">
              <div className="w-5 h-px bg-[var(--border-hairline)]" />
              <button
                type="button"
                onClick={onOpenBackendModal}
                title={
                  latencyMs
                    ? `${serviceBadgeLabel} (${latencyMs} ms) · ${t.backendConfigTitle}`
                    : `${serviceBadgeLabel} · ${t.backendConfigTitle}`
                }
                aria-label={t.backendConfigTitle}
                className="relative pressable w-9 h-9 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <PlugZap className="w-4 h-4" strokeWidth={1.8} />
                <span
                  className={`absolute top-1.5 right-1.5 w-2 h-2 rounded-full ring-2 ring-[var(--bg-surface)] ${
                    connectionState === "checking"
                      ? "bg-zinc-400 animate-pulse"
                      : isUniversalAiActive || connectionState === "connected"
                      ? "bg-emerald-500"
                      : "bg-amber-400"
                  }`}
                />
              </button>

              {onToggleLang && (
                <button
                  type="button"
                  onClick={onToggleLang}
                  title={lang === "zh" ? "Switch to English" : "切换为中文"}
                  aria-label={lang === "zh" ? "Switch to English" : "切换为中文"}
                  className="pressable w-9 h-8 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)] text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center cursor-pointer"
                >
                  {lang === "zh" ? "EN" : "中"}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Full Controls Content */}
        <div className={`space-y-4 ${sidebarCollapsed ? "hidden" : "min-h-full flex flex-col"}`}>
          {/* 0. Compact Brand Identity Header inside Expanded Sidebar */}
          {onReturnStartHome && (
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={onReturnStartHome}
                className="pressable flex items-center gap-2 min-w-0 text-left cursor-pointer rounded-lg"
                title={lang === "zh" ? "返回首页" : "Back to Home"}
              >
                <BrandMark className="w-7 h-7 shrink-0" />
                <span className="font-display text-sm text-[var(--text-primary)] truncate">
                  DanmakuCurve
                </span>
              </button>
              <button
                type="button"
                onClick={() => onSetSidebarCollapsed(true)}
                title={t.collapsePanel}
                aria-label={t.collapsePanel}
                className="pressable inline-flex items-center justify-center w-8 h-8 lg:w-7 lg:h-7 rounded-lg border border-[var(--border-strong)]/80 bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--accent-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-ink)] cursor-pointer shrink-0 transition-colors"
              >
                <PanelLeftClose className="w-4 h-4" strokeWidth={1.9} />
              </button>
            </div>
          )}

          {/* 1. Data Source */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                <Database className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.8} />
                <span>{extraCompareDrafts.length > 0 ? (lang === "zh" ? "对比视频列表" : "Videos to Compare") : t.sourceHeading}</span>
              </div>
              {extraCompareDrafts.length > 0 && (
                <span className="text-[11px] font-medium text-[var(--text-muted)] tabular-nums">
                  {1 + extraCompareDrafts.length} / {MAX_COMPARE_SLOTS}
                </span>
              )}
              {!onReturnStartHome && (
                <button
                  type="button"
                  onClick={() => onSetSidebarCollapsed(true)}
                  title={t.collapsePanel}
                  aria-label={t.collapsePanel}
                  className="pressable inline-flex items-center justify-center w-8 h-8 lg:w-7 lg:h-7 rounded-lg border border-[var(--border-strong)]/80 bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--accent-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-ink)] cursor-pointer transition-colors"
                >
                  <PanelLeftClose className="w-4 h-4" strokeWidth={1.9} />
                </button>
              )}
            </div>

            {extraCompareDrafts.length > 0 ? (
              /* Symmetric A Card matching B..E cards below when Multi-Video Compare is active */
              (() => {
                const slotA = compareSlots[0];
                const isViewingA = !compareMode && Boolean(slotA && slotA.id === activeCompareSlotId);
                const aTab: "url" | "sample" | "upload" =
                  sourceType === "sample" ? "sample" : sourceType === "upload" ? "upload" : "url";
                const aPlatform =
                  aTab === "sample"
                    ? lang === "zh"
                      ? "示例"
                      : "Sample"
                    : aTab === "upload"
                    ? lang === "zh"
                      ? "文件"
                      : "File"
                    : isYoutubeUrl(bilibiliUrl)
                    ? "YouTube"
                    : bilibiliUrl.trim()
                    ? lang === "zh"
                      ? "B站"
                      : "Bilibili"
                    : lang === "zh"
                    ? "待填"
                    : "Empty";
                return (
                  <div
                    className={`relative rounded-xl border p-2.5 pl-3.5 space-y-2 transition-colors overflow-hidden ${
                      isViewingA
                        ? "border-[var(--border-strong)] bg-[var(--bg-subtle)]/85 shadow-xs"
                        : "border-[var(--border-hairline)] bg-[var(--bg-surface)]"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`absolute left-0 top-2 bottom-2 rounded-r transition-all ${
                        isViewingA ? "w-[4px]" : "w-[3px]"
                      }`}
                      style={{ backgroundColor: COMPARE_SLOT_COLORS[0] }}
                    />
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-primary)] min-w-0">
                        <span
                          className="w-4 h-4 rounded text-[10px] font-bold text-white inline-flex items-center justify-center shrink-0"
                          style={{ backgroundColor: COMPARE_SLOT_COLORS[0] }}
                        >
                          A
                        </span>
                        <span className="shrink-0">{lang === "zh" ? "视频 A" : "Video A"}</span>
                        <span className="px-1.5 py-0.2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[10px] font-medium text-[var(--text-secondary)] shrink-0">
                          {aPlatform}
                        </span>
                        {isViewingA && (
                          <span className="px-1.5 py-0.2 rounded-full bg-[var(--accent-primary)] text-[var(--accent-ink)] text-[9.5px] font-semibold shrink-0">
                            {lang === "zh" ? "查看中" : "Viewing"}
                          </span>
                        )}
                      </span>

                      <div className="inline-flex rounded-md bg-[var(--bg-subtle)] p-0.5 text-[10px] shrink-0">
                        {(
                          [
                            { id: "url", src: "bilibili" as SourceType, label: lang === "zh" ? "链接" : "URL" },
                            { id: "sample", src: "sample" as SourceType, label: lang === "zh" ? "示例" : "Sample" },
                            { id: "upload", src: "upload" as SourceType, label: lang === "zh" ? "文件" : "File" },
                          ] as const
                        ).map((k) => (
                          <button
                            key={k.id}
                            type="button"
                            onClick={() => onSetSourceType(k.src)}
                            className={`px-1.5 py-0.5 rounded cursor-pointer ${
                              aTab === k.id
                                ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-2xs"
                                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            {k.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {aTab === "url" && (
                      <input
                        type="text"
                        value={bilibiliUrl}
                        onChange={(e) => onChangeBilibiliUrl(e.target.value)}
                        placeholder={t.bilibiliPlaceholder}
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                      />
                    )}

                    {aTab === "sample" && (
                      <select
                        value={sampleId}
                        onChange={(e) => onSelectSample(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                      >
                        {(presets?.samples || []).map((s) => (
                          <option key={s.id} value={s.id}>
                            {cleanSampleTitle(lang === "zh" ? s.title_zh : s.title_en)} ({s.bvid})
                          </option>
                        ))}
                      </select>
                    )}

                    {aTab === "upload" && (
                      <label className="block w-full rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)]/60 hover:bg-[var(--bg-subtle)] px-2.5 py-2 text-[11px] text-[var(--text-secondary)] cursor-pointer truncate">
                        <input
                          type="file"
                          accept=".xml,.csv,.jsonl,.ndjson,.json,.srt,.vtt"
                          className="hidden"
                          onChange={(e) => onSelectFile(e.target.files?.[0] || null)}
                        />
                        {uploadedFile
                          ? `${uploadedFile.name} (${(uploadedFile.size / 1024).toFixed(1)} KB)`
                          : lang === "zh"
                          ? "点击选择弹幕 / 字幕文件..."
                          : "Pick danmaku / subtitle file..."}
                      </label>
                    )}

                    {slotA && (
                      <button
                        type="button"
                        onClick={() => onFocusCompareSlot?.(slotA.id)}
                        title={slotA.result.meta.title}
                        className="w-full flex items-center gap-1 text-[11px] font-medium text-emerald-700 hover:underline text-left cursor-pointer truncate"
                      >
                        <Check className="w-3 h-3 shrink-0" />
                        <span className="truncate">
                          {slotA.result.meta.title} · {slotA.result.meta.total.toLocaleString()} {lang === "zh" ? "条" : ""}
                        </span>
                      </button>
                    )}
                  </div>
                );
              })()
            ) : (
            <>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-[var(--bg-subtle)] p-1 text-xs">
              {(
                [
                  { id: "sample", label: t.tabSample, icon: Sparkles },
                  { id: "bilibili", label: t.tabBilibili, icon: Link2 },
                  { id: "upload", label: t.tabUpload, icon: Upload },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSetSourceType(id)}
                  className={`pressable flex items-center justify-center gap-1 py-1.5 rounded-md cursor-pointer ${
                    (id === "bilibili"
                      ? sourceType === "bilibili" || sourceType === "youtube"
                      : sourceType === id)
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {sourceType === "sample" && (
              <div className="space-y-2">
                <p className="text-[11px] text-[var(--text-muted)]">{t.sampleHint}</p>
                <div className="space-y-1.5">
                  {(presets?.samples || []).map((s) => {
                    const isActive = sampleId === s.id;
                    const displayTitle = cleanSampleTitle(
                      lang === "zh" ? s.title_zh : s.title_en
                    );
                    const category = lang === "zh" ? s.category_zh : s.category_en;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => onSelectSample(s.id)}
                        className={`card-lift w-full text-left px-3 py-2.5 rounded-xl border text-xs cursor-pointer flex items-center gap-3 ${
                          isActive
                            ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--text-primary)]"
                            : "border-[var(--border-hairline)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)]"
                        }`}
                      >
                        <span
                          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                            isActive ? "bg-[var(--bg-surface)]" : "bg-[var(--bg-subtle)]"
                          }`}
                        >
                          <SampleIcon id={s.id} active={isActive} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium text-[var(--text-primary)] truncate">
                            {displayTitle}
                          </span>
                          <span className="flex items-center gap-2 text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums">
                            <span>{category}</span>
                            <span className="opacity-50">/</span>
                            <span>{s.bvid}</span>
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {(sourceType === "bilibili" || sourceType === "youtube") && (
              <div className="space-y-1.5">
                <input
                  type="text"
                  value={bilibiliUrl}
                  onChange={(e) => onChangeBilibiliUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if ((e.ctrlKey || e.metaKey) && bilibiliUrl.trim() && !loading) {
                        onExecuteAnalyze();
                      } else {
                        e.currentTarget.blur();
                      }
                    }
                  }}
                  placeholder={t.bilibiliPlaceholder}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                />
                <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                  {t.bilibiliHint}
                </p>
              </div>
            )}

            {sourceType === "upload" && (
              <div className="space-y-1.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".xml,.csv,.jsonl,.ndjson,.json,.srt,.vtt"
                  onChange={(e) => {
                    const arr = Array.from(e.target.files || []);
                    if (onSelectFiles) onSelectFiles(arr);
                    else onSelectFile(arr[0] || null);
                  }}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const arr = Array.from(e.dataTransfer.files || []);
                    if (arr.length > 0) {
                      if (onSelectFiles) onSelectFiles(arr);
                      else onSelectFile(arr[0]);
                    }
                  }}
                  className="pressable w-full rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)]/60 hover:bg-[var(--bg-subtle)] hover:border-[var(--accent-primary)] px-3 py-5 text-center cursor-pointer"
                >
                  <Upload className="w-5 h-5 mx-auto text-[var(--accent-primary)] mb-1.5" />
                  <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                    {uploadedFile
                      ? extraFiles.length > 0
                        ? `${uploadedFile.name} (+${extraFiles.length})`
                        : uploadedFile.name
                      : t.uploadDrop}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-1">
                    {uploadedFile
                      ? `${(uploadedFile.size / 1024).toFixed(1)} KB`
                      : t.uploadHint}
                  </div>
                </button>
                {extraFiles.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {extraFiles.map((ef, idx) => (
                      <span
                        key={`${ef.name}-${idx}`}
                        className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]"
                      >
                        <span className="truncate max-w-[120px]">{ef.name}</span>
                        {onRemoveExtraFile && (
                          <button
                            type="button"
                            onClick={() => onRemoveExtraFile(idx)}
                            className="hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                )}
                    {(extraFiles.length > 0 || uploadedFile?.name.toLowerCase().endsWith(".info.json")) &&
                  onSetAlignComments && (
                    <label className="flex items-start gap-2 text-[11px] text-[var(--text-secondary)] pt-1 cursor-pointer leading-snug">
                      <input
                        type="checkbox"
                        checked={alignComments}
                        onChange={(e) => onSetAlignComments(e.target.checked)}
                        className="accent-[var(--accent-primary)] mt-0.5"
                      />
                      <span>{t.alignCommentsLabel}</span>
                    </label>
                  )}
              </div>
            )}
            </>
            )}

            {/* Colored B..E Compare Input Slots (Symmetric with Card A + Soft Active State) */}
            {extraCompareDrafts.map((draft, idx) => {
              const slotColor =
                COMPARE_SLOT_COLORS[(idx + 1) % COMPARE_SLOT_COLORS.length];
              const letter = String.fromCharCode(66 + idx);
              const matchedSlot = compareSlots[idx + 1];
              const isViewingSlot =
                !compareMode && Boolean(matchedSlot && matchedSlot.id === activeCompareSlotId);
              const slotPlatform =
                draft.sourceType === "sample"
                  ? lang === "zh"
                    ? "示例"
                    : "Sample"
                  : draft.sourceType === "upload"
                  ? lang === "zh"
                    ? "文件"
                    : "File"
                  : isYoutubeUrl(draft.url)
                  ? "YouTube"
                  : draft.url.trim()
                  ? lang === "zh"
                    ? "B站"
                    : "Bilibili"
                  : lang === "zh"
                  ? "待填"
                  : "Empty";
              return (
                <div
                  key={draft.id}
                  className={`relative rounded-xl border p-2.5 pl-3.5 space-y-2 transition-colors overflow-hidden ${
                    isViewingSlot
                      ? "border-[var(--border-strong)] bg-[var(--bg-subtle)]/85 shadow-xs"
                      : "border-[var(--border-hairline)] bg-[var(--bg-surface)]"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`absolute left-0 top-2 bottom-2 rounded-r transition-all ${
                      isViewingSlot ? "w-[4px]" : "w-[3px]"
                    }`}
                    style={{ backgroundColor: slotColor }}
                  />
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-primary)] min-w-0">
                      <span
                        className="w-4 h-4 rounded text-[10px] font-bold text-white inline-flex items-center justify-center shrink-0"
                        style={{ backgroundColor: slotColor }}
                      >
                        {letter}
                      </span>
                      <span className="shrink-0">{lang === "zh" ? `视频 ${letter}` : `Video ${letter}`}</span>
                      <span className="px-1.5 py-0.2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[10px] font-medium text-[var(--text-secondary)] shrink-0">
                        {slotPlatform}
                      </span>
                      {isViewingSlot && (
                        <span className="px-1.5 py-0.2 rounded-full bg-[var(--accent-primary)] text-[var(--accent-ink)] text-[9.5px] font-semibold shrink-0">
                          {lang === "zh" ? "查看中" : "Viewing"}
                        </span>
                      )}
                    </span>

                    <div className="flex items-center gap-1 shrink-0">
                      <div className="inline-flex rounded-md bg-[var(--bg-subtle)] p-0.5 text-[10px]">
                        {(
                          [
                            { id: "url", label: lang === "zh" ? "链接" : "URL" },
                            { id: "sample", label: lang === "zh" ? "示例" : "Sample" },
                            { id: "upload", label: lang === "zh" ? "文件" : "File" },
                          ] as const
                        ).map((k) => (
                          <button
                            key={k.id}
                            type="button"
                            onClick={() => onUpdateCompareDraft?.(draft.id, { sourceType: k.id })}
                            className={`px-1.5 py-0.5 rounded cursor-pointer ${
                              draft.sourceType === k.id
                                ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-2xs"
                                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            {k.label}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => onRemoveCompareDraft?.(draft.id)}
                        aria-label={lang === "zh" ? "移除对比槽位" : "Remove slot"}
                        className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {draft.sourceType === "url" && (
                    <input
                      type="text"
                      value={draft.url}
                      onChange={(e) => onUpdateCompareDraft?.(draft.id, { url: e.target.value })}
                      placeholder={t.bilibiliPlaceholder}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                    />
                  )}

                  {draft.sourceType === "sample" && (
                    <select
                      value={draft.sampleId}
                      onChange={(e) =>
                        onUpdateCompareDraft?.(draft.id, { sampleId: e.target.value })
                      }
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                    >
                      {(presets?.samples || []).map((s) => (
                        <option key={s.id} value={s.id}>
                          {cleanSampleTitle(lang === "zh" ? s.title_zh : s.title_en)} ({s.bvid})
                        </option>
                      ))}
                    </select>
                  )}

                  {draft.sourceType === "upload" && (
                    <label className="block w-full rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)]/60 hover:bg-[var(--bg-subtle)] px-2.5 py-2 text-[11px] text-[var(--text-secondary)] cursor-pointer truncate">
                      <input
                        type="file"
                        accept=".xml,.csv,.jsonl,.ndjson,.json,.srt,.vtt"
                        className="hidden"
                        onChange={(e) =>
                          onUpdateCompareDraft?.(draft.id, {
                            file: e.target.files?.[0] || null,
                          })
                        }
                      />
                      {draft.file
                        ? `${draft.file.name} (${(draft.file.size / 1024).toFixed(1)} KB)`
                        : lang === "zh"
                        ? "点击选择弹幕 / 字幕文件..."
                        : "Pick danmaku / subtitle file..."}
                    </label>
                  )}

                  {matchedSlot && (
                    <button
                      type="button"
                      onClick={() => onFocusCompareSlot?.(matchedSlot.id)}
                      title={matchedSlot.result.meta.title}
                      className="w-full flex items-center gap-1 text-[11px] font-medium text-emerald-700 hover:underline text-left cursor-pointer truncate"
                    >
                      <Check className="w-3 h-3 shrink-0" />
                      <span className="truncate">
                        {matchedSlot.result.meta.title} · {matchedSlot.result.meta.total.toLocaleString()} {lang === "zh" ? "条" : ""}
                      </span>
                    </button>
                  )}
                </div>
              );
            })}

            {onAddCompareDraft && 1 + extraCompareDrafts.length < MAX_COMPARE_SLOTS && (
              <button
                type="button"
                onClick={onAddCompareDraft}
                className="pressable w-full inline-flex items-center justify-center gap-1.5 text-xs font-medium px-3 py-2 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                <span>
                  {lang === "zh"
                    ? extraCompareDrafts.length === 0
                      ? "添加对比视频（支持 B 站 / YouTube）"
                      : "再添一条对比视频"
                    : "Add Video to Compare"}
                </span>
              </button>
            )}
          </div>

          {/* Strictly 3 Emotion Modes right on the sidebar: Default / Auto-Detect / Manual */}
          <div className="pt-2 border-t border-[var(--border-hairline)] space-y-1.5">
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              {t.taxonomyHeading}
            </div>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-[var(--bg-subtle)] p-1 text-xs">
              <button
                type="button"
                disabled={loading || discoverLoading}
                onClick={() => {
                  onSetTaxonomyId("zh_danmaku_5");
                  onSetDiscoveryReviewOpen(false);
                }}
                title={lang === "zh" ? "开心 · 惊讶 · 感动 · 愤怒 · 无感" : "Happy · Surprised · Moved · Angry · Neutral"}
                className={`pressable py-1.5 px-1.5 rounded-md cursor-pointer ${
                  taxonomyId !== "__auto__" && taxonomyId !== "__custom__"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-xs"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {lang === "zh" ? "基础五情绪" : "5 Basic"}
              </button>
              <button
                type="button"
                disabled={loading || discoverLoading}
                onClick={() => {
                  onSetTaxonomyId("__auto__");
                  onSetDiscoveryReviewOpen(false);
                }}
                title={lang === "zh" ? "按弹幕/评论内容自动识别 4–7 类细分情绪" : "Auto-discover 4–7 fine emotions from video text"}
                className={`pressable inline-flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-md cursor-pointer ${
                  taxonomyId === "__auto__"
                    ? "bg-[var(--accent-primary)] text-[var(--accent-ink)] font-medium shadow-xs"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Wand2 className="w-3 h-3 shrink-0" />
                <span>{lang === "zh" ? "自动识别" : "Auto"}</span>
              </button>
              <button
                type="button"
                disabled={loading || discoverLoading}
                onClick={() => {
                  onSetTaxonomyId("__custom__");
                  onSetDiscoveryReviewOpen(true);
                }}
                title={lang === "zh" ? "自由编辑情绪标签与关键词" : "Customize your own emotion labels & keywords"}
                className={`pressable inline-flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-md cursor-pointer ${
                  taxonomyId === "__custom__"
                    ? "bg-[var(--bg-surface)] text-[var(--accent-primary)] font-medium shadow-xs"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Pencil className="w-3 h-3 shrink-0" />
                <span>{lang === "zh" ? "自定义" : "Custom"}</span>
              </button>
            </div>
          </div>

          {/* Single Universal Model / GPU / Server Connection Card right on sidebar */}
          <div className="pt-2 border-t border-[var(--border-hairline)] space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                {lang === "zh" ? "算力与模型" : "Model & Compute"}
              </span>
              <span className="text-[11px] text-[var(--text-muted)] truncate max-w-[165px]">
                {isUniversalAiActive
                  ? `${providerShortName(extApiBaseUrl)} · ${extModelName}`
                  : backend === "hf" || backend === "vllm"
                  ? `GPU · ${modelName.split("/").pop()}`
                  : backend === "semantic" && health?.backends.includes("semantic")
                  ? lang === "zh"
                    ? "双语句向量"
                    : "Semantic"
                  : connectionState === "connected"
                  ? lang === "zh"
                    ? "已连后端"
                    : "Connected"
                  : lang === "zh"
                  ? "内置快速词表"
                  : "Built-in Fast"}
              </span>
            </div>
            <button
              type="button"
              onClick={onOpenBackendModal}
              className={`pressable w-full flex items-center justify-between gap-2 py-2 px-3 rounded-lg border text-xs cursor-pointer ${
                isUniversalAiActive || connectionState === "connected"
                  ? "border-[var(--accent-primary)]/40 bg-[var(--accent-soft)]/60 text-[var(--text-primary)] font-medium"
                  : "border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]"
              }`}
            >
              <span className="inline-flex items-center gap-1.5 truncate">
                <PlugZap className="w-3.5 h-3.5 shrink-0 text-[var(--accent-primary)]" />
                <span className="truncate">
                  {lang === "zh"
                    ? "接入任意模型 / 显卡 / 服务"
                    : "Connect Any Model / GPU / Server"}
                </span>
              </span>
              <Server className="w-3.5 h-3.5 shrink-0 text-[var(--text-muted)]" />
            </button>
          </div>

          {/* 2. Collapsible More Options */}
          <div className="pt-2 border-t border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={onToggleSettingsOpen}
              className="pressable w-full flex items-center justify-between gap-2 py-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <SlidersHorizontal
                  className="w-3.5 h-3.5 text-[var(--text-muted)]"
                  strokeWidth={1.8}
                />
                <span>{t.settingsToggle}</span>
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-200 ${
                  settingsOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {settingsOpen && (
              <div className="animate-stage-enter space-y-3.5 pt-3">
                {/* Category Template & Auto-Discovery */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] font-medium text-[var(--text-secondary)]">
                      {lang === "zh" ? "情绪分类模式" : "Emotion Mode"}
                    </label>
                    <div className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                      <span>{t.discoverMaxCountLabel}</span>
                      <select
                        value={discoverMaxCategories}
                        onChange={(e) => onSetDiscoverMaxCategories(Number(e.target.value))}
                        className="px-1.5 py-0.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] tabular-nums"
                      >
                        {[4, 5, 6, 7].map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <select
                    value={
                      taxonomyId === "__auto__" || taxonomyId === "__custom__"
                        ? taxonomyId
                        : "zh_danmaku_5"
                    }
                    onChange={(e) => {
                      onSetTaxonomyId(e.target.value);
                    }}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                  >
                    <option value="zh_danmaku_5">
                      {lang === "zh"
                        ? "基础五情绪（开心 / 惊讶 / 感动 / 愤怒 / 无感）"
                        : "5 Basic Emotions"}
                    </option>
                    <option value="__auto__">
                      {lang === "zh"
                        ? "自动识别细分情绪（GoEmotions × 大连理工本体）"
                        : "Auto-Detect Fine Emotions"}
                    </option>
                    <option value="__custom__">
                      {lang === "zh" ? "自定义情绪词表" : "Custom Emotions"}
                    </option>
                  </select>

                  {taxonomyId === "__auto__" && (
                    <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                      {lang === "zh"
                        ? "将基于标准心理学情感本体库自动识别本视频观众的细分情绪；出图后可随时微调名称与代表词。"
                        : "Automatically identifies fine-grained viewer emotions from this video's comments."}
                    </p>
                  )}

                  {taxonomyId !== "__custom__" &&
                    (() => {
                      const activeTax = presets?.taxonomies.find(
                        (tx) => tx.id === taxonomyId
                      );
                      const meta = TAXONOMY_DISPLAY[taxonomyId];
                      if (!activeTax) return null;
                      return (
                        <div className="rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-hairline)] px-3 py-2 space-y-1.5">
                          <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                            {meta
                              ? lang === "zh"
                                ? meta.descZh
                                : meta.descEn
                              : activeTax.description}
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {activeTax.labels.map((lab) => {
                              const color = resolveSeriesColor(
                                activeTax.colors[lab],
                                dark,
                                lab === activeTax.default_label
                              );
                              const isFocused = focusedTaxLabel === lab;
                              return (
                                <button
                                  key={lab}
                                  type="button"
                                  onMouseEnter={() => onSetFocusedTaxLabel(lab)}
                                  onFocus={() => onSetFocusedTaxLabel(lab)}
                                  onClick={() =>
                                    onSetFocusedTaxLabel((prev) => (prev === lab ? null : lab))
                                  }
                                  className={`pressable inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full border cursor-pointer ${
                                    isFocused
                                      ? "bg-[var(--accent-soft)] border-[var(--accent-primary)] text-[var(--accent-primary)] font-medium"
                                      : "bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-primary)]"
                                  }`}
                                >
                                  <span
                                    className="w-1.5 h-1.5 rounded-full shrink-0"
                                    style={{ backgroundColor: color }}
                                  />
                                  <span>{localizeLabel(lab, lang)}</span>
                                </button>
                              );
                            })}
                          </div>
                          {(() => {
                            const targetLab =
                              focusedTaxLabel && activeTax.labels.includes(focusedTaxLabel)
                                ? focusedTaxLabel
                                : activeTax.labels[0];
                            if (!targetLab) return null;
                            const desc = activeTax.descriptions[targetLab] || "";
                            const exs = activeTax.examples[targetLab]?.slice(0, 5) || [];
                            if (!desc && exs.length === 0) return null;
                            return (
                              <div className="rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-2.5 py-1.5 text-[11px] space-y-1">
                                <div className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                                  <span
                                    className="w-2 h-2 rounded-full shrink-0"
                                    style={{
                                      backgroundColor: resolveSeriesColor(
                                        activeTax.colors[targetLab],
                                        dark,
                                        targetLab === activeTax.default_label
                                      ),
                                    }}
                                  />
                                  <span>{localizeLabel(targetLab, lang)}</span>
                                  {desc && (
                                    <span className="font-normal text-[var(--text-secondary)]">
                                      · {desc}
                                    </span>
                                  )}
                                </div>
                                {exs.length > 0 && (
                                  <div className="flex flex-wrap items-center gap-1 text-[10px] text-[var(--text-muted)]">
                                    <span>{lang === "zh" ? "代表弹幕：" : "Examples:"}</span>
                                    {exs.map((ex) => (
                                      <span
                                        key={ex}
                                        className="px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-secondary)]"
                                      >
                                        {ex}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      );
                    })()}

                  {taxonomyId === "__custom__" && (
                    <div className="rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-hairline)] px-3 py-2 space-y-2">
                      <div className="flex flex-wrap gap-1.5">
                        {customRows.map((row, i) => (
                          <span
                            key={i}
                            className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                          >
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0"
                              style={{
                                backgroundColor: resolveSeriesColor(
                                  row.color,
                                  dark,
                                  Boolean(row.is_default)
                                ),
                              }}
                            />
                            <span>{row.label || t.colLabel}</span>
                          </span>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => onSetDiscoveryReviewOpen(true)}
                        className="pressable w-full inline-flex items-center justify-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--accent-primary)] text-[var(--accent-primary)] cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>{t.editCustomRowsBtn}</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Time Interval */}
                <div className="space-y-1.5 pt-2 border-t border-[var(--border-hairline)]">
                  <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                    {t.binSecLabel}
                  </label>
                  <div className="flex items-center gap-2">
                    <select
                      value={binMode}
                      onChange={(e) => onSetBinMode(e.target.value as "auto" | "custom")}
                      className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                    >
                      <option value="auto">{t.binAuto}</option>
                      <option value="custom">{t.binCustom}</option>
                    </select>
                    {binMode === "custom" && (
                      <input
                        type="number"
                        min={1}
                        max={600}
                        value={binSecInput}
                        onChange={(e) => onSetBinSecInput(e.target.value)}
                        className="w-20 px-2.5 py-1.5 text-xs font-mono-num rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]"
                      />
                    )}
                  </div>
                  <label className="flex items-start gap-2 text-[11px] text-[var(--text-secondary)] pt-1 cursor-pointer leading-snug">
                    <input
                      type="checkbox"
                      checked={relativeProgress}
                      onChange={(e) => onSetRelativeProgress(e.target.checked)}
                      className="accent-[var(--accent-primary)] mt-0.5"
                    />
                    <span>{t.relativeProgress}</span>
                  </label>
                </div>

                <div className="space-y-1 pt-2 border-t border-[var(--border-hairline)]">
                  <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                    {t.titleOverrideLabel}
                  </label>
                  <input
                    type="text"
                    value={titleOverride}
                    onChange={(e) => onSetTitleOverride(e.target.value)}
                    placeholder={t.titleOverridePlaceholder}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]"
                  />
                </div>

                {result && (
                  <button
                    type="button"
                    onClick={() => downloadManifest(result)}
                    className="pressable w-full inline-flex items-center justify-center gap-1.5 text-[11px] font-medium px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-canvas)] text-[var(--text-secondary)] cursor-pointer"
                  >
                    <FileJson className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                    <span>{t.exportManifest}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Explicit Staged Config Status & Preflight Checklist */}
          <div className="space-y-2 pt-1">
            {preflight && canAnalyze && !loading && (
              <div
                data-testid="sidebar-preflight"
                className={`rounded-lg border px-2.5 py-2 text-[11px] space-y-1 ${
                  preflight.ready
                    ? "bg-[var(--bg-subtle)]/75 border-[var(--border-hairline)] text-[var(--text-secondary)]"
                    : "bg-amber-500/8 border-amber-500/35 text-amber-900"
                }`}
              >
                {preflight.steps.map((step) => (
                  <div key={step.id} className="flex items-center gap-1.5 min-w-0">
                    {step.checking ? (
                      <Loader2 className="w-3 h-3 animate-spin text-[var(--text-muted)] shrink-0" />
                    ) : step.ok ? (
                      <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                    )}
                    <span className="truncate">{step.label}</span>
                  </div>
                ))}
                {!preflight.ready && preflight.blockerMessage && (
                  <div className="pt-1 border-t border-amber-500/20 text-[10px] leading-snug">
                    {preflight.blockerMessage}
                  </div>
                )}
              </div>
            )}
            {hasPendingChanges && canAnalyze && (!preflight || preflight.ready) && !loading && (
              <div
                data-testid="sidebar-pending-banner"
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--accent-soft)]/70 border border-[var(--accent-primary)]/25 text-[11px] text-[var(--text-primary)] leading-snug"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-primary)] shrink-0" />
                <span>
                  {!result || stagedSourceDiffersFromResult
                    ? t.readyToAnalyzeHint
                    : t.pendingChangesHint}
                </span>
              </div>
            )}
            <button
              type="button"
              data-testid="sidebar-analyze-btn"
              disabled={loading || !canAnalyze || Boolean(preflight && !preflight.ready)}
              onClick={() => onExecuteAnalyze()}
              className={`pressable w-full py-2.5 px-4 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] disabled:opacity-45 text-[var(--accent-ink)] text-sm font-medium flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed ${
                hasPendingChanges && canAnalyze && !loading
                  ? "ring-2 ring-[var(--accent-primary)]/30 shadow-sm"
                  : ""
              }`}
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{t.runningBtn}</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                  <span>
                    {extraCompareDrafts.length > 0
                      ? lang === "zh"
                        ? `对比分析 ${1 + extraCompareDrafts.length} 条视频`
                        : `Compare ${1 + extraCompareDrafts.length} Videos`
                      : !result || stagedSourceDiffersFromResult
                      ? t.runBtn
                      : hasPendingChanges
                      ? t.reanalyzeChangedBtn
                      : t.reanalyzeBtn}
                  </span>
                </>
              )}
            </button>

            {(showEditTaxonomy || (result && onToggleExportMenu)) && (
              <div className="pt-2 border-t border-dashed border-[var(--border-hairline)] space-y-2">
                {showEditTaxonomy && (
                  <button
                    type="button"
                    onClick={() => onSetDiscoveryReviewOpen(true)}
                    className="pressable w-full inline-flex items-center justify-center gap-1.5 text-xs font-medium px-3 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                    <span>{t.discoverEditAgain}</span>
                  </button>
                )}

                {result && onToggleExportMenu && (
                  <div ref={exportMenuRef} className="relative">
                    <button
                      type="button"
                      aria-haspopup="menu"
                      aria-expanded={exportMenuOpen}
                      onClick={onToggleExportMenu}
                      className="pressable w-full inline-flex items-center justify-center gap-1.5 text-xs font-medium px-3 py-2 rounded-xl border border-[var(--accent-primary)] bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] shadow-xs cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      <span>{t.exportMenu}</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 opacity-80 transition-transform duration-150 ${
                          exportMenuOpen ? "rotate-180" : ""
                        }`}
                      />
                    </button>

                    {exportMenuOpen && (
                      <div
                        role="menu"
                        className="animate-stage-enter absolute top-full mt-1.5 left-0 right-0 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-lg py-1 z-30"
                      >
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            onCloseExportMenu?.();
                            onExportPng?.();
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
                            onCloseExportMenu?.();
                            downloadCsv(result);
                          }}
                          className="w-full min-h-[40px] sm:min-h-[34px] px-3 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] flex items-center gap-2 cursor-pointer"
                        >
                          <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span>{t.exportCsv} (CSV)</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            onCloseExportMenu?.();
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
                )}

                {compareSlots.length >= 2 && onToggleCompareMode && (
                  <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => onToggleCompareMode(!compareMode)}
                        className="font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer hover:underline"
                      >
                        <Layers className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                        <span>
                          {compareMode
                            ? lang === "zh"
                              ? `切回单视频视图`
                              : `Single View`
                            : lang === "zh"
                            ? `查看同屏对比 (${compareSlots.length})`
                            : `Open Compare (${compareSlots.length})`}
                        </span>
                      </button>
                      {onClearCompareSlots && (
                        <button
                          type="button"
                          onClick={onClearCompareSlots}
                          className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          {lang === "zh" ? "清空" : "Clear"}
                        </button>
                      )}
                    </div>
                    <div className="space-y-1">
                      {compareSlots.map((slot, idx) => (
                        <div
                          key={slot.id}
                          className="flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[11px]"
                        >
                          <button
                            type="button"
                            onClick={() => onFocusCompareSlot?.(slot.id)}
                            title={slot.result.meta.title}
                            className="flex items-center gap-1.5 min-w-0 text-left flex-1 cursor-pointer hover:underline"
                          >
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: slot.color }}
                            />
                            <span className="truncate text-[var(--text-primary)]">
                              {String.fromCharCode(65 + idx)}. {slot.result.meta.title}
                            </span>
                          </button>
                          {onRemoveCompareSlot && (
                            <button
                              type="button"
                              onClick={() => onRemoveCompareSlot(slot.id)}
                              aria-label={lang === "zh" ? "移除" : "Remove"}
                              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-0.5 cursor-pointer shrink-0"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="mt-auto pt-3 border-t border-[var(--border-hairline)] flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onOpenBackendModal}
              className="pressable inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer truncate"
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  isUniversalAiActive || connectionState === "connected"
                    ? "bg-emerald-500"
                    : "bg-amber-400"
                }`}
              />
              <span className="truncate">{serviceBadgeLabel}</span>
            </button>
            {onToggleLang && (
              <button
                type="button"
                onClick={onToggleLang}
                className="pressable inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer shrink-0"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>{lang === "zh" ? "EN" : "中文"}</span>
              </button>
            )}
          </div>

          <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
            {t.nonPoliticalNote}
          </p>
        </div>
      </aside>
    </div>
  );
}
