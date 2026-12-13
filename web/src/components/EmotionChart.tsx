import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
} from "react";
import * as echarts from "echarts/core";
import {
  BarChart,
  LineChart,
  ScatterChart,
  type BarSeriesOption,
  type LineSeriesOption,
  type ScatterSeriesOption,
} from "echarts/charts";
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
import {
  ChevronDown,
  ChevronsUpDown,
  Download,
  GripHorizontal,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import type { AnalyzeResponse, Lang } from "../types";
import { getCopy, localizeLabel } from "../i18n";
import {
  formatSecLabel,
  recommendChartMode,
  smoothSeriesGaussian,
  type ChartHeightPreset,
  type ChartViewMode,
} from "../lib/chartModes";
import { getContrastInk, resolveSeriesColor } from "../lib/palette";
import { getContentUnitLabels } from "../lib/studioHelpers";
import { downloadDataUrl, sanitizeStem } from "../utils/export";
import { RugTimelineView } from "./RugTimelineView";

echarts.use([
  LineChart,
  BarChart,
  ScatterChart,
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
  | ScatterSeriesOption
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

const PRESET_HEIGHTS: Record<Exclude<ChartHeightPreset, "auto">, number> = {
  compact: 280,
  standard: 390,
  tall: 520,
};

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

  const recommendation = useMemo(() => recommendChartMode(result), [result]);

  const [viewMode, setViewMode] = useState<ChartViewMode>(() => recommendation.mode);
  const [userOverrodeMode, setUserOverrodeMode] = useState<boolean>(false);
  const [heightPreset, setHeightPreset] = useState<ChartHeightPreset>("auto");
  const [manualHeightPx, setManualHeightPx] = useState<number | null>(null);
  const [isDraggingHeight, setIsDraggingHeight] = useState<boolean>(false);

  const [useHeatmapBars, setUseHeatmapBars] = useState<boolean>(
    () => result.heatmap?.active_backdrop === "heatmap"
  );
  const [showCompareTrack, setShowCompareTrack] = useState<boolean>(true);
  const [showChapters, setShowChapters] = useState<boolean>(true);
  const [optionsOpen, setOptionsOpen] = useState<boolean>(false);
  const optionsMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setViewMode(recommendation.mode);
    setUserOverrodeMode(false);
    setHeightPreset("auto");
    setManualHeightPx(null);
    setUseHeatmapBars(result.heatmap?.active_backdrop === "heatmap");
    setShowCompareTrack(true);
    setShowChapters(true);
    setOptionsOpen(false);
  }, [result, recommendation.mode]);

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

  const isRugMode = viewMode === "rug";

  // Initialize ECharts whenever non-rug canvas container is mounted
  useEffect(() => {
    if (isRugMode) return;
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
  }, [isRugMode]);

  useEffect(() => {
    if (isRugMode) return;
    const chart = chartRef.current;
    if (!chart) return;

    const { timeline, meta, peaks, comments } = result;
    const { labels, default_label, colors } = meta.taxonomy;
    const visibleLabels = showNeutral ? labels : labels.filter((l) => l !== default_label);

    const textColor = dark ? "#fafafa" : "#09090b";
    const mutedColor = dark ? "#a1a1aa" : "#52525b";
    const splitLineColor = dark ? "rgba(255, 255, 255, 0.10)" : "rgba(9, 9, 11, 0.08)";
    const barColor = dark ? "rgba(255, 255, 255, 0.09)" : "rgba(9, 9, 11, 0.07)";
    const tooltipBg = dark ? "rgba(18, 18, 21, 0.97)" : "rgba(255, 255, 255, 0.98)";
    const tooltipBorder = dark ? "#3f3f46" : "#e4e4e7";
    const durationSec = Math.max(meta.duration_sec, 1);

    const chapterMarkLinesSec = (() => {
      if (!hasChapters || !showChapters || !result.chapters?.length) return [];
      const out: Array<{ name: string; xAxis: number }> = [];
      let lastSec = -999;
      for (const ch of result.chapters) {
        if (ch.start_time - lastSec < 30) continue;
        lastSec = ch.start_time;
        const cleanTitle = ch.title.length > 12 ? `${ch.title.slice(0, 12)}…` : ch.title;
        out.push({ name: cleanTitle, xAxis: ch.start_time });
      }
      return out;
    })();

    // --- Discrete Time-Axis Modes: Swimlane & Beeswarm ---
    if (viewMode === "swimlane" || viewMode === "beeswarm") {
      const allowed = new Set(visibleLabels);
      const filteredComments = comments.filter((c) => allowed.has(c.label)).slice(0, 350);

      if (viewMode === "swimlane") {
        const yCategories = visibleLabels.map((l) => localizeLabel(l, lang));
        const series: ScatterSeriesOption[] = visibleLabels.map((lab, laneIdx) => {
          const lineColor = resolveSeriesColor(colors[lab], dark, lab === default_label);
          const displayLab = localizeLabel(lab, lang);
          const laneComments = filteredComments.filter((c) => c.label === lab);

          return {
            name: displayLab,
            type: "scatter",
            symbolSize: (val: any) => {
              const isSelected =
                selectedBin !== null &&
                typeof val === "object" &&
                val !== null &&
                val.binIndex === selectedBin;
              if (isSelected) return 15;
              return filteredComments.length <= 35 ? 12 : 8.5;
            },
            itemStyle: {
              color: lineColor,
              borderColor: dark ? "#18181b" : "#ffffff",
              borderWidth: 1.5,
              opacity: 0.92,
            },
            markLine:
              laneIdx === 0 && chapterMarkLinesSec.length > 0
                ? {
                    silent: true,
                    symbol: ["none", "none"],
                    lineStyle: {
                      color: dark ? "rgba(255,255,255,0.25)" : "rgba(9,9,11,0.2)",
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
                    data: chapterMarkLinesSec,
                  }
                : undefined,
            data: laneComments.map((c) => {
              const xVal = meta.relative_progress
                ? Number(((c.sec / durationSec) * 100).toFixed(2))
                : c.sec;
              const isSel = selectedBin !== null && c.bin_index === selectedBin;
              return {
                value: [xVal, laneIdx],
                binIndex: c.bin_index,
                timeStr: c.time_str,
                labelName: displayLab,
                text: c.text,
                itemStyle:
                  selectedBin !== null && !isSel
                    ? { opacity: 0.25 }
                    : isSel
                    ? { borderColor: textColor, borderWidth: 2.5, opacity: 1 }
                    : undefined,
              };
            }),
          };
        });

        const option: ChartOption = {
          backgroundColor: "transparent",
          animationDuration: 360,
          grid: {
            left: 88,
            right: 26,
            top: 46,
            bottom: 58,
          },
          legend: {
            top: 4,
            left: 0,
            icon: "circle",
            itemWidth: 10,
            itemHeight: 10,
            textStyle: { color: textColor, fontSize: 12 },
          },
          tooltip: {
            trigger: "item",
            backgroundColor: tooltipBg,
            borderColor: tooltipBorder,
            borderWidth: 1,
            padding: [9, 12],
            textStyle: { color: textColor, fontSize: 12 },
            formatter: (params: any) => {
              const d = params?.data || {};
              return `<div style="max-width:260px;">
                <div style="display:flex;justify-content:space-between;gap:12px;margin-bottom:4px;">
                  <strong style="font-variant-numeric:tabular-nums;">${escapeHtml(String(d.timeStr || ""))}</strong>
                  <span style="color:${escapeHtml(String(params.color || textColor))};font-weight:600;">${escapeHtml(String(d.labelName || ""))}</span>
                </div>
                <div style="font-size:11.5px;color:${mutedColor};white-space:normal;line-height:1.45;">
                  ${escapeHtml(String(d.text || ""))}
                </div>
              </div>`;
            },
          },
          xAxis: {
            type: "value",
            min: 0,
            max: meta.relative_progress ? 100 : durationSec,
            axisLine: { lineStyle: { color: splitLineColor } },
            splitLine: { lineStyle: { color: splitLineColor } },
            axisLabel: {
              color: mutedColor,
              fontSize: 11,
              formatter: (v: number) =>
                meta.relative_progress ? `${Math.round(v)}%` : formatSecLabel(v),
            },
          },
          yAxis: {
            type: "category",
            data: yCategories,
            axisLine: { show: false },
            axisTick: { show: false },
            axisLabel: { color: textColor, fontSize: 11.5, fontWeight: 500 },
            splitArea: {
              show: true,
              areaStyle: {
                color: dark
                  ? ["rgba(255,255,255,0.02)", "rgba(255,255,255,0.04)"]
                  : ["rgba(9,9,11,0.015)", "rgba(9,9,11,0.035)"],
              },
            },
          },
          dataZoom: [
            { type: "inside", xAxisIndex: 0, start: 0, end: 100 },
            {
              type: "slider",
              xAxisIndex: 0,
              height: 18,
              bottom: 10,
              borderColor: splitLineColor,
              fillerColor: dark ? "rgba(255,255,255,0.14)" : "rgba(9,9,11,0.10)",
              handleStyle: { color: dark ? "#fafafa" : "#111111" },
              textStyle: { color: mutedColor, fontSize: 10 },
            },
          ],
          series,
        };

        chart.setOption(option, true);
        chart.off("click");
        chart.on("click", (params: any) => {
          const idx = params?.data?.binIndex;
          if (typeof idx === "number") {
            onSelectBin(idx === selectedBin ? null : idx);
          }
        });
        return;
      }

      // Beeswarm bubble strip along single horizontal rail
      const railSeries: ScatterSeriesOption[] = visibleLabels.map((lab, sIdx) => {
        const lineColor = resolveSeriesColor(colors[lab], dark, lab === default_label);
        const displayLab = localizeLabel(lab, lang);
        const laneComments = filteredComments.filter((c) => c.label === lab);

        return {
          name: displayLab,
          type: "scatter",
          symbolSize: () => (filteredComments.length <= 20 ? 15 : 10),
          itemStyle: {
            color: lineColor,
            borderColor: dark ? "#18181b" : "#ffffff",
            borderWidth: 1.5,
            opacity: 0.88,
          },
          markLine:
            sIdx === 0
              ? {
                  silent: true,
                  symbol: ["none", "none"],
                  lineStyle: {
                    color: dark ? "rgba(255,255,255,0.22)" : "rgba(9,9,11,0.18)",
                    width: 2,
                    type: "solid",
                  },
                  label: { show: false },
                  data: [{ yAxis: 0 }],
                }
              : undefined,
          data: laneComments.map((c, idx) => {
            const xVal = meta.relative_progress
              ? Number(((c.sec / durationSec) * 100).toFixed(2))
              : c.sec;
            const sign = idx % 2 === 0 ? 1 : -1;
            const tier = 0.75 + (idx % 3) * 0.85;
            const isSel = selectedBin !== null && c.bin_index === selectedBin;
            return {
              value: [xVal, Number((sign * tier).toFixed(2))],
              binIndex: c.bin_index,
              timeStr: c.time_str,
              labelName: displayLab,
              text: c.text,
              itemStyle:
                selectedBin !== null && !isSel
                  ? { opacity: 0.22 }
                  : isSel
                  ? { borderColor: textColor, borderWidth: 2.5, opacity: 1 }
                  : undefined,
            };
          }),
        };
      });

      const beeswarmOption: ChartOption = {
        backgroundColor: "transparent",
        animationDuration: 360,
        grid: {
          left: 30,
          right: 26,
          top: 48,
          bottom: 58,
        },
        legend: {
          top: 4,
          left: 0,
          icon: "circle",
          itemWidth: 10,
          itemHeight: 10,
          textStyle: { color: textColor, fontSize: 12 },
        },
        tooltip: {
          trigger: "item",
          backgroundColor: tooltipBg,
          borderColor: tooltipBorder,
          borderWidth: 1,
          padding: [9, 12],
          textStyle: { color: textColor, fontSize: 12 },
          formatter: (params: any) => {
            const d = params?.data || {};
            return `<div style="max-width:260px;">
              <div style="display:flex;justify-content:space-between;gap:12px;margin-bottom:4px;">
                <strong style="font-variant-numeric:tabular-nums;">${escapeHtml(String(d.timeStr || ""))}</strong>
                <span style="color:${escapeHtml(String(params.color || textColor))};font-weight:600;">${escapeHtml(String(d.labelName || ""))}</span>
              </div>
              <div style="font-size:11.5px;color:${mutedColor};white-space:normal;line-height:1.45;">
                ${escapeHtml(String(d.text || ""))}
              </div>
            </div>`;
          },
        },
        xAxis: {
          type: "value",
          min: 0,
          max: meta.relative_progress ? 100 : durationSec,
          axisLine: { lineStyle: { color: splitLineColor } },
          splitLine: { lineStyle: { color: splitLineColor } },
          axisLabel: {
            color: mutedColor,
            fontSize: 11,
            formatter: (v: number) =>
              meta.relative_progress ? `${Math.round(v)}%` : formatSecLabel(v),
          },
        },
        yAxis: {
          type: "value",
          min: -4,
          max: 4,
          show: false,
        },
        dataZoom: [
          { type: "inside", xAxisIndex: 0, start: 0, end: 100 },
          {
            type: "slider",
            xAxisIndex: 0,
            height: 18,
            bottom: 10,
            borderColor: splitLineColor,
            fillerColor: dark ? "rgba(255,255,255,0.14)" : "rgba(9,9,11,0.10)",
            handleStyle: { color: dark ? "#fafafa" : "#111111" },
            textStyle: { color: mutedColor, fontSize: 10 },
          },
        ],
        series: railSeries,
      };

      chart.setOption(beeswarmOption, true);
      chart.off("click");
      chart.on("click", (params: any) => {
        const idx = params?.data?.binIndex;
        if (typeof idx === "number") {
          onSelectBin(idx === selectedBin ? null : idx);
        }
      });
      return;
    }

    // --- Binned Category-X Modes: Smooth KDE Hills & Lollipop Stems ---
    const activeHeatmap = hasHeatmap && useHeatmapBars;
    const secondaryAxisName = activeHeatmap ? t.backdropHeatmapLabel : unitLabels.totalBarName;
    const barSeriesData = activeHeatmap
      ? (result.heatmap?.bin_values || []).map((v) => Number((v * 100).toFixed(1)))
      : timeline.totals;

    const series: Array<BarSeriesOption | LineSeriesOption | ScatterSeriesOption> = [];
    if (viewMode === "kde") {
      series.push({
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
      });
    }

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

    let maxVisibleSeriesVal = 0;

    visibleLabels.forEach((lab, idx) => {
      const rawData = proportion
        ? (timeline.proportions[lab] || []).map((v) => Number((v * 100).toFixed(1)))
        : timeline.counts[lab] || [];

      for (const v of rawData) {
        if (v > maxVisibleSeriesVal) maxVisibleSeriesVal = v;
      }

      const isDefault = lab === default_label;
      const lineColor = resolveSeriesColor(colors[lab], dark, isDefault);
      const displayLab = localizeLabel(lab, lang);

      if (viewMode === "lollipop") {
        const stemData = rawData.map((v) => (v > 0 ? v : null));
        const peakPins = peaks
          .filter((p) => p.dominant_label === lab && p.bin_index < rawData.length && rawData[p.bin_index] > 0)
          .map((p) => ({
            name: p.time_label,
            coord: [timeline.axis_labels[p.bin_index], rawData[p.bin_index]],
            value: displayLab,
          }));

        series.push({
          name: displayLab,
          type: "bar",
          yAxisIndex: 0,
          barWidth: 3,
          barGap: "35%",
          silent: true,
          tooltip: { show: false },
          itemStyle: {
            color: lineColor,
            opacity: 0.72,
            borderRadius: [2, 2, 0, 0],
          },
          data: stemData,
          z: 3,
        });

        series.push({
          name: displayLab,
          type: "scatter",
          yAxisIndex: 0,
          symbolSize: (val: any) => (val !== null && val !== undefined ? 11 : 0),
          itemStyle: {
            color: lineColor,
            borderColor: dark ? "#18181b" : "#ffffff",
            borderWidth: 2,
          },
          markPoint:
            peakPins.length > 0
              ? {
                  symbol: "pin",
                  symbolSize: 32,
                  label: {
                    show: true,
                    fontSize: 10,
                    color: getContrastInk(lineColor),
                    formatter: () => "★",
                  },
                  itemStyle: { color: lineColor },
                  data: peakPins,
                }
              : undefined,
          markArea:
            idx === 0 && markAreaData.length > 0 ? { silent: true, data: markAreaData } : undefined,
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
          data: stemData,
          z: 5,
        });
        return;
      }

      // KDE Smooth Hills (replaces sharp jagged line)
      const hillData = result.sparsity.is_sparse ? smoothSeriesGaussian(rawData, 1.25) : rawData;
      const peakPins = peaks
        .filter((p) => p.dominant_label === lab && p.bin_index < hillData.length)
        .map((p) => ({
          name: p.time_label,
          coord: [timeline.axis_labels[p.bin_index], hillData[p.bin_index]],
          value: displayLab,
        }));

      series.push({
        name: displayLab,
        type: "line",
        smooth: result.sparsity.is_sparse ? 0.48 : 0.36,
        symbol: "circle",
        symbolSize: 6,
        showSymbol: false,
        yAxisIndex: 0,
        lineStyle: {
          width: isDefault ? 1.5 : 2.4,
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
                { offset: 0, color: `${lineColor}2A` },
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
        markArea:
          idx === 0 && markAreaData.length > 0 ? { silent: true, data: markAreaData } : undefined,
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
        data: hillData,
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
            smooth: 0.4,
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

    const maxTotalVal = timeline.totals.reduce((acc, v) => (v > acc ? v : acc), 0);
    const primaryHeadroomMax =
      !proportion && maxVisibleSeriesVal > 0 && maxVisibleSeriesVal <= 4
        ? Math.max(3, Math.ceil(maxVisibleSeriesVal + 1))
        : undefined;
    const secondaryHeadroomMax = activeHeatmap
      ? 100
      : maxTotalVal > 0 && maxTotalVal <= 4
      ? Math.max(3, Math.ceil(maxTotalVal + 1))
      : undefined;

    const option: ChartOption = {
      backgroundColor: "transparent",
      animationDuration: 420,
      animationEasing: "cubicOut",
      animationDurationUpdate: 280,
      animationEasingUpdate: "cubicOut",
      grid: {
        left: 48,
        right: viewMode === "kde" ? 52 : 28,
        top: 52,
        bottom: 64,
      },
      legend: {
        top: 6,
        left: 0,
        icon: viewMode === "lollipop" ? "circle" : "roundRect",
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
            .filter(
              (it: any) =>
                it.seriesName !== secondaryAxisName &&
                it.value !== null &&
                it.value !== undefined &&
                Number(it.value) > 0
            )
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
            ${rowsHtml || `<div style="font-size:11px;color:${mutedColor};">${lang === "zh" ? "本段无主要波动" : "No peak activity"}</div>`}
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
      yAxis:
        viewMode === "kde"
          ? [
              {
                type: "value",
                name: proportion ? "%" : "",
                max: primaryHeadroomMax,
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
                max: secondaryHeadroomMax,
                minInterval: activeHeatmap ? undefined : 1,
                nameTextStyle: { color: mutedColor, fontSize: 10 },
                axisLabel: {
                  color: mutedColor,
                  fontSize: 10,
                  formatter: activeHeatmap ? "{value}%" : "{value}",
                },
                splitLine: { show: false },
              },
            ]
          : [
              {
                type: "value",
                name: proportion ? "%" : "",
                max: primaryHeadroomMax,
                minInterval: proportion ? undefined : 1,
                nameTextStyle: { color: mutedColor, fontSize: 11 },
                axisLabel: {
                  color: mutedColor,
                  fontSize: 11,
                  formatter: proportion ? "{value}%" : "{value}",
                },
                splitLine: { lineStyle: { color: splitLineColor } },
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
  }, [
    isRugMode,
    viewMode,
    result,
    lang,
    dark,
    proportion,
    showNeutral,
    selectedBin,
    onSelectBin,
    t,
    unitLabels.totalBarName,
    hasHeatmap,
    useHeatmapBars,
    hasChapters,
    showChapters,
    hasComparison,
    showCompareTrack,
  ]);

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

      const displayTitle = result.meta.title || t.chartTitle;
      ctx.fillStyle = titleInk;
      ctx.font = '600 34px "Cal Sans", "Noto Sans SC", Inter, sans-serif';
      ctx.textBaseline = "top";
      ctx.fillText(displayTitle, padX, 34, outW - padX * 2);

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

  const effectiveHeightPx =
    manualHeightPx !== null
      ? manualHeightPx
      : heightPreset !== "auto"
      ? PRESET_HEIGHTS[heightPreset]
      : recommendation.autoHeightPx;

  const isCustomOrOverridden =
    userOverrodeMode || manualHeightPx !== null || heightPreset !== "auto";

  const handleResetAuto = () => {
    setViewMode(recommendation.mode);
    setUserOverrodeMode(false);
    setHeightPreset("auto");
    setManualHeightPx(null);
  };

  const stageRef = useRef<HTMLDivElement | null>(null);

  const handleResizePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const startY = e.clientY;
    const measured = stageRef.current?.getBoundingClientRect().height || 380;
    const startH = Math.round(effectiveHeightPx ?? measured);
    setIsDraggingHeight(true);

    const onMove = (ev: PointerEvent) => {
      const nextH = Math.max(220, Math.min(600, Math.round(startH + (ev.clientY - startY))));
      setManualHeightPx(nextH);
    };

    const onUp = () => {
      setIsDraggingHeight(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const handleResizeKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const current = Math.round(
      effectiveHeightPx ?? stageRef.current?.getBoundingClientRect().height ?? 380
    );
    const delta = e.key === "ArrowDown" ? 24 : -24;
    setManualHeightPx(Math.max(220, Math.min(600, current + delta)));
  };

  const activeOptionsCount =
    (showNeutral ? 1 : 0) +
    (hasHeatmap && useHeatmapBars ? 1 : 0) +
    (hasComparison && showCompareTrack ? 1 : 0) +
    (hasChapters && showChapters ? 1 : 0) +
    (heightPreset !== "auto" || manualHeightPx !== null ? 1 : 0);

  const modeOptions: ReadonlyArray<{ id: ChartViewMode; labelZh: string; labelEn: string }> = [
    { id: "kde", labelZh: "山丘", labelEn: "Hills" },
    { id: "swimlane", labelZh: "泳道", labelEn: "Lanes" },
    { id: "lollipop", labelZh: "棒棒糖", labelEn: "Stems" },
    { id: "beeswarm", labelZh: "气泡", labelEn: "Bubbles" },
    { id: "rug", labelZh: "地毯", labelEn: "Rug" },
  ];

  const heightPresetOptions: ReadonlyArray<{
    id: ChartHeightPreset;
    labelZh: string;
    labelEn: string;
  }> = [
    { id: "auto", labelZh: "自动", labelEn: "Auto" },
    { id: "compact", labelZh: "紧凑", labelEn: "Compact" },
    { id: "standard", labelZh: "标准", labelEn: "Medium" },
    { id: "tall", labelZh: "铺满", labelEn: "Tall" },
  ];

  const visibleLabels = useMemo(() => {
    const { labels, default_label } = result.meta.taxonomy;
    return showNeutral ? labels : labels.filter((l) => l !== default_label);
  }, [result.meta.taxonomy, showNeutral]);

  return (
    <section
      className={`${
        embedded
          ? "px-4 pt-3 pb-0 rounded-b-xl flex-1 min-h-0 flex flex-col bg-[var(--bg-surface)] overflow-hidden"
          : `rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden ${
              compactHeader ? "pt-3.5 sm:pt-4 px-3.5 sm:px-4" : "pt-4 sm:pt-5 px-4 sm:px-5"
            } ${fillHeight ? "lg:flex-1 lg:min-h-0 flex flex-col" : ""}`
      }`}
    >
      <div
        className={`shrink-0 flex flex-wrap justify-between gap-2.5 ${
          compactHeader ? "items-center mb-2" : "items-start mb-3 gap-3"
        }`}
      >
        <div className="min-w-0 flex flex-wrap items-center gap-2">
          {!compactHeader && (
            <h2 className="font-display text-lg text-[var(--text-primary)] mr-1">
              {result.meta.title || t.chartTitle}
            </h2>
          )}
          {isCustomOrOverridden ? (
            <span className="inline-flex items-center gap-1.5 text-[11px] px-2.5 py-0.5 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[var(--text-secondary)]">
              <span>{lang === "zh" ? "已按当前选择显示" : "Custom view"}</span>
              <button
                type="button"
                onClick={handleResetAuto}
                className="font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
              >
                {lang === "zh" ? "恢复智能" : "Reset Auto"}
              </button>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-sky-500/10 border border-sky-500/25 text-sky-700">
              <Sparkles className="w-3 h-3 shrink-0" />
              <span>{lang === "zh" ? recommendation.reasonZh : recommendation.reasonEn}</span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* 5-Mode Smart Chart Switcher (replaces spiky line chart) */}
          <div
            role="tablist"
            aria-label={lang === "zh" ? "图表视图切换" : "Chart view modes"}
            className="inline-flex rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5 text-xs"
          >
            {modeOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={viewMode === opt.id}
                onClick={() => {
                  setViewMode(opt.id);
                  setUserOverrodeMode(opt.id !== recommendation.mode);
                }}
                className={`pressable px-2 py-1 rounded-md cursor-pointer ${
                  viewMode === opt.id
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-xs"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {lang === "zh" ? opt.labelZh : opt.labelEn}
              </button>
            ))}
          </div>

          {/* Count vs Proportion segmented switch (for KDE Hills & Lollipop Stems) */}
          {(viewMode === "kde" || viewMode === "lollipop") && (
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
          )}

          {/* Consolidated Display, Height Presets & Overlay Options Dropdown */}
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
                className="animate-stage-enter absolute right-0 mt-1.5 w-64 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-lg p-2.5 z-30 space-y-2 text-xs"
              >
                <div className="space-y-1.5 pb-2 border-b border-[var(--border-hairline)]">
                  <div className="px-1 text-[11px] font-medium text-[var(--text-muted)]">
                    {lang === "zh" ? "画布高度" : "Chart Height"}
                  </div>
                  <div className="grid grid-cols-4 gap-1 rounded-lg bg-[var(--bg-subtle)] p-0.5">
                    {heightPresetOptions.map((hp) => {
                      const active = manualHeightPx === null && heightPreset === hp.id;
                      return (
                        <button
                          key={hp.id}
                          type="button"
                          onClick={() => {
                            setHeightPreset(hp.id);
                            setManualHeightPx(null);
                          }}
                          className={`px-1.5 py-1 rounded-md text-[11px] cursor-pointer ${
                            active
                              ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-xs"
                              : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          {lang === "zh" ? hp.labelZh : hp.labelEn}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1">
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
              </div>
            )}
          </div>

          {!isRugMode && (
            <button
              type="button"
              onClick={handleResetZoom}
              className="pressable inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              title={t.resetZoom}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t.resetZoom}</span>
            </button>
          )}

          {!compactHeader && !isRugMode && (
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

      {/* Chart Canvas or Rug Timeline Stage */}
      <div
        ref={stageRef}
        style={effectiveHeightPx !== null ? { height: `${effectiveHeightPx}px` } : undefined}
        className={`w-full min-h-[220px] ${
          effectiveHeightPx !== null
            ? "shrink-0"
            : fillHeight
            ? "h-[340px] sm:h-[390px] lg:h-auto lg:flex-1 lg:min-h-0"
            : compactHeader
            ? "h-[330px] sm:h-[385px]"
            : "h-[380px] sm:h-[430px]"
        }`}
      >
        {isRugMode ? (
          <RugTimelineView
            result={result}
            lang={lang}
            dark={dark}
            visibleLabels={visibleLabels}
            colorMap={result.meta.taxonomy.colors}
            selectedBin={selectedBin}
            onSelectBin={onSelectBin}
          />
        ) : (
          <div ref={containerRef} className="w-full h-full" />
        )}
      </div>

      {/* Intuitive Tactile Bottom Height-Adjustment Handle */}
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label={lang === "zh" ? "拖拽调整图表高度" : "Drag to resize chart height"}
        tabIndex={0}
        onPointerDown={handleResizePointerDown}
        onDoubleClick={() => {
          setManualHeightPx(null);
          setHeightPreset("auto");
        }}
        onKeyDown={handleResizeKeyDown}
        title={
          lang === "zh"
            ? "按住上下拖拽调整画布高度，双击恢复自动适配"
            : "Drag up or down to resize height; double-click to reset"
        }
        className={`group -mx-4 mt-2 h-6 shrink-0 flex items-center justify-center border-t border-[var(--border-hairline)] cursor-ns-resize select-none transition-colors ${
          isDraggingHeight
            ? "bg-[var(--bg-subtle)]"
            : "bg-[var(--bg-subtle)]/40 hover:bg-[var(--bg-subtle)]"
        }`}
      >
        <span
          className={`inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-[10.5px] font-medium border transition-all ${
            isDraggingHeight
              ? "bg-[var(--accent-primary)] text-[var(--accent-ink)] border-[var(--accent-primary)] shadow-xs"
              : "bg-[var(--bg-surface)] text-[var(--text-muted)] border-[var(--border-hairline)] group-hover:border-[var(--border-strong)] group-hover:text-[var(--text-primary)]"
          }`}
        >
          <GripHorizontal className="w-3 h-3 shrink-0" />
          <ChevronsUpDown className="w-3 h-3 shrink-0" />
          <span className="font-mono-num">
            {isDraggingHeight
              ? `${effectiveHeightPx ?? Math.round(stageRef.current?.getBoundingClientRect().height ?? 380)}px`
              : manualHeightPx !== null || heightPreset !== "auto"
              ? `${effectiveHeightPx}px`
              : lang === "zh"
              ? "拖拽调高"
              : "Drag height"}
          </span>
          {!isDraggingHeight && (
            <span className="hidden group-hover:inline text-[10px] opacity-75">
              {lang === "zh" ? "· 双击还原" : "· dbl-click auto"}
            </span>
          )}
        </span>
      </div>
    </section>
  );
}

export default EmotionChart;
