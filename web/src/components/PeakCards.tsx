import { AlertTriangle, Flame, MessageSquareQuote } from "lucide-react";
import type { AnalyzeResponse, Lang } from "../types";
import { getCopy, localizeLabel } from "../i18n";
import { getContrastInk, resolveSeriesColor } from "../lib/palette";

interface PeakCardsProps {
  result: AnalyzeResponse;
  lang: Lang;
  dark?: boolean;
  selectedBin: number | null;
  onSelectBin: (binIndex: number) => void;
  compact?: boolean;
  embedded?: boolean;
  hideSparsity?: boolean;
}

export function PeakCards({
  result,
  lang,
  dark = false,
  selectedBin,
  onSelectBin,
  compact = false,
  embedded = false,
  hideSparsity = false,
}: PeakCardsProps) {
  const t = getCopy(lang);
  const colors = result.meta.taxonomy.colors;

  const content = (
    <>
      {!hideSparsity && result.sparsity.is_sparse && result.sparsity.warnings.length > 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 flex items-start gap-3">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="text-xs leading-relaxed text-amber-900 dark:text-amber-200">
            <div className="font-semibold mb-0.5">{t.sparsityTitle}</div>
            {result.sparsity.warnings.map((w, i) => (
              <p key={i}>{w}</p>
            ))}
          </div>
        </div>
      )}

      {embedded ? (
        <p className="text-[11px] text-[var(--text-muted)]">{t.peaksSubtitle}</p>
      ) : (
        <div className="flex items-baseline justify-between gap-2">
          <div className="flex items-center gap-2">
            <Flame className="w-4 h-4 text-[var(--accent-primary)]" />
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">{t.peaksTitle}</h3>
          </div>
          <span className="text-xs text-[var(--text-muted)]">{t.peaksSubtitle}</span>
        </div>
      )}

      <div
        className={`grid grid-cols-1 ${
          embedded
            ? "gap-2.5"
            : compact
            ? "sm:grid-cols-3 gap-2.5"
            : "md:grid-cols-3 gap-3"
        }`}
      >
        {result.peaks.map((peak, idx) => {
          const isSelected = selectedBin === peak.bin_index;
          const badgeColor = resolveSeriesColor(
            colors[peak.dominant_label],
            dark,
            peak.dominant_label === result.meta.taxonomy.default_label
          );
          const pct =
            peak.total_count > 0 ? Math.round((peak.dominant_count / peak.total_count) * 100) : 0;

          return (
            <button
              key={`${peak.bin_index}-${idx}`}
              type="button"
              onClick={() => onSelectBin(peak.bin_index)}
              className={`card-lift text-left rounded-xl border cursor-pointer ${
                embedded ? "p-3" : compact ? "p-3.5" : "p-4"
              } ${
                isSelected
                  ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] ring-1 ring-[var(--accent-primary)]"
                  : "border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]"
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="font-mono-num text-xs font-semibold px-2 py-0.5 rounded-md bg-[var(--bg-subtle)] text-[var(--text-primary)]">
                  #{idx + 1} · {peak.time_label}
                </span>
                <span
                  className="text-xs font-medium px-2 py-0.5 rounded-full"
                  style={{
                    backgroundColor: badgeColor,
                    color: getContrastInk(badgeColor),
                  }}
                >
                  {localizeLabel(peak.dominant_label, lang)}
                </span>
              </div>

              <p className={`text-xs text-[var(--text-secondary)] leading-relaxed ${embedded ? "mb-2" : "mb-3"}`}>
                {t.takeawayPrefix(
                  peak.time_label,
                  localizeLabel(peak.dominant_label, lang),
                  peak.dominant_count,
                  peak.total_count
                )}
                <span className="font-mono-num text-[var(--text-muted)]"> · {pct}%</span>
              </p>

              {peak.quotes.length > 0 && (
                <div className="space-y-1 pt-2 border-t border-[var(--border-hairline)]">
                  {peak.quotes.slice(0, 2).map((q, qi) => (
                    <div
                      key={qi}
                      className="flex items-start gap-1.5 text-xs text-[var(--text-primary)]"
                    >
                      <MessageSquareQuote className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 mt-0.5" />
                      <span className="line-clamp-1">{q}</span>
                    </div>
                  ))}
                </div>
              )}
            </button>
          );
        })}
      </div>
    </>
  );

  if (embedded) {
    return <div className="p-3.5 space-y-2.5">{content}</div>;
  }

  return <section className="space-y-3">{content}</section>;
}
