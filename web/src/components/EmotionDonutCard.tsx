import { useMemo, useState } from "react";
import { BarChart3, ChevronDown, Info, PieChart } from "lucide-react";
import type { AnalyzeResponse, CustomTaxonomyRow, Lang, PresetsResponse } from "../types";
import { getCopy, localizeLabel } from "../i18n";
import { resolveSeriesColor } from "../lib/palette";

interface EmotionDonutCardProps {
  result: AnalyzeResponse;
  lang: Lang;
  dark?: boolean;
  presets: PresetsResponse;
  customRows: CustomTaxonomyRow[];
  embedded?: boolean;
}

export function EmotionDonutCard({
  result,
  lang,
  dark = false,
  presets,
  customRows,
  embedded = false,
}: EmotionDonutCardProps) {
  const [chartView, setChartView] = useState<"donut" | "bar">("donut");
  const [excludeNeutral, setExcludeNeutral] = useState<boolean>(true);
  const [hoveredLabel, setHoveredLabel] = useState<string | null>(null);
  const [methodOpen, setMethodOpen] = useState<boolean>(false);
  const isZh = lang === "zh";
  const t = getCopy(lang);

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
        color: resolveSeriesColor(item.color, dark, item.is_default),
        share: total > 0 ? item.count / total : 0,
      })),
    };
  }, [result.distribution, excludeNeutral, dark]);

  // SVG donut geometry (144x144, crisp 17px ring with subtle segment gap)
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
    <section
      className={
        embedded
          ? "p-4 space-y-3.5"
          : "animate-stage-delay-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-3.5"
      }
    >
      {/* Header: Title + Chart View Switch (Donut / Bar) + Mood-only Toggle */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)] min-w-0">
          {chartView === "donut" ? (
            <PieChart className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" strokeWidth={1.8} />
          ) : (
            <BarChart3 className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" strokeWidth={1.8} />
          )}
          <span className="truncate">{isZh ? "情绪构成总览" : "Emotion Breakdown"}</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Donut vs Stacked Bar toggle */}
          <div className="inline-flex rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5">
            <button
              type="button"
              onClick={() => setChartView("donut")}
              title={isZh ? "环形图" : "Donut view"}
              aria-label={isZh ? "环形图" : "Donut view"}
              className={`pressable p-1 rounded-md cursor-pointer ${
                chartView === "donut"
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              <PieChart className="w-3.5 h-3.5" strokeWidth={1.8} />
            </button>
            <button
              type="button"
              onClick={() => setChartView("bar")}
              title={isZh ? "单行堆叠条" : "Stacked bar view"}
              aria-label={isZh ? "单行堆叠条" : "Stacked bar view"}
              className={`pressable p-1 rounded-md cursor-pointer ${
                chartView === "bar"
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" strokeWidth={1.8} />
            </button>
          </div>

          {/* Moods-only vs All toggle */}
          <div className="inline-flex rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setExcludeNeutral(true)}
              className={`pressable px-1.5 py-0.5 rounded-md cursor-pointer ${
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
              className={`pressable px-1.5 py-0.5 rounded-md cursor-pointer ${
                !excludeNeutral
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-xs"
                  : "text-[var(--text-secondary)]"
              }`}
            >
              {isZh ? "全部" : "All"}
            </button>
          </div>
        </div>
      </div>

      {/* Interchangeable Visual: Default Donut OR Single-Line Horizontal Stacked Bar */}
      {chartView === "donut" ? (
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
      ) : (
        <div className="space-y-2 py-1">
          <div className="flex items-baseline justify-between text-xs">
            <span className="text-[var(--text-muted)]">
              {activeItem
                ? localizeLabel(activeItem.label, lang)
                : excludeNeutral
                ? isZh
                  ? "情绪弹幕合计"
                  : "Emotional comments"
                : isZh
                ? "总弹幕数"
                : "Total comments"}
            </span>
            <span
              className="font-display text-base tabular-nums"
              style={activeItem ? { color: activeItem.color } : undefined}
            >
              {activeItem
                ? `${(activeItem.share * 100).toFixed(1)}%`
                : slices.total.toLocaleString()}
            </span>
          </div>
          <div className="h-3 w-full rounded-full overflow-hidden flex gap-[2px] bg-[var(--bg-subtle)]">
            {slices.items.map((item) => {
              const isDimmed = hoveredLabel !== null && hoveredLabel !== item.label;
              return (
                <div
                  key={item.label}
                  onMouseEnter={() => setHoveredLabel(item.label)}
                  onMouseLeave={() => setHoveredLabel(null)}
                  className="share-segment h-full first:rounded-l-full last:rounded-r-full cursor-pointer transition-opacity duration-150"
                  style={{
                    width: `${item.share * 100}%`,
                    backgroundColor: item.color,
                    opacity: isDimmed ? 0.35 : 1,
                  }}
                  title={`${localizeLabel(item.label, lang)}: ${item.count} (${(item.share * 100).toFixed(1)}%)`}
                />
              );
            })}
          </div>
        </div>
      )}

      {/* Crisp Breakdown Legend List */}
      <div className="space-y-1 pt-2 border-t border-[var(--border-hairline)]">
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

      {/* Collapsible Categorization Methodology Disclosure */}
      <div className="pt-2 border-t border-[var(--border-hairline)]">
        <button
          type="button"
          onClick={() => setMethodOpen((prev) => !prev)}
          className="pressable w-full flex items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5 font-medium">
            <Info className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" strokeWidth={1.8} />
            <span className="text-left">{t.methodToggleTitle}</span>
          </span>
          <ChevronDown
            className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${
              methodOpen ? "rotate-180" : ""
            }`}
          />
        </button>

        {methodOpen && (
          <div className="animate-stage-enter mt-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-hairline)] p-3 space-y-2.5 text-[11px]">
            <p className="text-[var(--text-secondary)] leading-relaxed">
              {result.meta.backend === "rule"
                ? t.methodRuleExplain
                : result.meta.backend === "semantic"
                ? t.methodSemanticExplain(result.meta.model_name || "BGE/E5")
                : result.meta.backend === "openai"
                ? t.methodOpenaiExplain(result.meta.model_name || "LLM")
                : t.methodLlmExplain(result.meta.model_name || "Qwen")}
            </p>
            <div className="space-y-1 pt-1 border-t border-[var(--border-hairline)]">
              <div className="font-medium text-[var(--text-muted)]">
                {t.methodCompareTitle}
              </div>
              {t.methodCompareItems.map((item) => {
                const isActive =
                  (item.key === "rule" && result.meta.backend === "rule") ||
                  (item.key === "semantic" && result.meta.backend === "semantic") ||
                  (item.key === "llm" &&
                    (result.meta.backend === "openai" ||
                      result.meta.backend === "hf" ||
                      result.meta.backend === "vllm"));
                return (
                  <div
                    key={item.key}
                    className={`rounded px-2 py-1 leading-snug ${
                      isActive
                        ? "bg-[var(--accent-soft)] text-[var(--text-primary)]"
                        : "text-[var(--text-muted)]"
                    }`}
                  >
                    <span className="font-semibold text-[var(--text-primary)]">{item.name}：</span>
                    <span>{item.detail}</span>
                  </div>
                );
              })}
            </div>
            <div className="space-y-1">
              <div className="font-medium text-[var(--text-muted)]">
                {t.methodCategoriesLabel}
              </div>
              {result.meta.taxonomy.labels.map((lab) => {
                const color = resolveSeriesColor(
                  result.meta.taxonomy.colors[lab],
                  dark,
                  lab === result.meta.taxonomy.default_label
                );
                const matchedTax = presets.taxonomies.find(
                  (tx) => tx.id === result.meta.taxonomy.id
                );
                const customRow = customRows.find((r) => r.label === lab);
                const desc = matchedTax?.descriptions[lab] || customRow?.description || "";
                return (
                  <div key={lab} className="flex items-start gap-1.5 leading-snug">
                    <span
                      className="w-2 h-2 rounded-full shrink-0 mt-1"
                      style={{ backgroundColor: color }}
                    />
                    <span>
                      <span className="font-medium text-[var(--text-primary)]">
                        {localizeLabel(lab, lang)}
                      </span>
                      {desc && (
                        <span className="text-[var(--text-muted)] ml-1">{desc}</span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
