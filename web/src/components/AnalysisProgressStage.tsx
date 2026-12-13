import { useEffect, useState } from "react";
import { Check, Loader2 } from "lucide-react";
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
const SKELETON_HEIGHTS = [28, 52, 86, 42, 24, 62, 92, 48, 32, 58, 76, 36];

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
            <span className="font-mono-num shrink-0 px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[11px] font-semibold text-[var(--text-secondary)]">
              {formatElapsed(elapsedSec)}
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
                  <span className="text-[11px] font-mono-num text-[var(--text-muted)] shrink-0">
                    {isDone
                      ? lang === "zh"
                        ? "已完成"
                        : "Done"
                      : isActive
                      ? lang === "zh"
                        ? "处理中"
                        : "Running"
                      : lang === "zh"
                      ? "等待中"
                      : "Pending"}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>

        {/* Quiet Waveform Skeleton anchored at bottom */}
        <div
          className="w-full pt-4 border-t border-dashed border-[var(--border-hairline)] space-y-2"
          aria-hidden="true"
        >
          <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] px-1">
            <span>{lang === "zh" ? "图表画布预热中..." : "Preparing chart canvas..."}</span>
            <span>{lang === "zh" ? "情绪时间轴" : "Emotion timeline"}</span>
          </div>
          <div className="h-20 flex items-end gap-2 px-1">
            {SKELETON_HEIGHTS.map((h, i) => (
              <div
                key={i}
                className="flex-1 rounded-t bg-[var(--bg-subtle)] animate-pulse"
                style={{ height: `${h}%` }}
              />
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
