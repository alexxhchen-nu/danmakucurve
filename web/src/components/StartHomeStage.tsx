import { useEffect, useRef, useState } from "react";
import {
  Flame,
  Paperclip,
  Pencil,
  Play,
  PlugZap,
  SlidersHorizontal,
  Sparkles,
  Wand2,
  X,
} from "lucide-react";
import type {
  AnalyzeResponse,
  CustomTaxonomyRow,
  DiscoverResponse,
  Lang,
  PresetsResponse,
  SamplePreset,
} from "../types";
import { getCopy, localizeLabel } from "../i18n";
import { resolveSeriesColor } from "../lib/palette";

interface StartHomeStageProps {
  lang: Lang;
  dark?: boolean;
  presets: PresetsResponse;
  bilibiliUrl: string;
  uploadedFile: File | null;
  taxonomyId: string;
  discoverMaxCategories: number;
  binMode: "auto" | "custom";
  binSecInput: string;
  relativeProgress: boolean;
  customRows: CustomTaxonomyRow[];
  engineSummaryLabel: string;
  isEngineConnected: boolean;
  onChangeBilibiliUrl: (val: string) => void;
  onSelectFile: (file: File | null) => void;
  onChangeTaxonomyId: (taxId: string) => void;
  onChangeDiscoverMax: (n: number) => void;
  onChangeBinMode: (mode: "auto" | "custom") => void;
  onChangeBinSecInput: (val: string) => void;
  onChangeRelativeProgress: (val: boolean) => void;
  onOpenCustomModal: () => void;
  onOpenEngineModal: () => void;
  onSubmitStart: () => void;
  onLaunchSample: (sampleId: string, mode: "emotion" | "topic") => void;
}

interface SamplePreviewData {
  emotion: AnalyzeResponse;
  topic?: DiscoverResponse;
}

function cleanSampleTitle(raw: string): string {
  const parts = raw.split("·");
  return parts.length > 1 ? parts.slice(1).join("·").trim() : raw;
}

/**
 * Build smooth SVG cubic-bezier path + area fill from real timeline series so
 * each gallery card shows the actual emotion waveform of that video.
 */
function MiniCurvePreview({
  preview,
  galleryMode,
  lang,
  dark,
}: {
  preview?: SamplePreviewData;
  galleryMode: "emotion" | "topic";
  lang: Lang;
  dark: boolean;
}) {
  if (!preview) {
    return <div className="w-full h-full bg-[var(--bg-subtle)]/60" />;
  }

  const { emotion, topic } = preview;
  const { timeline, meta, peaks } = emotion;
  const activeLabels = meta.taxonomy.labels.filter((l) => l !== meta.taxonomy.default_label);

  const width = 320;
  const height = 132;
  const padTop = 24;
  const padBottom = 14;
  const plotH = height - padTop - padBottom;

  let globalMax = 1;
  for (const lab of activeLabels) {
    for (const v of timeline.counts[lab] || []) {
      if (v > globalMax) globalMax = v;
    }
  }

  const topSeries = activeLabels
    .map((lab) => {
      const arr = timeline.counts[lab] || [];
      const sum = arr.reduce((a, b) => a + b, 0);
      return {
        lab,
        arr,
        sum,
        color: resolveSeriesColor(meta.taxonomy.colors[lab], dark, lab === meta.taxonomy.default_label),
      };
    })
    .sort((a, b) => b.sum - a.sum)
    .slice(0, 3);

  const toPoints = (arr: number[]) => {
    const n = Math.max(2, arr.length);
    return arr.map((v, i) => {
      const x = (i / (n - 1)) * width;
      const y = padTop + plotH - (v / globalMax) * plotH;
      return { x, y };
    });
  };

  const smoothLine = (pts: Array<{ x: number; y: number }>) => {
    if (pts.length === 0) return "";
    if (pts.length === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const cx = ((p0.x + p1.x) / 2).toFixed(1);
      d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
    }
    return d;
  };

  const topPeak = peaks[0];
  const topicChips =
    galleryMode === "topic" && topic
      ? topic.categories.filter((c) => !c.is_default).slice(0, 3)
      : null;

  return (
    <div className="relative w-full h-full overflow-hidden bg-[var(--bg-subtle)]/55">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="w-full h-full block"
        aria-hidden="true"
      >
        {/* Subtle horizontal reference hairlines */}
        <line
          x1="0"
          y1={padTop + plotH * 0.5}
          x2={width}
          y2={padTop + plotH * 0.5}
          stroke="var(--border-hairline)"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        <line
          x1="0"
          y1={padTop + plotH}
          x2={width}
          y2={padTop + plotH}
          stroke="var(--border-hairline)"
          strokeWidth="1"
        />

        {topSeries
          .slice()
          .reverse()
          .map((s, idx) => {
            const pts = toPoints(s.arr);
            const linePath = smoothLine(pts);
            const areaPath = `${linePath} L ${width} ${height} L 0 ${height} Z`;
            const isLead = idx === topSeries.length - 1;
            return (
              <g key={s.lab}>
                <path d={areaPath} fill={s.color} fillOpacity={isLead ? 0.16 : 0.07} />
                <path
                  d={linePath}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={isLead ? 2.2 : 1.4}
                  strokeOpacity={isLead ? 0.95 : 0.65}
                  strokeLinecap="round"
                />
              </g>
            );
          })}
      </svg>

      {/* Top-left Peak or Auto-Detected Fine Emotions Overlay Pill */}
      {topicChips && topicChips.length > 0 ? (
        <div className="absolute top-2.5 left-2.5 right-2.5 flex flex-wrap gap-1">
          {topicChips.map((c) => (
            <span
              key={c.label}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--bg-surface)]/92 backdrop-blur-xs border border-[var(--border-hairline)] text-[12px] font-medium text-[var(--text-primary)]"
            >
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: resolveSeriesColor(c.color, dark) }}
              />
              <span>{localizeLabel(c.label, lang)}</span>
            </span>
          ))}
        </div>
      ) : (
        topPeak && (
          <div className="absolute top-2.5 left-2.5 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[var(--bg-surface)]/92 backdrop-blur-xs border border-[var(--border-hairline)] text-[12px] text-[var(--text-primary)] tabular-nums">
            <Flame className="w-3 h-3 text-[var(--accent-primary)] shrink-0" />
            <span className="font-medium">{topPeak.time_label}</span>
            <span className="text-[var(--text-secondary)]">
              {localizeLabel(topPeak.dominant_label, lang)}
            </span>
          </div>
        )
      )}

      {/* Top-right comment count pill */}
      <div className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-md bg-[var(--bg-surface)]/88 backdrop-blur-xs border border-[var(--border-hairline)] text-[12px] text-[var(--text-secondary)] tabular-nums">
        {meta.total.toLocaleString()} {lang === "zh" ? "条" : "items"}
      </div>
    </div>
  );
}

export function StartHomeStage({
  lang,
  dark = false,
  presets,
  bilibiliUrl,
  uploadedFile,
  taxonomyId,
  discoverMaxCategories,
  binMode,
  binSecInput,
  relativeProgress,
  customRows,
  engineSummaryLabel,
  isEngineConnected,
  onChangeBilibiliUrl,
  onSelectFile,
  onChangeTaxonomyId,
  onChangeDiscoverMax,
  onChangeBinMode,
  onChangeBinSecInput,
  onChangeRelativeProgress,
  onOpenCustomModal,
  onOpenEngineModal,
  onSubmitStart,
  onLaunchSample,
}: StartHomeStageProps) {
  const isZh = lang === "zh";
  const t = getCopy(lang);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [galleryMode, setGalleryMode] = useState<"emotion" | "topic">(
    taxonomyId === "__auto__" ? "topic" : "emotion"
  );
  const [previews, setPreviews] = useState<Record<string, SamplePreviewData>>({});

  useEffect(() => {
    let cancelled = false;
    const loadPreviews = async () => {
      const entries = await Promise.all(
        presets.samples.map(async (s: SamplePreset) => {
          try {
            const [emoRes, topRes] = await Promise.all([
              fetch(`/demo/${s.id}.json?v=emo2`),
              fetch(`/demo/discover_${s.id}.json?v=emo2`),
            ]);
            if (!emoRes.ok) return null;
            const emotion = (await emoRes.json()) as AnalyzeResponse;
            const topic = topRes.ok ? ((await topRes.json()) as DiscoverResponse) : undefined;
            return [s.id, { emotion, topic }] as const;
          } catch {
            return null;
          }
        })
      );
      if (cancelled) return;
      const map: Record<string, SamplePreviewData> = {};
      for (const entry of entries) {
        if (entry) map[entry[0]] = entry[1];
      }
      setPreviews(map);
    };
    void loadPreviews();
    return () => {
      cancelled = true;
    };
  }, [presets.samples]);

  const canSubmit = Boolean(bilibiliUrl.trim() || uploadedFile);
  const isAutoTopic = taxonomyId === "__auto__";
  const stagedSourceLabel = uploadedFile ? uploadedFile.name : bilibiliUrl.trim();
  const stagedValidCount = customRows.filter((r) => r.label.trim().length > 0).length;
  const stagedModeLabel =
    taxonomyId === "__auto__"
      ? `${isZh ? "自动识别" : "Auto-Detect"} (${discoverMaxCategories}${isZh ? " 类" : ""})`
      : taxonomyId === "__custom__"
      ? `${isZh ? "手动词表" : "Manual"} (${stagedValidCount}${isZh ? " 类" : ""})`
      : isZh
      ? "默认五情绪"
      : "Default (5)";

  return (
    <div className="w-full max-w-[1080px] mx-auto px-4 sm:px-6 pt-8 pb-14 sm:pt-14 sm:pb-20 space-y-10 sm:space-y-12">
      {/* 1. Intercom-style Calm Centered Prompt & Omnibox */}
      <section className="animate-stage-enter max-w-[760px] mx-auto space-y-5">
        <div className="text-center space-y-2">
          <h1 className="font-display text-3xl sm:text-[40px] leading-[1.15] text-[var(--text-primary)]">
            {isZh ? "从哪条视频开始？" : "Where shall we start?"}
          </h1>
          <p className="text-sm text-[var(--text-secondary)] max-w-[54ch] mx-auto">
            {isZh
              ? "粘贴 B 站视频链接、拖入弹幕文件，或直接点开下方真实视频的情绪曲线。"
              : "Paste a Bilibili link, drop a comment file, or jump into a real video curve below."}
          </p>
        </div>

        {/* Unified Composer Box */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const f = e.dataTransfer.files?.[0];
            if (f) onSelectFile(f);
          }}
          className={`rounded-2xl border bg-[var(--bg-surface)] p-3 sm:p-3.5 transition-colors shadow-[0_8px_30px_rgba(0,0,0,0.05)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.28)] ${
            dragging
              ? "border-[var(--accent-primary)] bg-[var(--accent-soft)]/30"
              : "border-[var(--border-hairline)] focus-within:border-[var(--border-strong)]"
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".xml,.csv,.jsonl,.ndjson,.json"
            onChange={(e) => {
              const f = e.target.files?.[0] || null;
              if (f) onSelectFile(f);
            }}
            className="hidden"
          />

          {/* Selected File Chip (if user picked or dropped a file without auto-running yet) */}
          {uploadedFile && (
            <div className="mb-2 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[13px] text-[var(--text-primary)]">
              <Paperclip className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
              <span className="truncate max-w-[260px] font-medium">{uploadedFile.name}</span>
              <span className="text-[var(--text-muted)] tabular-nums">
                {(uploadedFile.size / 1024).toFixed(1)} KB
              </span>
              <button
                type="button"
                onClick={() => onSelectFile(null)}
                aria-label={isZh ? "移除文件" : "Remove file"}
                className="p-1 rounded hover:bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Main URL / BV Input */}
          <label htmlFor="start-omnibox-input" className="sr-only">
            {isZh ? "B 站视频链接或 BV 号" : "Bilibili video URL or BV ID"}
          </label>
          <input
            id="start-omnibox-input"
            type="text"
            value={bilibiliUrl}
            onChange={(e) => onChangeBilibiliUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if ((e.ctrlKey || e.metaKey) && canSubmit) {
                  onSubmitStart();
                } else {
                  e.currentTarget.blur();
                }
              }
            }}
            placeholder={
              isZh
                ? "粘贴 B 站视频链接或 BV 号，也可拖入 XML / CSV / JSON 弹幕文件..."
                : "Paste a Bilibili URL or BV ID, or drag & drop an XML / CSV / JSON file..."
            }
            className="w-full min-h-[48px] sm:min-h-[42px] px-2 py-2.5 text-sm bg-transparent text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />

          {/* Explicit Readiness Status Strip */}
          {canSubmit ? (
            <div
              data-testid="start-ready-strip"
              className="mb-1.5 mx-1 px-2.5 py-1.5 rounded-lg bg-[var(--accent-soft)]/55 border border-[var(--accent-primary)]/25 flex items-center justify-between gap-2 text-xs text-[var(--text-primary)]"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2 h-2 rounded-full bg-[var(--accent-primary)] shrink-0" />
                <span className="font-semibold shrink-0">{t.startReadyPrefix}：</span>
                <span className="font-mono-num truncate max-w-[180px] sm:max-w-[240px] text-[var(--text-primary)]">
                  {stagedSourceLabel}
                </span>
                <span className="text-[var(--text-muted)] shrink-0">·</span>
                <span className="text-[var(--accent-primary)] font-medium shrink-0">
                  {stagedModeLabel}
                </span>
                <span className="hidden sm:inline text-[var(--text-secondary)] truncate">
                  · {t.startReadySuffix}
                </span>
              </div>
              {taxonomyId === "__custom__" && (
                <button
                  type="button"
                  onClick={onOpenCustomModal}
                  className="shrink-0 text-[11px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                >
                  {t.discoverEditAgain}
                </button>
              )}
            </div>
          ) : (
            <p className="px-2 pb-1 text-[12px] text-[var(--text-muted)]">{t.startEmptyHint}</p>
          )}

          {/* Bottom Inline Toolbar (Intercom attachment/submit + Midjourney mode/sliders) */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 mt-1 border-t border-[var(--border-hairline)]/70">
            <div className="flex flex-wrap items-center gap-1.5">
              {/* + Upload File Button */}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="pressable min-h-[48px] sm:min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 hover:bg-[var(--bg-subtle)] text-[13px] font-medium text-[var(--text-primary)] cursor-pointer"
              >
                <Paperclip className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                <span>{isZh ? "上传文件" : "Upload"}</span>
              </button>

              {/* Strictly 3 Emotion Modes: Default / Auto-Detect / Manual */}
              <div
                role="group"
                aria-label={t.taxonomyHeading}
                className="inline-flex items-center rounded-lg bg-[var(--bg-subtle)] p-0.5 text-[13px]"
              >
                <button
                  type="button"
                  onClick={() => {
                    onChangeTaxonomyId("zh_danmaku_5");
                    setGalleryMode("emotion");
                  }}
                  className={`pressable min-h-[48px] sm:min-h-[34px] px-2.5 sm:px-3 py-1 rounded-md cursor-pointer ${
                    !isAutoTopic && taxonomyId !== "__custom__"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {isZh ? "默认情绪" : "Default"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onChangeTaxonomyId("__auto__");
                    setGalleryMode("topic");
                  }}
                  className={`pressable min-h-[48px] sm:min-h-[34px] inline-flex items-center gap-1 px-2.5 sm:px-3 py-1 rounded-md cursor-pointer ${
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
                  className={`pressable min-h-[48px] sm:min-h-[34px] inline-flex items-center gap-1 px-2.5 sm:px-3 py-1 rounded-md cursor-pointer ${
                    taxonomyId === "__custom__"
                      ? "bg-[var(--bg-surface)] text-[var(--accent-primary)] font-medium shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Pencil className="w-3 h-3 shrink-0" />
                  <span>{isZh ? "手动" : "Manual"}</span>
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2 ml-auto">
              {/* Midjourney-style Inline Parameters Button */}
              <button
                type="button"
                onClick={() => setOptionsOpen((v) => !v)}
                aria-expanded={optionsOpen}
                title={t.settingsToggle}
                className={`pressable min-h-[48px] min-w-[48px] sm:min-h-[38px] sm:min-w-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border text-[13px] cursor-pointer ${
                  optionsOpen
                    ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)] font-medium"
                    : "border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                <span className="sr-only sm:not-sr-only">{isZh ? "选项" : "Options"}</span>
              </button>

              {/* Explicit Labeled Start Analysis CTA */}
              <button
                type="button"
                data-testid="start-analyze-btn"
                disabled={!canSubmit}
                onClick={onSubmitStart}
                aria-label={t.runBtn}
                title={canSubmit ? `${t.runBtn} (${t.ctrlEnterTip})` : t.runBtn}
                className="pressable min-h-[48px] sm:min-h-[38px] px-4 py-2 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] disabled:opacity-35 text-[var(--accent-ink)] text-[13px] font-semibold inline-flex items-center gap-1.5 shadow-xs cursor-pointer disabled:cursor-not-allowed shrink-0"
              >
                <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                <span>{t.runBtn}</span>
              </button>
            </div>
          </div>

          {/* Inline Expandable Options Tray (when user clicks Sliders button) */}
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
                    {isZh ? "默认五情绪（开心 / 惊讶 / 感动 / 愤怒 / 无感）" : "Default (5 Basic Emotions)"}
                  </option>
                  <option value="__auto__">
                    {isZh ? "自动识别细分情绪（GoEmotions × 大连理工本体）" : "Auto-Detect Fine Emotions"}
                  </option>
                  <option value="__custom__">
                    {isZh ? "手动自定义情绪词表" : "Manual Custom Emotions"}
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
        </div>
      </section>

      {/* 2. Midjourney-style Visual Explore Gallery of Real Video Curves */}
      <section className="animate-stage-delay-1 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
            <h2 className="font-display text-base text-[var(--text-primary)]">
              {isZh ? "探索真实视频弹幕曲线" : "Explore Real Video Curves"}
            </h2>
          </div>

          {/* Midjourney Explore Filter Pills */}
          <div className="inline-flex items-center gap-1 text-[13px]">
            <button
              type="button"
              onClick={() => setGalleryMode("emotion")}
              className={`pressable min-h-[48px] sm:min-h-[36px] px-3 py-1 rounded-lg cursor-pointer ${
                galleryMode === "emotion"
                  ? "bg-[var(--accent-soft)] text-[var(--accent-primary)] font-medium"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              }`}
            >
              {isZh ? "默认五情绪" : "Default"}
            </button>
            <button
              type="button"
              onClick={() => setGalleryMode("topic")}
              className={`pressable min-h-[48px] sm:min-h-[36px] px-3 py-1 rounded-lg cursor-pointer ${
                galleryMode === "topic"
                  ? "bg-[var(--accent-soft)] text-[var(--accent-primary)] font-medium"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              }`}
            >
              {isZh ? "自动细分情绪" : "Auto Emotions"}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {presets.samples.map((s) => {
            const title = cleanSampleTitle(isZh ? s.title_zh : s.title_en);
            const category = isZh ? s.category_zh : s.category_en;
            const pv = previews[s.id];
            const leadQuote =
              galleryMode === "topic"
                ? pv?.topic?.categories.find((c) => !c.is_default)?.sample_quotes?.[0] ||
                  pv?.emotion.peaks?.[0]?.quotes?.[0]
                : pv?.emotion.peaks?.[0]?.quotes?.[0];

            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onLaunchSample(s.id, galleryMode)}
                className="card-lift group text-left rounded-xl border border-[var(--border-hairline)] hover:border-[var(--accent-primary)] bg-[var(--bg-surface)] overflow-hidden cursor-pointer flex flex-col"
              >
                {/* Live Waveform Canvas */}
                <div className="h-[136px] w-full border-b border-[var(--border-hairline)]">
                  <MiniCurvePreview preview={pv} galleryMode={galleryMode} lang={lang} dark={dark} />
                </div>

                {/* Editorial Card Footer */}
                <div className="p-4 flex-1 flex flex-col justify-between gap-2.5">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[13px] text-[var(--text-muted)]">
                      <span>{category}</span>
                      <span className="tabular-nums">{s.bvid}</span>
                    </div>
                    <h3 className="font-display text-base text-[var(--text-primary)] group-hover:text-[var(--accent-primary)] transition-colors">
                      {title}
                    </h3>
                  </div>

                  {leadQuote && (
                    <p className="text-[13px] text-[var(--text-secondary)] line-clamp-1">
                      “{leadQuote}”
                    </p>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
