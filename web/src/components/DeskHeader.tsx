import type { AnalyzeResponse, Lang } from "../types";
import { getCopy } from "../i18n";

export interface DeskHeaderProps {
  result: AnalyzeResponse;
  lang: Lang;
  onOpenOverview: () => void;
}

export function DeskHeader({ result, lang, onOpenOverview }: DeskHeaderProps) {
  const t = getCopy(lang);

  return (
    <div className="shrink-0 px-4 py-2.5 rounded-t-xl border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]">
      <div className="min-w-0">
        <h1
          onClick={onOpenOverview}
          title={result.meta.title || t.chartTitle}
          style={{ textWrap: "wrap" }}
          className="w-full [text-wrap:wrap] font-display text-base sm:text-[17px] text-[var(--text-primary)] leading-snug line-clamp-2 cursor-pointer hover:opacity-80 transition-opacity"
        >
          {result.meta.title || t.chartTitle}
        </h1>
      </div>
    </div>
  );
}
