import { useMemo, useState } from "react";
import { Search, X, Clock } from "lucide-react";
import type { AnalyzeResponse, Lang } from "../types";
import { getCopy, localizeLabel } from "../i18n";

interface CommentInspectorProps {
  result: AnalyzeResponse;
  lang: Lang;
  selectedBin: number | null;
  onClearBin: () => void;
}

const PAGE_SIZE = 40;

export function CommentInspector({
  result,
  lang,
  selectedBin,
  onClearBin,
}: CommentInspectorProps) {
  const t = getCopy(lang);
  const [selectedLabel, setSelectedLabel] = useState<string>("__all__");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);

  const colors = result.meta.taxonomy.colors;
  const labels = result.meta.taxonomy.labels;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return result.comments.filter((c) => {
      if (selectedBin !== null && c.bin_index !== selectedBin) return false;
      if (selectedLabel !== "__all__" && c.label !== selectedLabel) return false;
      if (q && !c.text.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [result.comments, selectedBin, selectedLabel, query]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageItems = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const binLabelText =
    selectedBin !== null ? result.timeline.axis_labels[selectedBin] ?? `#${selectedBin}` : null;

  return (
    <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">{t.inspectorTitle}</h3>
          {binLabelText ? (
            <span
              key={binLabelText}
              className="animate-chip-pop inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent-primary)]"
            >
              <Clock className="w-3 h-3" />
              {t.inspectorBinFilter}: {binLabelText}
              <button
                type="button"
                onClick={() => {
                  onClearBin();
                  setPage(0);
                }}
                className="pressable rounded-full p-0.5 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                title={t.clearFilter}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </span>
          ) : (
            <span className="text-xs text-[var(--text-muted)]">{t.inspectorAllBins}</span>
          )}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
            placeholder={t.searchPlaceholder}
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
          />
        </div>
      </div>

      {/* Emotion filter pills */}
      <div className="flex flex-wrap items-center gap-1.5 mb-3">
        <button
          type="button"
          onClick={() => {
            setSelectedLabel("__all__");
            setPage(0);
          }}
          className={`pressable text-xs px-2.5 py-1 rounded-full border cursor-pointer ${
            selectedLabel === "__all__"
              ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)] font-medium"
              : "border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
          }`}
        >
          {t.allEmotions}
        </button>
        {labels.map((lab) => {
          const active = selectedLabel === lab;
          const color = colors[lab] || "#94a3b8";
          return (
            <button
              key={lab}
              type="button"
              onClick={() => {
                setSelectedLabel(active ? "__all__" : lab);
                setPage(0);
              }}
              className={`pressable inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border cursor-pointer ${
                active
                  ? "border-transparent text-white font-medium"
                  : "border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              }`}
              style={active ? { backgroundColor: color } : undefined}
            >
              {!active && (
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: color }}
                />
              )}
              {localizeLabel(lab, lang)}
            </button>
          );
        })}
      </div>

      {/* Comment table */}
      {pageItems.length === 0 ? (
        <div className="py-10 text-center text-xs text-[var(--text-muted)]">
          {t.noMatchingComments}
        </div>
      ) : (
        <div className="overflow-x-auto border border-[var(--border-hairline)] rounded-lg">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-b border-[var(--border-hairline)]">
                <th className="py-2 px-3 font-medium w-20">{t.colTime}</th>
                <th className="py-2 px-3 font-medium w-24">{t.colEmotion}</th>
                <th className="py-2 px-3 font-medium">{t.colComment}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {pageItems.map((c) => {
                const color = colors[c.label] || "#94a3b8";
                return (
                  <tr
                    key={c.index}
                    className="hover:bg-[var(--bg-subtle)]/60 transition-colors"
                  >
                    <td className="py-2 px-3 font-mono-num text-[var(--text-muted)] whitespace-nowrap">
                      {c.time_str}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      <span
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium"
                        style={{
                          backgroundColor: `${color}1f`,
                          color,
                        }}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ backgroundColor: color }}
                        />
                        {localizeLabel(c.label, lang)}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-[var(--text-primary)] leading-relaxed break-words">
                      {c.text}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination footer */}
      <div className="flex items-center justify-between gap-2 mt-3 text-xs text-[var(--text-muted)]">
        <span className="tabular-nums">
          {t.showingCount(pageItems.length, filtered.length)}
        </span>
        {totalPages > 1 && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="pressable px-2.5 py-1 rounded-md border border-[var(--border-hairline)] disabled:opacity-40 hover:bg-[var(--bg-subtle)] cursor-pointer disabled:cursor-not-allowed"
            >
              {t.prevPage}
            </button>
            <span className="font-mono-num px-1">
              {safePage + 1} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages - 1}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              className="pressable px-2.5 py-1 rounded-md border border-[var(--border-hairline)] disabled:opacity-40 hover:bg-[var(--bg-subtle)] cursor-pointer disabled:cursor-not-allowed"
            >
              {t.nextPage}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
