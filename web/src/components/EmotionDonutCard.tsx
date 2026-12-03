import { useMemo, useState } from "react";
import { PieChart } from "lucide-react";
import type { AnalyzeResponse, Lang } from "../types";
import { localizeLabel } from "../i18n";

interface EmotionDonutCardProps {
  result: AnalyzeResponse;
  lang: Lang;
}

export function EmotionDonutCard({ result, lang }: EmotionDonutCardProps) {
  const [excludeNeutral, setExcludeNeutral] = useState<boolean>(true);
  const [hoveredLabel, setHoveredLabel] = useState<string | null>(null);
  const isZh = lang === "zh";

  const slices = useMemo(() => {
    const raw = excludeNeutral
      ? result.distribution.filter((d) => !d.is_default && d.count > 0)
      : result.distribution.filter((d) => d.count > 0);
    const list = raw.length > 0 ? raw : result.distribution.filter((d) => d.count > 0);
    const total = list.reduce((sum, item) => sum + item.count, 0);
    return {
      total,
      items: list.map((item) => ({
        ...item,
        share: total > 0 ? item.count / total : 0,
      })),
    };
  }, [result.distribution, excludeNeutral]);

  // SVG donut geometry (136x136, crisp 16px ring with 2px segment gap)
  const size = 144;
  const stroke = 17;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;

  const segments = useMemo(() => {
    let offset = 0;
    const gap = slices.items.length > 1 ? 3 : 0;
    return slices.items.map((item) => {
      const arcLen = Math.max(0, item.share * circumference - gap);
      const seg = {
        ...item,
        dasharray: `${arcLen} ${Math.max(0, circumference - arcLen)}`,
        dashoffset: -offset,
      };
      offset += item.share * circumference;
      return seg;
    });
  }, [slices.items, circumference]);

  const activeItem = hoveredLabel
    ? slices.items.find((s) => s.label === hoveredLabel) || null
    : null;

  return (
    <section className="animate-stage-delay-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-3.5">
      {/* Header + Mood-only vs All toggle */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
          <PieChart className="w-3.5 h-3.5 text-[var(--accent-primary)]" strokeWidth={1.8} />
          <span>{isZh ? "情绪构成总览" : "Emotion Breakdown"}</span>
        </div>

        <div className="inline-flex rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setExcludeNeutral(true)}
            className={`pressable px-2 py-0.5 rounded-md cursor-pointer ${
              excludeNeutral
                ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-xs"
                : "text-[var(--text-secondary)]"
            }`}
          >
            {isZh ? "去中性" : "Moods"}
          </button>
          <button
            type="button"
            onClick={() => setExcludeNeutral(false)}
            className={`pressable px-2 py-0.5 rounded-md cursor-pointer ${
              !excludeNeutral
                ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-xs"
                : "text-[var(--text-secondary)]"
            }`}
          >
            {isZh ? "全部" : "All"}
          </button>
        </div>
      </div>

      {/* Centered Donut Ring with Interactive Center Readout */}
      <div className="relative flex items-center justify-center py-1">
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="-rotate-90 overflow-visible"
          aria-label={isZh ? "情绪占比环形图" : "Emotion share donut chart"}
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="var(--bg-subtle)"
            strokeWidth={stroke}
          />
          {segments.map((seg) => {
            const isDimmed = hoveredLabel !== null && hoveredLabel !== seg.label;
            const isActive = hoveredLabel === seg.label;
            return (
              <circle
                key={seg.label}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth={isActive ? stroke + 3 : stroke}
                strokeDasharray={seg.dasharray}
                strokeDashoffset={seg.dashoffset}
                strokeLinecap="butt"
                onMouseEnter={() => setHoveredLabel(seg.label)}
                onMouseLeave={() => setHoveredLabel(null)}
                className="cursor-pointer transition-[stroke-width,opacity] duration-180"
                style={{ opacity: isDimmed ? 0.35 : 1 }}
              />
            );
          })}
        </svg>

        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-6">
          {activeItem ? (
            <>
              <span
                className="font-display text-xl tabular-nums leading-tight"
                style={{ color: activeItem.color }}
              >
                {(activeItem.share * 100).toFixed(1)}%
              </span>
              <span className="text-[11px] font-medium text-[var(--text-secondary)] truncate max-w-[84px] mt-0.5">
                {localizeLabel(activeItem.label, lang)}
              </span>
            </>
          ) : (
            <>
              <span className="font-display text-xl tabular-nums text-[var(--text-primary)] leading-tight">
                {slices.total.toLocaleString()}
              </span>
              <span className="text-[11px] text-[var(--text-muted)] mt-0.5">
                {excludeNeutral
                  ? isZh
                    ? "情绪弹幕"
                    : "emotional"
                  : isZh
                  ? "总弹幕数"
                  : "total"}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Crisp Breakdown Legend List */}
      <div className="space-y-1 pt-1 border-t border-[var(--border-hairline)]">
        {slices.items.map((item) => {
          const isHovered = hoveredLabel === item.label;
          return (
            <div
              key={item.label}
              onMouseEnter={() => setHoveredLabel(item.label)}
              onMouseLeave={() => setHoveredLabel(null)}
              className={`flex items-center justify-between gap-2 px-2 py-1 rounded-lg text-xs cursor-default transition-[background-color] duration-150 ${
                isHovered ? "bg-[var(--bg-subtle)]" : ""
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: item.color }}
                />
                <span className="text-[var(--text-primary)] truncate">
                  {localizeLabel(item.label, lang)}
                </span>
              </div>
              <div className="flex items-center gap-2 tabular-nums shrink-0">
                <span className="font-medium text-[var(--text-primary)]">
                  {item.count.toLocaleString()}
                </span>
                <span className="text-[11px] text-[var(--text-muted)] w-10 text-right">
                  {(item.share * 100).toFixed(1)}%
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
