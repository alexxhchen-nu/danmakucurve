interface BrandMarkProps {
  className?: string;
}

/**
 * DanmakuCurve signature multi-series resonance emblem in an obsidian frame,
 * matching the high-contrast monochrome chrome and vivid dual-mode curve inks.
 */
export function BrandMark({ className = "w-8 h-8" }: BrandMarkProps) {
  return (
    <svg
      data-testid="brand-mark"
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={`${className} rounded-lg ring-1 ring-black/10 dark:ring-white/15 shrink-0`}
    >
      <defs>
        <linearGradient id="dc-mark-grad" x1="3" y1="16" x2="29" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#f1280a" />
          <stop offset="35%" stopColor="#f17b1e" />
          <stop offset="68%" stopColor="#f5c428" />
          <stop offset="100%" stopColor="#07a4f6" />
        </linearGradient>
        <linearGradient id="dc-mark-fill" x1="16" y1="8" x2="16" y2="25" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#f5c428" stopOpacity="0.24" />
          <stop offset="100%" stopColor="#07a4f6" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill="#09090b" />
      <line
        x1="4"
        y1="23"
        x2="28"
        y2="23"
        stroke="#3f3f46"
        strokeWidth="1"
        strokeDasharray="1.5 2"
      />
      <path
        d="M4 22.5 C9 22.5, 11 19, 13.5 19 C15.2 19, 16.5 21.5, 19 20.5 C22 19.3, 24.5 14, 28 16.5"
        stroke="#07a4f6"
        strokeWidth="1.4"
        strokeOpacity="0.88"
        strokeLinecap="round"
      />
      <path
        d="M4 21.5 C8.5 21, 10.5 15.5, 13 16.5 C15 17.3, 17 12.5, 19.5 13 C22.5 13.6, 24.5 19.5, 28 18"
        stroke="#5ce0c6"
        strokeWidth="1.7"
        strokeOpacity="0.92"
        strokeLinecap="round"
      />
      <path
        d="M4 21.5 C8.5 21.5, 10.5 17.5, 12.5 17.5 C14.2 17.5, 15 8.5, 16.5 8.5 C18 8.5, 19.2 17, 21.5 16.5 C24 16, 25.5 12, 28 14.5 L28 24.5 L4 24.5 Z"
        fill="url(#dc-mark-fill)"
      />
      <path
        d="M4 21.5 C8.5 21.5, 10.5 17.5, 12.5 17.5 C14.2 17.5, 15 8.5, 16.5 8.5 C18 8.5, 19.2 17, 21.5 16.5 C24 16, 25.5 12, 28 14.5"
        stroke="url(#dc-mark-grad)"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="16.5" cy="8.5" r="2.2" fill="#f5c428" />
      <circle cx="16.5" cy="8.5" r="0.9" fill="#ffffff" />
    </svg>
  );
}
