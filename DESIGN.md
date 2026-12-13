# DanmakuCurve Studio Design System

## 1. Overview & Visual Direction

DanmakuCurve Studio turns high-density, time-aligned video comments (danmaku) into interactive emotion and topic curves. The interface behaves like a **Screening Room Launchpad on start**—calm, centered, and action-led—before unfolding into a **Timeline Editing Desk** once a corpus is loaded.

- **Aesthetic Character**: High-contrast monochrome Black & White editorial chrome (`#F8F8F8` canvas / `#FFFFFF` surfaces / `#111111` primary ink CTA in light mode, and `#09090B` pitch-black canvas / `#121215` surfaces / `#FAFAFA` primary ink CTA in dark mode), letting vivid emotion data series pop cleanly against neutral surfaces.
- **Spatial Principle**: On first open (`!result`), no sidebar form competes with the stage. One centered omnibox accepts links, drag-and-drop files, topic mode, and model selection, sitting directly above a live waveform gallery of real video curves. Once an analysis runs, the workspace expands into a collapsible three-column Editing Desk (`330px` ↔ `56px` left rail, fluid viewport-locked timeline stage, and sticky `360px` ↔ `56px` right 3-tab inspector rail).

## 2. Color Palette & Surface Tokens

| Token | Light Mode | Dark Mode | Role & Contrast |
|---|---|---|---|
| `--bg-canvas` | `#F8F8F8` | `#09090B` | Primary page canvas |
| `--bg-surface` | `#FFFFFF` | `#121215` | Elevated cards, omnibox, and chart stage |
| `--bg-subtle` | `#F2F2F3` | `#1C1C21` | Segmented pills, hover wells, and chips |
| `--border-hairline` | `#E4E4E7` | `#27272A` | `1px` structural hairline borders |
| `--border-strong` | `#C7C7CC` | `#3F3F46` | Emphasized input focus / dropzone borders |
| `--text-primary` | `#09090B` | `#FAFAFA` | Primary ink (`> 18:1` WCAG AAA contrast) |
| `--text-secondary` | `#3F3F46` | `#C4C4CC` | Supporting copy (`> 9.5:1` WCAG AAA contrast) |
| `--text-muted` | `#52525B` | `#9A9AA6` | Metadata and timestamps (`>= 6.5:1` on surface) |
| `--accent-primary` | `#111111` | `#FAFAFA` | Primary CTA, active topic mode, focus ring |
| `--accent-hover` | `#27272A` | `#E4E4E7` | Interactive hover state |
| `--accent-ink` | `#FFFFFF` | `#09090B` | High-contrast ink inside `--accent-primary` buttons |
| `--accent-soft` | `rgba(9, 9, 11, 0.06)` | `rgba(255, 255, 255, 0.10)` | Active pill tint & subtle dropzone wash |

### Semantic Series Palette (High-Saturation Vivid Dual-Mode)
Engineered for maximum contrast against DanmakuCurve's Monochrome Black & White UI chrome (`#FFFFFF` Light / `#121215` Dark), with high OKLCH chroma (`0.16–0.25`), WCAG AA contrast (`>= 4.5:1`), and zero violet-slop dominance (`web/src/lib/palette.ts`). Solid colored badges and peak pins automatically adapt ink via `getContrastInk()`, and the navbar / browser tab brand emblem (`BrandMark.tsx` & `web/public/favicon.svg`) renders the multi-wave resonance crest over an obsidian `#09090B` square.

| Slot | Emotion / Role | Light Ink (`#FFFFFF` surface, YAML & Matplotlib) | Dark Vivid Ink (`#121215` surface) |
|---|---|---|---|
| 0 | `开心` / `Joy` / `Insight` (Vivid Tangerine) | `#C24D00` | `#FF9914` |
| 1 | `惊讶` / `Surprise` / `Question` (Electric Cyan-Teal) | `#007D8A` | `#00E5D1` |
| 2 | `感动` / `Moved` / `Engagement` (Electric Cobalt) | `#0052E5` | `#4FA3FF` |
| 3 | `愤怒` / `Anger` / `Confused` (Signal Crimson) | `#D41145` | `#FF4D79` |
| 4 | Extra Series 5 (Vivid Emerald) | `#0D8528` | `#3BE05B` |
| 5 | Extra Series 6 (Vivid Magenta) | `#B8008F` | `#FF5CD6` |
| 6 | Extra Series 7 (Electric Indigo) | `#5229E0` | `#9E7BFF` |
| 7 | Extra Series 8 (Signal Vermilion) | `#C91818` | `#FF5A52` |
| Neutral | `无感` / `Neutral` / Baseline (Crisp Zinc) | `#71717A` | `#A1A1AA` |
| Backdrop | Matplotlib Total Volume Bar (`curve.py`) | `#E4E4E7` | — |

## 3. Typography Scale

Maximum two font families across the entire application, using `font-variant-numeric: tabular-nums` on the body sans for all timestamps, counts, and percentages.

- **Display Font (`--font-cal`)**: `"Cal Sans", "Noto Sans SC", -apple-system, BlinkMacSystemFont, sans-serif` (`letter-spacing: -0.025em`, `text-wrap: balance`).
- **Body Font (`--font-body`)**: `"Inter", "Noto Sans SC", -apple-system, BlinkMacSystemFont, sans-serif`.
- **Scale Steps**:
  - **Start Stage Display (`h1`)**: `clamp(1.875rem, 3.2vw, 2.5rem)` (`30px–40px`), line-height `1.15`, weight `600`.
  - **Section Heading (`h2`)**: `1.125rem` (`18px`), line-height `1.3`, weight `600`.
  - **Body & Primary Input**: `0.875rem` (`14px`), line-height `1.55`, weight `400–500`.
  - **Compact UI Controls & Metadata**: `0.8125rem` (`13px`), line-height `1.4`, weight `500` (minimum `13px` above the fold).

## 4. Spacing, Radius & Depth

- **Spacing Grid**: `4px` base unit (`4px`, `8px`, `12px`, `16px`, `24px`, `32px`, `48px`).
- **Corner Radii**:
  - Omnibox & Modal Surfaces: `16px` (`rounded-2xl`)
  - Analytical Cards & Gallery Tiles: `12px` (`rounded-xl`)
  - Pills, Buttons & Inputs: `8px–10px` (`rounded-lg`)
- **Surface Depth & Translucency**:
  - Sticky header uses `backdrop-filter: blur(12px)` over `color-mix(in srgb, var(--bg-surface) 90%, transparent)` separated by a `1px` `--border-hairline`.
  - Start omnibox uses a `1px` `--border-hairline` with soft elevation (`0 8px 30px rgba(0, 0, 0, 0.05)` in light mode, `0 12px 32px rgba(0, 0, 0, 0.28)` in dark mode), sharpening to `--accent-primary` on focus or file drag-over.

## 5. Motion & Interaction Tokens

All animations animate `transform` and `opacity` only, honoring `prefers-reduced-motion: reduce`.

- `--spring-snap`: `229ms` tactile card hover lift (`translateY(-2px)`).
- `--spring-glide`: `497ms` modal entrance and studio sidebar grid expansion.
- `--spring-pop`: `351ms` active chip appearance and theme icon rotation.
- `--ease-out`: `cubic-bezier(0.23, 1, 0.32, 1)` (`160ms–220ms`) for button press (`scale(0.97)`), hover borders, and stage transitions.
- `--ease-exit`: `cubic-bezier(0.55, 0, 1, 0.45)` (`150ms`) for crisp modal dismissal.
- **Opening Brand Ident (`BrandIdentIntro`)**: Single-shot `1320ms` theatrical screening-room stinger powered by official `motion/react` (`MotionConfig reducedMotion="user"`, `AnimatePresence`) + `oil-motion-effect` `spring.mjs` physics springs (`springs.glide` / `springs.pop`) + Browser View Transitions API (`document.startViewTransition` with `view-transition-name: dc-brand-emblem` shared-element handoff). Counter-rotating calibration rings lock into `00:00` while flying danmaku streaks converge into the three-series emotion pulse crest.

## 6. Component Specifications & Accessibility

0. **Opening Brand Ident (`BrandIdentIntro`)**:
   - Full-viewport pitch-black screening curtain (`#09090B`) rendered once per session on cold entry (`sessionStorage`), instantly skippable via click, `Escape`, `Enter`, or `Space` (`>= 48x48` mobile skip control), and replayable on demand by clicking the top-left brand emblem while on Start Home.
1. **Start-Only Omnibox (`StartHomeStage`)**:
   - Centered container (`max-width: 760px`) accepting Bilibili URLs / BV IDs plus drag-and-drop or file picker for `.xml`, `.csv`, `.json`, and `.jsonl`, surfacing a staged readiness strip before explicit Start Analysis (`Ctrl+Enter` shortcut or primary CTA button).
   - Bottom inline control bar houses `+ 上传文件`, strictly 3 emotion classification modes (`[默认情绪 | 自动识别 | 手动]` backed by GoEmotions × Cowen & Keltner × DLUT Chinese Emotion Ontology), inline options tray, and circular submit button.
2. **Waveform Preview Gallery**:
   - Responsive 3-column grid (`max-width: 980px`) displaying real pre-computed emotion sparklines, peak timestamp badges, comment counts, and authentic danmaku quotes.
3. **Responsive & Accessibility Guardrails**:
   - Verified at both `1440x900` Desktop and `390x844` Mobile viewports with zero horizontal overflow.
   - Primary interactive targets on mobile maintain `>= 44px–48px` hit areas, full `:focus-visible` `2px` `--accent-primary` outlines, labeled icon buttons (`aria-label`), and WCAG AA `>= 4.5:1` text contrast.
