import { useEffect, useRef, useState } from "react";
import {
  BarChart3,
  Clock,
  Download,
  History,
  Layers,
  Play,
  Share2,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { Lang } from "../types";
import type { WorkspaceSnapshot, WorkspaceViewKind } from "../lib/workspaceStore";

export interface RecentWorkspacesModalProps {
  open: boolean;
  lang: Lang;
  items: WorkspaceSnapshot[];
  activeId: string | null;
  onClose: () => void;
  onRestore: (snap: WorkspaceSnapshot) => void;
  onDelete: (id: string) => void;
  onClearAll?: () => void;
  onShare?: (snap: WorkspaceSnapshot) => void;
  onExport: (snap: WorkspaceSnapshot) => void;
  onImportFile: (file: File) => Promise<void>;
}

function formatRelativeTime(ts: number, isZh: boolean): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return isZh ? "刚刚" : "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return isZh ? `${diffMin} 分钟前` : `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return isZh ? `${diffHr} 小时前` : `${diffHr}h ago`;
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${mm}-${dd} ${hh}:${mi}`;
}

function kindMeta(kind: WorkspaceViewKind, isZh: boolean) {
  if (kind === "compare") {
    return { label: isZh ? "对比" : "Compare", Icon: Layers };
  }
  if (kind === "batch") {
    return { label: isZh ? "批量" : "Batch", Icon: BarChart3 };
  }
  return { label: isZh ? "单视频" : "Single", Icon: Play };
}

export function RecentWorkspacesModal({
  open,
  lang,
  items,
  activeId,
  onClose,
  onRestore,
  onDelete,
  onClearAll,
  onShare,
  onExport,
  onImportFile,
}: RecentWorkspacesModalProps) {
  const isZh = lang === "zh";
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [rendered, setRendered] = useState(false);
  const [phase, setPhase] = useState<"opening" | "open" | "closing">("opening");
  const [importError, setImportError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    if (open) {
      setImportError(null);
      setConfirmClear(false);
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

  const handlePickedFile = async (file: File | null) => {
    if (!file) return;
    setImportError(null);
    setImporting(true);
    try {
      await onImportFile(file);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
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
      aria-labelledby="recent-modal-title"
    >
      <div
        data-state={phase}
        className="modal-panel w-full max-w-[640px] max-h-[88vh] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-xl overflow-hidden flex flex-col"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-start justify-between gap-3 shrink-0 bg-[var(--bg-surface)]">
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] flex items-center justify-center shrink-0 mt-0.5">
              <History className="w-4 h-4 text-[var(--accent-primary)]" strokeWidth={1.9} />
            </span>
            <div className="min-w-0">
              <h2
                id="recent-modal-title"
                className="font-display text-base font-semibold text-[var(--text-primary)] truncate"
              >
                {isZh ? "最近记录" : "Recent Runs"}
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-relaxed">
                {isZh
                  ? "自动保存在本机浏览器，刷新页面后也会自动恢复当前工作区。"
                  : "Saved locally in this browser. Refreshing restores your active workspace automatically."}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.dcurve.json"
              className="hidden"
              onChange={(e) => void handlePickedFile(e.target.files?.[0] || null)}
            />
            <button
              type="button"
              disabled={importing}
              onClick={() => fileInputRef.current?.click()}
              className="pressable inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:border-[var(--border-strong)] text-[var(--text-primary)] cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5 shrink-0" />
              <span>{isZh ? "导入快照" : "Import .dcurve.json"}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={isZh ? "关闭" : "Close"}
              className="pressable p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-3 bg-[var(--bg-surface)]">
          {importError && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700">
              {importError}
            </div>
          )}

          {items.length === 0 ? (
            <div className="py-10 px-4 text-center space-y-3 rounded-xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40">
              <div className="w-10 h-10 rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] mx-auto flex items-center justify-center text-[var(--text-muted)]">
                <Clock className="w-4 h-4" />
              </div>
              <div className="space-y-1">
                <div className="text-sm font-medium text-[var(--text-primary)]">
                  {isZh ? "暂无保存的分析记录" : "No saved runs yet"}
                </div>
                <p className="text-xs text-[var(--text-muted)]">
                  {isZh
                    ? "完成一次分析后会自动出现在这里，也可以导入别人分享的 .dcurve.json 快照文件。"
                    : "Completed runs appear here automatically, or import a shared .dcurve.json snapshot file."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="pressable inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{isZh ? "导入 .dcurve.json" : "Import .dcurve.json"}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {items.map((snap) => {
                const { label: kindLabel, Icon } = kindMeta(snap.kind, isZh);
                const isActive = snap.id === activeId;
                return (
                  <div
                    key={snap.id}
                    role="button"
                    tabIndex={0}
                    data-testid={`recent-item-${snap.id}`}
                    onClick={() => {
                      onClose();
                      onRestore(snap);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onClose();
                        onRestore(snap);
                      }
                    }}
                    className={`card-lift w-full text-left px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                      isActive
                        ? "border-[var(--accent-primary)] bg-[var(--bg-subtle)]/80"
                        : "border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]/55"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
                          isActive
                            ? "bg-[var(--accent-primary)] border-[var(--accent-primary)] text-[var(--accent-ink)]"
                            : "bg-[var(--bg-subtle)] border-[var(--border-hairline)] text-[var(--text-primary)]"
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[10px] font-medium text-[var(--text-secondary)] shrink-0">
                            {kindLabel}
                          </span>
                          <span className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                            {snap.title}
                          </span>
                          {isActive && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[var(--accent-primary)] text-[var(--accent-ink)] text-[10px] font-semibold shrink-0">
                              {isZh ? "当前" : "Active"}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums truncate">
                          {snap.subtitle && <span className="truncate">{snap.subtitle}</span>}
                          {snap.subtitle && <span className="opacity-50">/</span>}
                          <span className="shrink-0">
                            {formatRelativeTime(snap.updatedAt, isZh)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div
                      className="flex items-center gap-1 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {onShare && (
                        <button
                          type="button"
                          onClick={() => onShare(snap)}
                          title={isZh ? "生成免登录加密分享链接" : "Create encrypted share link"}
                          aria-label={isZh ? "分享链接" : "Share link"}
                          className="pressable p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--accent-primary)] hover:bg-[var(--bg-surface)] cursor-pointer"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onExport(snap)}
                        title={isZh ? "导出 .dcurve.json 快照" : "Export .dcurve.json"}
                        aria-label={isZh ? "导出快照" : "Export snapshot"}
                        className="pressable p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete(snap.id)}
                        title={isZh ? "删除该记录" : "Delete"}
                        aria-label={isZh ? "删除记录" : "Delete"}
                        className="pressable p-1.5 rounded-lg text-[var(--text-muted)] hover:text-rose-600 hover:bg-[var(--bg-surface)] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer with capacity & Clear All */}
        {items.length > 0 && onClearAll && (
          <div className="px-5 py-2.5 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 flex items-center justify-between gap-2 shrink-0 text-xs">
            <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
              {isZh ? `本机已保存 ${items.length} / 12 条` : `${items.length} / 12 saved locally`}
            </span>
            <div className="flex items-center gap-1.5">
              {confirmClear ? (
                <>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="pressable px-2.5 py-1 rounded-lg text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] cursor-pointer"
                  >
                    {isZh ? "取消" : "Cancel"}
                  </button>
                  <button
                    type="button"
                    data-testid="recent-confirm-clear-btn"
                    onClick={() => {
                      setConfirmClear(false);
                      onClearAll();
                    }}
                    className="pressable inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>{isZh ? "确认清空？" : "Confirm Clear?"}</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  data-testid="recent-clear-all-btn"
                  onClick={() => setConfirmClear(true)}
                  className="pressable inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-rose-500/40 hover:text-rose-600 text-[11px] font-medium text-[var(--text-secondary)] cursor-pointer transition-colors"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>{isZh ? "清空全部" : "Clear All"}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
