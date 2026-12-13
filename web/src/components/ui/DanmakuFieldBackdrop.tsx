import { useEffect, useRef } from "react";
import type { Lang } from "../../types";

export type DanmakuBackdropVariant = "danmaku-speed" | "danmaku-mono" | "ascii-mono";

export interface DanmakuFieldBackdropProps {
  dark?: boolean;
  lang: Lang;
  variant?: DanmakuBackdropVariant;
  className?: string;
}

interface GridCell {
  x: number;
  y: number;
  danChar: string;
  asciiChar: string;
  speedIdx: number;
  seed: number;
}

const DANMAKU_TOKENS_ZH = [
  "01:24 哈哈哈哈哈 ",
  "03:15 泪目了 ",
  "00:45 离谱 ",
  "02:30 6666 ",
  "04:12 绷不住 ",
  "05:08 太强了 ",
  "01:52 前方高能 ",
  "06:20 好暖 ",
  "02:14 笑死 ",
  "03:48 名场面 ",
  "00:18 打卡 ",
  "07:05 细节拉满 ",
  "04:50 致敬 ",
  "02:55 不可思议 ",
];

const DANMAKU_TOKENS_EN = [
  "01:24 hilarious ",
  "03:15 wholesome ",
  "00:45 no way ",
  "02:30 clutch ",
  "04:12 legend ",
  "05:08 so good ",
  "01:52 peak moment ",
  "06:20 goosebumps ",
  "02:14 replay ",
  "03:48 pure gold ",
  "00:18 here early ",
  "07:05 masterpiece ",
];

const ASCII_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const SPEED_LIGHT = ["#f17b1e", "#07a4f6", "#32b39b", "#f1280a"];
const SPEED_DARK = ["#ff9138", "#33b8ff", "#5ce0c6", "#ff5238"];

const CELL_W = 15;
const CELL_H = 21;

function hash2(c: number, r: number): number {
  let h = (c * 374761393 + r * 668265263) ^ 0x5bd1e995;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function DanmakuFieldBackdrop({
  dark = false,
  lang,
  variant = "danmaku-speed",
  className = "",
}: DanmakuFieldBackdropProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const darkRef = useRef<boolean>(dark);
  const variantRef = useRef<DanmakuBackdropVariant>(variant);

  darkRef.current = dark;
  variantRef.current = variant;

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const tokens = lang === "en" ? DANMAKU_TOKENS_EN : DANMAKU_TOKENS_ZH;
    const reducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let width = 0;
    let height = 0;
    let cells: GridCell[] = [];
    let rafId = 0;
    const startTime = performance.now();

    const pointer = {
      active: false,
      x: 0,
      y: 0,
      targetX: 0,
      targetY: 0,
    };

    const rebuildGrid = () => {
      const rect = host.getBoundingClientRect();
      width = Math.max(320, Math.round(rect.width));
      height = Math.max(240, Math.round(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const cols = Math.ceil(width / CELL_W) + 2;
      const rows = Math.ceil(height / CELL_H) + 2;
      const nextCells: GridCell[] = [];

      for (let r = 0; r < rows; r++) {
        const streamOffset = Math.floor(hash2(17, r) * tokens.length);
        let rowStr = "";
        while (rowStr.length < cols + 16) {
          const idx = (streamOffset + Math.floor(rowStr.length / 7)) % tokens.length;
          const sep = hash2(rowStr.length, r) > 0.55 ? "   " : " ";
          rowStr += tokens[(idx + r) % tokens.length] + sep;
        }
        const rowChars = Array.from(rowStr);

        for (let c = 0; c < cols; c++) {
          const rnd = hash2(c, r);
          nextCells.push({
            x: c * CELL_W + CELL_W * 0.5,
            y: r * CELL_H + CELL_H * 0.5,
            danChar: rowChars[c % rowChars.length],
            asciiChar: ASCII_CHARS[Math.floor(rnd * ASCII_CHARS.length)],
            speedIdx: Math.floor(hash2(c + 3, r + 9) * 4),
            seed: rnd,
          });
        }
      }

      cells = nextCells;
      if (!pointer.active) {
        const foldH = Math.min(height, window.innerHeight || height);
        pointer.x = width * 0.86;
        pointer.y = foldH * 0.78;
        pointer.targetX = pointer.x;
        pointer.targetY = pointer.y;
      }
    };

    const drawFrame = (now: number) => {
      if (width <= 0 || height <= 0) return;
      const t = reducedMotion ? 0 : (now - startTime) * 0.001;
      const foldH = Math.min(height, window.innerHeight || height);

      const restX = width * 0.86 + Math.cos(t * 0.7) * 28;
      const restY = foldH * 0.78 + Math.sin(t * 0.9) * 18;
      const goalX = pointer.active ? pointer.targetX : restX;
      const goalY = pointer.active ? pointer.targetY : restY;

      pointer.x += (goalX - pointer.x) * (reducedMotion ? 1 : 0.14);
      pointer.y += (goalY - pointer.y) * (reducedMotion ? 1 : 0.14);

      ctx.clearRect(0, 0, width, height);
      ctx.font =
        '500 13px "JetBrains Mono", ui-monospace, "Cascadia Mono", Consolas, "PingFang SC", "Microsoft YaHei", monospace';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      const isDark = darkRef.current;
      const activeVariant = variantRef.current;
      const radius = pointer.active ? 156 : 132;
      const baseAlpha = isDark ? 0.1 : 0.085;
      const speedSet = isDark ? SPEED_DARK : SPEED_LIGHT;
      const monoInk = isDark ? "250, 250, 250" : "17, 17, 17";

      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        const dx = cell.x - pointer.x;
        const dy = cell.y - pointer.y;
        const dist = Math.hypot(dx, dy);

        let ox = 0;
        let oy = 0;
        let rot = 0;
        let scale = 1;
        let alpha = baseAlpha * (0.72 + cell.seed * 0.5);
        let wavePeak = 0;

        if (dist < radius) {
          const norm = 1 - dist / radius;
          const ring = Math.sin(norm * Math.PI * 1.45 - t * 2.3);
          const push = Math.pow(norm, 1.35) * (15 + ring * 7);
          const angle = Math.atan2(dy, dx);

          ox = Math.cos(angle) * push;
          oy = Math.sin(angle) * push - norm * 5;
          rot = Math.cos(angle) * norm * 0.28 * (ring >= 0 ? 1 : -1);
          scale = 1 + norm * 0.22;
          wavePeak = Math.pow(norm, 1.15);
          alpha = Math.min(0.86, baseAlpha + wavePeak * (isDark ? 0.66 : 0.7));
        }

        const ch = activeVariant === "ascii-mono" ? cell.asciiChar : cell.danChar;
        if (!ch || ch === " ") continue;

        if (activeVariant === "danmaku-speed" && wavePeak > 0.26) {
          ctx.fillStyle = speedSet[cell.speedIdx];
          ctx.globalAlpha = Math.min(0.88, alpha * 0.92);
        } else {
          ctx.fillStyle = `rgba(${monoInk}, ${alpha.toFixed(3)})`;
          ctx.globalAlpha = 1;
        }

        if (rot !== 0 || scale !== 1) {
          ctx.save();
          ctx.translate(cell.x + ox, cell.y + oy);
          ctx.rotate(rot);
          ctx.scale(scale, scale);
          ctx.fillText(ch, 0, 0);
          ctx.restore();
        } else {
          ctx.fillText(ch, cell.x, cell.y);
        }
      }
      ctx.globalAlpha = 1;
    };

    const tick = (now: number) => {
      drawFrame(now);
      if (!reducedMotion && !document.hidden) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const restartLoop = () => {
      cancelAnimationFrame(rafId);
      drawFrame(performance.now());
      if (!reducedMotion && !document.hidden) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      const rect = host.getBoundingClientRect();
      if (
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom
      ) {
        pointer.active = true;
        pointer.targetX = e.clientX - rect.left;
        pointer.targetY = e.clientY - rect.top;
      } else {
        pointer.active = false;
      }
    };

    const handlePointerLeave = () => {
      pointer.active = false;
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        cancelAnimationFrame(rafId);
      } else {
        restartLoop();
      }
    };

    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    document.addEventListener("mouseleave", handlePointerLeave);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            rebuildGrid();
            drawFrame(performance.now());
          })
        : null;
    ro?.observe(host);

    rebuildGrid();
    restartLoop();

    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("mouseleave", handlePointerLeave);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [lang]);

  const vignetteStyle = dark
    ? {
        background:
          "radial-gradient(ellipse 68% 58% at 50% 42%, rgba(9,9,11,0.92) 0%, rgba(9,9,11,0.58) 54%, rgba(9,9,11,0) 100%)",
      }
    : {
        background:
          "radial-gradient(ellipse 68% 58% at 50% 42%, rgba(248,248,248,0.94) 0%, rgba(248,248,248,0.62) 54%, rgba(248,248,248,0) 100%)",
      };

  return (
    <div
      ref={hostRef}
      aria-hidden="true"
      data-testid="start-backdrop"
      data-variant={variant}
      className={`pointer-events-none absolute inset-0 overflow-hidden select-none ${className}`}
    >
      <canvas ref={canvasRef} className="absolute inset-0 block w-full h-full" />
      <div className="absolute inset-0 pointer-events-none" style={vignetteStyle} />
    </div>
  );
}
