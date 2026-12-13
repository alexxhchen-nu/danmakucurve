import { useEffect, useRef, useState } from "react";
import { Check, Hourglass, Loader2 } from "lucide-react";
import type { BackendType, Lang, SourceType } from "../types";

export interface AnalysisProgressStageProps {
  lang: Lang;
  isDiscovering: boolean;
  sourceType: SourceType;
  isYoutube: boolean;
  backend: BackendType;
  discoverMaxCategories: number;
  sourceLabel: string;
}

interface PipelineStep {
  name: string;
  detail: string;
}

function getSteps(params: {
  lang: Lang;
  isDiscovering: boolean;
  sourceType: SourceType;
  isYoutube: boolean;
  backend: BackendType;
  discoverMaxCategories: number;
}): {
  sourceNoun: string;
  title: string;
  steps: PipelineStep[];
} {
  const { lang, isDiscovering, sourceType, isYoutube, backend, discoverMaxCategories } = params;

  const sourceNoun =
    lang === "zh"
      ? sourceType === "bilibili"
        ? isYoutube
          ? "YouTube 评论与字幕"
          : "B 站弹幕"
        : sourceType === "upload"
        ? "本地文本文件"
        : "示例语料"
      : sourceType === "bilibili"
      ? isYoutube
        ? "YouTube comments & captions"
        : "Bilibili danmaku"
      : sourceType === "upload"
      ? "local text file"
      : "sample corpus";

  const backendDesc =
    lang === "zh"
      ? backend === "semantic"
        ? "语义理解（句向量匹配）"
        : backend === "openai"
        ? "在线大模型（逐批归类）"
        : backend === "rule"
        ? "基础词典（快速匹配）"
        : "本地大模型推理"
      : backend === "semantic"
      ? "Semantic embeddings"
      : backend === "openai"
      ? "External LLM scoring"
      : backend === "rule"
      ? "Lexicon matching"
      : "Local LLM inference";

  if (isDiscovering) {
    return {
      sourceNoun,
      title: lang === "zh" ? `正在解析 ${sourceNoun}` : `Analyzing ${sourceNoun}`,
      steps:
        lang === "zh"
          ? [
              { name: "获取视频与文本轨", detail: `拉取 ${sourceNoun}、时长与发布时间信息` },
              { name: "句向量编码与主题聚类", detail: `提取高频表达并发现潜在反应簇` },
              {
                name: `归纳细分情绪与代表词（最多 ${discoverMaxCategories} 类）`,
                detail: "过滤泛泛打卡并提炼核心情绪名称与例句",
              },
              { name: "整理可编辑情绪词表", detail: "准备交互确认弹窗与曲线预览" },
            ]
          : [
              { name: "Fetch video & text tracks", detail: `Loading ${sourceNoun} and timeline metadata` },
              { name: "Encode embeddings & cluster topics", detail: "Grouping recurring viewer expressions" },
              {
                name: `Synthesize up to ${discoverMaxCategories} emotions`,
                detail: "Naming clusters and selecting representative keywords",
              },
              { name: "Prepare editable category table", detail: "Building review dialog before plotting" },
            ],
    };
  }

  return {
    sourceNoun,
    title: lang === "zh" ? `正在计算 ${sourceNoun}情绪曲线` : `Plotting ${sourceNoun} curve`,
    steps:
      lang === "zh"
        ? [
            { name: "获取视频与文本轨", detail: `加载 ${sourceNoun} 与时间轴坐标` },
            { name: "文本清洗与情绪打分", detail: backendDesc },
            { name: "时间轴分箱与峰值检测", detail: "聚合时间窗口统计占比并定位 Top 3 高光" },
            { name: "渲染情绪曲线与原文索引", detail: "生成交互图表、峰值摘要与可筛选明细" },
          ]
        : [
            { name: "Fetch video & text tracks", detail: `Loading ${sourceNoun} and timestamps` },
            { name: "Clean text & score emotions", detail: backendDesc },
            { name: "Bin timeline & detect peaks", detail: "Aggregating bins and ranking top 3 moments" },
            { name: "Render curve & inspector index", detail: "Preparing interactive chart and searchable rows" },
          ],
  };
}

function formatElapsed(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

const PROGRESS_BY_STEP = [20, 52, 78, 92];

const SPEED_WAVES: ReadonlyArray<{
  rgb: readonly [number, number, number];
  freq: number;
  speed: number;
  phase: number;
  ampY: number;
  baseY: number;
}> = [
  { rgb: [241, 123, 30], freq: 0.022, speed: 0.72, phase: 0.0, ampY: 0.28, baseY: 0.56 },
  { rgb: [7, 164, 246], freq: 0.028, speed: -0.58, phase: 2.1, ampY: 0.24, baseY: 0.44 },
  { rgb: [50, 179, 155], freq: 0.019, speed: 0.46, phase: 4.0, ampY: 0.22, baseY: 0.62 },
];

const BASE_DOT_RGB: readonly [number, number, number] = [212, 212, 216];

function DotWaveProgressCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    let rafId = 0;
    let width = 0;
    let height = 96;
    const startTs = performance.now();

    const syncSize = () => {
      const parent = canvas.parentElement;
      const w = parent ? parent.clientWidth : canvas.clientWidth;
      if (!w) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = w;
      height = 96;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const drawFrame = (now: number) => {
      if (!width) syncSize();
      if (!width) return;

      const t = reduceMotion ? 1.4 : (now - startTs) / 1000;
      ctx.clearRect(0, 0, width, height);

      const spacing = 11;
      const cols = Math.max(1, Math.floor(width / spacing));
      const rows = Math.max(1, Math.floor((height - 8) / spacing));
      const offsetX = (width - (cols - 1) * spacing) / 2;
      const offsetY = 6;

      for (let r = 0; r < rows; r++) {
        const y = offsetY + r * spacing;
        const yNorm = y / height;
        // Soft top-to-bottom fade into white card edge
        const vFade = yNorm < 0.2 ? yNorm / 0.2 : yNorm > 0.85 ? (1 - yNorm) / 0.15 : 1;

        for (let c = 0; c < cols; c++) {
          const x = offsetX + c * spacing;
          const xNorm = x / Math.max(width, 1);
          const hFade =
            xNorm < 0.08 ? xNorm / 0.08 : xNorm > 0.92 ? (1 - xNorm) / 0.08 : 1;
          const edgeAlpha = Math.max(0, Math.min(1, vFade * hFade));
          if (edgeAlpha <= 0.02) continue;

          let bestWeight = 0;
          let bestRgb = BASE_DOT_RGB;

          for (const wave of SPEED_WAVES) {
            const crestY =
              height *
              (wave.baseY + wave.ampY * Math.sin(x * wave.freq + t * wave.speed + wave.phase));
            const dist = Math.abs(y - crestY);
            const sigma = 14.5;
            const w = Math.exp(-(dist * dist) / (2 * sigma * sigma));
            if (w > bestWeight) {
              bestWeight = w;
              bestRgb = wave.rgb;
            }
          }

          const blend = Math.min(1, bestWeight * 0.72);
          const red = Math.round(BASE_DOT_RGB[0] + (bestRgb[0] - BASE_DOT_RGB[0]) * blend);
          const green = Math.round(BASE_DOT_RGB[1] + (bestRgb[1] - BASE_DOT_RGB[1]) * blend);
          const blue = Math.round(BASE_DOT_RGB[2] + (bestRgb[2] - BASE_DOT_RGB[2]) * blend);
          const alpha = (0.14 + blend * 0.28) * edgeAlpha;
          const radius = 1.2 + blend * 1.05;

          ctx.fillStyle = `rgba(${red}, ${green}, ${blue}, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(x, y, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (!reduceMotion) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    syncSize();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(syncSize) : null;
    if (ro && canvas.parentElement) ro.observe(canvas.parentElement);

    rafId = window.requestAnimationFrame(drawFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, []);

  return <canvas ref={canvasRef} className="w-full h-24 block" />;
}

export function AnalysisProgressStage({
  lang,
  isDiscovering,
  sourceType,
  isYoutube,
  backend,
  discoverMaxCategories,
  sourceLabel,
}: AnalysisProgressStageProps) {
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    setElapsedSec(0);
    const id = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isDiscovering, sourceType, isYoutube, backend]);

  const activeStep = elapsedSec < 2 ? 0 : elapsedSec < 6 ? 1 : elapsedSec < 11 ? 2 : 3;
  const pct = PROGRESS_BY_STEP[activeStep];

  const { title, steps } = getSteps({
    lang,
    isDiscovering,
    sourceType,
    isYoutube,
    backend,
    discoverMaxCategories,
  });
  const currentStepObj = steps[activeStep];

  return (
    <div className="animate-stage-enter flex flex-col gap-3">
      {/* Top Progress Header Card */}
      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 space-y-2">
        <div className="flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 font-medium text-[var(--text-primary)] min-w-0">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-primary)] shrink-0" />
            <span className="truncate">{currentStepObj.name}...</span>
          </div>
          <span className="text-[11px] text-[var(--text-muted)] shrink-0 tabular-nums">
            {lang === "zh" ? `步骤 ${activeStep + 1} / 4` : `Step ${activeStep + 1} / 4`}
          </span>
        </div>
        <div className="h-1.5 w-full rounded-full bg-[var(--bg-subtle)] overflow-hidden">
          <div
            className="h-full rounded-full bg-[var(--accent-primary)] transition-[width] duration-500 ease-out"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {/* Centered 4-Step Monochrome Pipeline Card + Chart Skeleton */}
      <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 sm:p-8 min-h-[460px] flex flex-col items-center justify-between gap-6">
        <div className="w-full max-w-md space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <h2 className="font-display text-base sm:text-lg text-[var(--text-primary)] leading-snug">
                {title}
              </h2>
              {sourceLabel && (
                <p className="text-xs text-[var(--text-muted)] truncate">{sourceLabel}</p>
              )}
            </div>
            <span
              title={
                lang === "zh"
                  ? "本次分析已耗时（首次启动冷缓存约 5–15 秒）"
                  : "Elapsed processing time"
              }
              className="font-mono-num shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[11px] font-semibold text-[var(--text-secondary)]"
            >
              <Hourglass className="w-3 h-3 text-[var(--text-muted)] animate-hourglass" />
              <span>
                {lang === "zh" ? "已用" : "Elapsed"} {formatElapsed(elapsedSec)}
              </span>
            </span>
          </div>

          <ol className="space-y-2" aria-label={title}>
            {steps.map((step, idx) => {
              const isDone = idx < activeStep;
              const isActive = idx === activeStep;
              return (
                <li
                  key={step.name}
                  className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border transition-all duration-200 ${
                    isActive
                      ? "border-[var(--accent-primary)] bg-[var(--bg-canvas)] shadow-xs"
                      : isDone
                      ? "border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60"
                      : "border-[var(--border-hairline)] bg-[var(--bg-surface)] opacity-60"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {isDone ? (
                      <span className="w-5 h-5 rounded-full bg-[var(--accent-primary)] text-[var(--accent-ink)] inline-flex items-center justify-center shrink-0">
                        <Check className="w-3 h-3" strokeWidth={2.5} />
                      </span>
                    ) : isActive ? (
                      <span className="w-5 h-5 rounded-full border border-[var(--accent-primary)] bg-[var(--bg-surface)] inline-flex items-center justify-center shrink-0">
                        <Loader2 className="w-3 h-3 animate-spin text-[var(--accent-primary)]" />
                      </span>
                    ) : (
                      <span
                        className="w-5 h-5 rounded-full border border-[var(--border-strong)] shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                        {step.name}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate">
                        {step.detail}
                      </div>
                    </div>
                  </div>
                  {isDone ? (
                    <span className="text-[11px] font-mono-num font-medium px-2 py-0.5 rounded-full bg-[#32B39B]/14 text-[#0E7563] shrink-0">
                      {lang === "zh" ? "已完成" : "Done"}
                    </span>
                  ) : (
                    <span
                      className={`text-[11px] font-mono-num shrink-0 ${
                        isActive ? "text-[var(--text-primary)] font-medium" : "text-[var(--text-muted)]"
                      }`}
                    >
                      {isActive
                        ? lang === "zh"
                          ? "处理中"
                          : "Running"
                        : lang === "zh"
                        ? "等待中"
                        : "Pending"}
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
        </div>

        {/* Dynamic SPEED Color-Wave Dot-Matrix Canvas anchored at bottom */}
        <div
          className="w-full pt-3 border-t border-dashed border-[var(--border-hairline)]"
          aria-hidden="true"
        >
          <DotWaveProgressCanvas />
        </div>
      </section>
    </div>
  );
}
