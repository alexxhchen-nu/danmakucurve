import { useEffect, useState } from "react";
import {
  ArrowRight,
  Check,
  Cpu,
  Download,
  Plus,
  Quote,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { CustomTaxonomyRow, DiscoverResponse, Lang } from "../types";
import { getCopy } from "../i18n";
import { downloadTaxonomyYaml } from "../utils/export";

interface DiscoveryReviewCardProps {
  open: boolean;
  onClose: () => void;
  discovery?: DiscoverResponse | null;
  rows: CustomTaxonomyRow[];
  lang: Lang;
  loading: boolean;
  willReanalyze?: boolean;
  onChangeRows: (next: CustomTaxonomyRow[]) => void;
  onConfirm: () => void;
  onResetDefault: () => void;
}

const PALETTE_CYCLE = [
  "#7c3aed",
  "#0891b2",
  "#db2777",
  "#d97706",
  "#2563eb",
  "#16a34a",
  "#dc2626",
];

export function DiscoveryReviewCard({
  open,
  onClose,
  discovery,
  rows,
  lang,
  loading,
  willReanalyze = true,
  onChangeRows,
  onConfirm,
  onResetDefault,
}: DiscoveryReviewCardProps) {
  const t = getCopy(lang);
  const isZh = lang === "zh";
  const [rendered, setRendered] = useState(open);
  const [phase, setPhase] = useState<"opening" | "open" | "closing">(open ? "open" : "closing");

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

  const validCount = rows.filter((r) => r.label.trim().length > 0).length;
  const shortModel = discovery?.embedding_model
    ? discovery.embedding_model.split("/").pop()
    : "";
  const engineBadge = discovery
    ? discovery.engine === "semantic"
      ? isZh
        ? `句向量语义归纳 · ${shortModel || "BGE/E5"}`
        : `Semantic Vectors · ${shortModel || "BGE/E5"}`
      : discovery.engine === "openai"
      ? isZh
        ? "外部大模型归纳"
        : "LLM Discovery"
      : isZh
      ? "词表高频提炼"
      : "Keyword Extraction"
    : null;

  const handleAddRow = () => {
    const insertIdx = Math.max(0, rows.length - 1);
    const nextColor = PALETTE_CYCLE[insertIdx % PALETTE_CYCLE.length];
    const newRow: CustomTaxonomyRow = {
      label: "",
      description: "",
      examples: "",
      color: nextColor,
      is_default: false,
    };
    const next = [...rows];
    next.splice(insertIdx, 0, newRow);
    onChangeRows(next);
  };

  return (
    <div
      data-state={phase}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="discovery-modal-title"
    >
      <div
        data-state={phase}
        className="modal-panel w-full max-w-4xl max-h-[88vh] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-xl overflow-hidden flex flex-col"
      >
        {/* Sticky Modal Header */}
        <div className="shrink-0 px-5 py-4 border-b border-[var(--border-hairline)] flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5 max-w-2xl min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-primary)]">
                <Sparkles className="w-3 h-3" />
                <span>{t.discoverStageBadge}</span>
              </div>
              {engineBadge && (
                <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                  <Cpu className="w-3 h-3 text-[var(--accent-primary)]" />
                  <span>{engineBadge}</span>
                </span>
              )}
            </div>
            <h2
              id="discovery-modal-title"
              className="font-display text-lg sm:text-xl text-[var(--text-primary)] leading-snug"
            >
              {discovery ? t.discoverTitle : t.manualTaxonomyTitle}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {discovery
                ? t.discoverSubtitle(discovery.sample_size, discovery.total_comments)
                : willReanalyze
                ? t.manualTaxonomySubtitle
                : t.manualTaxonomyStageSubtitle}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                downloadTaxonomyYaml(
                  rows,
                  discovery?.source?.title || discovery?.name || "custom_taxonomy"
                )
              }
              className="pressable inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:border-[var(--border-strong)] text-[var(--text-primary)] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
              <span>{t.discoverExportYaml}</span>
            </button>

            <button
              type="button"
              onClick={onResetDefault}
              className="pressable inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t.discoverResetBtn}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label={t.closeModal}
              title={t.closeModal}
              className="pressable inline-flex items-center justify-center w-8 h-8 rounded-lg border border-[var(--border-hairline)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Editable Candidate Category Rows */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-2.5">
        {rows.map((row, idx) => {
          const isFallback = Boolean(row.is_default) || idx === rows.length - 1;
          const pct =
            typeof row.estimated_ratio === "number"
              ? (row.estimated_ratio * 100).toFixed(1)
              : null;
          const quote = row.sample_quotes?.[0];

          return (
            <div
              key={idx}
              className={`rounded-xl border p-3 space-y-2 ${
                isFallback
                  ? "border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55"
                  : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]"
              }`}
            >
              <div className="grid grid-cols-1 sm:grid-cols-[28px_136px_1fr_1.2fr_28px] gap-2 items-center">
                <input
                  type="color"
                  value={row.color || "#7c3aed"}
                  aria-label={t.colColor}
                  onChange={(e) => {
                    const next = [...rows];
                    next[idx] = { ...next[idx], color: e.target.value };
                    onChangeRows(next);
                  }}
                  className="w-6 h-6 rounded border-0 bg-transparent cursor-pointer"
                />

                <input
                  type="text"
                  value={row.label}
                  onChange={(e) => {
                    const next = [...rows];
                    next[idx] = { ...next[idx], label: e.target.value };
                    onChangeRows(next);
                  }}
                  placeholder={isZh ? "分类名（如：惊叹手艺）" : "Category name"}
                  className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                />

                <input
                  type="text"
                  value={row.description}
                  onChange={(e) => {
                    const next = [...rows];
                    next[idx] = { ...next[idx], description: e.target.value };
                    onChangeRows(next);
                  }}
                  placeholder={isZh ? "一句话说明归类范围" : "Short definition"}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] focus:outline-none focus:border-[var(--accent-primary)]"
                />

                {isFallback ? (
                  <div className="px-2.5 py-1.5 text-[11px] text-[var(--text-muted)] rounded-lg border border-dashed border-[var(--border-hairline)]">
                    {isZh
                      ? "未归入上方分类或日常打卡弹幕自动归到这里"
                      : "Unmatched & neutral check-in comments fall back here"}
                  </div>
                ) : (
                  <input
                    type="text"
                    value={row.examples}
                    onChange={(e) => {
                      const next = [...rows];
                      next[idx] = { ...next[idx], examples: e.target.value };
                      onChangeRows(next);
                    }}
                    placeholder={
                      isZh
                        ? "代表词，用逗号分隔（如：厉害, 细节, 666）"
                        : "Keywords, comma-separated"
                    }
                    className="px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                  />
                )}

                <button
                  type="button"
                  disabled={isFallback || rows.length <= 2}
                  onClick={() => onChangeRows(rows.filter((_, i) => i !== idx))}
                  title={isZh ? "删除该分类" : "Remove category"}
                  className="pressable p-1 text-[var(--text-muted)] hover:text-rose-500 disabled:opacity-25 cursor-pointer disabled:cursor-not-allowed"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Corpus Evidence Sub-line */}
              {(typeof row.estimated_hits === "number" || quote || isFallback) && (
                <div className="flex flex-wrap items-center gap-2 pl-0 sm:pl-9 text-[11px]">
                  {isFallback && (
                    <span className="px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-muted)]">
                      {t.discoverFallbackBadge}
                    </span>
                  )}
                  {typeof row.estimated_hits === "number" && pct !== null && (
                    <span className="tabular-nums font-medium px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-secondary)]">
                      {t.discoverHitsBadge(row.estimated_hits, pct)}
                    </span>
                  )}
                  {quote && (
                    <span className="inline-flex items-center gap-1 text-[var(--text-muted)] truncate max-w-xl">
                      <Quote className="w-3 h-3 shrink-0 opacity-65" />
                      <span className="truncate">“{quote}”</span>
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}
        </div>

        {/* Sticky Modal Footer Actions */}
        <div className="shrink-0 px-5 py-3.5 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleAddRow}
            className="pressable inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-dashed border-[var(--border-strong)] hover:border-[var(--accent-primary)] text-[var(--accent-primary)] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t.addRow}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="pressable px-4 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {t.cancelBtn}
            </button>
            <button
              type="button"
              disabled={loading || validCount < 2}
              onClick={onConfirm}
              className="pressable inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[var(--accent-ink)] text-sm font-medium cursor-pointer disabled:cursor-not-allowed"
            >
              <span>{willReanalyze ? t.discoverConfirmBtn : t.saveCategoriesOnlyBtn}</span>
              {willReanalyze ? (
                <ArrowRight className="w-4 h-4" />
              ) : (
                <Check className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
