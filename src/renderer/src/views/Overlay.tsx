// Full-screen, click-through overlay for one display. Draws the laser: a glowing trail
// that follows the cursor while the button is held and fades out after release.
import { useEffect, useRef } from "react";
import type { OverlayLaserEvent, OverlayStyle } from "../../../shared/types";

interface Stroke {
  points: Array<{ x: number; y: number }>;
  releasedAt: number | null;
}

const CORE = "rgba(255, 250, 250, 1)";
/** Glow colours for the laser colour setting, as r,g,b. */
const COLORS: Record<string, string> = {
  red: "255, 48, 64",
  yellow: "255, 214, 10",
  green: "48, 230, 110",
  cyan: "40, 210, 255",
  magenta: "255, 64, 220",
  white: "235, 235, 245",
};
/** Line widths (outer glow, colour, core) for the thickness setting. */
const WIDTHS = { thin: [10, 4, 1.5], medium: [16, 6, 2], thick: [24, 10, 3] } as const;

export function Overlay() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    const strokes: Stroke[] = [];
    let fadeMs = 1400;
    let rgb = COLORS.red!;
    let widths: readonly number[] = WIDTHS.medium;
    let frame = 0;

    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(window.innerWidth * dpr);
      canvas.height = Math.round(window.innerHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      schedule();
    };

    const path = (points: Stroke["points"]) => {
      ctx.beginPath();
      const first = points[0]!;
      ctx.moveTo(first.x, first.y);
      if (points.length === 1) {
        ctx.lineTo(first.x + 0.01, first.y);
        return;
      }
      // Smooth through midpoints so fast hook samples don't look jagged.
      for (let i = 1; i < points.length - 1; i++) {
        const p = points[i]!;
        const n = points[i + 1]!;
        ctx.quadraticCurveTo(p.x, p.y, (p.x + n.x) / 2, (p.y + n.y) / 2);
      }
      const last = points.at(-1)!;
      ctx.lineTo(last.x, last.y);
    };

    const draw = () => {
      frame = 0;
      const now = performance.now();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (let i = strokes.length - 1; i >= 0; i--) {
        const s = strokes[i]!;
        const alpha = s.releasedAt === null ? 1 : 1 - (now - s.releasedAt) / fadeMs;
        if (alpha <= 0) {
          strokes.splice(i, 1);
          continue;
        }
        const eased = alpha * alpha * (3 - 2 * alpha);
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.globalAlpha = eased;
        // Outer glow, inner glow, hot core.
        const glow = `rgba(${rgb}, 1)`;
        ctx.shadowColor = glow;
        ctx.shadowBlur = 24;
        ctx.strokeStyle = `rgba(${rgb}, 0.35)`;
        ctx.lineWidth = widths[0]!;
        path(s.points);
        ctx.stroke();
        ctx.shadowBlur = 10;
        ctx.strokeStyle = glow;
        ctx.lineWidth = widths[1]!;
        path(s.points);
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = CORE;
        ctx.lineWidth = widths[2]!;
        path(s.points);
        ctx.stroke();
        if (s.releasedAt === null) {
          const tip = s.points.at(-1)!;
          ctx.shadowColor = glow;
          ctx.shadowBlur = 18;
          ctx.fillStyle = CORE;
          ctx.beginPath();
          ctx.arc(tip.x, tip.y, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.shadowBlur = 0;
        }
      }
      ctx.globalAlpha = 1;
      if (strokes.length > 0) schedule();
    };

    function schedule() {
      if (!frame) frame = requestAnimationFrame(draw);
    }

    const offLaser = window.t3annotate.on("laser", (raw) => {
      const e = raw as OverlayLaserEvent;
      if (e.type === "down") {
        // A new stroke clears the fading ones, so each note's picture shows only its own stroke.
        strokes.length = 0;
        strokes.push({ points: [{ x: e.x, y: e.y }], releasedAt: null });
      } else {
        const s = strokes.at(-1);
        if (!s || s.releasedAt !== null) return;
        s.points.push({ x: e.x, y: e.y });
        if (e.type === "up") s.releasedAt = performance.now();
      }
      schedule();
    });
    const offFade = window.t3annotate.on("overlay:style", (raw) => {
      const style = raw as OverlayStyle;
      fadeMs = Number(style.fadeMs) || 1400;
      rgb = COLORS[style.color] ?? COLORS.red!;
      widths = WIDTHS[style.width] ?? WIDTHS.medium;
    });

    resize();
    window.addEventListener("resize", resize);
    return () => {
      offLaser();
      offFade();
      window.removeEventListener("resize", resize);
      cancelAnimationFrame(frame);
    };
  }, []);

  return <canvas ref={canvasRef} className="pointer-events-none fixed inset-0 size-full" />;
}
