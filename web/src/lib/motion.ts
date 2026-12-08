import { flushSync } from "react-dom";

/**
 * Physics spring & easing tokens generated via oil-motion-effect `spring.mjs --tokens --format motion`
 * and paired with DESIGN.md Section 5 curves.
 */
export const springs = {
  /** Switches, active segment pills, compact controls (~280ms) */
  snap: { type: "spring" as const, visualDuration: 0.28, bounce: 0.12 },
  /** Panels, drawers, precision dial lock (~420ms, zero overshoot) */
  glide: { type: "spring" as const, visualDuration: 0.42, bounce: 0 },
  /** Stage transitions & hero orchestration (~500ms, zero overshoot) */
  flow: { type: "spring" as const, visualDuration: 0.5, bounce: 0 },
  /** Small apex beacons & badges (~320ms, subtle 5% pop) */
  pop: { type: "spring" as const, visualDuration: 0.32, bounce: 0.32 },
};

export const easings = {
  out: [0.23, 1, 0.32, 1] as const,
  inOut: [0.77, 0, 0.175, 1] as const,
  exit: [0.55, 0, 1, 0.45] as const,
};

type ViewTransitionDoc = Document & {
  startViewTransition?: (callback: () => void) => { finished: Promise<void> };
};

/**
 * Wrap React state transitions in the browser-native View Transitions API
 * when supported and `prefers-reduced-motion` is not enabled.
 */
export function runWithViewTransition(mutate: () => void): void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    mutate();
    return;
  }
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    mutate();
    return;
  }
  const doc = document as ViewTransitionDoc;
  if (typeof doc.startViewTransition === "function") {
    try {
      doc.startViewTransition(() => {
        flushSync(mutate);
      });
      return;
    } catch {
      // Fall back cleanly if browser rejects nested view transition
    }
  }
  mutate();
}
