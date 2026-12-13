import { useMemo } from "react";
import { Clock } from "lucide-react";
import type { AnalyzeResponse, Lang } from "../types";
import { localizeLabel } from "../i18n";
import { resolveSeriesColor } from "../lib/palette";
import { formatSecLabel } from "../lib/chartModes";

export interface RugTimelineViewProps {
  result: AnalyzeResponse;
  lang: Lang;
  dark: boolean;
  visibleLabels: string[];
  colorMap: Record<string, string>;
  selectedBin: number | null;
  onSelectBin: (binIndex: number | null) => void;
}

export function RugTimelineView({
  result,
  lang,
  dark,
  visibleLabels,
  colorMap,
  selectedBin,
  onSelectBin,
}: RugTimelineViewProps) {
  const defaultLabel = result.meta.taxonomy.default_label;
  const durationSec = Math.max(result.meta.duration_sec, 1);

  const visibleComments = useMemo(() => {
    const allowed = new Set(visibleLabels);
    return result.comments.filter((c) => allowed.has(c.label));
  }, [result.comments, visibleLabels]);

  const barcodeItems = useMemo(() => visibleComments.slice(0, 120), [visibleComments]);
  const cardItems = useMemo(() => visibleComments.slice(0, 40), [visibleComments]);

  const axisTicks = useMemo(() => {
    const out: Array<{ sec: number; label: string; pct: number }> = [];
    for (let i = 0; i <= 5; i++) {
      const ratio = i / 5;
      const sec = ratio * durationSec;
      out.push({
        sec,
        label: result.meta.relative_progress ? `${Math.round(ratio * 100)}%` : formatSecLabel(sec),
        pct: ratio,
      });
    }
    return out;
  }, [durationSec, result.meta.relative_progress]);

  return (
    <div className="w-full h-full min-h-0 flex flex-col gap-3">
      {/* Top Compact Rug / Barcode Timeline */}
      <div className="shrink-0 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 px-3.5 py-2.5">
        <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)] mb-1.5">
          <span>
            {lang === "zh"
              ? "情绪色带地毯（每道竖线定位一条真实时间节点，点击可筛选）"
              : "Emotion rug strip (each tick maps one comment; click to filter)"}
          </span>
          <span className="font-mono-num shrink-0">
            {result.meta.relative_progress ? "0% – 100%" : `00:00 – ${result.meta.duration_str}`}
          </span>
        </div>

        <svg
          viewBox="0 0 800 68"
          className="w-full h-16 block select-none"
          role="img"
          aria-label={lang === "zh" ? "情绪色带时间轴" : "Emotion rug timeline"}
        >
          <rect
            x="16"
            y="10"
            width="768"
            height="30"
            rx="8"
            fill={dark ? "#18181b" : "#ffffff"}
            stroke={dark ? "#3f3f46" : "#e4e4e7"}
            strokeWidth="1.2"
          />

          {axisTicks.map((tk, i) => {
            const x = 16 + tk.pct * 768;
            return (
              <g key={`tick-${i}`}>
                <line
                  x1={x.toFixed(1)}
                  y1="40"
                  x2={x.toFixed(1)}
                  y2="45"
                  stroke={dark ? "#71717a" : "#9ca3af"}
                  strokeWidth="1"
                />
                <text
                  x={x.toFixed(1)}
                  y="59"
                  textAnchor={i === 0 ? "start" : i === 5 ? "end" : "middle"}
                  fontSize="10"
                  fill={dark ? "#a1a1aa" : "#6b7280"}
                >
                  {tk.label}
                </text>
              </g>
            );
          })}

          {barcodeItems.map((c) => {
            const pct = Math.max(0, Math.min(1, c.sec / durationSec));
            const x = 16 + pct * 768;
            const color = resolveSeriesColor(colorMap[c.label], dark, c.label === defaultLabel);
            const isSel = selectedBin !== null && c.bin_index === selectedBin;
            const dimmed = selectedBin !== null && !isSel;
            return (
              <g
                key={`bar-${c.index}`}
                className="cursor-pointer"
                opacity={dimmed ? 0.25 : 0.92}
                onClick={() => onSelectBin(c.bin_index === selectedBin ? null : c.bin_index)}
              >
                <title>{`${c.time_str} [${localizeLabel(c.label, lang)}] ${c.text}`}</title>
                <rect
                  x={(x - (isSel ? 3 : 2)).toFixed(1)}
                  y="11"
                  width={isSel ? 6 : 4}
                  height="28"
                  rx="2"
                  fill={color}
                />
              </g>
            );
          })}
        </svg>
      </div>

      {/* Bottom Time-Ordered Mini Event Cards */}
      {cardItems.length === 0 ? (
        <div className="flex-1 flex items-center justify-center text-xs text-[var(--text-muted)]">
          {lang === "zh" ? "当前筛选类别暂无可展示内容" : "No items match the visible categories."}
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto pr-0.5 grid grid-cols-1 sm:grid-cols-2 gap-2 content-start">
          {cardItems.map((c) => {
            const color = resolveSeriesColor(colorMap[c.label], dark, c.label === defaultLabel);
            const isSel = selectedBin !== null && c.bin_index === selectedBin;
            return (
              <button
                key={`card-${c.index}`}
                type="button"
                onClick={() => onSelectBin(c.bin_index === selectedBin ? null : c.bin_index)}
                className={`text-left rounded-xl border px-3 py-2.5 transition-all cursor-pointer space-y-1.5 ${
                  isSel
                    ? "border-[var(--accent-primary)] bg-[var(--bg-canvas)] ring-1 ring-[var(--accent-primary)]/20"
                    : "border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1 font-mono-num font-semibold text-[var(--text-primary)]">
                    <Clock className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
                    <span>{c.time_str}</span>
                  </span>
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold truncate"
                    style={{
                      backgroundColor: `${color}18`,
                      color,
                    }}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: color }}
                    />
                    <span className="truncate">{localizeLabel(c.label, lang)}</span>
                  </span>
                </div>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed line-clamp-2">
                  {c.text}
                </p>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
