import { iso, type Pt } from "./iso";
import type { Footprint } from "./layout";
import type { Draw2D } from "./draw2d";
import { GUST_MEAN } from "./wind";

type Ctx = Draw2D;

const CYCLE_MS = 6200;

export type Plume = "none" | "thread" | "column";

export const plumeOf = (working: number): Plume => (working <= 0 ? "none" : working === 1 ? "thread" : "column");

const SHAPE = {
  thread: { puffs: 4, rise: 78, r0: 2, grow: 5.5, sway: 2.5, alpha: 0.7 },
  column: { puffs: 9, rise: 112, r0: 4, grow: 15, sway: 4, alpha: 0.92 },
} as const;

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

/** Pixels a puff drifts by the end of its life: `calm` with no wind, plus `push` at a gust of 1. */
const DRIFT = { calm: 10, push: 31 };

/** At the mean gust a puff drifts 30 pixels, as it did before the plume followed the wind. */
export function smokePuffs(mouth: Pt, now: number, seed: number, plume: Exclude<Plume, "none">, dark: boolean, gust = GUST_MEAN): Puff[] {
  const { puffs, rise, r0, grow, sway, alpha } = SHAPE[plume];
  return Array.from({ length: puffs }, (_, i) => {
    const t = now / CYCLE_MS + seed + i / puffs;
    const k = t - Math.floor(t);
    return {
      x: mouth[0] + k * (DRIFT.calm + DRIFT.push * gust) + Math.sin(k * 6 + seed * 9) * sway,
      y: mouth[1] - k * rise,
      r: r0 + k * grow,
      k,
      alpha: (dark ? alpha - 0.02 : alpha) * (1 - k) * Math.min(1, k / 0.1),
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
