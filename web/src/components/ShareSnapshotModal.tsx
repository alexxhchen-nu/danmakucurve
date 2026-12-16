import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Loader2,
  Lock,
  Share2,
  X,
} from "lucide-react";
import type { Lang } from "../types";
import type { WorkspaceSnapshot } from "../lib/workspaceStore";
import {
  createEncryptedShareLink,
  ShareLinkError,
  type CreateShareResult,
} from "../lib/shareLink";

export interface ShareSnapshotModalProps {
  open: boolean;
  lang: Lang;
  snapshot: WorkspaceSnapshot | null;
  onClose: () => void;
  onFallbackExportFile: (snap: WorkspaceSnapshot) => void;
}

export function ShareSnapshotModal({
  open,
  lang,
  snapshot,
  onClose,
  onFallbackExportFile,
}: ShareSnapshotModalProps) {
  const isZh = lang === "zh";
  const [rendered, setRendered] = useState(false);
  const [phase, setPhase] = useState<"opening" | "open" | "closing">("opening");
  const [busy, setBusy] = useState(false);
  const [shareResult, setShareResult] = useState<CreateShareResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [needsCloudConfig, setNeedsCloudConfig] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open) {
      setShareResult(null);
      setErrorMsg(null);
      setNeedsCloudConfig(false);
      setCopied(false);
      setBusy(false);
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
  }, [open, rendered, snapshot?.id]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!rendered || !snapshot) return null;

  const handleGenerate = async () => {
    setBusy(true);
    setErrorMsg(null);
    setNeedsCloudConfig(false);
    setCopied(false);
    try {
      const created = await createEncryptedShareLink(snapshot);
      setShareResult(created);
    } catch (err) {
      if (err instanceof ShareLinkError && err.code === "not_configured") {
        setNeedsCloudConfig(true);
        setErrorMsg(
          isZh
            ? "当前站点尚未绑定云端分享存储（Cloudflare R2 / KV），请改用下方「导出 .dcurve.json 快照文件」发给对方导入打开。"
            : "Encrypted cloud share storage (Cloudflare R2 / KV) is not bound on this host yet. Export a .dcurve.json snapshot file instead."
        );
      } else {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    if (!shareResult) return;
    try {
      await navigator.clipboard.writeText(shareResult.url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback: focus/select input manually
    }
  };

  const formatKB = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} KB`;

  return (
    <div
      data-state={phase}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
    >
      <div
        data-state={phase}
        className="modal-panel w-full max-w-[540px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-xl overflow-hidden flex flex-col"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-start justify-between gap-3 bg-[var(--bg-surface)]">
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] flex items-center justify-center shrink-0 mt-0.5">
              <Share2 className="w-4 h-4 text-[var(--accent-primary)]" strokeWidth={1.9} />
            </span>
            <div className="min-w-0">
              <h2
                id="share-modal-title"
                className="font-display text-base font-semibold text-[var(--text-primary)] truncate"
              >
                {isZh ? "生成免登录加密分享链接" : "Create Encrypted Share Link"}
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5 truncate">
                {snapshot.title}
                {snapshot.subtitle ? ` · ${snapshot.subtitle}` : ""}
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
        <div className="p-5 space-y-4 bg-[var(--bg-surface)]">
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/65 p-3.5 flex items-start gap-2.5 text-xs">
            <Lock className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" />
            <div className="space-y-1 text-[var(--text-secondary)] leading-relaxed">
              <div className="font-medium text-[var(--text-primary)]">
                {isZh
                  ? "零知识端到端加密（AES-GCM 256-bit）"
                  : "Zero-Knowledge End-to-End Encryption (AES-GCM 256-bit)"}
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                {isZh
                  ? "数据在浏览器内压缩并加密后上传，解密密钥仅保留在链接 # 之后（服务器无法读取原文，链接有效期 30 天，且绝不包含任何 API 密钥）。"
                  : "Payload is compressed and encrypted in your browser. The decryption key stays strictly inside the URL #fragment (never sent to the server). Valid for 30 days with zero API keys."}
              </p>
            </div>
          </div>

          {!shareResult && (
            <button
              type="button"
              disabled={busy}
              data-testid="generate-share-link-btn"
              onClick={() => void handleGenerate()}
              className="pressable w-full py-2.5 px-4 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-55 transition-colors"
            >
              {busy ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{isZh ? "正在加密并生成短链..." : "Encrypting & uploading..."}</span>
                </>
              ) : (
                <>
                  <Share2 className="w-3.5 h-3.5" />
                  <span>{isZh ? "生成加密分享链接" : "Generate Encrypted Share Link"}</span>
                </>
              )}
            </button>
          )}

          {shareResult && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={shareResult.url}
                  onFocus={(e) => e.currentTarget.select()}
                  aria-label={isZh ? "加密分享链接" : "Encrypted share URL"}
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)] text-xs text-[var(--text-primary)] font-mono-num focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="pressable shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>{isZh ? "已复制" : "Copied"}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>{isZh ? "复制链接" : "Copy"}</span>
                    </>
                  )}
                </button>
              </div>
              <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] px-1 tabular-nums">
                <span>
                  {isZh
                    ? `密文体积：${formatKB(shareResult.sizeBytes)} · 30 天内有效`
                    : `Encrypted size: ${formatKB(shareResult.sizeBytes)} · Expires in 30 days`}
                </span>
                <span>{isZh ? "对方打开即自动写入本机记录" : "Saves locally on open"}</span>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 space-y-2.5 text-xs">
              <div className="flex items-start gap-2 text-amber-900">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                <span className="leading-relaxed">{errorMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  onFallbackExportFile(snapshot);
                  onClose();
                }}
                className="pressable inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  {needsCloudConfig
                    ? isZh
                      ? "导出 .dcurve.json 快照文件"
                      : "Export .dcurve.json Snapshot"
                    : isZh
                    ? "改用导出 .dcurve.json 文件"
                    : "Download .dcurve.json Instead"}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
