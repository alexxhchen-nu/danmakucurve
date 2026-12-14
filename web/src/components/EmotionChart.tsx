import {
  useCallback,
  useEffect,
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
  type BarSeriesOption,
  type LineSeriesOption,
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
  ChevronsLeftRight,
  ChevronsUpDown,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type { AnalyzeResponse, Lang, PresetsResponse } from "../types";
import { getCopy, localizeLabel } from "../i18n";
import {
  getAutoChartHeightPx,
  smoothSeriesGaussian,
  type ChartHeightPreset,
} from "../lib/chartModes";
import { getContrastInk, resolveSeriesColor } from "../lib/palette";
import { CHART_FONT_FAMILY, cleanSampleTitle, getContentUnitLabels } from "../lib/studioHelpers";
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
  presets?: PresetsResponse;
  onQuickAddCompare?: (payload: {
    sourceType: "url" | "sample";
    url?: string;
    sampleId?: string;
  }) => void;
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
  presets,
  onQuickAddCompare,
}: EmotionChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.EChartsType | null>(null);
  const t = getCopy(lang);
  const unitLabels = getContentUnitLabels(result, lang);

  const hasHeatmap = Boolean(result.heatmap?.bin_values?.length);
  const hasChapters = Boolean(result.chapters?.length);
  const hasComparison = Boolean(result.comparison_track);

  const autoHeightPx = getAutoChartHeightPx(result);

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
  const [quickCompareOpen, setQuickCompareOpen] = useState<boolean>(false);
  const [quickCompareUrl, setQuickCompareUrl] = useState<string>("");
  const quickCompareRef = useRef<HTMLDivElement | null>(null);
  const heightTrackRef = useRef<HTMLDivElement | null>(null);
  const hTrackRef = useRef<HTMLDivElement | null>(null);
  const [measuredStageH, setMeasuredStageH] = useState<number>(380);
  const [zoomRange, setZoomRange] = useState<[number, number]>([0, 100]);
  const zoomRangeRef = useRef<[number, number]>([0, 100]);
  zoomRangeRef.current = zoomRange;
  const [draggingThumb, setDraggingThumb] = useState<"left" | "right" | "range" | null>(null);

  useEffect(() => {
    setHeightPreset("auto");
    setManualHeightPx(null);
    setUseHeatmapBars(result.heatmap?.active_backdrop === "heatmap");
    setShowCompareTrack(true);
    setShowChapters(true);
    setOptionsOpen(false);
    setZoomRange([0, 100]);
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
    if (!quickCompareOpen) return;
    const onDown = (e: MouseEvent) => {
      if (quickCompareRef.current && !quickCompareRef.current.contains(e.target as Node)) {
        setQuickCompareOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setQuickCompareOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [quickCompareOpen]);

  // Initialize ECharts instance on mount (all 3 views use ECharts)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const instance = echarts.init(el);
    chartRef.current = instance;

    let rafId = 0;
    const handleResize = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        instance.resize();
        const h = Math.round(el.getBoundingClientRect().height);
        if (h > 0) {
          setMeasuredStageH((prev) => (prev === h ? prev : h));
        }
      });
    };
    window.addEventListener("resize", handleResize);
    handleResize();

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

    // Smooth KDE Hills + Background Density Bars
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
      textStyle: { fontFamily: CHART_FONT_FAMILY },
      animationDuration: 420,
      animationEasing: "cubicOut",
      animationDurationUpdate: 280,
      animationEasingUpdate: "cubicOut",
      grid: {
        left: 48,
        right: 52,
        top: 58,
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
        itemGap: 12,
        pageIconSize: 11,
        pageIconColor: textColor,
        pageIconInactiveColor: mutedColor,
        pageTextStyle: {
          color: mutedColor,
          fontSize: 11,
        },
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
      yAxis: [
        {
          type: "value",
          name: "",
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
          nameGap: 12,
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
      ],
      dataZoom: [
        {
          type: "inside",
          start: zoomRangeRef.current[0],
          end: zoomRangeRef.current[1],
        },
      ],
      series,
    };

    chart.setOption(option, true);

    chart.off("datazoom");
    chart.on("datazoom", () => {
      const dz = (chart.getOption() as any)?.dataZoom?.[0];
      if (!dz) return;
      const s = Math.max(0, Math.min(100, Number(dz.start ?? 0)));
      const e = Math.max(0, Math.min(100, Number(dz.end ?? 100)));
      setZoomRange((prev) =>
        Math.abs(prev[0] - s) < 0.2 && Math.abs(prev[1] - e) < 0.2 ? prev : [s, e]
      );
    });

    chart.off("click");
    chart.on("click", (params: any) => {
      if (typeof params.dataIndex === "number") {
        onSelectBin(params.dataIndex === selectedBin ? null : params.dataIndex);
      }
    });
  }, [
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

  const applyZoomRange = useCallback((nextStart: number, nextEnd: number) => {
    const clampedStart = Math.max(0, Math.min(95, nextStart));
    const clampedEnd = Math.max(clampedStart + 5, Math.min(100, nextEnd));
    setZoomRange([clampedStart, clampedEnd]);
    chartRef.current?.dispatchAction({
      type: "dataZoom",
      start: clampedStart,
      end: clampedEnd,
    });
  }, []);

  const handleResetZoom = () => {
    applyZoomRange(0, 100);
  };

  const handleHThumbPointerDown = (
    mode: "left" | "right" | "range",
    e: ReactPointerEvent<HTMLDivElement>
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const trackEl = hTrackRef.current;
    if (!trackEl) return;
    const rect = trackEl.getBoundingClientRect();
    if (rect.width <= 0) return;

    const initialStart = zoomRangeRef.current[0];
    const initialEnd = zoomRangeRef.current[1];
    const anchorPct = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));

    setDraggingThumb(mode);
    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = mode === "range" ? "grabbing" : "ew-resize";
    document.body.style.userSelect = "none";

    const onMove = (ev: PointerEvent) => {
      const pct = Math.max(0, Math.min(100, ((ev.clientX - rect.left) / rect.width) * 100));
      if (mode === "left") {
        applyZoomRange(Math.min(pct, initialEnd - 5), initialEnd);
      } else if (mode === "right") {
        applyZoomRange(initialStart, Math.max(pct, initialStart + 5));
      } else {
        const span = initialEnd - initialStart;
        const delta = pct - anchorPct;
        const nextS = Math.max(0, Math.min(100 - span, initialStart + delta));
        applyZoomRange(nextS, nextS + span);
      }
    };

    const onUp = () => {
      setDraggingThumb(null);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const handleHThumbKeyDown = (
    which: "left" | "right",
    e: ReactKeyboardEvent<HTMLDivElement>
  ) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const delta = e.key === "ArrowRight" ? 4 : -4;
    if (which === "left") {
      applyZoomRange(Math.min(zoomRange[0] + delta, zoomRange[1] - 5), zoomRange[1]);
    } else {
      applyZoomRange(zoomRange[0], Math.max(zoomRange[1] + delta, zoomRange[0] + 5));
    }
  };

  const zoomReadout = (() => {
    if (zoomRange[0] <= 0.5 && zoomRange[1] >= 99.5) {
      return lang === "zh" ? "全部" : "All";
    }
    const labels = result.timeline.axis_labels;
    if (!labels.length) {
      return `${Math.round(zoomRange[0])}%-${Math.round(zoomRange[1])}%`;
    }
    const maxIdx = labels.length - 1;
    const sIdx = Math.max(0, Math.min(maxIdx, Math.round((zoomRange[0] / 100) * maxIdx)));
    const eIdx = Math.max(0, Math.min(maxIdx, Math.round((zoomRange[1] / 100) * maxIdx)));
    return `${labels[sIdx]}-${labels[eIdx]}`;
  })();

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
      ctx.font = '600 34px Inter, "Noto Sans SC", sans-serif';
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
      : autoHeightPx;

  const stageRef = useRef<HTMLDivElement | null>(null);

  const mapClientYToHeight = (clientY: number): number => {
    const rect = heightTrackRef.current?.getBoundingClientRect();
    if (!rect || rect.height <= 0) return 380;
    const ratio = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    return Math.max(220, Math.min(600, Math.round(220 + ratio * (600 - 220))));
  };

  const handleResizePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    setIsDraggingHeight(true);
    setManualHeightPx(mapClientYToHeight(e.clientY));
    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = "ns-resize";
    document.body.style.userSelect = "none";

    const onMove = (ev: PointerEvent) => {
      setManualHeightPx(mapClientYToHeight(ev.clientY));
    };

    const onUp = () => {
      setIsDraggingHeight(false);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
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
    const current = Math.round(effectiveHeightPx ?? measuredStageH);
    const delta = e.key === "ArrowDown" ? 24 : -24;
    setManualHeightPx(Math.max(220, Math.min(600, current + delta)));
  };

  const currentHeightPx = Math.max(
    220,
    Math.min(600, Math.round(effectiveHeightPx ?? measuredStageH))
  );
  const sliderRatio = Math.max(0, Math.min(1, (currentHeightPx - 220) / (600 - 220)));

  const activeOptionsCount =
    (showNeutral ? 1 : 0) +
    (hasHeatmap && useHeatmapBars ? 1 : 0) +
    (hasComparison && showCompareTrack ? 1 : 0) +
    (hasChapters && showChapters ? 1 : 0) +
    (heightPreset !== "auto" || manualHeightPx !== null ? 1 : 0);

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

  return (
    <section
      className={`${
        embedded
          ? "px-4 pt-3 pb-3 rounded-b-xl flex-1 min-h-0 flex flex-col bg-[var(--bg-surface)] overflow-hidden"
          : `rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden ${
              compactHeader ? "pt-3.5 sm:pt-4 px-3.5 sm:px-4 pb-3" : "pt-4 sm:pt-5 px-4 sm:px-5 pb-3"
            } ${fillHeight ? "lg:flex-1 lg:min-h-0 flex flex-col" : ""}`
      }`}
    >
      <div
        className={`shrink-0 flex flex-wrap justify-between gap-2.5 ${
          compactHeader ? "items-center mb-2" : "items-start mb-3 gap-3"
        }`}
      >
        <div className="min-w-0">
          {!compactHeader && (
            <h2 className="font-display text-lg text-[var(--text-primary)] mb-0.5">
              {result.meta.title || t.chartTitle}
            </h2>
          )}
          <p className="text-xs text-[var(--text-muted)]">{unitLabels.chartHint}</p>
        </div>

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

          <button
            type="button"
            onClick={handleResetZoom}
            className="pressable inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            title={t.resetZoom}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t.resetZoom}</span>
          </button>

          {onQuickAddCompare && (
            <div ref={quickCompareRef} className="relative">
              <button
                type="button"
                aria-expanded={quickCompareOpen}
                onClick={() => setQuickCompareOpen((prev) => !prev)}
                className="pressable inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-[var(--accent-primary)] bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] cursor-pointer"
                title={lang === "zh" ? "加入第 2 条视频立即对比" : "Add another video to compare"}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{lang === "zh" ? "对比" : "Compare"}</span>
              </button>

              {quickCompareOpen && (
                <div className="animate-stage-enter absolute right-0 mt-1.5 w-72 sm:w-80 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-xl p-3.5 z-30 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      {lang === "zh" ? "加入第 2 条视频立即对比" : "Compare with Another Video"}
                    </span>
                    <button
                      type="button"
                      onClick={() => setQuickCompareOpen(false)}
                      aria-label={lang === "zh" ? "关闭" : "Close"}
                      className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                    {lang === "zh"
                      ? "保留当前视频，贴入另一条 B 站或 YouTube 链接即可同屏对比："
                      : "Keep this video as A and paste a Bilibili or YouTube link as B:"}
                  </p>

                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={quickCompareUrl}
                      onChange={(e) => setQuickCompareUrl(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && quickCompareUrl.trim()) {
                          e.preventDefault();
                          const url = quickCompareUrl.trim();
                          setQuickCompareOpen(false);
                          setQuickCompareUrl("");
                          onQuickAddCompare({ sourceType: "url", url });
                        }
                      }}
                      placeholder={t.bilibiliPlaceholder}
                      className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                    />
                    <button
                      type="button"
                      disabled={!quickCompareUrl.trim()}
                      onClick={() => {
                        const url = quickCompareUrl.trim();
                        if (!url) return;
                        setQuickCompareOpen(false);
                        setQuickCompareUrl("");
                        onQuickAddCompare({ sourceType: "url", url });
                      }}
                      className="pressable shrink-0 px-2.5 py-1.5 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] disabled:opacity-45 text-[var(--accent-ink)] text-xs font-medium cursor-pointer disabled:cursor-not-allowed"
                    >
                      {lang === "zh" ? "立即对比" : "Go"}
                    </button>
                  </div>

                  {(presets?.samples?.length || 0) > 0 && (
                    <div className="pt-2 border-t border-[var(--border-hairline)] space-y-1">
                      <div className="text-[10.5px] font-medium text-[var(--text-muted)]">
                        {lang === "zh" ? "或直接选一条内置示例对比：" : "Or pick a sample:"}
                      </div>
                      <div className="space-y-1 max-h-36 overflow-y-auto">
                        {(presets?.samples || []).map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => {
                              setQuickCompareOpen(false);
                              onQuickAddCompare({ sourceType: "sample", sampleId: s.id });
                            }}
                            className="w-full text-left px-2 py-1.5 rounded-lg text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] truncate cursor-pointer flex items-center justify-between gap-2"
                          >
                            <span className="truncate">
                              {cleanSampleTitle(lang === "zh" ? s.title_zh : s.title_en)}
                            </span>
                            <span className="text-[10px] text-[var(--text-muted)] shrink-0">
                              {s.bvid}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Resizable Chart Canvas Stage + Matching Directional Sliders */}
      <div
        className={`flex items-stretch gap-2 w-full ${
          effectiveHeightPx === null && fillHeight ? "flex-1 min-h-0" : ""
        }`}
      >
        <div
          className={`flex-1 min-w-0 flex flex-col gap-1.5 ${
            effectiveHeightPx === null && fillHeight ? "min-h-0" : ""
          }`}
        >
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
            <div ref={containerRef} className="w-full h-full" />
          </div>

          {/* Minimalist Dual-Thumb Horizontal Time-Range Slider (Matches Vertical Slider) */}
          <div
            className="h-7 shrink-0 flex items-center gap-2.5 pl-10 pr-2 select-none"
            onDoubleClick={handleResetZoom}
            title={
              lang === "zh"
                ? "拖动左右胶囊调整时间区间，双击恢复全部"
                : "Drag handles to zoom time range; double-click to reset"
            }
          >
            <div ref={hTrackRef} className="relative flex-1 h-5 flex items-center">
              <div className="w-full h-1 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] overflow-hidden relative">
                <div
                  onPointerDown={(e) => {
                    if (zoomRange[0] > 0.5 || zoomRange[1] < 99.5) {
                      handleHThumbPointerDown("range", e);
                    }
                  }}
                  style={{
                    left: `${zoomRange[0]}%`,
                    right: `${100 - zoomRange[1]}%`,
                  }}
                  className={`absolute top-0 bottom-0 bg-[var(--text-primary)]/25 ${
                    zoomRange[0] > 0.5 || zoomRange[1] < 99.5 ? "cursor-grab" : ""
                  }`}
                />
              </div>

              <div
                role="slider"
                aria-orientation="horizontal"
                aria-label={lang === "zh" ? "起始时间" : "Start time"}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(zoomRange[0])}
                tabIndex={0}
                onPointerDown={(e) => handleHThumbPointerDown("left", e)}
                onKeyDown={(e) => handleHThumbKeyDown("left", e)}
                style={{ left: `${zoomRange[0]}%` }}
                className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-6 h-4 rounded-full border flex items-center justify-center cursor-ew-resize transition-colors ${
                  draggingThumb === "left"
                    ? "bg-[var(--accent-primary)] text-[var(--accent-ink)] border-[var(--accent-primary)] shadow-xs"
                    : "bg-[var(--bg-surface)] text-[var(--text-muted)] border-[var(--border-hairline)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                }`}
              >
                <ChevronsLeftRight className="w-3 h-3" />
              </div>

              <div
                role="slider"
                aria-orientation="horizontal"
                aria-label={lang === "zh" ? "结束时间" : "End time"}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(zoomRange[1])}
                tabIndex={0}
                onPointerDown={(e) => handleHThumbPointerDown("right", e)}
                onKeyDown={(e) => handleHThumbKeyDown("right", e)}
                style={{ left: `${zoomRange[1]}%` }}
                className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-6 h-4 rounded-full border flex items-center justify-center cursor-ew-resize transition-colors ${
                  draggingThumb === "right"
                    ? "bg-[var(--accent-primary)] text-[var(--accent-ink)] border-[var(--accent-primary)] shadow-xs"
                    : "bg-[var(--bg-surface)] text-[var(--text-muted)] border-[var(--border-hairline)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                }`}
              >
                <ChevronsLeftRight className="w-3 h-3" />
              </div>
            </div>

            <span className="min-w-[68px] text-right text-[10px] font-mono-num text-[var(--text-muted)] leading-none">
              {zoomReadout}
            </span>
          </div>
        </div>

        {/* Vertical Chart Height Slider Rail */}
        <div className="w-7 shrink-0 flex flex-col items-center justify-center gap-1.5 pt-2 pb-8 select-none">
          <div
            ref={heightTrackRef}
            role="slider"
            aria-orientation="vertical"
            aria-valuemin={220}
            aria-valuemax={600}
            aria-valuenow={currentHeightPx}
            aria-label={lang === "zh" ? "上下拖动调整图表高度" : "Drag vertically to adjust chart height"}
            tabIndex={0}
            onPointerDown={handleResizePointerDown}
            onKeyDown={handleResizeKeyDown}
            onDoubleClick={() => {
              setManualHeightPx(null);
              setHeightPreset("auto");
            }}
            title={
              lang === "zh"
                ? "上下拖动调整图表高度，双击恢复自动"
                : "Drag vertically to adjust chart height; double-click to reset"
            }
            className="group relative w-5 flex-1 max-h-[220px] min-h-[110px] flex items-center justify-center cursor-ns-resize"
          >
            <div className="w-1 h-full rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] overflow-hidden relative">
              <div
                style={{ height: `${sliderRatio * 100}%` }}
                className="w-full bg-[var(--text-primary)]/25"
              />
            </div>
            <div
              style={{ top: `${sliderRatio * 100}%` }}
              className={`absolute left-1/2 -translate-x-1/2 -translate-y-1/2 w-5 h-6 rounded-full border flex items-center justify-center transition-colors ${
                isDraggingHeight
                  ? "bg-[var(--accent-primary)] text-[var(--accent-ink)] border-[var(--accent-primary)] shadow-xs"
                  : "bg-[var(--bg-surface)] text-[var(--text-muted)] border-[var(--border-hairline)] group-hover:border-[var(--border-strong)] group-hover:text-[var(--text-primary)]"
              }`}
            >
              <ChevronsUpDown className="w-3 h-3" />
            </div>
          </div>
          <span className="text-[10px] font-mono-num text-[var(--text-muted)] leading-none">
            {isDraggingHeight || manualHeightPx !== null || heightPreset !== "auto"
              ? `${currentHeightPx}`
              : lang === "zh"
              ? "自动"
              : "Auto"}
          </span>
        </div>
      </div>
    </section>
  );
}

export default EmotionChart;
