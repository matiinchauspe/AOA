import type { Draw2D } from "./draw2d";
import { iso, type Pt } from "./iso";
import { walkAt, type Track } from "./walks";

/** Iso pixels, so `rise` lifts the puff up the screen rather than along the ground. */
export interface Dust {
  at: Pt;
  rise: number;
  r: number;
  alpha: number;
}

const PERIOD_MS = 170;
const LIFE_MS = 700;
const PEAK_ALPHA = 0.34;

/** Pixels a puff is blown downwind by the end of its life, at a gust of 1. */
const BLOWN = 10;

const windblown = ([x, y]: Pt, age: number, gust: number): Pt => [x + gust * BLOWN * age, y];

/**
 * A walk is a pure function of time, so each puff is found by asking where the dwarf was when it was
 * kicked up, rather than by keeping puffs alive between frames. `gust` is the wind at the walker, which is why
 * every puff of one trail leans the same way.
 */
export function dustPuffs(track: Track, now: number, gust = 0): Dust[] {
  const here = walkAt(track, now);
  if (here.paused || here.done) return [];
  const newest = Math.floor((now - track.start) / PERIOD_MS);
  const puffs: Dust[] = [];
  for (let i = newest; i >= 0 && puffs.length < Math.ceil(LIFE_MS / PERIOD_MS); i--) {
    const born = track.start + i * PERIOD_MS;
    const age = (now - born) / LIFE_MS;
    if (age >= 1) break;
    const heel = walkAt(track, born);
    if (heel.paused) continue;
    puffs.push({ at: windblown(iso(heel.at.x, heel.at.y), age, gust), rise: age * 7, r: 1.6 + age * 3.4, alpha: PEAK_ALPHA * (1 - age) * (1 - age) });
  }
  return puffs;
}

const TAN = "176,150,108";

export function drawDust(ctx: Draw2D, puffs: readonly Dust[]) {
  for (const p of puffs) {
    ctx.beginPath();
    ctx.ellipse(p.at[0], p.at[1] - p.rise, p.r, p.r * 0.7, 0, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${TAN},${p.alpha.toFixed(2)})`;
    ctx.fill();
  }
}
