import { Globe, History, Loader2, PlayCircle, PlugZap } from "lucide-react";
import type { Lang } from "../types";
import { getCopy } from "../i18n";
import { backendHostShortName, providerShortName } from "../lib/studioHelpers";
import { BrandMark } from "./BrandMark";

export interface StudioHeaderProps {
  lang: Lang;
  loading: boolean;
  discoverLoading: boolean;
  hasResult?: boolean;
  connectionState: "checking" | "connected" | "demo";
  latencyMs: number | null;
  apiBase: string;
  extApiBaseUrl: string;
  isUniversalAiActive: boolean;
  onReturnStartHome: () => void;
  onOpenRecentModal?: () => void;
  recentCount?: number;
  onOpenDemoModal?: () => void;
  onOpenBackendModal: () => void;
  onToggleLang: () => void;
}

export function StudioHeader({
  lang,
  loading,
  discoverLoading,
  hasResult = false,
  connectionState,
  latencyMs,
  apiBase,
  extApiBaseUrl,
  isUniversalAiActive,
  onReturnStartHome,
  onOpenRecentModal,
  recentCount = 0,
  onOpenDemoModal,
  onOpenBackendModal,
  onToggleLang,
}: StudioHeaderProps) {
  const t = getCopy(lang);

  const activeLabel = isUniversalAiActive
    ? providerShortName(extApiBaseUrl)
    : connectionState === "connected"
    ? backendHostShortName(apiBase, lang)
    : lang === "zh"
    ? "接入模型与算力"
    : "Connect AI / GPU";

  const activeTooltip =
    connectionState === "connected" || isUniversalAiActive
      ? lang === "zh"
        ? `当前：${activeLabel}${latencyMs ? ` (${latencyMs} ms)` : ""} · 点击切换自有后端或接入大模型 API`
        : `Active: ${activeLabel}${latencyMs ? ` (${latencyMs} ms)` : ""} · Click to switch backend or connect LLM API`
      : t.backendConfigTitle;

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/90 backdrop-blur-md">
      {(loading || discoverLoading) && hasResult && (
        <div
          className="loading-bar-track absolute inset-x-0 bottom-0 h-[2px]"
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
              <span className="font-brand text-base text-[var(--text-primary)]">
                DanmakuCurve
              </span>
              <span className="hidden sm:inline text-[13px] text-[var(--text-muted)]">
                {t.brandSub}
              </span>
            </div>
          </div>
        </button>

        <div className="flex items-center gap-2">
          {/* Recent Workspaces Drawer Trigger */}
          {onOpenRecentModal && (
            <button
              type="button"
              data-testid="open-recent-modal-btn"
              onClick={onOpenRecentModal}
              title={lang === "zh" ? "查看最近保存的分析记录" : "View recent saved runs"}
              className="pressable min-h-[48px] min-w-[48px] sm:min-h-[36px] sm:min-w-0 inline-flex items-center justify-center gap-1.5 text-[13px] px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer whitespace-nowrap"
            >
              <History className="w-3.5 h-3.5 shrink-0 text-[var(--accent-primary)]" />
              <span className="sr-only sm:not-sr-only font-medium">
                {lang === "zh" ? "最近记录" : "Recent"}
              </span>
              {recentCount > 0 && (
                <span className="hidden sm:inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[10px] font-semibold tabular-nums text-[var(--text-primary)]">
                  {recentCount}
                </span>
              )}
            </button>
          )}

          {/* Interactive Demo Modal Trigger */}
          {onOpenDemoModal && (
            <button
              type="button"
              data-testid="open-demo-modal-btn"
              onClick={onOpenDemoModal}
              title={lang === "zh" ? "打开演示中心" : "Open Interactive Demos"}
              className="pressable min-h-[48px] min-w-[48px] sm:min-h-[36px] sm:min-w-0 inline-flex items-center justify-center gap-1.5 text-[13px] px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer whitespace-nowrap"
            >
              <PlayCircle className="w-3.5 h-3.5 shrink-0 text-[var(--accent-primary)]" />
              <span className="sr-only sm:not-sr-only font-medium">
                {lang === "zh" ? "演示" : "Demo"}
              </span>
            </button>
          )}

          {/* Universal AI / GPU / Server Connection Pill */}
          <button
            type="button"
            onClick={onOpenBackendModal}
            title={activeTooltip}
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
            <span className="sr-only sm:not-sr-only font-medium">{activeLabel}</span>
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
        </div>
      </div>
    </header>
  );
}
