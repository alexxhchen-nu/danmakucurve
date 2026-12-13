export const FLEXOKI_SERIES_LIGHT = [
  "#c24d00", // vivid tangerine
  "#007d8a", // electric cyan-teal
  "#0052e5", // electric cobalt
  "#d41145", // signal crimson
  "#0d8528", // vivid emerald
  "#b8008f", // vivid magenta
  "#5229e0", // electric indigo
  "#c91818", // signal vermilion
] as const;

export const FLEXOKI_SERIES_DARK = [
  "#ff9914", // vivid tangerine dark
  "#00e5d1", // electric cyan-teal dark
  "#4fa3ff", // electric cobalt dark
  "#ff4d79", // signal crimson dark
  "#3be05b", // vivid emerald dark
  "#ff5cd6", // vivid magenta dark
  "#9e7bff", // electric indigo dark
  "#ff5a52", // signal vermilion dark
] as const;

export const VIVID_SERIES_LIGHT = FLEXOKI_SERIES_LIGHT;
export const VIVID_SERIES_DARK = FLEXOKI_SERIES_DARK;

export const FLEXOKI_NEUTRAL_LIGHT = "#71717a";
export const FLEXOKI_NEUTRAL_DARK = "#a1a1aa";

const LIGHT_TO_DARK_MAP: Record<string, string> = {
  "#c24d00": "#ff9914",
  "#007d8a": "#00e5d1",
  "#0052e5": "#4fa3ff",
  "#d41145": "#ff4d79",
  "#0d8528": "#3be05b",
  "#b8008f": "#ff5cd6",
  "#5229e0": "#9e7bff",
  "#c91818": "#ff5a52",
  "#71717a": "#a1a1aa",
  "#878580": "#a1a1aa",
  "#a1a1aa": "#a1a1aa",
  "#94a3b8": "#a1a1aa",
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
