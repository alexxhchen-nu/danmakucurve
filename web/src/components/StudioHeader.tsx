import { Globe, Loader2, Moon, PlugZap, Sun } from "lucide-react";
import type { Lang } from "../types";
import { getCopy } from "../i18n";
import { providerShortName } from "../lib/studioHelpers";
import { BrandMark } from "./BrandMark";

export interface StudioHeaderProps {
  lang: Lang;
  dark: boolean;
  loading: boolean;
  discoverLoading: boolean;
  connectionState: "checking" | "connected" | "demo";
  latencyMs: number | null;
  apiBase: string;
  extApiBaseUrl: string;
  isUniversalAiActive: boolean;
  onReturnStartHome: () => void;
  onOpenBackendModal: () => void;
  onToggleLang: () => void;
  onToggleDark: () => void;
}

export function StudioHeader({
  lang,
  dark,
  loading,
  discoverLoading,
  connectionState,
  latencyMs,
  apiBase,
  extApiBaseUrl,
  isUniversalAiActive,
  onReturnStartHome,
  onOpenBackendModal,
  onToggleLang,
  onToggleDark,
}: StudioHeaderProps) {
  const t = getCopy(lang);

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/90 backdrop-blur-md">
      {(loading || discoverLoading) && (
        <div
          className="loading-bar-track absolute inset-x-0 bottom-0 h-[2.5px]"
          role="progressbar"
          aria-label={t.runningBtn}
        >
          <div className="loading-bar-fill" />
        </div>
      )}
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 min-h-14 py-1.5 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onReturnStartHome}
          className="pressable min-h-[48px] sm:min-h-[36px] flex items-center gap-2.5 min-w-0 text-left cursor-pointer rounded-lg px-1"
        >
          <BrandMark className="w-8 h-8" />
          <div className="truncate">
            <div className="flex items-baseline gap-2">
              <span className="font-display text-base text-[var(--text-primary)]">
                DanmakuCurve
              </span>
              <span className="hidden sm:inline text-[13px] text-[var(--text-muted)]">
                {t.brandSub}
              </span>
            </div>
          </div>
        </button>

        <div className="flex items-center gap-2">
          {/* Universal AI / GPU / Server Connection Pill */}
          <button
            type="button"
            onClick={onOpenBackendModal}
            title={latencyMs ? `${t.backendConfigTitle} (${latencyMs} ms)` : t.backendConfigTitle}
            className="pressable min-h-[48px] min-w-[48px] sm:min-h-[36px] sm:min-w-0 inline-flex items-center justify-center gap-1.5 text-[13px] px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer whitespace-nowrap"
          >
            {connectionState === "checking" ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-primary)]" />
            ) : (
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  isUniversalAiActive || connectionState === "connected"
                    ? "bg-emerald-500"
                    : "bg-amber-400"
                }`}
              />
            )}
            <PlugZap className="w-3.5 h-3.5 shrink-0 text-[var(--accent-primary)]" />
            <span className="sr-only sm:not-sr-only font-medium">
              {isUniversalAiActive
                ? providerShortName(extApiBaseUrl)
                : connectionState === "connected"
                ? apiBase.includes("modal.run")
                  ? "Modal"
                  : lang === "zh"
                  ? "已连服务"
                  : "Connected"
                : lang === "zh"
                ? "接入模型与算力"
                : "Connect AI / GPU"}
            </span>
          </button>

          {/* Language toggle */}
          <button
            type="button"
            onClick={onToggleLang}
            className="pressable min-h-[48px] min-w-[48px] sm:min-h-[36px] sm:min-w-0 inline-flex items-center justify-center gap-1 text-[13px] px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            title={lang === "zh" ? "Switch language to English" : "切换为中文"}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{lang === "zh" ? "EN" : "中文"}</span>
          </button>

          {/* Theme toggle */}
          <button
            type="button"
            onClick={onToggleDark}
            aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
            className="pressable min-h-[48px] min-w-[48px] sm:min-h-[36px] sm:min-w-0 inline-flex items-center justify-center p-1.5 rounded-lg border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            title="Toggle Theme"
          >
            <span className="theme-icon-wrap" data-dark={dark ? "true" : "false"}>
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}
