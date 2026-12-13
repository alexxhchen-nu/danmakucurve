export const FLEXOKI_SERIES_LIGHT = [
  "#f17b1e", // retro nectarine
  "#07a4f6", // fresh blue
  "#32b39b", // turquoise fantasies
  "#f1280a", // rage red
  "#eab814", // pot of gold
  "#e52484", // pop magenta
  "#6b47ff", // pop indigo
  "#1fb355", // signal green
] as const;

export const FLEXOKI_SERIES_DARK = [
  "#ff9138", // retro nectarine dark
  "#33b8ff", // fresh blue dark
  "#5ce0c6", // turquoise fantasies dark
  "#ff5238", // rage red dark
  "#f5c428", // pot of gold dark
  "#ff5cac", // pop magenta dark
  "#9b80ff", // pop indigo dark
  "#47de7e", // signal green dark
] as const;

export const VIVID_SERIES_LIGHT = FLEXOKI_SERIES_LIGHT;
export const VIVID_SERIES_DARK = FLEXOKI_SERIES_DARK;

export const FLEXOKI_NEUTRAL_LIGHT = "#71717a";
export const FLEXOKI_NEUTRAL_DARK = "#a1a1aa";

const LIGHT_TO_DARK_MAP: Record<string, string> = {
  "#f17b1e": "#ff9138",
  "#07a4f6": "#33b8ff",
  "#32b39b": "#5ce0c6",
  "#f1280a": "#ff5238",
  "#eab814": "#f5c428",
  "#e52484": "#ff5cac",
  "#6b47ff": "#9b80ff",
  "#1fb355": "#47de7e",
  "#71717a": "#a1a1aa",
  "#878580": "#a1a1aa",
  "#a1a1aa": "#a1a1aa",
  "#94a3b8": "#a1a1aa",
};

const LIGHT_BADGE_TEXT_MAP: Record<string, string> = {
  "#f17b1e": "#b34d00",
  "#07a4f6": "#0069a8",
  "#32b39b": "#0e7563",
  "#f1280a": "#c21c03",
  "#eab814": "#8f6900",
  "#e52484": "#ad105e",
  "#6b47ff": "#4924d9",
  "#1fb355": "#0f7836",
  "#71717a": "#52525b",
  "#878580": "#52525b",
  "#a1a1aa": "#52525b",
  "#94a3b8": "#52525b",
};

const NEUTRAL_HEX_SET = new Set(["#71717a", "#878580", "#a1a1aa", "#94a3b8", "#9f9d96"]);

/**
 * Resolve a series hex color for the active light/dark chrome.
 * Only canonical palette inks and neutral baselines are auto-mapped for Dark Studio;
 * arbitrary user-picked custom hexes are preserved untouched.
 */
export function resolveSeriesColor(
  hex: string | undefined,
  dark: boolean,
  isNeutral = false
): string {
  const cleaned = (hex || "").trim();
  if (!cleaned) {
    if (isNeutral) return dark ? FLEXOKI_NEUTRAL_DARK : FLEXOKI_NEUTRAL_LIGHT;
    return dark ? FLEXOKI_SERIES_DARK[0] : FLEXOKI_SERIES_LIGHT[0];
  }
  const lower = cleaned.toLowerCase();
  if (dark) {
    if (LIGHT_TO_DARK_MAP[lower]) {
      return LIGHT_TO_DARK_MAP[lower];
    }
    if (isNeutral && NEUTRAL_HEX_SET.has(lower)) {
      return FLEXOKI_NEUTRAL_DARK;
    }
    return cleaned;
  }
  if (isNeutral && NEUTRAL_HEX_SET.has(lower)) {
    return FLEXOKI_NEUTRAL_LIGHT;
  }
  return cleaned;
}

/**
 * Resolve readable WCAG AA text ink for tinted light/dark pill badges.
 * In dark mode uses bright series ink (`>= 5.8:1` on `#121215`); in light mode maps
 * canonical bright swatches to deepened AA inks (`>= 5.0:1` on white).
 */
export function resolveBadgeTextColor(
  hex: string | undefined,
  dark: boolean,
  isNeutral = false
): string {
  if (dark) {
    return resolveSeriesColor(hex, true, isNeutral);
  }
  const resolved = resolveSeriesColor(hex, false, isNeutral);
  const lower = resolved.toLowerCase();
  return LIGHT_BADGE_TEXT_MAP[lower] || (isNeutral ? "#52525b" : resolved);
}

/**
 * Compute WCAG relative luminance and return crisp ink (`#09090b` or `#ffffff`)
 * for solid colored badges and chart pins.
 */
export function getContrastInk(hex: string): "#09090b" | "#ffffff" {
  const raw = hex.trim().replace(/^#/, "");
  const full =
    raw.length === 3
      ? raw
          .split("")
          .map((ch) => ch + ch)
          .join("")
      : raw;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    return "#ffffff";
  }
  const channels = [0, 2, 4].map((offset) => {
    const srgb = parseInt(full.slice(offset, offset + 2), 16) / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  return lum > 0.179 ? "#09090b" : "#ffffff";
}
