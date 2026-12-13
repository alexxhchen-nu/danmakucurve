import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import * as echarts from "echarts/core";
import { BarChart, LineChart, type BarSeriesOption, type LineSeriesOption } from "echarts/charts";
import {
  DataZoomComponent,
  GridComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  MarkPointComponent,
  TooltipComponent,
  type DataZoomComponentOption,
  type GridComponentOption,
  type LegendComponentOption,
  type MarkAreaComponentOption,
  type MarkLineComponentOption,
  type MarkPointComponentOption,
  type TooltipComponentOption,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import { ChevronDown, Download, RotateCcw, SlidersHorizontal } from "lucide-react";
import type { AnalyzeResponse, Lang } from "../types";
import { getCopy, localizeLabel } from "../i18n";
import { getContrastInk, resolveSeriesColor } from "../lib/palette";
import { getContentUnitLabels } from "../lib/studioHelpers";
import { downloadDataUrl, sanitizeStem } from "../utils/export";

echarts.use([
  LineChart,
  BarChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  DataZoomComponent,
  MarkPointComponent,
  MarkAreaComponent,
  MarkLineComponent,
  CanvasRenderer,
]);

type ChartOption = echarts.ComposeOption<
  | LineSeriesOption
  | BarSeriesOption
  | GridComponentOption
  | TooltipComponentOption
  | LegendComponentOption
  | DataZoomComponentOption
  | MarkPointComponentOption
  | MarkAreaComponentOption
  | MarkLineComponentOption
>;

interface EmotionChartProps {
  result: AnalyzeResponse;
  lang: Lang;
  dark: boolean;
  proportion: boolean;
  showNeutral: boolean;
  selectedBin: number | null;
  onSelectBin: (binIndex: number | null) => void;
  onToggleProportion: (val: boolean) => void;
  onToggleShowNeutral: (val: boolean) => void;
  compactHeader?: boolean;
  fillHeight?: boolean;
  embedded?: boolean;
  exportTriggerRef?: MutableRefObject<(() => void) | null>;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function EmotionChart({
  result,
  lang,
  dark,
  proportion,
  showNeutral,
  selectedBin,
  onSelectBin,
  onToggleProportion,
  onToggleShowNeutral,
  compactHeader = false,
  fillHeight = false,
  embedded = false,
  exportTriggerRef,
}: EmotionChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.EChartsType | null>(null);
  const t = getCopy(lang);
  const unitLabels = getContentUnitLabels(result, lang);

  const hasHeatmap = Boolean(result.heatmap?.bin_values?.length);
  const hasChapters = Boolean(result.chapters?.length);
  const hasComparison = Boolean(result.comparison_track);

  const [useHeatmapBars, setUseHeatmapBars] = useState<boolean>(
    () => result.heatmap?.active_backdrop === "heatmap"
  );
  const [showCompareTrack, setShowCompareTrack] = useState<boolean>(true);
  const [showChapters, setShowChapters] = useState<boolean>(true);
  const [optionsOpen, setOptionsOpen] = useState<boolean>(false);
  const optionsMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setUseHeatmapBars(result.heatmap?.active_backdrop === "heatmap");
    setShowCompareTrack(true);
    setShowChapters(true);
    setOptionsOpen(false);
  }, [result]);

  useEffect(() => {
    if (!optionsOpen) return;
    const onDown = (e: MouseEvent) => {
      if (optionsMenuRef.current && !optionsMenuRef.current.contains(e.target as Node)) {
        setOptionsOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOptionsOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [optionsOpen]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const instance = echarts.init(el);
    chartRef.current = instance;

    let rafId = 0;
    const handleResize = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => instance.resize());
    };
    window.addEventListener("resize", handleResize);

    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(handleResize) : null;
    observer?.observe(el);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", handleResize);
      observer?.disconnect();
      instance.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    const { timeline, meta, peaks } = result;
    const { labels, default_label, colors } = meta.taxonomy;
    const visibleLabels = showNeutral ? labels : labels.filter((l) => l !== default_label);

    const textColor = dark ? "#fafafa" : "#09090b";
    const mutedColor = dark ? "#a1a1aa" : "#52525b";
    const splitLineColor = dark ? "rgba(255, 255, 255, 0.10)" : "rgba(9, 9, 11, 0.08)";
    const barColor = dark ? "rgba(255, 255, 255, 0.09)" : "rgba(9, 9, 11, 0.07)";
    const tooltipBg = dark ? "rgba(18, 18, 21, 0.97)" : "rgba(255, 255, 255, 0.98)";
    const tooltipBorder = dark ? "#3f3f46" : "#e4e4e7";

    const activeHeatmap = hasHeatmap && useHeatmapBars;
    const secondaryAxisName = activeHeatmap ? t.backdropHeatmapLabel : unitLabels.totalBarName;
    const barSeriesData = activeHeatmap
      ? (result.heatmap?.bin_values || []).map((v) => Number((v * 100).toFixed(1)))
      : timeline.totals;

    const series: Array<BarSeriesOption | LineSeriesOption> = [
      {
        name: secondaryAxisName,
        type: "bar",
        yAxisIndex: 1,
        barMaxWidth: 24,
        itemStyle: {
          color: barColor,
          borderRadius: [3, 3, 0, 0],
        },
        emphasis: {
          itemStyle: {
            color: dark ? "rgba(255, 255, 255, 0.18)" : "rgba(9, 9, 11, 0.15)",
          },
        },
        data: barSeriesData,
        z: 1,
      },
    ];

    // Mark vertical highlight band if user clicked a bin or peak
    const markAreaData: any[] = [];
    if (selectedBin !== null && selectedBin >= 0 && selectedBin < timeline.axis_labels.length) {
      const labelAtBin = timeline.axis_labels[selectedBin];
      markAreaData.push([
        {
          xAxis: labelAtBin,
          itemStyle: {
            color: dark ? "rgba(255, 255, 255, 0.09)" : "rgba(9, 9, 11, 0.06)",
            borderColor: dark ? "#e4e4e7" : "#18181b",
            borderWidth: 1,
            borderType: "dashed",
          },
        },
        { xAxis: labelAtBin },
      ]);
    }

    const chapterMarkLines: Array<{ name: string; xAxis: string }> = [];
    if (hasChapters && showChapters && timeline.axis_labels.length > 0) {
      let lastBinIdx = -999;
      for (const ch of result.chapters || []) {
        const safeIdx = Math.max(0, Math.min(ch.bin_index, timeline.axis_labels.length - 1));
        if (safeIdx - lastBinIdx < 2) continue;
        lastBinIdx = safeIdx;
        const cleanTitle = ch.title.length > 12 ? `${ch.title.slice(0, 12)}…` : ch.title;
        chapterMarkLines.push({
          name: cleanTitle,
          xAxis: timeline.axis_labels[safeIdx],
        });
      }
    }

    visibleLabels.forEach((lab, idx) => {
      const rawData = proportion
        ? (timeline.proportions[lab] || []).map((v) => Number((v * 100).toFixed(1)))
        : timeline.counts[lab] || [];

      const isDefault = lab === default_label;
      const lineColor = resolveSeriesColor(colors[lab], dark, isDefault);

      const displayLab = localizeLabel(lab, lang);
      // Attach peak pins to the matching dominant label series
      const peakPins = peaks
        .filter((p) => p.dominant_label === lab && p.bin_index < rawData.length)
        .map((p) => ({
          name: p.time_label,
          coord: [timeline.axis_labels[p.bin_index], rawData[p.bin_index]],
          value: displayLab,
        }));

      series.push({
        name: displayLab,
        type: "line",
        smooth: 0.32,
        symbol: "circle",
        symbolSize: 6,
        showSymbol: rawData.length <= 25,
        yAxisIndex: 0,
        lineStyle: {
          width: isDefault ? 1.5 : 2.5,
          type: isDefault ? "dashed" : "solid",
          color: lineColor,
        },
        itemStyle: {
          color: lineColor,
        },
        areaStyle: isDefault
          ? undefined
          : {
              color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: `${lineColor}26` },
                { offset: 1, color: `${lineColor}02` },
              ]),
            },
        markPoint:
          peakPins.length > 0
            ? {
                symbol: "pin",
                symbolSize: 34,
                label: {
                  show: true,
                  fontSize: 10,
                  color: getContrastInk(lineColor),
                  formatter: () => "★",
                },
                itemStyle: {
                  color: lineColor,
                },
                data: peakPins,
              }
            : undefined,
        markArea: idx === 0 && markAreaData.length > 0 ? { silent: true, data: markAreaData } : undefined,
        markLine:
          idx === 0 && chapterMarkLines.length > 0
            ? {
                silent: true,
                symbol: ["none", "none"],
                lineStyle: {
                  color: dark ? "rgba(255,255,255,0.28)" : "rgba(9,9,11,0.24)",
                  type: "dashed",
                  width: 1,
                },
                label: {
                  show: true,
                  position: "insideEndTop",
                  color: mutedColor,
                  fontSize: 10,
                  formatter: (p: any) => String(p?.name || ""),
                },
                data: chapterMarkLines,
              }
            : undefined,
        data: rawData,
        z: isDefault ? 2 : 4,
      });

      if (hasComparison && showCompareTrack && result.comparison_track && !isDefault) {
        const compTrack = result.comparison_track;
        const compRaw = proportion
          ? (compTrack.proportions[lab] || []).map((v) => Number((v * 100).toFixed(1)))
          : compTrack.counts[lab] || [];
        if (compRaw.length > 0) {
          series.push({
            name: `${displayLab} (${t.compareTrackLabel})`,
            type: "line",
            smooth: 0.32,
            symbol: "none",
            yAxisIndex: 0,
            lineStyle: {
              width: 1.75,
              type: "dashed",
              color: lineColor,
              opacity: 0.78,
            },
            itemStyle: {
              color: lineColor,
              opacity: 0.78,
            },
            data: compRaw,
            z: 3,
          });
        }
      }
    });

    const option: ChartOption = {
      backgroundColor: "transparent",
      animationDuration: 460,
      animationEasing: "cubicOut",
      animationDurationUpdate: 320,
      animationEasingUpdate: "cubicOut",
      grid: {
        left: 48,
        right: 52,
        top: 52,
        bottom: 64,
      },
      legend: {
        top: 6,
        left: 0,
        icon: "roundRect",
        itemWidth: 12,
        itemHeight: 8,
        textStyle: {
          color: textColor,
          fontSize: 12,
        },
      },
      tooltip: {
        trigger: "axis",
        backgroundColor: tooltipBg,
        borderColor: tooltipBorder,
        borderWidth: 1,
        padding: [10, 12],
        textStyle: {
          color: textColor,
          fontSize: 12,
        },
        axisPointer: {
          type: "line",
          lineStyle: {
            color: dark ? "#64748b" : "#94a3b8",
            type: "dashed",
          },
        },
        formatter: (params: any) => {
          const items = Array.isArray(params) ? params : [params];
          if (!items.length) return "";
          const binIdx = items[0].dataIndex as number;
          const timeTitle = escapeHtml(timeline.axis_labels[binIdx] ?? "");
          const total = timeline.totals[binIdx] ?? 0;

          const rowsHtml = items
            .filter((it: any) => it.seriesName !== secondaryAxisName)
            .map((it: any) => {
              const suffix = proportion ? "%" : "";
              return `<div style="display:flex;justify-content:space-between;gap:14px;margin:2px 0;">
                <span style="display:inline-flex;align-items:center;gap:6px;">
                  <span style="width:8px;height:8px;border-radius:99px;background:${it.color};display:inline-block;"></span>
                  ${escapeHtml(it.seriesName)}
                </span>
                <span style="font-weight:600;font-variant-numeric:tabular-nums;">${it.value}${suffix}</span>
              </div>`;
            })
            .join("");

          const samples = (timeline.bin_samples[binIdx] || []).slice(0, 3);
          const quotesHtml =
            samples.length > 0
              ? `<div style="margin-top:8px;padding-top:6px;border-top:1px solid ${tooltipBorder};max-width:280px;">
                  ${samples
                    .map(
                      (s) =>
                        `<div style="font-size:11px;color:${mutedColor};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;">
                          <span style="color:${colors[s.label] || textColor};font-weight:600;">[${escapeHtml(localizeLabel(s.label, lang))}]</span>
                          ${escapeHtml(s.text)}
                        </div>`
                    )
                    .join("")}
                </div>`
              : "";

          return `<div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;gap:16px;">
              <span style="font-weight:600;font-variant-numeric:tabular-nums;">${timeTitle}</span>
              <span style="font-size:11px;color:${mutedColor};font-variant-numeric:tabular-nums;">${unitLabels.totalBarName}: ${total}</span>
            </div>
            ${rowsHtml}
            ${quotesHtml}
          </div>`;
        },
      },
      xAxis: {
        type: "category",
        data: timeline.axis_labels,
        boundaryGap: true,
        axisLine: { lineStyle: { color: splitLineColor } },
        axisLabel: {
          color: mutedColor,
          fontSize: 11,
          hideOverlap: true,
        },
      },
      yAxis: [
        {
          type: "value",
          name: proportion ? "%" : "",
          minInterval: proportion ? undefined : 1,
          nameTextStyle: { color: mutedColor, fontSize: 11 },
          axisLabel: {
            color: mutedColor,
            fontSize: 11,
            formatter: proportion ? "{value}%" : "{value}",
          },
          splitLine: { lineStyle: { color: splitLineColor } },
        },
        {
          type: "value",
          name: secondaryAxisName,
          max: activeHeatmap ? 100 : undefined,
          minInterval: activeHeatmap ? undefined : 1,
          nameTextStyle: { color: mutedColor, fontSize: 10 },
          axisLabel: {
            color: mutedColor,
            fontSize: 10,
            formatter: activeHeatmap ? "{value}%" : "{value}",
          },
          splitLine: { show: false },
        },
      ],
      dataZoom: [
        {
          type: "inside",
          start: 0,
          end: 100,
        },
        {
          type: "slider",
          height: 20,
          bottom: 12,
          borderColor: splitLineColor,
          fillerColor: dark ? "rgba(255, 255, 255, 0.14)" : "rgba(9, 9, 11, 0.10)",
          handleStyle: {
            color: dark ? "#fafafa" : "#111111",
          },
          textStyle: { color: mutedColor, fontSize: 10 },
        },
      ],
      series,
    };

    chart.setOption(option, true);

    chart.off("click");
    chart.on("click", (params: any) => {
      if (typeof params.dataIndex === "number") {
        onSelectBin(params.dataIndex === selectedBin ? null : params.dataIndex);
      }
    });
  }, [result, lang, dark, proportion, showNeutral, selectedBin, onSelectBin, t, hasHeatmap, useHeatmapBars, hasChapters, showChapters, hasComparison, showCompareTrack]);

  const handleResetZoom = () => {
    chartRef.current?.dispatchAction({
      type: "dataZoom",
      start: 0,
      end: 100,
    });
  };

  const handleExportPng = useCallback(() => {
    if (!chartRef.current) return;
    const bg = dark ? "#121215" : "#ffffff";
    const titleInk = dark ? "#fafafa" : "#09090b";
    const subInk = dark ? "#a1a1aa" : "#52525b";

    const chartUrl = chartRef.current.getDataURL({
      type: "png",
      pixelRatio: 2,
      backgroundColor: bg,
      excludeComponents: ["dataZoom"],
    });

    const img = new Image();
    img.onload = () => {
      const padX = 48;
      const headerH = 112;
      const padBottom = 32;
      const outW = img.width + padX * 2;
      const outH = img.height + headerH + padBottom;

      const canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        downloadDataUrl(chartUrl, `${sanitizeStem(result.meta.title)}_curve.png`);
        return;
      }

      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, outW, outH);

      // Draw custom title
      const displayTitle = result.meta.title || t.chartTitle;
      ctx.fillStyle = titleInk;
      ctx.font = '600 34px "Cal Sans", "Noto Sans SC", Inter, sans-serif';
      ctx.textBaseline = "top";
      ctx.fillText(displayTitle, padX, 34, outW - padX * 2);

      // Draw clean subtitle metadata
      const binLabel = result.meta.relative_progress
        ? lang === "zh"
          ? "相对进度 0%–100%"
          : "0%–100% progress"
        : lang === "zh"
        ? `每 ${result.meta.bin_sec} 秒一段`
        : `${result.meta.bin_sec}s bins`;
      const subtitle =
        lang === "zh"
          ? `共 ${result.meta.total.toLocaleString()} ${unitLabels.countUnit} · 时长 ${result.meta.duration_str} · ${binLabel}`
          : `${result.meta.total.toLocaleString()} ${unitLabels.countUnit} · ${result.meta.duration_str} · ${binLabel}`;
      ctx.fillStyle = subInk;
      ctx.font = '400 22px Inter, "Noto Sans SC", sans-serif';
      ctx.fillText(subtitle, padX, 78, outW - padX * 2);

      // Draw ECharts plot cleanly underneath
      ctx.drawImage(img, padX, headerH);

      downloadDataUrl(
        canvas.toDataURL("image/png"),
        `${sanitizeStem(result.meta.title)}_curve.png`
      );
    };
    img.src = chartUrl;
  }, [dark, lang, result, t.chartTitle, unitLabels.countUnit]);

  useEffect(() => {
    if (!exportTriggerRef) return;
    exportTriggerRef.current = handleExportPng;
    return () => {
      exportTriggerRef.current = null;
    };
  }, [exportTriggerRef, handleExportPng]);

  const activeOptionsCount =
    (showNeutral ? 1 : 0) +
    (hasHeatmap && useHeatmapBars ? 1 : 0) +
    (hasComparison && showCompareTrack ? 1 : 0) +
    (hasChapters && showChapters ? 1 : 0);

  return (
    <section
      className={`${
        embedded
          ? "px-4 py-3 rounded-b-xl flex-1 min-h-0 flex flex-col bg-[var(--bg-surface)]"
          : `rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] ${
              compactHeader ? "p-3.5 sm:p-4" : "p-4 sm:p-5"
            } ${fillHeight ? "lg:flex-1 lg:min-h-0 flex flex-col" : ""}`
      }`}
    >
      <div
        className={`shrink-0 flex flex-wrap justify-between gap-2.5 ${
          compactHeader ? "items-center mb-2" : "items-start mb-3 gap-3"
        }`}
      >
        {compactHeader ? (
          <p className="text-xs text-[var(--text-muted)]">{unitLabels.chartHint}</p>
        ) : (
          <div>
            <h2 className="font-display text-lg text-[var(--text-primary)]">
              {result.meta.title || t.chartTitle}
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">{unitLabels.chartHint}</p>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {/* Count vs Proportion segmented switch */}
          <div className="inline-flex rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => onToggleProportion(false)}
              className={`pressable px-2.5 py-1 rounded-md cursor-pointer ${
                !proportion
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-xs"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {t.viewCount}
            </button>
            <button
              type="button"
              onClick={() => onToggleProportion(true)}
              className={`pressable px-2.5 py-1 rounded-md cursor-pointer ${
                proportion
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-xs"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {t.viewProportion}
            </button>
          </div>

          {/* Consolidated Display & Overlay Options Dropdown */}
          <div className="relative" ref={optionsMenuRef}>
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={optionsOpen}
              onClick={() => setOptionsOpen((v) => !v)}
              className={`pressable inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border cursor-pointer ${
                optionsOpen || activeOptionsCount > 0
                  ? "border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-primary)] font-medium"
                  : "border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>{lang === "zh" ? "显示选项" : "Display"}</span>
              {activeOptionsCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-[var(--accent-primary)] text-[var(--accent-ink)] text-[10px] font-semibold tabular-nums">
                  {activeOptionsCount}
                </span>
              )}
              <ChevronDown
                className={`w-3.5 h-3.5 text-[var(--text-muted)] transition-transform duration-150 ${
                  optionsOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {optionsOpen && (
              <div
                role="menu"
                className="animate-stage-enter absolute right-0 mt-1.5 w-60 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-lg p-2 z-30 space-y-1 text-xs"
              >
                <label className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-[var(--bg-subtle)] cursor-pointer select-none text-[var(--text-primary)]">
                  <input
                    type="checkbox"
                    checked={showNeutral}
                    onChange={(e) => onToggleShowNeutral(e.target.checked)}
                    className="accent-[var(--accent-primary)] rounded"
                  />
                  <span>{unitLabels.showNeutral}</span>
                </label>

                {hasHeatmap && (
                  <label className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-[var(--bg-subtle)] cursor-pointer select-none text-[var(--text-primary)]">
                    <input
                      type="checkbox"
                      checked={useHeatmapBars}
                      onChange={(e) => setUseHeatmapBars(e.target.checked)}
                      className="accent-[var(--accent-primary)] rounded"
                    />
                    <span>{t.backdropHeatmapLabel}</span>
                  </label>
                )}

                {hasComparison && (
                  <label className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-[var(--bg-subtle)] cursor-pointer select-none text-[var(--text-primary)]">
                    <input
                      type="checkbox"
                      checked={showCompareTrack}
                      onChange={(e) => setShowCompareTrack(e.target.checked)}
                      className="accent-[var(--accent-primary)] rounded"
                    />
                    <span>{t.compareTrackLabel}</span>
                  </label>
                )}

                {hasChapters && (
                  <label className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-[var(--bg-subtle)] cursor-pointer select-none text-[var(--text-primary)]">
                    <input
                      type="checkbox"
                      checked={showChapters}
                      onChange={(e) => setShowChapters(e.target.checked)}
                      className="accent-[var(--accent-primary)] rounded"
                    />
                    <span>{t.chaptersLabel}</span>
                  </label>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleResetZoom}
            className="pressable inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            title={t.resetZoom}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t.resetZoom}</span>
          </button>

          {!compactHeader && (
            <button
              type="button"
              onClick={handleExportPng}
              className="pressable inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t.exportPng}</span>
            </button>
          )}
        </div>
      </div>

      <div
        ref={containerRef}
        className={`w-full ${
          fillHeight
            ? "h-[340px] sm:h-[390px] lg:h-auto lg:flex-1 lg:min-h-0"
            : compactHeader
            ? "h-[330px] sm:h-[385px]"
            : "h-[380px] sm:h-[430px]"
        }`}
      />
    </section>
  );
}

export default EmotionChart;
