import { useEffect, useState } from "react";
import { CheckCircle2, Cpu, Server, X, AlertCircle } from "lucide-react";
import type { HealthResponse, Lang } from "../types";
import { getCopy } from "../i18n";
import { fetchHealth } from "../apiClient";

interface BackendModalProps {
  open: boolean;
  lang: Lang;
  currentBase: string;
  onClose: () => void;
  onSave: (newBase: string, health: HealthResponse | null) => void;
}

export function BackendModal({
  open,
  lang,
  currentBase,
  onClose,
  onSave,
}: BackendModalProps) {
  const t = getCopy(lang);
  const [urlInput, setUrlInput] = useState(currentBase);
  const [testing, setTesting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [testedHealth, setTestedHealth] = useState<HealthResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Keep mounted briefly for crisp exit transition (oil-motion-effect: exit ~65% of enter)
  const [rendered, setRendered] = useState(open);
  const [phase, setPhase] = useState<"opening" | "open" | "closing">(open ? "open" : "closing");

  useEffect(() => {
    if (open) {
      setUrlInput(currentBase);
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
  }, [open, currentBase, rendered]);

  if (!rendered) return null;

  const handleTest = async () => {
    setTesting(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const { data, latencyMs } = await fetchHealth(urlInput);
      setTestedHealth(data);
      setStatusMsg(
        `v${data.version} · ${latencyMs} ms · ${data.backends.join(", ")} · ${
          data.gpu_available ? t.gpuReady : t.cpuOnly
        }`
      );
    } catch (err) {
      setTestedHealth(null);
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setTesting(false);
    }
  };

  return (
    <div
      data-state={phase}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
    >
      <div
        data-state={phase}
        className="modal-panel w-full max-w-md rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 shadow-xl"
      >
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-[var(--accent-primary)]" />
            <h3 className="font-display text-base text-[var(--text-primary)]">
              {t.backendConfigTitle}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="pressable p-1 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-[var(--text-secondary)] leading-relaxed mb-4">
          {t.backendConfigDesc}
        </p>

        <label className="block text-xs font-medium text-[var(--text-primary)] mb-1.5">
          {t.backendUrlLabel}
        </label>
        <input
          type="text"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          placeholder={t.backendUrlPlaceholder}
          className="w-full px-3 py-2 text-xs font-mono-num rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)] mb-3"
        />

        {statusMsg && (
          <div className="animate-chip-pop mb-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span className="font-mono-num">{statusMsg}</span>
          </div>
        )}

        {errorMsg && (
          <div className="animate-chip-pop mb-3 rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-2">
          <button
            type="button"
            onClick={handleTest}
            disabled={testing}
            className="pressable inline-flex items-center gap-1.5 text-xs px-3 py-2 rounded-lg border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer disabled:opacity-50"
          >
            <Cpu className="w-3.5 h-3.5" />
            {testing ? "..." : t.testConnection}
          </button>

          <button
            type="button"
            onClick={() => onSave(urlInput.trim().replace(/\/+$/, ""), testedHealth)}
            className="pressable text-xs font-medium px-4 py-2 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white cursor-pointer"
          >
            {t.saveAndClose}
          </button>
        </div>
      </div>
    </div>
  );
}
