export const FLEXOKI_SERIES_LIGHT = [
  "#8e6a00", // warm ochre
  "#1d7870", // ink teal
  "#205ea6", // cobalt blue
  "#af3029", // ink crimson
  "#a02f6f", // editorial magenta
  "#bc5215", // burnt terracotta
  "#5e7508", // moss green
  "#5e409d", // deep plum
] as const;

export const FLEXOKI_SERIES_DARK = [
  "#d0a215", // ochre 400
  "#3aa99f", // cyan 400
  "#4e92cc", // blue 400
  "#da594e", // crimson 400
  "#ce5d97", // magenta 400
  "#da702c", // orange 400
  "#879a39", // green 400
  "#8b7ec8", // purple 400
] as const;

export const FLEXOKI_NEUTRAL_LIGHT = "#878580";
export const FLEXOKI_NEUTRAL_DARK = "#9f9d96";

const LIGHT_TO_DARK_MAP: Record<string, string> = {
  "#8e6a00": "#d0a215",
  "#1d7870": "#3aa99f",
  "#205ea6": "#4e92cc",
  "#af3029": "#da594e",
  "#a02f6f": "#ce5d97",
  "#bc5215": "#da702c",
  "#5e7508": "#879a39",
  "#5e409d": "#8b7ec8",
  "#878580": "#9f9d96",
  "#a1a1aa": "#9f9d96",
  "#94a3b8": "#9f9d96",
};

const NEUTRAL_HEX_SET = new Set(["#878580", "#a1a1aa", "#94a3b8", "#9f9d96"]);

/**
 * Resolve a series hex color for the active light/dark chrome.
 * Only canonical Flexoki Light inks and neutral baselines are auto-mapped to Dark 400;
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
