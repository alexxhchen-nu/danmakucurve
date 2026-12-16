import { useEffect, useState } from "react";
import { ArrowUpRight, BarChart3, Layers, Play, PlayCircle, X } from "lucide-react";
import type { Lang, PresetsResponse } from "../types";
import { cleanSampleTitle } from "../lib/studioHelpers";

export interface DemoModalProps {
  open: boolean;
  lang: Lang;
  presets: PresetsResponse;
  taxonomyId: string;
  onClose: () => void;
  onLaunchSample: (sampleId: string, mode: "emotion" | "topic") => void;
  onLaunchSampleCompare: () => void;
  onLaunchSampleBatch: (sampleIds: string[]) => void;
}

export function DemoModal({
  open,
  lang,
  presets,
  taxonomyId,
  onClose,
  onLaunchSample,
  onLaunchSampleCompare,
  onLaunchSampleBatch,
}: DemoModalProps) {
  const isZh = lang === "zh";
  const [rendered, setRendered] = useState(false);
  const [phase, setPhase] = useState<"opening" | "open" | "closing">("opening");

  useEffect(() => {
    if (open) {
      setRendered(true);
      setPhase("opening");
      const id = requestAnimationFrame(() => {
        requestAnimationFrame(() => setPhase("open"));
      });
      return () => cancelAnimationFrame(id);
    } else if (rendered) {
      setPhase("closing");
      const timer = window.setTimeout(() => setRendered(false), 170);
      return () => window.clearTimeout(timer);
    }
  }, [open, rendered]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!rendered) return null;

  const samples = presets?.samples || [];
  const defaultMode: "emotion" | "topic" = taxonomyId === "__auto__" ? "topic" : "emotion";

  return (
    <div
      data-state={phase}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="demo-modal-title"
    >
      <div
        data-state={phase}
        className="modal-panel w-full max-w-[600px] max-h-[88vh] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-xl overflow-hidden flex flex-col"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-start justify-between gap-3 shrink-0 bg-[var(--bg-surface)]">
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] flex items-center justify-center shrink-0 mt-0.5">
              <PlayCircle className="w-4 h-4 text-[var(--accent-primary)]" strokeWidth={1.9} />
            </span>
            <div className="min-w-0">
              <h2
                id="demo-modal-title"
                className="font-display text-base font-semibold text-[var(--text-primary)] truncate"
              >
                {isZh ? "演示中心" : "Interactive Demos"}
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-relaxed">
                {isZh
                  ? "无需粘贴链接，一键体验单视频、多视频对比与批量语料分析。"
                  : "Try single-video, multi-video compare, or batch corpus analysis with one click."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isZh ? "关闭" : "Close"}
            className="pressable p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5 bg-[var(--bg-surface)]">
          {/* Section 1: Single Video */}
          {samples.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {isZh ? "单视频精看" : "Single Video"}
                </h3>
                <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                  {samples.length} {isZh ? "条可用" : "available"}
                </span>
              </div>
              <div className="space-y-2">
                {samples.map((s) => {
                  const title = cleanSampleTitle(isZh ? s.title_zh : s.title_en);
                  const category = isZh ? s.category_zh : s.category_en;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      data-testid={`demo-single-${s.id}`}
                      onClick={() => {
                        onClose();
                        onLaunchSample(s.id, defaultMode);
                      }}
                      className="card-lift pressable w-full text-left px-3.5 py-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]/60 flex items-center justify-between gap-3 cursor-pointer group transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)] group-hover:bg-[var(--accent-primary)] group-hover:border-[var(--accent-primary)] group-hover:text-[var(--accent-ink)] text-[var(--text-primary)] flex items-center justify-center shrink-0 transition-colors">
                          <Play className="w-3.5 h-3.5 fill-current" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                            {title}
                          </div>
                          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums">
                            {category && <span>{category}</span>}
                            {category && s.bvid && <span className="opacity-50">/</span>}
                            {s.bvid && <span>{s.bvid}</span>}
                          </div>
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-secondary)] group-hover:text-[var(--accent-primary)] shrink-0">
                        <span>{isZh ? "运行" : "Run"}</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Section 2: Multi-Video Compare */}
          {samples.length >= 2 && (
            <section className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {isZh ? "多视频同屏对比" : "Multi-Video Compare"}
              </h3>
              <button
                type="button"
                data-testid="demo-compare-btn"
                onClick={() => {
                  onClose();
                  onLaunchSampleCompare();
                }}
                className="card-lift pressable w-full text-left px-3.5 py-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]/60 flex items-center justify-between gap-3 cursor-pointer group transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)] group-hover:bg-[var(--accent-primary)] group-hover:border-[var(--accent-primary)] group-hover:text-[var(--accent-ink)] text-[var(--text-primary)] flex items-center justify-center shrink-0 transition-colors">
                    <Layers className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-[var(--text-primary)]">
                      {isZh ? "对比 2 条演示视频" : "Compare 2 Demo Videos"}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5 truncate">
                      {isZh
                        ? "同屏叠加相对进度情绪曲线与主导占比差异"
                        : "Overlay normalized progress curves and emotion distributions"}
                    </div>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-secondary)] group-hover:text-[var(--accent-primary)] shrink-0">
                  <span>{isZh ? "运行" : "Run"}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </span>
              </button>
            </section>
          )}

          {/* Section 3: Batch Corpus */}
          {samples.length >= 2 && (
            <section className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {isZh ? "批量语料聚合" : "Batch Corpus"}
              </h3>
              <button
                type="button"
                data-testid="demo-batch-btn"
                onClick={() => {
                  onClose();
                  onLaunchSampleBatch(samples.map((s) => s.id));
                }}
                className="card-lift pressable w-full text-left px-3.5 py-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]/60 flex items-center justify-between gap-3 cursor-pointer group transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)] group-hover:bg-[var(--accent-primary)] group-hover:border-[var(--accent-primary)] group-hover:text-[var(--accent-ink)] text-[var(--text-primary)] flex items-center justify-center shrink-0 transition-colors">
                    <BarChart3 className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-[var(--text-primary)]">
                      {isZh
                        ? `批量分析 ${samples.length} 条演示语料`
                        : `Run ${samples.length}-Video Batch Corpus Demo`}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5 truncate">
                      {isZh
                        ? "生成均值轨迹、四分位离散带（P25–P75）与视频明细表"
                        : "Build corpus mean trajectory, P25-P75 band, and sortable table"}
                    </div>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-secondary)] group-hover:text-[var(--accent-primary)] shrink-0">
                  <span>{isZh ? "运行" : "Run"}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </span>
              </button>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
