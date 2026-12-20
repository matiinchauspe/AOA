import { iso, type Pt } from "./iso";
import type { Footprint } from "./layout";
import type { Draw2D } from "./draw2d";
import { GUST_MEAN } from "./wind";

type Ctx = Draw2D;

const CYCLE_MS = 6200;
const TAU = Math.PI * 2;

export type Plume = "none" | "thread" | "column";

export const plumeOf = (working: number): Plume => (working <= 0 ? "none" : working === 1 ? "thread" : "column");

/** A thread stays a hand's width of smoke and a column several times that, so one reads from the other at fit zoom. */
const SHAPE = {
  thread: { puffs: 12, rise: 78, r0: 3, r1: 11, spread: 4, curl: 2.5, peak: 0.55 },
  column: { puffs: 22, rise: 112, r0: 6, r1: 26, spread: 16, curl: 6, peak: 0.6 },
} as const;

/** Smoke always leans east, the way the trees do; a gust of 1 adds `GUST` more on top of it. Sized so the mean gust pushes as far as the plume looked before the gust was shared. */
const DRIFT = 16;
const GUST = 35;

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
  rot: number;
  squash: number;
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, v: number) => {
  const k = clamp((v - a) / (b - a));
  return k * k * (3 - 2 * k);
};
const frac = (v: number) => v - Math.floor(v);
const hash = (a: number, b: number, c: number) => {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/**
 * Each puff lives its own life, born again at a fresh spot every time it fades, so the plume never repeats
 * itself the way a ring of evenly spaced puffs does. `gust` is the wind over the chimney at a moment in seconds;
 * the smoke that left the mouth earlier took the gust of that earlier moment, so a gust travels up the plume.
 */
export function smokePuffs(mouth: Pt, now: number, seed: number, plume: Exclude<Plume, "none">, dark: boolean, gust: (seconds: number) => number = () => GUST_MEAN): Puff[] {
  const { puffs, rise, r0, r1, spread, curl, peak } = SHAPE[plume];
  // Rounded, so a seed a whole turn away plans the same plume however its fraction fell in floating point.
  const salt = Math.round(frac(seed) * 1000);
  return Array.from({ length: puffs }, (_, i) => {
    const life = 0.85 + 0.3 * hash(i, 0, salt);
    const t = now / (CYCLE_MS * life) + frac(seed) + i / puffs;
    const turn = Math.floor(t);
    const k = t - turn;
    const a = hash(i, turn + 1, salt);
    const b = hash(i, turn + 91, salt);
    const age = k * life * (CYCLE_MS / 1000);
    const push = k ** 1.4 * GUST * gust(now / 1000 - age * 0.5);
    return {
      x: mouth[0] + k * DRIFT + (a - 0.5) * spread * smooth(0, 0.7, k) + Math.sin(k * 5.5 + a * TAU) * curl * k + push,
      y: mouth[1] - rise * (1 - (1 - k) ** 1.7),
      r: (r0 + (r1 - r0) * k ** 0.7) * (0.8 + b * 0.45),
      k,
      alpha: (dark ? peak * 0.9 : peak) * smooth(0, 0.1, k) * (1 - k) ** 1.25 * (0.75 + a * 0.5),
      rot: a * TAU + age * (b - 0.5) * 0.4,
      squash: 0.85 + a * 0.2,
    };
  });
}

const SIZE = 128;

type Art = { lit: HTMLCanvasElement; shade: HTMLCanvasElement; warm: HTMLCanvasElement; halo: HTMLCanvasElement };
const baked = new Map<boolean, Art>();

/** A lumpy cloud of seven soft discs, so no puff has a rim and each reads as a billow rather than a bead. */
function blob(rgb: string): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const g = canvas.getContext("2d")!;
  g.globalCompositeOperation = "lighter";
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + 0.4;
    const [cx, cy, r] = i === 0 ? [64, 64, 56] : [64 + Math.cos(a) * 15, 64 + Math.sin(a) * 15, 40];
    const grad = g.createRadialGradient(cx, cy, 0, cx, cy, r);
    for (const [at, alpha] of [[0, 0.55], [0.35, 0.34], [0.7, 0.1], [1, 0]] as const) grad.addColorStop(at, `rgba(${rgb},${alpha})`);
    g.fillStyle = grad;
    g.fillRect(0, 0, SIZE, SIZE);
  }
  return canvas;
}

function halo(rgb: string): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const g = canvas.getContext("2d")!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [at, alpha] of [[0, 1], [0.3, 0.45], [1, 0]] as const) grad.addColorStop(at, `rgba(${rgb},${alpha})`);
  g.fillStyle = grad;
  g.fillRect(0, 0, SIZE, SIZE);
  return canvas;
}

/**
 * Drawn once and stamped for every puff. The colours stay the same by day and by night: the village's own
 * night tint darkens them, so nothing is brightened here to survive it. The draw-list tests run on bun with
 * no DOM, where there is nothing to bake.
 */
function artOf(dark: boolean): Art | undefined {
  if (typeof document === "undefined") return undefined;
  let art = baked.get(dark);
  if (!art) {
    art = dark
      ? { lit: blob("142,134,126"), shade: blob("74,68,62"), warm: blob("255,154,64"), halo: halo("255,138,48") }
      : { lit: blob("226,222,214"), shade: blob("112,106,98"), warm: blob("255,154,64"), halo: halo("255,138,48") };
    baked.set(dark, art);
  }
  return art;
}

function stamp(ctx: Ctx, image: HTMLCanvasElement, p: Puff, scale: number, dx: number, dy: number, alpha: number) {
  ctx.globalAlpha = alpha;
  ctx.save();
  ctx.translate(p.x + dx * p.r, p.y + dy * p.r);
  ctx.rotate(p.rot);
  const w = p.r * 2 * scale;
  ctx.drawImage(image, -w / 2, (-w * p.squash) / 2, w, w * p.squash);
  ctx.restore();
}

export interface Plan {
  puffs: Puff[];
  mouth: Pt;
  plume: Exclude<Plume, "none">;
  dark: boolean;
  /** How much lantern light reaches the plume: at night its young puffs glow from the chimney's fire. */
  warm: number;
  /** How much daylight shades each puff's underside: a flat pale puff is lost against the pale cobbles in full sun. */
  day: number;
  /** The underside and the glow, the layers a frame under load can do without. */
  rich: boolean;
}

export function drawSmoke(ctx: Ctx, { puffs, mouth, plume, dark, warm, day, rich }: Plan) {
  const art = artOf(dark);
  if (!art) return;
  if (rich) for (const p of puffs) stamp(ctx, art.shade, p, 1.05, 0.22, 0.3, p.alpha * (0.4 + 0.5 * day));
  for (const p of puffs) stamp(ctx, art.lit, p, 1, 0, 0, p.alpha);
  if (rich && warm > 0) {
    const r = plume === "column" ? 28 : 19;
    stamp(ctx, art.halo, { x: mouth[0], y: mouth[1] + 2, r, k: 0, alpha: 0, rot: 0, squash: 1 }, 1, 0, 0, 0.5 * warm);
    for (const p of puffs) {
      const glow = 1.0 * p.alpha * (1 - smooth(0.02, 0.5, p.k)) ** 2 * warm;
      if (glow > 0.005) stamp(ctx, art.warm, p, 1.1, -0.1, 0.15, glow);
    }
  }
  ctx.globalAlpha = 1;
}
