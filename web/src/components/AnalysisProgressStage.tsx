import { useEffect, useRef, useState } from "react";
import { Check, Hourglass, Loader2 } from "lucide-react";
import type { BackendType, BatchProgressEvent, Lang, SourceType } from "../types";

export interface AnalysisProgressStageProps {
  lang: Lang;
  isDiscovering: boolean;
  sourceType: SourceType;
  isYoutube: boolean;
  backend: BackendType;
  discoverMaxCategories: number;
  batchProgress?: BatchProgressEvent | null;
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

  const isYtSource = sourceType === "youtube" || (sourceType === "bilibili" && isYoutube);
  const sourceNoun =
    lang === "zh"
      ? isYtSource
        ? "YouTube 评论与字幕"
        : sourceType === "bilibili"
        ? "B 站弹幕"
        : sourceType === "upload"
        ? "本地文本文件"
        : "示例语料"
      : isYtSource
      ? "YouTube comments & captions"
      : sourceType === "bilibili"
      ? "Bilibili danmaku"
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

const BRAND_DOT_PALETTE: ReadonlyArray<readonly [number, number, number]> = [
  [7, 164, 246],
  [241, 123, 30],
  [50, 179, 155],
];

interface GridDot {
  bx: number;
  by: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: readonly [number, number, number];
}

function InteractiveDotGridBackdrop() {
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
    let height = 0;
    let dots: GridDot[] = [];
    const mouse = { x: -9999, y: -9999 };
    const parentEl = canvas.parentElement;

    const handleMouseMove = (e: MouseEvent) => {
      if (!parentEl) return;
      const rect = parentEl.getBoundingClientRect();
      mouse.x = e.clientX - rect.left;
      mouse.y = e.clientY - rect.top;
    };

    const handleMouseLeave = () => {
      mouse.x = -9999;
      mouse.y = -9999;
    };

    if (parentEl && !reduceMotion) {
      parentEl.addEventListener("mousemove", handleMouseMove);
      parentEl.addEventListener("mouseleave", handleMouseLeave);
    }

    const buildGrid = () => {
      const rect = (parentEl || canvas).getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const gap = 22;
      const nextDots: GridDot[] = [];
      let idx = 0;
      for (let y = gap / 2; y < height; y += gap) {
        for (let x = gap / 2; x < width; x += gap) {
          nextDots.push({
            bx: x,
            by: y,
            x,
            y,
            vx: 0,
            vy: 0,
            color: BRAND_DOT_PALETTE[idx % BRAND_DOT_PALETTE.length],
          });
          idx++;
        }
      }
      dots = nextDots;
    };

    const drawFrame = () => {
      if (!width || !height) buildGrid();
      if (!width || !height) return;

      ctx.clearRect(0, 0, width, height);
      const radius = 115;

      for (let i = 0; i < dots.length; i++) {
        const d = dots[i];
        let prox = 0;
        if (!reduceMotion) {
          const dx = d.x - mouse.x;
          const dy = d.y - mouse.y;
          const dist = Math.hypot(dx, dy);
          if (dist < radius && dist > 0.1) {
            prox = 1 - dist / radius;
            const force = prox * 3.4;
            d.vx += (dx / dist) * force;
            d.vy += (dy / dist) * force;
          }
          d.vx += (d.bx - d.x) * 0.08;
          d.vy += (d.by - d.y) * 0.08;
          d.vx *= 0.82;
          d.vy *= 0.82;
          d.x += d.vx;
          d.y += d.vy;
        }

        if (prox > 0.02) {
          const r = Math.round(148 + (d.color[0] - 148) * prox);
          const g = Math.round(163 + (d.color[1] - 163) * prox);
          const b = Math.round(184 + (d.color[2] - 184) * prox);
          const alpha = 0.24 + prox * 0.52;
          ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(d.x, d.y, 1.4 + prox * 1.4, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = "rgba(148, 163, 184, 0.24)";
          ctx.beginPath();
          ctx.arc(d.x, d.y, 1.35, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (!reduceMotion) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    buildGrid();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(buildGrid) : null;
    if (ro && parentEl) ro.observe(parentEl);

    if (reduceMotion) {
      drawFrame();
    } else {
      rafId = window.requestAnimationFrame(drawFrame);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      if (parentEl && !reduceMotion) {
        parentEl.removeEventListener("mousemove", handleMouseMove);
        parentEl.removeEventListener("mouseleave", handleMouseLeave);
      }
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="absolute inset-0 w-full h-full pointer-events-none"
    />
  );
}

function batchPhaseLabel(phase: BatchProgressEvent["phase"], lang: Lang): string {
  const isZh = lang === "zh";
  switch (phase) {
    case "init":
      return isZh ? "准备批量任务" : "Preparing batch queue";
    case "fetch":
      return isZh ? "抓取视频语料" : "Fetching video corpus";
    case "discover":
      return isZh ? "统一归纳情绪类别" : "Discovering corpus categories";
    case "score":
      return isZh ? "执行情绪打分" : "Scoring emotions";
    case "aggregate":
      return isZh ? "聚合语料曲线" : "Aggregating corpus curves";
  }
}

function batchProgressPercent(ev: BatchProgressEvent): number {
  const ratio = ev.total > 0 ? Math.min(1, Math.max(0, ev.done / ev.total)) : 0;
  switch (ev.phase) {
    case "init":
      return 4;
    case "fetch":
      return Math.round(6 + ratio * 46);
    case "discover":
      return ev.done >= ev.total ? 60 : 54;
    case "score":
      return Math.round(60 + ratio * 34);
    case "aggregate":
      return 96;
  }
}

export function AnalysisProgressStage({
  lang,
  isDiscovering,
  sourceType,
  isYoutube,
  backend,
  discoverMaxCategories,
  batchProgress,
}: AnalysisProgressStageProps) {
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    setElapsedSec(0);
    const id = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isDiscovering, sourceType, isYoutube, backend]);

  const activeStep = batchProgress
    ? batchProgress.phase === "init" || batchProgress.phase === "fetch"
      ? 0
      : batchProgress.phase === "discover" || batchProgress.phase === "score"
      ? 1
      : 3
    : elapsedSec < 2
    ? 0
    : elapsedSec < 6
    ? 1
    : elapsedSec < 11
    ? 2
    : 3;
  const pct = batchProgress ? batchProgressPercent(batchProgress) : PROGRESS_BY_STEP[activeStep];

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
    <div className="animate-stage-enter flex flex-col gap-3 flex-1 min-h-0">
      {/* Top Progress Header Card */}
      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 space-y-2">
        <div className="flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 font-medium text-[var(--text-primary)] min-w-0">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-primary)] shrink-0" />
            <span className="truncate">
              {batchProgress
                ? `${batchPhaseLabel(batchProgress.phase, lang)}...`
                : `${currentStepObj.name}...`}
            </span>
          </div>
          {batchProgress ? (
            <div className="flex items-center gap-1.5 shrink-0 tabular-nums text-[11px]">
              <span className="font-semibold text-[var(--text-primary)]">
                {lang === "zh"
                  ? `已完成 ${batchProgress.done} / ${batchProgress.total} 条`
                  : `${batchProgress.done} / ${batchProgress.total} items`}
              </span>
              <span className="px-1.5 py-0.5 rounded-full bg-[#32B39B]/14 text-[#0E7563] font-medium">
                {lang === "zh" ? `成功 ${batchProgress.ok}` : `OK ${batchProgress.ok}`}
              </span>
              {batchProgress.failed > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#F1280A]/12 text-[#B81D06] font-medium">
                  {lang === "zh" ? `失败 ${batchProgress.failed}` : `Fail ${batchProgress.failed}`}
                </span>
              )}
            </div>
          ) : (
            <span className="text-[11px] text-[var(--text-muted)] shrink-0 tabular-nums">
              {lang === "zh" ? `步骤 ${activeStep + 1} / 4` : `Step ${activeStep + 1} / 4`}
            </span>
          )}
        </div>
        <div className="h-1.5 w-full rounded-full bg-[var(--bg-subtle)] overflow-hidden">
          <div
            className="h-full rounded-full bg-[var(--accent-primary)] transition-[width] duration-300 ease-out"
            style={{ width: `${pct}%` }}
          />
        </div>
        {batchProgress?.current_title && (
          <div className="text-[11px] text-[var(--text-muted)] truncate">
            {lang === "zh" ? "最近完成：" : "Latest: "}
            <span className="text-[var(--text-secondary)]">{batchProgress.current_title}</span>
          </div>
        )}
      </div>

      {/* Centered 4-Step Monochrome Pipeline Card over Interactive DotGrid Backdrop */}
      <section className="relative overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-6 py-8 sm:px-8 sm:py-10 flex-1 min-h-[460px] flex flex-col items-center justify-center">
        <InteractiveDotGridBackdrop />
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              "radial-gradient(ellipse 430px 300px at 50% 50%, rgba(255,255,255,0.94) 0%, rgba(255,255,255,0.80) 58%, rgba(255,255,255,0) 100%)",
          }}
        />
        <div className="relative z-10 w-full max-w-md space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <h2 className="font-display text-base sm:text-lg text-[var(--text-primary)] leading-snug">
                {title}
              </h2>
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
      </section>
    </div>
  );
}
