import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as echarts from "echarts/core";
import { LineChart, type LineSeriesOption } from "echarts/charts";
import {
  GridComponent,
  LegendComponent,
  TooltipComponent,
  type GridComponentOption,
  type LegendComponentOption,
  type TooltipComponentOption,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import {
  ArrowLeft,
  Download,
  FileSpreadsheet,
  Flame,
  Layers,
  MessageSquare,
  X,
} from "lucide-react";
import type { CompareVideoSlot, Lang } from "../types";
import { localizeLabel } from "../i18n";
import {
  TOTAL_METRIC_KEY,
  collectComparableMetrics,
  computeSlotSummary,
  getSlotSeriesOnGrid,
} from "../lib/compareUtils";
import { resolveBadgeTextColor } from "../lib/palette";
import { downloadCompareCsv, downloadDataUrl } from "../utils/export";

echarts.use([LineChart, GridComponent, TooltipComponent, LegendComponent, CanvasRenderer]);

type CompareChartOption = echarts.ComposeOption<
  LineSeriesOption | GridComponentOption | TooltipComponentOption | LegendComponentOption
>;

const GRID_SIZE = 21;
const PROGRESS_LABELS = Array.from({ length: GRID_SIZE }, (_, i) => `${i * 5}%`);

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function shortTitle(raw: string, maxLen = 20): string {
  const s = (raw || "").trim();
  return s.length > maxLen ? `${s.slice(0, maxLen)}…` : s;
}

export interface CompareWorkspaceProps {
  slots: CompareVideoSlot[];
  lang: Lang;
  onExitCompare: () => void;
  onFocusSlot: (slotId: string) => void;
  onRemoveSlot: (slotId: string) => void;
}

export function CompareWorkspace({
  slots,
  lang,
  onExitCompare,
  onFocusSlot,
  onRemoveSlot,
}: CompareWorkspaceProps) {
  const isZh = lang === "zh";
  const metrics = useMemo(() => collectComparableMetrics(slots), [slots]);
  const [selectedMetric, setSelectedMetric] = useState<string>(TOTAL_METRIC_KEY);

  const activeMetric = metrics.includes(selectedMetric) ? selectedMetric : metrics[0] || TOTAL_METRIC_KEY;

  const chartElRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.EChartsType | null>(null);

  const highlightSeries = useCallback((seriesIndex: number | null) => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.dispatchAction({ type: "downplay" });
    if (seriesIndex !== null) {
      chart.dispatchAction({ type: "highlight", seriesIndex });
    }
  }, []);

  const metricLabel = useCallback(
    (key: string) => {
      if (key === TOTAL_METRIC_KEY) {
        return isZh ? "总互动热度" : "Overall Activity";
      }
      return localizeLabel(key, lang);
    },
    [isZh, lang]
  );

  useEffect(() => {
    const el = chartElRef.current;
    if (!el) return;
    const instance = echarts.init(el);
    chartRef.current = instance;

    let rafId = 0;
    const onResize = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => instance.resize());
    };
    window.addEventListener("resize", onResize);
    onResize();

    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(onResize) : null;
    observer?.observe(el);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", onResize);
      observer?.disconnect();
      instance.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    const textColor = "#09090b";
    const mutedColor = "#52525b";
    const splitLineColor = "rgba(9, 9, 11, 0.08)";

    const series: LineSeriesOption[] = slots.map((slot) => {
      const data = getSlotSeriesOnGrid(slot, activeMetric, GRID_SIZE);

      return {
        name: shortTitle(slot.result.meta.title, 22),
        type: "line",
        smooth: 0.42,
        showSymbol: false,
        symbol: "circle",
        symbolSize: 6,
        lineStyle: {
          width: 2.3,
          color: slot.color,
          opacity: 0.96,
        },
        itemStyle: { color: slot.color },
        areaStyle: {
          opacity: 0.1,
          color: slot.color,
        },
        blur: {
          lineStyle: { opacity: 0.2 },
          areaStyle: { opacity: 0.02 },
        },
        emphasis: {
          focus: "series",
          lineStyle: { width: 3.2 },
        },
        data,
      };
    });

    const option: CompareChartOption = {
      backgroundColor: "transparent",
      animationDuration: 360,
      animationEasing: "cubicOut",
      grid: {
        left: 48,
        right: 24,
        top: 56,
        bottom: 34,
      },
      legend: {
        type: "scroll",
        top: 4,
        left: 0,
        right: 0,
        icon: "roundRect",
        itemWidth: 12,
        itemHeight: 8,
        itemGap: 14,
        pageIconSize: 11,
        pageIconColor: textColor,
        pageIconInactiveColor: mutedColor,
        pageTextStyle: { color: mutedColor, fontSize: 11 },
        textStyle: { color: textColor, fontSize: 12 },
      },
      tooltip: {
        trigger: "axis",
        backgroundColor: "rgba(255, 255, 255, 0.98)",
        borderColor: "#e4e4e7",
        borderWidth: 1,
        padding: [10, 12],
        textStyle: { color: textColor, fontSize: 12 },
        axisPointer: {
          type: "line",
          lineStyle: { color: "#94a3b8", type: "dashed" },
        },
        formatter: (params: any) => {
          const items = Array.isArray(params) ? params : [params];
          if (!items.length) return "";
          const pctLabel = escapeHtml(String(items[0].axisValueLabel || "0%"));
          const headerText = isZh
            ? `视频进度 ${pctLabel} · ${metricLabel(activeMetric)}`
            : `Progress ${pctLabel} · ${metricLabel(activeMetric)}`;

          const rows = items
            .map((it: any) => {
              const val = Number(it.value ?? 0).toFixed(1);
              return `<div style="display:flex;justify-content:space-between;align-items:center;gap:14px;margin:3px 0;">
                <span style="display:inline-flex;align-items:center;gap:6px;max-width:210px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                  <span style="width:8px;height:8px;border-radius:99px;background:${it.color};display:inline-block;flex-shrink:0;"></span>
                  ${escapeHtml(String(it.seriesName || ""))}
                </span>
                <span style="font-weight:600;font-variant-numeric:tabular-nums;">${val}%</span>
              </div>`;
            })
            .join("");

          return `<div>
            <div style="font-weight:600;margin-bottom:6px;font-variant-numeric:tabular-nums;">${headerText}</div>
            ${rows}
          </div>`;
        },
      },
      xAxis: {
        type: "category",
        data: PROGRESS_LABELS,
        boundaryGap: false,
        axisLine: { lineStyle: { color: splitLineColor } },
        axisLabel: {
          color: mutedColor,
          fontSize: 11,
          interval: 4,
          formatter: (val: string) => {
            if (val === "0%") return isZh ? "开头 0%" : "Start 0%";
            if (val === "100%") return isZh ? "结尾 100%" : "End 100%";
            return val;
          },
        },
      },
      yAxis: {
        type: "value",
        min: 0,
        max: (val: { max: number }) =>
          activeMetric === TOTAL_METRIC_KEY
            ? 100
            : Math.min(100, Math.max(20, Math.ceil((val.max + 8) / 10) * 10)),
        axisLabel: {
          color: mutedColor,
          fontSize: 11,
          formatter: "{value}%",
        },
        splitLine: { lineStyle: { color: splitLineColor } },
      },
      series,
    };

    chart.setOption(option, true);
  }, [slots, activeMetric, isZh, metricLabel]);

  const handleExportPng = () => {
    const chart = chartRef.current;
    if (!chart) return;
    const chartUrl = chart.getDataURL({
      type: "png",
      pixelRatio: 2,
      backgroundColor: "#ffffff",
    });

    const img = new Image();
    img.onload = () => {
      const padX = 48;
      const headerH = 128;
      const outW = img.width + padX * 2;
      const outH = img.height + headerH + 32;
      const canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, outW, outH);

      ctx.fillStyle = "#09090b";
      ctx.font = '600 32px "Cal Sans", "Noto Sans SC", Inter, sans-serif';
      ctx.textBaseline = "top";
      ctx.fillText(
        isZh
          ? `多视频情绪对比 (${slots.length} 条) · ${metricLabel(activeMetric)}`
          : `Multi-Video Compare (${slots.length}) · ${metricLabel(activeMetric)}`,
        padX,
        34,
        outW - padX * 2
      );

      ctx.fillStyle = "#52525b";
      ctx.font = '400 20px Inter, "Noto Sans SC", sans-serif';
      const titlesSummary = slots.map((s) => shortTitle(s.result.meta.title, 18)).join("  /  ");
      ctx.fillText(titlesSummary, padX, 78, outW - padX * 2);
      ctx.drawImage(img, padX, headerH);

      downloadDataUrl(
        canvas.toDataURL("image/png"),
        `danmakucurve_compare_${slots.length}videos.png`
      );
    };
    img.src = chartUrl;
  };

  const slotSummaries = useMemo(
    () => slots.map((s) => ({ slot: s, summary: computeSlotSummary(s) })),
    [slots]
  );

  return (
    <div className="animate-stage-enter grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] lg:grid-rows-[minmax(0,1fr)] gap-4 items-stretch lg:flex-1 lg:min-h-0">
      {/* Center Compare Overlay Card */}
      <div className="min-w-0 flex flex-col rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] lg:h-full lg:min-h-0">
        {/* Header Bar */}
        <div className="shrink-0 px-4 py-3 border-b border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-7 h-7 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)] flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4 text-[var(--text-primary)]" strokeWidth={1.8} />
            </span>
            <div className="min-w-0">
              <h1 className="w-full [text-wrap:wrap] font-display text-base sm:text-[17px] text-[var(--text-primary)] leading-tight truncate">
                {isZh
                  ? `多视频同屏对比（${slots.length} 条）`
                  : `Multi-Video Compare (${slots.length})`}
              </h1>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5 truncate">
                {isZh
                  ? "已将不同时长视频对齐至「开头 0% → 结尾 100%」，悬停或点击右侧卡片可聚焦单条曲线"
                  : "Aligned across 0%–100% progress. Hover or click a card on the right to inspect."}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onExitCompare}
            className="pressable inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{isZh ? "返回单视频" : "Single View"}</span>
          </button>
        </div>

        {/* Metric / Emotion Switcher */}
        <div className="shrink-0 px-4 pt-3 pb-1 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {metrics.map((m) => {
              const active = m === activeMetric;
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => setSelectedMetric(m)}
                  className={`pressable px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                    active
                      ? "bg-[var(--accent-primary)] text-[var(--accent-ink)]"
                      : "bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {metricLabel(m)}
                </button>
              );
            })}
          </div>
          <span className="text-[11px] text-[var(--text-muted)]">
            {activeMetric === TOTAL_METRIC_KEY
              ? isZh
                ? "纵轴：相对每条视频各自最高峰的互动占比"
                : "Y-axis: relative activity (% of own peak)"
              : isZh
              ? "纵轴：该情绪在当前进度段占比 (%)"
              : "Y-axis: emotion share (%)"}
          </span>
        </div>

        {/* Steep-Inspired Horizontal KPI Summary Strip */}
        <div className="shrink-0 mx-4 mt-2 grid grid-cols-2 sm:grid-cols-3 lg:grid-flow-col lg:auto-cols-fr gap-2.5 p-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55">
          {slotSummaries.map(({ slot, summary }, idx) => {
            const letter = String.fromCharCode(65 + idx);
            const domText = summary.dominantLabel
              ? `${localizeLabel(summary.dominantLabel, lang)} ${summary.dominantPct}%`
              : "-";
            const domInk = resolveBadgeTextColor(summary.dominantColor, false, false);
            return (
              <button
                key={slot.id}
                type="button"
                onMouseEnter={() => highlightSeries(idx)}
                onMouseLeave={() => highlightSeries(null)}
                onClick={() => onFocusSlot(slot.id)}
                title={slot.result.meta.title}
                style={{ borderLeftColor: slot.color }}
                className="min-w-0 border-l-[3px] pl-2.5 text-left cursor-pointer rounded-r-lg hover:bg-[var(--bg-surface)]/80 py-0.5 transition-colors"
              >
                <div className="text-[11px] font-semibold text-[var(--text-primary)] truncate">
                  {letter}. {slot.result.meta.title}
                </div>
                <div className="text-xs font-bold tabular-nums mt-0.5 truncate" style={{ color: domInk }}>
                  {domText}
                </div>
                <div className="text-[10.5px] text-[var(--text-muted)] tabular-nums truncate">
                  {summary.total.toLocaleString()} {isZh ? "条" : "items"} · {isZh ? `${summary.peakProgressPct}% 峰` : `${summary.peakProgressPct}% peak`}
                </div>
              </button>
            );
          })}
        </div>

        {/* ECharts Overlay Canvas */}
        <div className="flex-1 min-h-[300px] px-3 pb-3 pt-1">
          <div ref={chartElRef} className="w-full h-full min-h-[290px]" />
        </div>
      </div>

      {/* Right Summary & Cross-Video Export Rail */}
      <aside className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] flex flex-col lg:h-full lg:min-h-0 overflow-hidden">
        <div className="shrink-0 px-3.5 py-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 flex items-center justify-between">
          <span className="text-xs font-semibold text-[var(--text-primary)]">
            {isZh ? "横向对比摘要" : "Cross-Video Summary"}
          </span>
          <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
            {isZh ? "点卡片切入详情" : "Click card to inspect"}
          </span>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5">
          {slotSummaries.map(({ slot, summary }, idx) => {
            const letter = String.fromCharCode(65 + idx);
            const domText = summary.dominantLabel
              ? `${localizeLabel(summary.dominantLabel, lang)} ${summary.dominantPct}%`
              : "-";
            const domInk = resolveBadgeTextColor(summary.dominantColor, false, false);

            return (
              <div
                key={slot.id}
                onMouseEnter={() => highlightSeries(idx)}
                onMouseLeave={() => highlightSeries(null)}
                className="group relative rounded-xl border border-[var(--border-hairline)] hover:border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 pl-3.5 space-y-2 transition-colors overflow-hidden"
              >
                <span
                  aria-hidden="true"
                  className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r"
                  style={{ backgroundColor: slot.color }}
                />
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onFocusSlot(slot.id)}
                    className="flex items-start gap-2 min-w-0 text-left cursor-pointer"
                    title={slot.result.meta.title}
                  >
                    <span
                      className="w-4 h-4 rounded text-[10px] font-bold text-white inline-flex items-center justify-center mt-0.5 shrink-0"
                      style={{ backgroundColor: slot.color }}
                    >
                      {letter}
                    </span>
                    <span className="text-xs font-semibold text-[var(--text-primary)] leading-snug line-clamp-2 group-hover:underline">
                      {slot.result.meta.title}
                    </span>
                  </button>

                  {slots.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onRemoveSlot(slot.id)}
                      title={isZh ? "移出对比" : "Remove"}
                      aria-label={isZh ? "移出对比" : "Remove"}
                      className="p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-secondary)] tabular-nums">
                  <span className="inline-flex items-center gap-1">
                    <MessageSquare className="w-3 h-3 text-[var(--text-muted)]" />
                    {summary.total.toLocaleString()} {isZh ? "条" : "items"}
                  </span>
                  <span>{summary.durationStr}</span>
                  <span className="font-semibold" style={{ color: domInk }}>
                    {domText}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] tabular-nums">
                  <Flame className="w-3 h-3 shrink-0" style={{ color: slot.color }} />
                  <span>
                    {isZh
                      ? `最高潮：进度 ${summary.peakProgressPct}% 处 (${summary.peakTimeLabel})`
                      : `Peak: ${summary.peakProgressPct}% (${summary.peakTimeLabel})`}
                  </span>
                </div>

                {summary.peakQuote && (
                  <div className="rounded-lg bg-[var(--bg-subtle)] px-2.5 py-1.5 text-[11px] text-[var(--text-primary)] leading-relaxed">
                    <p className="line-clamp-2 break-words">“{summary.peakQuote}”</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="shrink-0 p-3 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 space-y-2">
          <button
            type="button"
            onClick={() => downloadCompareCsv(slots)}
            className="pressable w-full inline-flex items-center justify-center gap-1.5 text-xs font-medium px-3 py-2 rounded-xl border border-[var(--accent-primary)] bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
            <span>{isZh ? "导出多视频汇总表 (CSV)" : "Export Compare Summary (CSV)"}</span>
          </button>

          <button
            type="button"
            onClick={handleExportPng}
            className="pressable w-full inline-flex items-center justify-center gap-1.5 text-xs font-medium px-3 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>{isZh ? "导出对比曲线图 (PNG)" : "Export Compare Chart (PNG)"}</span>
          </button>
        </div>
      </aside>
    </div>
  );
}

export default CompareWorkspace;
