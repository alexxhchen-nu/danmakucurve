import {
  ArrowRight,
  Cpu,
  Download,
  Loader2,
  Plus,
  Quote,
  RotateCcw,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { CustomTaxonomyRow, DiscoverResponse, Lang } from "../types";
import { getCopy } from "../i18n";
import { downloadTaxonomyYaml } from "../utils/export";

interface DiscoveryReviewCardProps {
  discovery: DiscoverResponse;
  rows: CustomTaxonomyRow[];
  lang: Lang;
  loading: boolean;
  discoverLoading?: boolean;
  onChangeRows: (next: CustomTaxonomyRow[]) => void;
  onConfirm: () => void;
  onResetDefault: () => void;
  onRediscoverSemantic?: () => void;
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
  discovery,
  rows,
  lang,
  loading,
  discoverLoading = false,
  onChangeRows,
  onConfirm,
  onResetDefault,
  onRediscoverSemantic,
}: DiscoveryReviewCardProps) {
  const t = getCopy(lang);
  const isZh = lang === "zh";
  const validCount = rows.filter((r) => r.label.trim().length > 0).length;
  const shortModel = discovery.embedding_model
    ? discovery.embedding_model.split("/").pop()
    : "";
  const engineBadge =
    discovery.engine === "semantic"
      ? isZh
        ? `句向量语义 · ${shortModel || "BGE/E5"}`
        : `Semantic · ${shortModel || "BGE/E5"}`
      : discovery.engine === "openai"
      ? isZh
        ? `大模型 API · ${shortModel || "LLM"}`
        : `LLM API · ${shortModel || "LLM"}`
      : isZh
      ? "规则快速扫描"
      : "Rule Quick-Scan";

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
    <section className="animate-stage-enter rounded-2xl border border-[var(--accent-primary)]/40 bg-[var(--bg-surface)] p-5 sm:p-6 space-y-4 shadow-xs">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5 max-w-2xl">
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-primary)]">
              <Sparkles className="w-3 h-3" />
              <span>{t.discoverStageBadge}</span>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
              <Cpu className="w-3 h-3 text-[var(--accent-primary)]" />
              <span>{engineBadge}</span>
            </span>
          </div>
          <h2 className="font-display text-lg sm:text-xl text-[var(--text-primary)] leading-snug">
            {t.discoverTitle}
          </h2>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            {t.discoverSubtitle(discovery.sample_size, discovery.total_comments)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {discovery.engine === "rule" && onRediscoverSemantic && (
            <button
              type="button"
              disabled={discoverLoading || loading}
              onClick={onRediscoverSemantic}
              className="pressable inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] hover:border-[var(--accent-primary)] text-[var(--accent-primary)] cursor-pointer disabled:opacity-50"
            >
              {discoverLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Cpu className="w-3.5 h-3.5" />
              )}
              <span>{isZh ? "用 BGE/E5 句向量深度重探" : "Re-scan with AI Vectors"}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              downloadTaxonomyYaml(
                rows,
                discovery.source?.title || discovery.name || "discovered"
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
        </div>
      </div>

      {/* Editable Candidate Category Rows */}
      <div className="space-y-2.5">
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
                  placeholder={isZh ? "一句话判定边界说明" : "Short definition"}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] focus:outline-none focus:border-[var(--accent-primary)]"
                />

                {isFallback ? (
                  <div className="px-2.5 py-1.5 text-[11px] text-[var(--text-muted)] rounded-lg border border-dashed border-[var(--border-hairline)]">
                    {isZh
                      ? "未命中上方关键词或纯打卡弹幕自动归入此兜底类"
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
                        ? "触发关键词，逗号分隔（如：厉害, 细节, 666）"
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

              {/* Corpus Evidence Sub-line (Estimated Hits + Real Danmaku Quote) */}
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

      {/* Footer Actions: Add Category + Stage 2 Confirm & Generate Curve */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-hairline)]">
        <button
          type="button"
          onClick={handleAddRow}
          className="pressable inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-dashed border-[var(--border-strong)] hover:border-[var(--accent-primary)] text-[var(--accent-primary)] cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{t.addRow}</span>
        </button>

        <button
          type="button"
          disabled={loading || validCount < 2}
          onClick={onConfirm}
          className="pressable inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-sm font-medium cursor-pointer disabled:cursor-not-allowed"
        >
          <span>{t.discoverConfirmBtn}</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </section>
  );
}
