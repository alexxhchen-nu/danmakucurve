import { useEffect, useMemo, useRef, useState } from "react";
import * as echarts from "echarts/core";
import { LineChart } from "echarts/charts";
import type { LineSeriesOption } from "echarts/charts";
import {
  GridComponent,
  LegendComponent,
  TooltipComponent,
} from "echarts/components";
import type {
  GridComponentOption,
  LegendComponentOption,
  TooltipComponentOption,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  ArrowUpDown,
  ArrowUpRight,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  Layers,
  Loader2,
  RotateCcw,
  Search,
  Share2,
} from "lucide-react";
import type { BatchAnalyzeResponse, BatchVideoItem, Lang } from "../types";
import { localizeLabel } from "../i18n";
import { TOTAL_METRIC_KEY } from "../lib/compareUtils";
import { resolveBadgeTextColor, resolveSeriesColor } from "../lib/palette";
import { CHART_FONT_FAMILY, escapeHtml } from "../lib/studioHelpers";
import { downloadDataUrl } from "../utils/export";
import { downloadBatchCorpusZip } from "../utils/zipExport";

echarts.use([LineChart, GridComponent, TooltipComponent, LegendComponent, CanvasRenderer]);

type BatchChartOption = echarts.ComposeOption<
  LineSeriesOption | GridComponentOption | TooltipComponentOption | LegendComponentOption
>;

export interface BatchCorpusWorkspaceProps {
  batch: BatchAnalyzeResponse;
  lang: Lang;
  onBackHome: () => void;
  onRetryFailed?: () => void;
  retryingFailed?: boolean;
  onInspectVideo?: (video: BatchVideoItem) => void;
  onShareSnapshot?: () => void;
}

type StatusFilter = "all" | "ok" | "error";
type SortField = "index" | "total" | "dominant_pct" | "peak_progress_pct";

function platformLabel(plat: string, isZh: boolean): string {
  if (plat === "youtube") return "YouTube";
  if (plat === "bilibili") return isZh ? "B站" : "Bilibili";
  if (plat === "upload") return isZh ? "本地文件" : "Upload";
  if (plat === "sample") return isZh ? "演示" : "Demo";
  return plat;
}

export function BatchCorpusWorkspace({
  batch,
  lang,
  onBackHome,
  onRetryFailed,
  retryingFailed = false,
  onInspectVideo,
  onShareSnapshot,
}: BatchCorpusWorkspaceProps) {
  const isZh = lang === "zh";
  const agg = batch.corpus_aggregate;
  const taxonomy = batch.meta.taxonomy;
  const retryableFailedCount = useMemo(
    () =>
      batch.videos.filter(
        (v) =>
          v.status !== "ok" &&
          (v.platform === "bilibili" || v.platform === "youtube" || v.platform === "sample")
      ).length,
    [batch.videos]
  );

  const metrics = useMemo(
    () => [TOTAL_METRIC_KEY, ...taxonomy.labels],
    [taxonomy.labels]
  );
  const [selectedMetric, setSelectedMetric] = useState<string>(TOTAL_METRIC_KEY);
  const [showIndividual, setShowIndividual] = useState<boolean>(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [platformFilter, setPlatformFilter] = useState<string>("all");
  const [searchText, setSearchText] = useState<string>("");
  const [sortField, setSortField] = useState<SortField>("index");
  const [sortAsc, setSortAsc] = useState<boolean>(true);

  const activeMetric = metrics.includes(selectedMetric)
    ? selectedMetric
    : TOTAL_METRIC_KEY;

  const activeColor = useMemo(() => {
    if (activeMetric === TOTAL_METRIC_KEY) return "#111111";
    const raw = taxonomy.colors[activeMetric] || "#F17B1E";
    return resolveSeriesColor(raw, false, activeMetric === taxonomy.default_label);
  }, [activeMetric, taxonomy.colors, taxonomy.default_label]);

  const metricName = (key: string) =>
    key === TOTAL_METRIC_KEY
      ? isZh
        ? "总互动热度"
        : "Overall Activity"
      : localizeLabel(key, lang);

  const chartElRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.EChartsType | null>(null);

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
  }, [agg.n_succeeded]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    const stats = agg.series[activeMetric] || {
      mean: new Array(agg.n_bins).fill(0),
      std: new Array(agg.n_bins).fill(0),
      p25: new Array(agg.n_bins).fill(0),
      p75: new Array(agg.n_bins).fill(0),
    };
    const iqrDiff = stats.p75.map((hi, i) =>
      Math.max(0, Number((hi - (stats.p25[i] ?? 0)).toFixed(2)))
    );

    const series: LineSeriesOption[] = [];

    if (showIndividual) {
      const okVideos = batch.videos.filter((v) => v.status === "ok").slice(0, 60);
      for (const v of okVideos) {
        series.push({
          name: v.title,
          type: "line",
          smooth: 0.35,
          showSymbol: false,
          silent: true,
          tooltip: { show: false },
          lineStyle: {
            width: 1,
            color: activeColor,
            opacity: 0.16,
          },
          z: 1,
          data: v.series[activeMetric] || [],
        });
      }
    }

    series.push(
      {
        name: "__iqr_base__",
        type: "line",
        smooth: 0.4,
        stack: "iqr",
        showSymbol: false,
        silent: true,
        tooltip: { show: false },
        lineStyle: { opacity: 0 },
        areaStyle: { opacity: 0 },
        z: 2,
        data: stats.p25,
      },
      {
        name: isZh ? "四分位带 (P25–P75)" : "IQR Band (P25–P75)",
        type: "line",
        smooth: 0.4,
        stack: "iqr",
        showSymbol: false,
        silent: true,
        tooltip: { show: false },
        lineStyle: { opacity: 0 },
        areaStyle: {
          color: activeColor,
          opacity: 0.16,
        },
        z: 2,
        data: iqrDiff,
      },
      {
        name: `${metricName(activeMetric)} (${isZh ? "均值" : "Mean"})`,
        type: "line",
        smooth: 0.4,
        showSymbol: false,
        symbol: "circle",
        symbolSize: 6,
        lineStyle: {
          width: 2.8,
          color: activeColor,
        },
        itemStyle: { color: activeColor },
        z: 4,
        data: stats.mean,
      }
    );

    const textColor = "#09090b";
    const mutedColor = "#52525b";
    const splitLineColor = "rgba(9, 9, 11, 0.08)";

    const option: BatchChartOption = {
      backgroundColor: "transparent",
      textStyle: { fontFamily: CHART_FONT_FAMILY },
      animationDuration: 340,
      animationEasing: "cubicOut",
      grid: {
        left: 48,
        right: 24,
        top: 38,
        bottom: 32,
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
          const first = items[0];
          if (!first) return "";
          const idx = Number(first.dataIndex ?? 0);
          const lbl = agg.progress_labels[idx] || "";
          const meanVal = (stats.mean[idx] ?? 0).toFixed(1);
          const p25Val = (stats.p25[idx] ?? 0).toFixed(1);
          const p75Val = (stats.p75[idx] ?? 0).toFixed(1);
          const stdVal = (stats.std[idx] ?? 0).toFixed(1);
          return `<div>
            <div style="font-weight:600;margin-bottom:4px;">${escapeHtml(
              isZh ? `视频进度 ${lbl}` : `Progress ${lbl}`
            )}</div>
            <div style="display:flex;justify-content:space-between;gap:14px;">
              <span>${escapeHtml(metricName(activeMetric))}</span>
              <span style="font-weight:700;">${meanVal}%</span>
            </div>
            <div style="font-size:11px;color:#52525b;margin-top:3px;">
              P25–P75: ${p25Val}% – ${p75Val}% · SD: ${stdVal}%
            </div>
          </div>`;
        },
      },
      xAxis: {
        type: "category",
        data: agg.progress_labels,
        boundaryGap: false,
        axisLine: { lineStyle: { color: splitLineColor } },
        axisLabel: {
          color: mutedColor,
          fontSize: 11,
          interval: Math.max(1, Math.floor(agg.n_bins / 6) - 1),
        },
      },
      yAxis: {
        type: "value",
        min: 0,
        max: (val: { max: number }) =>
          activeMetric === TOTAL_METRIC_KEY
            ? 100
            : Math.min(100, Math.max(20, Math.ceil((val.max + 10) / 10) * 10)),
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
  }, [agg, activeMetric, activeColor, batch.videos, isZh, showIndividual]);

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
      const headerH = 116;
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
      ctx.font = '600 30px Inter, "Noto Sans SC", sans-serif';
      ctx.textBaseline = "top";
      ctx.fillText(
        isZh
          ? `批量语料均值曲线 (${agg.n_succeeded}/${agg.n_total} 条) · ${metricName(activeMetric)}`
          : `Corpus Mean Curve (${agg.n_succeeded}/${agg.n_total}) · ${metricName(activeMetric)}`,
        padX,
        32,
        outW - padX * 2
      );

      ctx.fillStyle = "#52525b";
      ctx.font = '400 18px Inter, "Noto Sans SC", sans-serif';
      ctx.fillText(
        `P25–P75 IQR · ${agg.total_comments.toLocaleString()} items`,
        padX,
        74,
        outW - padX * 2
      );
      ctx.drawImage(img, padX, headerH);

      downloadDataUrl(
        canvas.toDataURL("image/png"),
        `danmakucurve_corpus_${agg.n_succeeded}videos.png`
      );
    };
    img.src = chartUrl;
  };

  const platforms = useMemo(() => {
    const keys = Object.keys(agg.platform_breakdown || {});
    return keys.filter((k) => (agg.platform_breakdown[k] || 0) > 0);
  }, [agg.platform_breakdown]);

  const filteredVideos = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const list = batch.videos.filter((v) => {
      if (statusFilter !== "all" && v.status !== statusFilter) return false;
      if (platformFilter !== "all" && v.platform !== platformFilter) return false;
      if (q) {
        const hit =
          v.title.toLowerCase().includes(q) ||
          v.source_ref.toLowerCase().includes(q) ||
          (v.error || "").toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      const av = Number(a[sortField] ?? 0);
      const bv = Number(b[sortField] ?? 0);
      return sortAsc ? av - bv : bv - av;
    });
    return list;
  }, [batch.videos, platformFilter, searchText, sortAsc, sortField, statusFilter]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortAsc((prev) => !prev);
    } else {
      setSortField(field);
      setSortAsc(field === "index");
    }
  };

  const domColor = taxonomy.colors[agg.dominant_label] || "#F17B1E";
  const domInk = resolveBadgeTextColor(domColor, false, false);

  return (
    <div className="animate-stage-enter w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-4 space-y-4">
      {/* Header Bar */}
      <header className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)] flex items-center justify-center shrink-0">
            <Layers className="w-4 h-4 text-[var(--text-primary)]" strokeWidth={1.8} />
          </span>
          <div className="min-w-0">
            <h1 className="font-display text-lg text-[var(--text-primary)] leading-tight">
              {isZh
                ? `批量语料聚合分析（成功 ${agg.n_succeeded} / ${agg.n_total} 条）`
                : `Batch Corpus Analysis (${agg.n_succeeded} / ${agg.n_total} Succeeded)`}
            </h1>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              {isZh
                ? `所有视频已按相对进度 0%–100% 重采样聚合，阴影带展示四分位离散区间 (P25–P75) · 耗时 ${batch.meta.elapsed_sec}s`
                : `Resampled onto 0%–100% progress with P25–P75 interquartile bands · ${batch.meta.elapsed_sec}s`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {retryableFailedCount > 0 && onRetryFailed && (
            <button
              type="button"
              onClick={onRetryFailed}
              disabled={retryingFailed}
              className="pressable inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border border-[#F17B1E]/50 bg-[#F17B1E]/10 hover:bg-[#F17B1E]/16 text-[#9C4403] cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
            >
              {retryingFailed ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>
                {retryingFailed
                  ? isZh
                    ? "重试中..."
                    : "Retrying..."
                  : isZh
                  ? `重试失败项 (${retryableFailedCount})`
                  : `Retry Failed (${retryableFailedCount})`}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => downloadBatchCorpusZip(batch)}
            className="pressable inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-2 rounded-xl border border-[var(--accent-primary)] bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] cursor-pointer"
          >
            <Archive className="w-3.5 h-3.5 shrink-0" />
            <span>{isZh ? "导出批量数据包 (ZIP)" : "Export Corpus ZIP"}</span>
          </button>

          <button
            type="button"
            onClick={handleExportPng}
            className="pressable inline-flex items-center gap-1.5 text-xs font-medium px-3 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>{isZh ? "导出均值图 (PNG)" : "Export Chart PNG"}</span>
          </button>

          {onShareSnapshot && (
            <button
              type="button"
              onClick={onShareSnapshot}
              title={isZh ? "生成免登录加密分享链接" : "Create encrypted share link"}
              className="pressable inline-flex items-center gap-1.5 text-xs font-medium px-3 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5 shrink-0 text-[var(--accent-primary)]" />
              <span>{isZh ? "分享链接" : "Share Link"}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onBackHome}
            className="pressable inline-flex items-center gap-1.5 text-xs font-medium px-3 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface)] text-[var(--text-primary)] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span>{isZh ? "返回首页" : "Start Home"}</span>
          </button>
        </div>
      </header>

      {/* Steep-Inspired 4-Card KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5">
          <div className="text-[11px] text-[var(--text-muted)]">
            {isZh ? "成功处理视频" : "Processed Videos"}
          </div>
          <div className="text-xl font-bold text-[var(--text-primary)] tabular-nums mt-1">
            {agg.n_succeeded} <span className="text-sm font-normal text-[var(--text-muted)]">/ {agg.n_total}</span>
          </div>
          <div className="flex flex-wrap gap-1.5 mt-1.5 text-[10.5px] text-[var(--text-secondary)]">
            {platforms.map((p) => (
              <span
                key={p}
                className="px-1.5 py-0.5 rounded-md bg-[var(--bg-subtle)] border border-[var(--border-hairline)]"
              >
                {platformLabel(p, isZh)} {agg.platform_breakdown[p]}
              </span>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5">
          <div className="text-[11px] text-[var(--text-muted)]">
            {isZh ? "聚合弹幕 / 评论总量" : "Total Corpus Items"}
          </div>
          <div className="text-xl font-bold text-[var(--text-primary)] tabular-nums mt-1">
            {agg.total_comments.toLocaleString()}
          </div>
          <div className="text-[11px] text-[var(--text-secondary)] mt-1">
            {isZh
              ? `均值 ${agg.n_succeeded ? Math.round(agg.total_comments / agg.n_succeeded).toLocaleString() : 0} 条/视频`
              : `Mean ${agg.n_succeeded ? Math.round(agg.total_comments / agg.n_succeeded).toLocaleString() : 0} items/video`}
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5">
          <div className="text-[11px] text-[var(--text-muted)]">
            {isZh ? "语料平均主导情绪" : "Mean Dominant Emotion"}
          </div>
          <div className="text-xl font-bold tabular-nums mt-1" style={{ color: domInk }}>
            {agg.dominant_label ? `${localizeLabel(agg.dominant_label, lang)} ${agg.dominant_pct}%` : "-"}
          </div>
          <div className="text-[11px] text-[var(--text-secondary)] mt-1 flex flex-wrap items-center gap-1.5">
            {(() => {
              const displayTax =
                taxonomy.id === "auto_discovered_corpus" ||
                taxonomy.id === "auto_discovered" ||
                taxonomy.name === "auto_discovered_corpus"
                  ? isZh
                    ? `自动识别 (${taxonomy.labels.length} 类)`
                    : `Auto-Discovered (${taxonomy.labels.length})`
                  : taxonomy.id === "custom_web_taxonomy" || taxonomy.name === "custom_web_taxonomy"
                  ? isZh
                    ? "自定义词表"
                    : "Custom"
                  : taxonomy.name === "zh_danmaku_5"
                  ? isZh
                    ? "基础五情绪"
                    : "5 Basic"
                  : taxonomy.name;
              const discEngine = batch.discovered_taxonomy?.engine;
              const engineLabel =
                discEngine === "semantic"
                  ? isZh
                    ? "语义向量"
                    : "Semantic"
                  : discEngine === "openai"
                  ? isZh
                    ? "AI 模型"
                    : "AI Model"
                  : discEngine === "rule"
                  ? isZh
                    ? "规则聚类"
                    : "Rule Cluster"
                  : null;
              return (
                <>
                  <span>{isZh ? `词表：${displayTax}` : `Taxonomy: ${displayTax}`}</span>
                  {engineLabel && (
                    <span className="px-1.5 py-0.5 rounded-md bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[10px] text-[var(--text-secondary)]">
                      {engineLabel}
                    </span>
                  )}
                </>
              );
            })()}
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5">
          <div className="text-[11px] text-[var(--text-muted)]">
            {isZh ? "共性高潮进度区间" : "Shared Peak Interval"}
          </div>
          <div className="text-xl font-bold text-[var(--text-primary)] tabular-nums mt-1">
            {agg.peak_progress_label}
          </div>
          <div className="text-[11px] text-[var(--text-secondary)] mt-1">
            {agg.n_failed > 0
              ? isZh
                ? `${agg.n_failed} 条获取失败（见下方队列）`
                : `${agg.n_failed} failed (see table below)`
              : isZh
              ? "全部目标解析完成"
              : "All targets succeeded"}
          </div>
        </div>
      </section>

      {/* Center Mean + IQR Chart Card */}
      <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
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
                  {metricName(m)}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            aria-pressed={showIndividual}
            onClick={() => setShowIndividual((v) => !v)}
            className={`pressable inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
              showIndividual
                ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            {showIndividual ? (
              <>
                <EyeOff className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {isZh ? "隐藏单条背景轨迹" : "Hide Individual Traces"}
                </span>
              </>
            ) : (
              <>
                <Eye className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {isZh ? "显示单条背景轨迹" : "Show Individual Traces"}
                </span>
              </>
            )}
          </button>
        </div>

        <div className="h-[340px] w-full">
          {agg.n_succeeded === 0 ? (
            <div className="h-full w-full rounded-xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 flex flex-col items-center justify-center text-center px-6 gap-2">
              <AlertTriangle className="w-6 h-6 text-amber-600 shrink-0" />
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {isZh
                  ? "本批视频暂未成功拉取到弹幕 / 评论数据"
                  : "No videos succeeded in this batch"}
              </p>
              <p className="text-xs text-[var(--text-muted)] max-w-md leading-relaxed">
                {isZh
                  ? "请查看下方队列状态列的具体报错（如云端遇到 B 站 412 风控限流，可稍后重试，或改用本地部署 / 直接上传 .xml 文件）。"
                  : "Check the error reasons in the queue table below. If Bilibili returned HTTP 412 rate limits from the cloud IP, retry shortly or upload local .xml files."}
              </p>
              {retryableFailedCount > 0 && onRetryFailed && (
                <button
                  type="button"
                  onClick={onRetryFailed}
                  disabled={retryingFailed}
                  className="pressable mt-1 inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-2 rounded-xl border border-[var(--accent-primary)] bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
                >
                  {retryingFailed ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>
                    {retryingFailed
                      ? isZh
                        ? "重试中..."
                        : "Retrying..."
                      : isZh
                      ? `重试失败项 (${retryableFailedCount})`
                      : `Retry Failed (${retryableFailedCount})`}
                  </span>
                </button>
              )}
            </div>
          ) : (
            <div ref={chartElRef} className="w-full h-full" />
          )}
        </div>
      </section>

      {/* Bottom Searchable & Filterable Per-Video Queue Table */}
      <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {(["all", "ok", "error"] as StatusFilter[]).map((st) => {
              const count =
                st === "all"
                  ? agg.n_total
                  : st === "ok"
                  ? agg.n_succeeded
                  : agg.n_failed;
              const label =
                st === "all"
                  ? isZh
                    ? "全部"
                    : "All"
                  : st === "ok"
                  ? isZh
                    ? "成功"
                    : "Succeeded"
                  : isZh
                  ? "失败"
                  : "Failed";
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer transition-colors tabular-nums ${
                    statusFilter === st
                      ? "bg-[var(--accent-primary)] text-[var(--accent-ink)]"
                      : "bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {label} ({count})
                </button>
              );
            })}

            {platforms.length > 1 && (
              <select
                value={platformFilter}
                onChange={(e) => setPlatformFilter(e.target.value)}
                aria-label={isZh ? "按平台筛选" : "Filter by platform"}
                className="px-2.5 py-1 rounded-lg text-xs border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
              >
                <option value="all">{isZh ? "全部平台" : "All Platforms"}</option>
                {platforms.map((p) => (
                  <option key={p} value={p}>
                    {platformLabel(p, isZh)}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder={isZh ? "搜索视频标题 / 链接 / 报错..." : "Search title, ref, or error..."}
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-strong)]"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)] bg-[var(--bg-subtle)]/25">
                <th className="py-2.5 px-3 font-medium w-10">#</th>
                <th className="py-2.5 px-3 font-medium">{isZh ? "视频标题" : "Title"}</th>
                <th className="py-2.5 px-3 font-medium w-24">{isZh ? "来源" : "Source"}</th>
                <th className="py-2.5 px-3 font-medium w-24">
                  <button
                    type="button"
                    onClick={() => toggleSort("total")}
                    className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <span>{isZh ? "总条数" : "Items"}</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 font-medium w-20">{isZh ? "时长" : "Dur"}</th>
                <th className="py-2.5 px-3 font-medium w-28">
                  <button
                    type="button"
                    onClick={() => toggleSort("dominant_pct")}
                    className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <span>{isZh ? "主导情绪" : "Dominant"}</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 font-medium w-28">
                  <button
                    type="button"
                    onClick={() => toggleSort("peak_progress_pct")}
                    className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <span>{isZh ? "高潮进度" : "Peak"}</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 font-medium w-28">{isZh ? "状态" : "Status"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {filteredVideos.map((v) => {
                const badgeColor = taxonomy.colors[v.dominant_label] || "#71717A";
                const badgeInk = resolveBadgeTextColor(badgeColor, false, false);
                const canInspect = v.status === "ok" && Boolean(onInspectVideo);
                return (
                  <tr
                    key={`${v.index}-${v.source_ref}`}
                    onClick={canInspect ? () => onInspectVideo?.(v) : undefined}
                    title={
                      canInspect
                        ? isZh
                          ? "点击进入单视频编辑台精看弹幕明细"
                          : "Click to inspect in single-video editing desk"
                        : undefined
                    }
                    className={`transition-colors ${
                      canInspect
                        ? "hover:bg-[var(--bg-subtle)]/55 cursor-pointer group"
                        : "hover:bg-[var(--bg-subtle)]/35"
                    }`}
                  >
                    <td className="py-2.5 px-3 tabular-nums text-[var(--text-muted)]">
                      {v.index + 1}
                    </td>
                    <td className="py-2.5 px-3 max-w-[340px]">
                      <div
                        className={`font-medium text-[var(--text-primary)] truncate ${
                          canInspect ? "group-hover:underline" : ""
                        }`}
                        title={v.title}
                      >
                        {v.title}
                      </div>
                      {v.peak_quote && (
                        <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                          “{v.peak_quote}”
                        </div>
                      )}
                      {v.error && (
                        <div className="text-[11px] text-rose-700 truncate mt-0.5" title={v.error}>
                          {v.error}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="inline-flex px-2 py-0.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[11px] text-[var(--text-secondary)]">
                        {platformLabel(v.platform, isZh)}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 tabular-nums font-medium">
                      {v.total.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 tabular-nums text-[var(--text-secondary)]">
                      {v.duration_str}
                    </td>
                    <td className="py-2.5 px-3 tabular-nums">
                      {v.status === "ok" && v.dominant_label ? (
                        <span className="font-semibold" style={{ color: badgeInk }}>
                          {localizeLabel(v.dominant_label, lang)} {v.dominant_pct}%
                        </span>
                      ) : (
                        "-"
                      )}
                    </td>
                    <td className="py-2.5 px-3 tabular-nums text-[var(--text-secondary)]">
                      {v.status === "ok" ? `${v.peak_progress_pct}% (${v.peak_time_label})` : "-"}
                    </td>
                    <td className="py-2.5 px-3">
                      {v.status === "ok" ? (
                        <div className="inline-flex items-center gap-2">
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>{isZh ? "完成" : "OK"}</span>
                          </span>
                          {canInspect && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[10.5px] font-medium text-[var(--text-secondary)] group-hover:border-[var(--accent-primary)] group-hover:bg-[var(--accent-primary)] group-hover:text-[var(--accent-ink)] transition-colors">
                              <span>{isZh ? "精看" : "Inspect"}</span>
                              <ArrowUpRight className="w-3 h-3 shrink-0" />
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-rose-700 font-medium">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>{isZh ? "失败" : "Error"}</span>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {filteredVideos.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-[var(--text-muted)]">
                    {isZh ? "没有匹配的视频记录" : "No matching videos"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export default BatchCorpusWorkspace;
