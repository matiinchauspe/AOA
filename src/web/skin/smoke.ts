import { iso, type Pt } from "./iso";
import type { Footprint } from "./layout";
import type { Draw2D } from "./draw2d";

type Ctx = Draw2D;

const RISE = 96;
const CYCLE_MS = 6200;

/** A chimney's mouth in world pixels, matching where `chimney` stops drawing. */
export function chimneyMouth(f: Footprint, cx: number, cy: number): Pt {
  return iso(cx, cy, f.H + f.rh * 0.6 + 19);
}

export interface Puff {
  x: number;
  y: number;
  r: number;
  k: number;
  alpha: number;
}

export function smokePuffs(mouth: Pt, now: number, seed: number, puffs: number, dark: boolean): Puff[] {
  return Array.from({ length: puffs }, (_, i) => {
    const t = now / CYCLE_MS + seed + i / puffs;
    const k = t - Math.floor(t);
    return {
      x: mouth[0] + k * 30 + Math.sin(k * 6 + seed * 9) * 4,
      y: mouth[1] - k * RISE,
      r: 3.5 + k * 13,
      k,
      alpha: (dark ? 0.9 : 0.92) * (1 - k) * Math.min(1, k / 0.1),
    };
  });
}

/**
 * `warm` is how much lantern light reaches the plume: at night a plume would otherwise vanish into the dark grass.
 * `day` shades each puff's underside: a flat pale puff is lost against the pale cobbles in full sun.
 */
export function drawSmoke(ctx: Ctx, puffs: readonly Puff[], dark: boolean, warm = 0, day = 0) {
  const body = dark ? "#6a645d" : "#e4e1da";
  const rim = dark ? "rgba(30,26,22,.55)" : "rgba(60,54,48,.55)";
  for (const { x, y, r, k, alpha } of puffs) {
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = body;
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = rim;
    ctx.stroke();
    if (day > 0 && !dark) {
      ctx.save();
      ctx.clip();
      ctx.globalAlpha = alpha * day;
      ctx.beginPath();
      ctx.arc(x + r * 0.3, y + r * 0.45, r * 0.85, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(96,90,84,.42)";
      ctx.fill();
      ctx.restore();
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
    }
    if (warm > 0) {
      ctx.globalAlpha = alpha * warm * 0.55 * (1 - k);
      ctx.fillStyle = "#ffb460";
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}
