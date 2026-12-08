# DanmakuCurve Studio Design System

## 1. Overview & Visual Direction

DanmakuCurve Studio turns high-density, time-aligned video comments (danmaku) into interactive emotion and topic curves. The interface behaves like a **Screening Room Launchpad on start**—calm, centered, and action-led—before unfolding into a **Timeline Editing Desk** once a corpus is loaded.

- **Aesthetic Character**: Crisp editorial alabaster-lavender (`#F7F6FB`) in light mode and deep obsidian-violet (`#110E1A`) in dark mode, anchored by a single deliberate violet accent (`#7C3AED` / `#8B5CF6`).
- **Spatial Principle**: On first open (`!result`), no sidebar form competes with the stage. One centered omnibox accepts links, drag-and-drop files, topic mode, and model selection, sitting directly above a live waveform gallery of real video curves. Once an analysis runs, the workspace expands into a collapsible two-column studio (`330px` ↔ `56px` rail + fluid timeline stage).

## 2. Color Palette & Surface Tokens

| Token | Light Mode | Dark Mode | Role & Contrast |
|---|---|---|---|
| `--bg-canvas` | `#F7F6FB` | `#110E1A` | Primary page canvas |
| `--bg-surface` | `#FFFFFF` | `#191526` | Elevated cards, omnibox, and chart stage |
| `--bg-subtle` | `#F0EEF8` | `#231E35` | Segmented pills, hover wells, and chips |
| `--border-hairline` | `#E4E0F0` | `#302948` | `1px` structural hairline borders |
| `--border-strong` | `#CBC3E3` | `#453B66` | Emphasized input focus / dropzone borders |
| `--text-primary` | `#181426` | `#F5F3FF` | Primary ink (`> 13:1` WCAG AAA contrast) |
| `--text-secondary` | `#514B66` | `#B6AFCB` | Supporting copy (`> 6.8:1` WCAG AA contrast) |
| `--text-muted` | `#7B7491` | `#827A9B` | Metadata and timestamps (`>= 4.5:1` on surface) |
| `--accent-primary` | `#7C3AED` | `#8B5CF6` | Primary CTA, active topic mode, focus ring |
| `--accent-hover` | `#6D28D9` | `#7C3AED` | Interactive hover state |
| `--accent-soft` | `rgba(124, 58, 237, 0.10)` | `rgba(139, 92, 246, 0.16)` | Active pill tint & subtle dropzone wash |

### Semantic Series Palette
- **Joy / High-Energy**: `#7C3AED`
- **Surprise / Peak**: `#0891B2`
- **Warmth / Moved**: `#DB2777`
- **Critique / Tension**: `#DC2626`
- **Neutral / Baseline**: `#94A3B8`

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
  - Start omnibox uses a `1px` `--border-hairline` with soft elevation (`0 8px 30px rgba(24, 20, 38, 0.05)` in light mode, `0 12px 32px rgba(0, 0, 0, 0.28)` in dark mode), sharpening to `--accent-primary` on focus or file drag-over.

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
   - Full-viewport obsidian screening curtain (`#0E0B16`) rendered once per session on cold entry (`sessionStorage`), instantly skippable via click, `Escape`, `Enter`, or `Space` (`>= 48x48` mobile skip control), and replayable on demand by clicking the top-left brand emblem while on Start Home.
1. **Start-Only Omnibox (`StartHomeStage`)**:
   - Centered container (`max-width: 760px`) accepting Bilibili URLs / BV IDs on Enter or click, plus drag-and-drop or file picker for `.xml`, `.csv`, `.json`, and `.jsonl`.
   - Bottom inline control bar houses `+ 上传文件`, strictly 3 emotion classification modes (`[默认情绪 | 自动识别 | 手动]` backed by GoEmotions × Cowen & Keltner × DLUT Chinese Emotion Ontology), inline options tray, and circular submit button.
2. **Waveform Preview Gallery**:
   - Responsive 3-column grid (`max-width: 980px`) displaying real pre-computed emotion sparklines, peak timestamp badges, comment counts, and authentic danmaku quotes.
3. **Responsive & Accessibility Guardrails**:
   - Verified at both `1440x900` Desktop and `390x844` Mobile viewports with zero horizontal overflow.
   - Primary interactive targets on mobile maintain `>= 44px–48px` hit areas, full `:focus-visible` `2px` `--accent-primary` outlines, labeled icon buttons (`aria-label`), and WCAG AA `>= 4.5:1` text contrast.
