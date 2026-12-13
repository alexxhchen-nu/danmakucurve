import { useCallback, useEffect, useRef } from "react";
import { motion, useReducedMotion } from "motion/react";
import type { Lang } from "../types";
import { easings, springs } from "../lib/motion";

interface BrandIdentIntroProps {
  lang: Lang;
  onComplete: () => void;
}

const STREAKS_ZH = [
  { text: "哈哈哈", side: "left", top: "24%", offset: "4%", delay: 0.03, color: "#f5c428" },
  { text: "天才", side: "right", top: "26%", offset: "5%", delay: 0.065, color: "#5ce0c6" },
  { text: "前方高能", side: "left", top: "50%", offset: "0%", delay: 0.1, color: "#f17b1e" },
  { text: "？？？", side: "right", top: "52%", offset: "1%", delay: 0.13, color: "#33b8ff" },
  { text: "泪目", side: "left", top: "75%", offset: "7%", delay: 0.16, color: "#ff5238" },
  { text: "名场面", side: "right", top: "74%", offset: "6%", delay: 0.19, color: "#f5c428" },
] as const;

const STREAKS_EN = [
  { text: "LMAO", side: "left", top: "24%", offset: "4%", delay: 0.03, color: "#f5c428" },
  { text: "GENIUS", side: "right", top: "26%", offset: "5%", delay: 0.065, color: "#5ce0c6" },
  { text: "WAIT WHAT", side: "left", top: "50%", offset: "0%", delay: 0.1, color: "#f17b1e" },
  { text: "???", side: "right", top: "52%", offset: "1%", delay: 0.13, color: "#33b8ff" },
  { text: "CHILLS", side: "left", top: "75%", offset: "7%", delay: 0.16, color: "#ff5238" },
  { text: "PEAK", side: "right", top: "74%", offset: "6%", delay: 0.19, color: "#f5c428" },
] as const;

/**
 * Screening-Room Brand Ident powered by official Motion (`motion/react`) +
 * `oil-motion-effect` physics springs (`springs.glide` / `springs.pop`) +
 * View Transitions API curtain handoff.
 */
export function BrandIdentIntro({ lang, onComplete }: BrandIdentIntroProps) {
  const prefersReduced = useReducedMotion();
  const completedRef = useRef(false);
  const isZh = lang === "zh";
  const streaks = isZh ? STREAKS_ZH : STREAKS_EN;

  const finishOnce = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    onComplete();
  }, [onComplete]);

  useEffect(() => {
    if (prefersReduced) {
      finishOnce();
      return;
    }

    const doneTimer = window.setTimeout(() => {
      finishOnce();
    }, 1320);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === " " || e.key === "Enter") {
        e.preventDefault();
        finishOnce();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.clearTimeout(doneTimer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [finishOnce, prefersReduced]);

  return (
    <motion.div
      data-testid="brand-ident-curtain"
      initial={{ opacity: 1 }}
      animate={{ opacity: 1 }}
      exit={{
        opacity: 0,
        transition: { duration: 0.28, ease: easings.exit },
      }}
      onClick={finishOnce}
      className="ident-curtain fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-[#09090b] text-[#fafafa] select-none cursor-pointer"
    >
      {/* Screening-Room Radial Spotlight & Framing Hairlines */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(circle at 50% 45%, rgba(255, 255, 255, 0.10) 0%, rgba(255, 255, 255, 0.03) 34%, rgba(9, 9, 11, 0) 68%)",
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-5 sm:inset-x-10 top-4 h-px bg-white/[0.07]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-5 sm:inset-x-10 bottom-4 h-px bg-white/[0.07]"
      />

      {/* Center Stage: Flying Danmaku + Motion Spring Optical Medallion */}
      <motion.div
        exit={{ scale: 1.035, transition: { duration: 0.28, ease: easings.out } }}
        className="relative flex flex-col items-center justify-center"
      >
        <div className="relative w-[min(92vw,560px)] h-[204px] flex items-center justify-center">
          {/* Beat 1: Incoming Danmaku Light Streaks */}
          {streaks.map((s) => {
            const fromX = s.side === "left" ? -84 : 84;
            const toX = s.side === "left" ? 58 : -58;
            return (
              <motion.span
                key={s.text}
                aria-hidden="true"
                initial={{ opacity: 0, x: fromX, scale: 0.95 }}
                animate={{
                  opacity: [0, 0.88, 0],
                  x: [fromX, (fromX + toX) * 0.25, toX],
                  scale: [0.95, 1, 0.86],
                }}
                transition={{
                  duration: 0.54,
                  delay: s.delay,
                  ease: easings.out,
                }}
                style={{
                  top: s.top,
                  left: s.side === "left" ? s.offset : undefined,
                  right: s.side === "right" ? s.offset : undefined,
                  color: s.color,
                }}
                className="pointer-events-none absolute inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border border-white/10 bg-white/[0.04] text-[12px] font-medium tracking-wide whitespace-nowrap"
              >
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: s.color }}
                />
                <span>{s.text}</span>
              </motion.span>
            );
          })}

          {/* Beat 1 & 2: Counter-Rotating Optical Dial + Multi-Emotion Resonance Crest */}
          <svg
            viewBox="0 0 200 200"
            className="relative z-10 w-[184px] h-[184px] overflow-visible"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="ident-arc-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="55%" stopColor="#a1a1aa" />
                <stop offset="100%" stopColor="#e4e4e7" />
              </linearGradient>
              <linearGradient id="ident-crest-grad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#f1280a" />
                <stop offset="36%" stopColor="#f17b1e" />
                <stop offset="68%" stopColor="#f5c428" />
                <stop offset="100%" stopColor="#07a4f6" />
              </linearGradient>
              <linearGradient id="ident-area-grad" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
              </linearGradient>
              <clipPath id="ident-aperture-clip">
                <circle cx="100" cy="100" r="59" />
              </clipPath>
            </defs>

            {/* Acoustic Resonance Halo ("The Roar") */}
            <motion.circle
              cx="100"
              cy="100"
              r="76"
              fill="none"
              stroke="#fafafa"
              strokeWidth="1.5"
              style={{ transformOrigin: "100px 100px" }}
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: [0, 0.72, 0], scale: [0.9, 1.12, 1.4] }}
              transition={{ duration: 0.42, delay: 0.36, ease: easings.out }}
            />

            {/* Outer Calibration Dial (glide physics spring) */}
            <motion.g
              style={{ transformOrigin: "100px 100px" }}
              initial={{ rotate: -135, scale: 0.92, opacity: 0 }}
              animate={{ rotate: 0, scale: 1, opacity: 1 }}
              transition={springs.glide}
            >
              <circle
                cx="100"
                cy="100"
                r="85"
                fill="none"
                stroke="rgba(255, 255, 255, 0.24)"
                strokeWidth="1.2"
                strokeDasharray="1.5 7.4"
              />
              <motion.circle
                cx="100"
                cy="100"
                r="76"
                fill="none"
                stroke="url(#ident-arc-grad)"
                strokeWidth="2"
                strokeLinecap="round"
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.68, delay: 0.04, ease: easings.out }}
              />
            </motion.g>

            {/* Inner Counter-Rotating Timecode Bezel (glide physics spring) */}
            <motion.g
              style={{ transformOrigin: "100px 100px" }}
              initial={{ rotate: 95, scale: 0.94, opacity: 0 }}
              animate={{ rotate: 0, scale: 1, opacity: 1 }}
              transition={springs.glide}
            >
              <circle
                cx="100"
                cy="100"
                r="61"
                fill="rgba(18, 18, 21, 0.92)"
                stroke="rgba(255, 255, 255, 0.20)"
                strokeWidth="1.1"
              />
              <line x1="100" y1="35" x2="100" y2="42" stroke="#fafafa" strokeWidth="1.5" strokeLinecap="round" />
              <line x1="165" y1="100" x2="158" y2="100" stroke="rgba(255,255,255,0.32)" strokeWidth="1.2" strokeLinecap="round" />
              <line x1="100" y1="165" x2="100" y2="158" stroke="rgba(255,255,255,0.32)" strokeWidth="1.2" strokeLinecap="round" />
              <line x1="35" y1="100" x2="42" y2="100" stroke="rgba(255,255,255,0.32)" strokeWidth="1.2" strokeLinecap="round" />
              <circle cx="100" cy="24" r="2.6" fill="#fafafa" />
            </motion.g>

            {/* Clipped Aperture: Signature Multi-Emotion Resonance Crest */}
            <g clipPath="url(#ident-aperture-clip)">
              <line
                x1="38"
                y1="124"
                x2="162"
                y2="124"
                stroke="rgba(245, 243, 255, 0.12)"
                strokeDasharray="2 3"
                strokeWidth="1"
              />

              <motion.path
                d="M 38 122 C 56 122, 64 108, 75 108 C 86 108, 92 54, 100 54 C 108 54, 114 98, 126 96 C 138 94, 146 78, 162 90 L 162 162 L 38 162 Z"
                fill="url(#ident-area-grad)"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.34, delay: 0.34, ease: easings.out }}
              />

              <motion.path
                d="M 38 126 C 58 124, 70 112, 84 114 C 96 116, 106 92, 118 94 C 132 96, 145 116, 162 114"
                fill="none"
                stroke="#ff5238"
                strokeOpacity="0.78"
                strokeWidth="1.6"
                strokeLinecap="round"
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.42, delay: 0.24, ease: easings.out }}
              />

              <motion.path
                d="M 38 122 C 55 120, 68 98, 80 102 C 92 106, 97 72, 106 74 C 116 76, 130 110, 162 104"
                fill="none"
                stroke="#33b8ff"
                strokeOpacity="0.86"
                strokeWidth="1.8"
                strokeLinecap="round"
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.42, delay: 0.26, ease: easings.out }}
              />

              <motion.path
                d="M 38 122 C 56 122, 64 108, 75 108 C 86 108, 92 54, 100 54 C 108 54, 114 98, 126 96 C 138 94, 146 78, 162 90"
                fill="none"
                stroke="url(#ident-crest-grad)"
                strokeWidth="3.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.46, delay: 0.22, ease: easings.out }}
              />

              <motion.g
                style={{ transformOrigin: "100px 54px" }}
                initial={{ opacity: 0, scale: 0.5 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ ...springs.pop, delay: 0.38 }}
              >
                <circle cx="100" cy="54" r="7" fill="rgba(255, 255, 255, 0.24)" />
                <circle cx="100" cy="54" r="3.4" fill="#ffffff" />
              </motion.g>
            </g>
          </svg>
        </div>

        {/* Studio Emblem Wordmark & Timecode */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.34, delay: 0.28, ease: easings.out }}
          className="mt-2 text-center space-y-1.5 px-4"
        >
          <div className="font-display text-[28px] sm:text-[32px] leading-tight text-[#fafafa]">
            DanmakuCurve
          </div>
          <div className="text-[13px] tabular-nums tracking-[0.16em] text-[#a1a1aa]">
            {isZh ? "00:00 · 弹幕情绪放映室" : "00:00 · EMOTION SCREENING ROOM"}
          </div>
        </motion.div>
      </motion.div>

      {/* Accessible Skip Control (>= 48x48 mobile hit target) */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          finishOnce();
        }}
        className="pressable absolute bottom-7 min-h-[48px] min-w-[108px] px-4 py-2 rounded-full border border-[#3f3f46] bg-[#121215]/90 hover:border-[#fafafa] text-[13px] font-medium text-[#e4e4e7] hover:text-white cursor-pointer"
      >
        {isZh ? "跳过片头" : "Skip Intro"}
      </button>
    </motion.div>
  );
}
