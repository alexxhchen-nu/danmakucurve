import { useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Layers,
  Loader2,
  Paperclip,
  Pencil,
  Play,
  PlugZap,
  Plus,
  SlidersHorizontal,
  Wand2,
  X,
} from "lucide-react";
import {
  PromptComposer,
  PromptComposerAttachmentCard,
  PromptComposerTextarea,
  PromptComposerToolbar,
} from "./ui/PromptComposer";
import { DanmakuFieldBackdrop } from "./ui/DanmakuFieldBackdrop";
import type {
  CustomTaxonomyRow,
  Lang,
  PreflightReport,
  PresetsResponse,
} from "../types";
import { getCopy } from "../i18n";
import { COMPARE_SLOT_COLORS, parseMultiVideoUrls } from "../lib/compareUtils";
import { resolveSeriesColor } from "../lib/palette";
import { cleanSampleTitle, isYoutubeUrl } from "../lib/studioHelpers";

interface StartHomeStageProps {
  lang: Lang;
  dark?: boolean;
  presets: PresetsResponse;
  bilibiliUrl: string;
  uploadedFile: File | null;
  extraFiles?: File[];
  alignComments?: boolean;
  taxonomyId: string;
  discoverMaxCategories: number;
  binMode: "auto" | "custom";
  binSecInput: string;
  relativeProgress: boolean;
  customRows: CustomTaxonomyRow[];
  engineSummaryLabel: string;
  isEngineConnected: boolean;
  preflight?: PreflightReport;
  onChangeBilibiliUrl: (val: string) => void;
  onSelectFile: (file: File | null) => void;
  onSelectFiles?: (files: File[]) => void;
  onRemoveExtraFile?: (idx: number) => void;
  onChangeAlignComments?: (val: boolean) => void;
  onChangeTaxonomyId: (taxId: string) => void;
  onChangeDiscoverMax: (n: number) => void;
  onChangeBinMode: (mode: "auto" | "custom") => void;
  onChangeBinSecInput: (val: string) => void;
  onChangeRelativeProgress: (val: boolean) => void;
  onOpenCustomModal: () => void;
  onOpenEngineModal: () => void;
  onOpenServiceModal?: (tab?: "universal" | "service") => void;
  onSubmitStart: () => void;
  onLaunchSample: (sampleId: string, mode: "emotion" | "topic") => void;
  onLaunchSampleCompare?: () => void;
  onSubmitBatch?: (payload: { urlsText: string; files: File[]; sampleIds: string[] }) => void;
}

export function StartHomeStage({
  lang,
  dark = false,
  presets,
  bilibiliUrl,
  uploadedFile,
  extraFiles = [],
  alignComments = false,
  taxonomyId,
  discoverMaxCategories,
  binMode,
  binSecInput,
  relativeProgress,
  customRows,
  engineSummaryLabel,
  isEngineConnected,
  preflight,
  onChangeBilibiliUrl,
  onSelectFile,
  onSelectFiles,
  onRemoveExtraFile,
  onChangeAlignComments,
  onChangeTaxonomyId,
  onChangeDiscoverMax,
  onChangeBinMode,
  onChangeBinSecInput,
  onChangeRelativeProgress,
  onOpenCustomModal,
  onOpenEngineModal,
  onOpenServiceModal,
  onSubmitStart,
  onLaunchSample,
  onLaunchSampleCompare,
  onSubmitBatch,
}: StartHomeStageProps) {
  const isZh = lang === "zh";
  const t = getCopy(lang);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [homeMode, setHomeMode] = useState<"single" | "multi" | "batch">(() =>
    parseMultiVideoUrls(bilibiliUrl).length >= 2 ? "multi" : "single"
  );
  const [multiRows, setMultiRows] = useState<string[]>(() => {
    const existing = parseMultiVideoUrls(bilibiliUrl);
    if (existing.length >= 2) return existing;
    return [existing[0] || "", ""];
  });
  const [batchUrlsText, setBatchUrlsText] = useState<string>("");
  const [batchFiles, setBatchFiles] = useState<File[]>([]);
  const [batchSampleIds, setBatchSampleIds] = useState<string[]>([]);

  const syncMultiRows = (nextRows: string[]) => {
    setMultiRows(nextRows);
    onChangeBilibiliUrl(nextRows.map((s) => s.trim()).filter(Boolean).join("\n"));
  };

  const handleSwitchHomeMode = (nextMode: "single" | "multi" | "batch") => {
    if (nextMode === homeMode) return;
    if (nextMode === "multi") {
      if (uploadedFile) {
        if (onSelectFiles) onSelectFiles([]);
        else onSelectFile(null);
      }
      const parsed = parseMultiVideoUrls(bilibiliUrl);
      const seeded = parsed.length >= 2 ? parsed : [parsed[0] || "", ""];
      setMultiRows(seeded);
      setHomeMode("multi");
    } else if (nextMode === "batch") {
      if (!batchUrlsText.trim() && bilibiliUrl.trim()) {
        setBatchUrlsText(bilibiliUrl.trim());
      }
      setHomeMode("batch");
    } else {
      if (homeMode === "multi") {
        const cleaned = multiRows.map((s) => s.trim()).filter(Boolean);
        onChangeBilibiliUrl(cleaned[0] || "");
      }
      setHomeMode("single");
    }
  };

  const batchParsedUrls = batchUrlsText
    .split(/[\r\n,;，；]+/)
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith("#"));
  const batchTotalCount = batchParsedUrls.length + batchFiles.length + batchSampleIds.length;
  const isBatchMode = homeMode === "batch";
  const batchTooMany = batchTotalCount > 100;
  const canSubmitBatch = batchTotalCount >= 1 && !batchTooMany && isEngineConnected;

  const totalFiles = (uploadedFile ? 1 : 0) + extraFiles.length;
  const parsedUrls = uploadedFile ? [] : parseMultiVideoUrls(bilibiliUrl);
  const isMultiUrl = homeMode !== "batch" && parsedUrls.length >= 2;
  const isCrossPlatform =
    isMultiUrl && parsedUrls.some(isYoutubeUrl) && parsedUrls.some((u) => !isYoutubeUrl(u));
  const canSubmit = isBatchMode
    ? batchTotalCount >= 1
    : Boolean(bilibiliUrl.trim() || uploadedFile);
  const preflightReady = isBatchMode
    ? canSubmitBatch
    : preflight
    ? preflight.ready
    : canSubmit;
  const hasMultiTrackFiles =
    totalFiles > 1 ||
    Boolean(uploadedFile?.name.toLowerCase().endsWith(".info.json")) ||
    extraFiles.some((f) => f.name.toLowerCase().endsWith(".info.json"));
  const hasCustomOptions = binMode === "custom" || relativeProgress || alignComments;
  const isAutoTopic = taxonomyId === "__auto__";
  const stagedSourceLabel = uploadedFile
    ? extraFiles.length > 0
      ? `${uploadedFile.name} +${extraFiles.length}`
      : uploadedFile.name
    : bilibiliUrl.trim();
  const stagedValidCount = customRows.filter((r) => r.label.trim().length > 0).length;
  const stagedModeLabel =
    taxonomyId === "__auto__"
      ? `${isZh ? "自动识别" : "Auto-Detect"} (${discoverMaxCategories}${isZh ? " 类" : ""})`
      : taxonomyId === "__custom__"
      ? `${isZh ? "自定义词表" : "Custom"} (${stagedValidCount}${isZh ? " 类" : ""})`
      : isZh
      ? "基础五情绪"
      : "5 Basic";

  const handlePickedFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const arr = Array.from(fileList);
    if (homeMode === "batch") {
      setBatchFiles((prev) => {
        const seen = new Set(prev.map((f) => `${f.name}:${f.size}`));
        const next = [...prev];
        for (const f of arr) {
          const k = `${f.name}:${f.size}`;
          if (!seen.has(k)) {
            seen.add(k);
            next.push(f);
          }
        }
        return next.slice(0, 100);
      });
      return;
    }
    if (onSelectFiles) {
      onSelectFiles(arr);
    } else {
      onSelectFile(arr[0] || null);
    }
  };

  const submitCurrentHome = () => {
    if (isBatchMode) {
      if (canSubmitBatch && onSubmitBatch) {
        onSubmitBatch({
          urlsText: batchUrlsText,
          files: batchFiles,
          sampleIds: batchSampleIds,
        });
      }
      return;
    }
    if (canSubmit) onSubmitStart();
  };

  return (
    <div className="relative flex-1 w-full overflow-x-clip flex flex-col">
      <DanmakuFieldBackdrop dark={dark} lang={lang} variant="danmaku-speed" />
      <div className="relative z-10 flex-1 w-full min-h-[calc(100vh-64px)] max-w-[960px] mx-auto px-4 sm:px-6 pb-8 flex flex-col items-center justify-center">
        {/* Centered Hero + Unified Composable Prompt Box */}
        <section className="animate-stage-enter w-full max-w-[760px] mx-auto space-y-5">
          <div className="text-center">
            <h1 className="font-display text-3xl sm:text-[40px] leading-[1.15] text-[var(--text-primary)]">
              {isZh ? "从哪条视频开始？" : "Where shall we start?"}
            </h1>
          </div>

          <div className="space-y-0">
            {/* Emergent-Style Attached Mode Tabs */}
            <div className="flex justify-center">
              <div
                role="tablist"
                aria-label={isZh ? "分析模式" : "Analysis Mode"}
                className="inline-flex items-center gap-1 rounded-t-2xl border border-b-0 border-[var(--border-hairline)] bg-[var(--bg-subtle)]/90 p-1 relative z-10 -mb-px"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={homeMode === "single"}
                  onClick={() => handleSwitchHomeMode("single")}
                  className={`pressable inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium cursor-pointer transition-all ${
                    homeMode === "single"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Play className="w-3 h-3 fill-current" />
                  <span>{isZh ? "单视频分析" : "Single Video"}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={homeMode === "multi"}
                  onClick={() => handleSwitchHomeMode("multi")}
                  className={`pressable inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium cursor-pointer transition-all ${
                    homeMode === "multi"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>{isZh ? "多视频对比 (2–5 条)" : "Compare (2–5 Videos)"}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={homeMode === "batch"}
                  onClick={() => handleSwitchHomeMode("batch")}
                  className={`pressable inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium cursor-pointer transition-all ${
                    homeMode === "batch"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>{isZh ? "批量语料 (10–100+)" : "Batch Corpus (10–100+)"}</span>
                </button>
              </div>
            </div>

          <PromptComposer
            dragging={dragging}
            onSubmit={submitCurrentHome}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              handlePickedFiles(e.dataTransfer.files);
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".xml,.csv,.jsonl,.ndjson,.json,.srt,.vtt"
              onChange={(e) => {
                handlePickedFiles(e.target.files);
              }}
              className="hidden"
            />

            {/* Selected Primary File + Multi-Track Extra File Chips */}
            {uploadedFile && (
              <div className="flex flex-wrap items-center gap-2">
                <PromptComposerAttachmentCard
                  file={uploadedFile}
                  removeLabel={isZh ? "移除文件" : "Remove file"}
                  onRemove={() => {
                    if (onSelectFiles) {
                      onSelectFiles([]);
                    } else {
                      onSelectFile(null);
                    }
                  }}
                />
                {extraFiles.map((ef, idx) => (
                  <span
                    key={`${ef.name}-${idx}`}
                    className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                  >
                    <span className="truncate max-w-[160px]">{ef.name}</span>
                    {onRemoveExtraFile && (
                      <button
                        type="button"
                        aria-label={isZh ? `移除 ${ef.name}` : `Remove ${ef.name}`}
                        onClick={() => onRemoveExtraFile(idx)}
                        className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </span>
                ))}
              </div>
            )}

            {homeMode === "single" ? (
              <>
                <label htmlFor="start-omnibox-input" className="sr-only">
                  {isZh ? "B 站或 YouTube 视频链接 / BV 号" : "Bilibili or YouTube URL / BV ID"}
                </label>
                <PromptComposerTextarea
                  id="start-omnibox-input"
                  value={bilibiliUrl}
                  placeholder={
                    isZh
                      ? "粘贴 B 站 / YouTube 链接或 BV 号，也可拖入 XML / SRT / VTT / .info.json..."
                      : "Paste a Bilibili or YouTube URL, or drop XML / SRT / VTT / .info.json files..."
                  }
                  ariaDescribedBy={canSubmit ? "start-ready-strip" : undefined}
                  clearLabel={isZh ? "清空输入" : "Clear input"}
                  canSubmit={canSubmit}
                  onChange={(val) => {
                    const multi = parseMultiVideoUrls(val);
                    if (multi.length >= 2) {
                      setMultiRows(multi);
                      setHomeMode("multi");
                      onChangeBilibiliUrl(multi.join("\n"));
                    } else {
                      onChangeBilibiliUrl(val);
                    }
                  }}
                  onSubmitShortcut={onSubmitStart}
                  onClear={() => onChangeBilibiliUrl("")}
                />
              </>
            ) : homeMode === "batch" ? (
              <div className="space-y-2.5 pt-0.5 pb-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-semibold tabular-nums border ${
                        batchTooMany
                          ? "bg-rose-500/10 border-rose-500/35 text-rose-700"
                          : "bg-[var(--bg-subtle)] border-[var(--border-hairline)] text-[var(--text-primary)]"
                      }`}
                    >
                      {isZh ? `已排队 ${batchTotalCount} / 100` : `${batchTotalCount} / 100 queued`}
                    </span>
                    <span className="hidden sm:inline text-[var(--text-muted)] truncate">
                      {isZh ? "每行一条 B 站 / YouTube 链接" : "One Bilibili / YouTube URL per line"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {batchTotalCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setBatchUrlsText("");
                          setBatchFiles([]);
                          setBatchSampleIds([]);
                        }}
                        className="px-2 py-0.5 rounded-full text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
                      >
                        {isZh ? "清空" : "Clear"}
                      </button>
                    )}
                    {presets.samples.length >= 2 && (
                      <button
                        type="button"
                        onClick={() => setBatchSampleIds(presets.samples.map((s) => s.id))}
                        className="px-2.5 py-0.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-[11px] font-medium text-[var(--text-primary)] cursor-pointer transition-colors"
                      >
                        {isZh ? "填入 3 条示例" : "Load 3 Samples"}
                      </button>
                    )}
                  </div>
                </div>

                <textarea
                  rows={4}
                  value={batchUrlsText}
                  onChange={(e) => setBatchUrlsText(e.target.value)}
                  placeholder={
                    "https://www.bilibili.com/video/BV...\nhttps://www.youtube.com/watch?v=..."
                  }
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 focus:bg-[var(--bg-surface)] focus:border-[var(--border-strong)] px-3 py-2.5 text-xs sm:text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none resize-none min-h-[96px]"
                />

                {(batchFiles.length > 0 || batchSampleIds.length > 0) && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {batchSampleIds.map((sid) => {
                      const sMeta = presets.samples.find((s) => s.id === sid);
                      return (
                        <span
                          key={`bs-${sid}`}
                          className="inline-flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                        >
                          <span>{cleanSampleTitle(isZh ? sMeta?.title_zh || sid : sMeta?.title_en || sid)}</span>
                          <button
                            type="button"
                            onClick={() => setBatchSampleIds((prev) => prev.filter((x) => x !== sid))}
                            className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      );
                    })}
                    {batchFiles.map((f, idx) => (
                      <span
                        key={`bf-${f.name}-${idx}`}
                        className="inline-flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                      >
                        <span className="truncate max-w-[160px]">{f.name}</span>
                        <button
                          type="button"
                          onClick={() => setBatchFiles((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2 pt-0.5 pb-1.5">
                {multiRows.map((val, idx) => {
                  const color = COMPARE_SLOT_COLORS[idx % COMPARE_SLOT_COLORS.length];
                  const letter = String.fromCharCode(65 + idx);
                  const trimmed = val.trim();
                  const platLabel = !trimmed
                    ? isZh
                      ? "待填写"
                      : "Empty"
                    : isYoutubeUrl(trimmed)
                    ? "YouTube"
                    : isZh
                    ? "B站"
                    : "Bilibili";
                  return (
                    <div
                      key={idx}
                      className="relative flex items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/65 focus-within:border-[var(--border-strong)] focus-within:bg-[var(--bg-surface)] px-2.5 pl-3.5 py-1.5 transition-colors overflow-hidden"
                    >
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r"
                        style={{ backgroundColor: color }}
                      />
                      <span
                        className="w-5 h-5 rounded-md text-[11px] font-bold text-white inline-flex items-center justify-center shrink-0"
                        style={{ backgroundColor: color }}
                      >
                        {letter}
                      </span>
                      <input
                        type="text"
                        value={val}
                        onChange={(e) => {
                          const next = multiRows.slice();
                          next[idx] = e.target.value;
                          syncMultiRows(next);
                        }}
                        placeholder={
                          isZh
                            ? `粘贴第 ${idx + 1} 条 B 站 / YouTube 链接`
                            : `Paste Bilibili / YouTube URL #${idx + 1}`
                        }
                        className="flex-1 min-w-0 bg-transparent text-xs sm:text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                      />
                      <span className="shrink-0 text-[10.5px] font-medium px-2 py-0.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)]">
                        {platLabel}
                      </span>
                      {multiRows.length > 2 && (
                        <button
                          type="button"
                          aria-label={isZh ? `移除视频 ${letter}` : `Remove Video ${letter}`}
                          onClick={() => syncMultiRows(multiRows.filter((_, i) => i !== idx))}
                          className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}

                {multiRows.length < 5 && (
                  <button
                    type="button"
                    onClick={() => syncMultiRows([...multiRows, ""])}
                    className="pressable inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                    <span>
                      {isZh
                        ? `添加第 ${multiRows.length + 1} 条视频 (${multiRows.length}/5)`
                        : `Add Video #${multiRows.length + 1} (${multiRows.length}/5)`}
                    </span>
                  </button>
                )}
              </div>
            )}

            {/* Explicit Step-by-Step Preflight Status Strip */}
            {canSubmit && !isBatchMode && (
              <div
                id="start-ready-strip"
                data-testid="start-ready-strip"
                className={`mt-1.5 px-3 py-2 rounded-xl border text-xs space-y-1.5 ${
                  preflightReady
                    ? "bg-[var(--bg-subtle)]/85 border-[var(--border-hairline)] text-[var(--text-primary)]"
                    : "bg-amber-500/8 border-amber-500/35 text-[var(--text-primary)]"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
                    {(preflight?.steps || [
                      { id: "source", ok: true, label: stagedSourceLabel },
                      { id: "mode", ok: true, label: stagedModeLabel },
                    ]).map((step, idx) => (
                      <span
                        key={step.id}
                        className="inline-flex items-center gap-1 min-w-0"
                      >
                        {idx > 0 && <span className="text-[var(--text-muted)] mr-1">·</span>}
                        {step.checking ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--text-muted)] shrink-0" />
                        ) : step.ok ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        )}
                        <span
                          className={`truncate max-w-[180px] ${
                            step.ok ? "text-[var(--text-primary)] font-medium" : "text-amber-800 font-semibold"
                          }`}
                        >
                          {step.label}
                        </span>
                      </span>
                    ))}
                  </div>
                  {taxonomyId === "__custom__" && preflightReady && (
                    <button
                      type="button"
                      onClick={onOpenCustomModal}
                      className="shrink-0 text-[11px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                    >
                      {t.discoverEditAgain}
                    </button>
                  )}
                </div>
                {!preflightReady && preflight?.blockerMessage && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-amber-500/20 text-[11px] text-amber-900">
                    <span className="leading-snug">{preflight.blockerMessage}</span>
                    {preflight.actionLabel && (
                      <button
                        type="button"
                        onClick={() => {
                          if (preflight.actionTab === "custom") onOpenCustomModal();
                          else if (onOpenServiceModal)
                            onOpenServiceModal(
                              preflight.actionTab === "universal" ? "universal" : "service"
                            );
                          else onOpenEngineModal();
                        }}
                        className="shrink-0 font-semibold px-2 py-0.5 rounded-md border border-amber-600/35 bg-white/80 hover:bg-white text-amber-950 cursor-pointer"
                      >
                        {preflight.actionLabel}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {isBatchMode && canSubmit && (
              <div className="mt-1.5 px-3 py-2 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-subtle)]/85 border-[var(--border-hairline)]">
                <div className="flex flex-wrap items-center gap-2">
                  {canSubmitBatch ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  )}
                  <span className="font-medium">
                    {batchTooMany
                      ? isZh
                        ? "超出单次 100 条上限，请精简后再运行"
                        : "Exceeds 100-item per-batch cap"
                      : !isEngineConnected
                      ? isZh
                        ? "批量队列需要连接后端（点击右上角「连接算力」）"
                        : "Batch mode requires a connected backend"
                      : isZh
                      ? `就绪：共 ${batchTotalCount} 条任务 · 词表 ${stagedModeLabel}`
                      : `Ready: ${batchTotalCount} items · ${stagedModeLabel}`}
                  </span>
                </div>
              </div>
            )}

            {/* Bottom Inline Pill Toolbar */}
            <PromptComposerToolbar ariaLabel={t.taxonomyHeading}>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="pressable min-h-[48px] sm:min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 hover:bg-[var(--bg-subtle)] text-[13px] font-medium text-[var(--text-primary)] cursor-pointer"
                >
                  <Paperclip className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                  <span>{isZh ? "上传文件" : "Upload"}</span>
                </button>

                <div
                  role="group"
                  aria-label={t.taxonomyHeading}
                  className="inline-flex items-center rounded-full bg-[var(--bg-subtle)] p-1 text-[13px]"
                >
                  <button
                    type="button"
                    onClick={() => onChangeTaxonomyId("zh_danmaku_5")}
                    title={isZh ? "开心 · 惊讶 · 感动 · 愤怒 · 无感" : "Happy · Surprised · Moved · Angry · Neutral"}
                    className={`pressable min-h-[40px] sm:min-h-[28px] inline-flex items-center gap-1.5 px-3 py-1 rounded-full cursor-pointer ${
                      !isAutoTopic && taxonomyId !== "__custom__"
                        ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-xs"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <span aria-hidden="true" className="inline-flex items-center gap-0.5 shrink-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#F17B1E]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#07A4F6]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#32B39B]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#F1280A]" />
                    </span>
                    <span>{isZh ? "基础五情绪" : "5 Basic"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeTaxonomyId("__auto__")}
                    title={
                      homeMode === "multi" || homeMode === "batch"
                        ? isZh
                          ? "从全部队列视频的共同弹幕/评论中自动归纳统一情绪词表（4–7 类）"
                          : "Auto-discover a unified emotion taxonomy across all queued videos"
                        : isZh
                        ? "按弹幕/评论内容自动识别 4–7 类细分情绪"
                        : "Auto-discover 4–7 fine emotions from video text"
                    }
                    className={`pressable min-h-[40px] sm:min-h-[28px] inline-flex items-center gap-1 px-3 py-1 rounded-full cursor-pointer ${
                      isAutoTopic
                        ? "bg-[var(--accent-primary)] text-[var(--accent-ink)] font-medium shadow-xs"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <Wand2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{isZh ? "自动识别" : "Auto-Detect"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenCustomModal}
                    title={isZh ? "自由编辑情绪标签与关键词" : "Customize your own emotion labels & keywords"}
                    className={`pressable min-h-[40px] sm:min-h-[28px] inline-flex items-center gap-1 px-3 py-1 rounded-full cursor-pointer ${
                      taxonomyId === "__custom__"
                        ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-xs"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <Pencil className="w-3 h-3 shrink-0" />
                    <span>{isZh ? "自定义" : "Custom"}</span>
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={() => setOptionsOpen((v) => !v)}
                  aria-expanded={optionsOpen}
                  title={t.settingsToggle}
                  className={`pressable min-h-[48px] min-w-[48px] sm:min-h-[36px] sm:min-w-0 relative inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-full border text-[13px] cursor-pointer ${
                    optionsOpen
                      ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)] font-medium"
                      : "border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                  <span className="sr-only sm:not-sr-only">{isZh ? "选项" : "Options"}</span>
                  {hasCustomOptions && !optionsOpen && (
                    <span
                      aria-hidden="true"
                      className="w-1.5 h-1.5 rounded-full bg-[var(--accent-primary)] shrink-0"
                    />
                  )}
                </button>

                <button
                  type="submit"
                  data-testid="start-analyze-btn"
                  disabled={!canSubmit || !preflightReady}
                  aria-label={t.runBtn}
                  title={
                    !preflightReady && preflight?.blockerMessage
                      ? preflight.blockerMessage
                      : canSubmit
                      ? `${t.runBtn} (${t.ctrlEnterTip})`
                      : t.runBtn
                  }
                  className="pressable min-h-[48px] sm:min-h-[36px] px-4 py-1.5 rounded-full bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] disabled:opacity-35 text-[var(--accent-ink)] text-[13px] font-semibold inline-flex items-center gap-1.5 shadow-xs cursor-pointer disabled:cursor-not-allowed shrink-0"
                >
                  <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                  <span>
                    {isBatchMode
                      ? isZh
                        ? `开始批量分析 (${batchTotalCount} 条)`
                        : `Run Batch (${batchTotalCount})`
                      : isMultiUrl
                      ? isCrossPlatform
                        ? isZh
                          ? `跨平台对比 ${parsedUrls.length} 条`
                          : `Compare ${parsedUrls.length} (Cross-Platform)`
                        : isZh
                        ? `对比分析 ${parsedUrls.length} 条`
                        : `Compare ${parsedUrls.length} Videos`
                      : t.runBtn}
                  </span>
                </button>
              </div>
            </PromptComposerToolbar>

            {/* Inline Expandable Options Tray */}
            {optionsOpen && (
              <div className="mt-3 pt-3 border-t border-[var(--border-hairline)] grid grid-cols-1 sm:grid-cols-3 gap-3 text-[13px]">
                <div className="space-y-1">
                  <label
                    htmlFor="start-template-select"
                    className="block text-[var(--text-secondary)] font-medium"
                  >
                    {isZh ? "情绪分类模式" : "Emotion Mode"}
                  </label>
                  <select
                    id="start-template-select"
                    value={
                      taxonomyId === "__auto__" || taxonomyId === "__custom__"
                        ? taxonomyId
                        : "zh_danmaku_5"
                    }
                    onChange={(e) => onChangeTaxonomyId(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                  >
                    <option value="zh_danmaku_5">
                      {isZh ? "基础五情绪（开心 / 惊讶 / 感动 / 愤怒 / 无感）" : "5 Basic Emotions"}
                    </option>
                    <option value="__auto__">
                      {isZh ? "自动识别细分情绪（GoEmotions × 大连理工本体）" : "Auto-Detect Fine Emotions"}
                    </option>
                    <option value="__custom__">
                      {isZh ? "自定义情绪词表" : "Custom Emotions"}
                    </option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="start-max-cat"
                    className="block text-[var(--text-secondary)] font-medium"
                  >
                    {isZh ? "自动识别情绪数" : "Auto Emotion Count"}
                  </label>
                  <select
                    id="start-max-cat"
                    value={discoverMaxCategories}
                    onChange={(e) => onChangeDiscoverMax(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] tabular-nums"
                  >
                    {[4, 5, 6, 7].map((n) => (
                      <option key={n} value={n}>
                        {isZh ? `${n} 个分类` : `${n} categories`}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="start-bin-mode"
                    className="block text-[var(--text-secondary)] font-medium"
                  >
                    {t.binSecLabel}
                  </label>
                  <div className="flex items-center gap-1.5">
                    <select
                      id="start-bin-mode"
                      value={binMode}
                      onChange={(e) => onChangeBinMode(e.target.value as "auto" | "custom")}
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                    >
                      <option value="auto">{t.binAuto}</option>
                      <option value="custom">{t.binCustom}</option>
                    </select>
                    {binMode === "custom" && (
                      <input
                        type="number"
                        min={1}
                        max={600}
                        aria-label={isZh ? "自定义分段秒数" : "Custom bin seconds"}
                        value={binSecInput}
                        onChange={(e) => onChangeBinSecInput(e.target.value)}
                        className="w-16 px-2 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] tabular-nums"
                      />
                    )}
                  </div>
                  <label className="inline-flex items-center gap-1.5 pt-1 text-[var(--text-secondary)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={relativeProgress}
                      onChange={(e) => onChangeRelativeProgress(e.target.checked)}
                      className="accent-[var(--accent-primary)]"
                    />
                    <span>{t.relativeProgress}</span>
                  </label>
                </div>

                {hasMultiTrackFiles && onChangeAlignComments && (
                  <div className="sm:col-span-3 pt-1">
                    <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={alignComments}
                        onChange={(e) => onChangeAlignComments(e.target.checked)}
                        className="accent-[var(--accent-primary)]"
                      />
                      <span>{t.alignCommentsLabel}</span>
                    </label>
                  </div>
                )}

                <div className="sm:col-span-3 flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]/60">
                  <span className="text-[var(--text-muted)] inline-flex items-center gap-1.5">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        isEngineConnected ? "bg-emerald-500" : "bg-amber-400"
                      }`}
                    />
                    <span>{engineSummaryLabel}</span>
                  </span>
                  <button
                    type="button"
                    onClick={onOpenEngineModal}
                    className="inline-flex items-center gap-1 text-[var(--accent-primary)] hover:underline font-medium cursor-pointer"
                  >
                    <PlugZap className="w-3.5 h-3.5" />
                    <span>{isZh ? "更换模型与算力接口" : "Configure AI / GPU"}</span>
                  </button>
                </div>

                {taxonomyId === "__custom__" && (
                  <div className="sm:col-span-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-hairline)] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-1.5 min-w-0">
                      {customRows.map((row, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: resolveSeriesColor(row.color, dark, Boolean(row.is_default)) }}
                          />
                          <span>{row.label || t.colLabel}</span>
                        </span>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={onOpenCustomModal}
                      className="pressable shrink-0 inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--accent-primary)] text-[var(--accent-primary)] cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>{t.editCustomRowsBtn}</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </PromptComposer>
          </div>

          {/* Quiet single-line quick-try sample pills (replaces the removed 3-card gallery) */}
          {presets.samples.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1 text-xs">
              <span className="text-[var(--text-muted)]">{t.quickStartLabel}：</span>
              {presets.samples.map((s) => {
                const label = cleanSampleTitle(isZh ? s.title_zh : s.title_en);
                return (
                  <button
                    key={s.id}
                    type="button"
                    data-testid="quick-sample-pill"
                    onClick={() => onLaunchSample(s.id, isAutoTopic ? "topic" : "emotion")}
                    className="pressable px-3 py-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)]/80 hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] text-[var(--text-secondary)] backdrop-blur-xs cursor-pointer"
                  >
                    {label}
                  </button>
                );
              })}
              {onLaunchSampleCompare && presets.samples.length >= 2 && (
                <button
                  type="button"
                  onClick={onLaunchSampleCompare}
                  className="pressable inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--accent-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-ink)] text-[var(--text-primary)] font-medium backdrop-blur-xs cursor-pointer transition-colors"
                >
                  <Layers className="w-3 h-3 shrink-0" />
                  <span>{isZh ? "多视频对比体验" : "Try Multi-Video Compare"}</span>
                </button>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
