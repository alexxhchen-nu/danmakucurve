import { useEffect, useRef, useState } from "react";

/**
 * Smoothly interpolates numeric KPI values over 380ms with cubic ease-out.
 * Respects prefers-reduced-motion by snapping immediately.
 */
export function useAnimatedNumber(target: number, durationMs = 380): number {
  const [display, setDisplay] = useState<number>(target);
  const prevRef = useRef<number>(target);

  useEffect(() => {
    const startVal = prevRef.current;
    prevRef.current = target;

    if (startVal === target) {
      setDisplay(target);
      return;
    }

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced || durationMs <= 0) {
      setDisplay(target);
      return;
    }

    let rafId = 0;
    const t0 = performance.now();

    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / durationMs);
      // Cubic ease-out
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(startVal + (target - startVal) * eased);
      if (p < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setDisplay(target);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [target, durationMs]);

  return display;
}
