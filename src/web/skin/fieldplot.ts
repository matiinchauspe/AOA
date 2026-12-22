import { noise } from "./colors";
import { iso, type Pt } from "./iso";
import type { Scenery, Prop } from "./props";
import { drift, polyOp, Tufts, type TilePt } from "./roadshapes";
import type { SurfaceOp } from "./surface";

/** Tiles; the stone edge stands 0.18 outside it. */
export interface Plot {
  x: number;
  y: number;
  w: number;
  d: number;
  ripe: boolean;
  /** Seeds what grows here. */
  index: number;
}

/** The plot a field of the scenery plan is drawn on; `index` is its place in the plan. */
export const plotOf = ({ x, y }: Scenery, index: number): Plot => ({ x: x - 1.2, y: y - 1.3, w: 2.4, d: 2.6, ripe: index % 2 === 0, index });

export const roll = (f: Plot, k: number) => noise(f.index * 17.3 + k * 3.71 + 0.5);

/** A rectangle in tiles with rounded corners and an edge that wanders by `rough` tiles. */
export function patch(x0: number, y0: number, x1: number, y1: number, seed: number, rough: number, step = 0.09): TilePt[] {
  const [w, d] = [x1 - x0, y1 - y0];
  const around = 2 * (w + d);
  const n = Math.round(around / step);
  const raw = Array.from({ length: n }, (_, i): TilePt => {
    const s = (i / n) * around;
    const off = (0.65 * drift(s * 1.7, seed) + 0.35 * drift(s * 6, seed + 40) - 0.5) * 2 * rough;
    if (s < w) return { x: x0 + s, y: y0 - off };
    if (s < w + d) return { x: x1 + off, y: y0 + s - w };
    if (s < 2 * w + d) return { x: x1 - (s - w - d), y: y1 + off };
    return { x: x0 - off, y: y1 - (s - 2 * w - d) };
  });
  const c = 0.16;
  const near = (v: number, a: number, b: number) => Math.max(0, c - Math.min(Math.abs(v - a), Math.abs(b - v)));
  return raw.map((p) => {
    const [ax, ay] = [near(p.x, x0, x1), near(p.y, y0, y1)];
    if (!ax || !ay) return p;
    const pull = Math.max(0, Math.hypot(ax, ay) - c) / (Math.hypot(ax, ay) || 1);
    return { x: p.x + (p.x < (x0 + x1) / 2 ? 1 : -1) * (ax * pull + 0.04), y: p.y + (p.y < (y0 + y1) / 2 ? 1 : -1) * (ay * pull + 0.04) };
  });
}

export const flat = (pts: readonly TilePt[], lift = 0): Pt[] => pts.map((p) => iso(p.x, p.y, lift));

/** Bare earth fading into the grass, clods on it and tufts along its edge. */
export function soil(f: Plot, grow: number, colors: { rim: string; earth: string; clod: string; pale: string }, lod: boolean): SurfaceOp[] {
  const { x, y, w, d, index } = f;
  const box = (g: number, seed: number, rough: number) => flat(patch(x - g, y - g, x + w + g, y + d + g, index * 7.7 + seed, rough));
  if (lod) return [polyOp([box(grow, 2, 0.05)], colors.earth)];
  const spots = (n: number, seed: number, r: number) =>
    Array.from({ length: n }, (_, i): Pt[] => {
      const [cx, cy] = iso(x + noise(index * 5 + i * 1.31 + seed) * w, y + noise(index * 3 + i * 2.17 + seed) * d);
      const s = r * (0.6 + noise(i * 3.3 + seed) * 0.9);
      return Array.from({ length: 6 }, (_, k): Pt => [cx + Math.cos(k * 1.047) * s * (0.8 + noise(i + k * 1.7) * 0.4), cy + Math.sin(k * 1.047) * s * 0.55]);
    });
  const tufts = new Tufts();
  for (let i = 0; i < 46; i++) {
    const s = noise(index * 9.1 + i * 1.77) * 4;
    const t = s % 1;
    const out = grow + 0.02 + noise(i * 4.1 + index) * 0.1;
    const p = s < 1 ? { x: x + t * w, y: y - out } : s < 2 ? { x: x + w + out, y: y + t * d } : s < 3 ? { x: x + t * w, y: y + d + out } : { x: x - out, y: y + t * d };
    tufts.add(p, 0.75 + noise(i * 2.9) * 0.45, i * 6.1 + index);
  }
  return [
    polyOp([box(grow + 0.09, 1, 0.07)], "rgba(96,84,40,.4)"),
    polyOp([box(grow + 0.03, 1, 0.06)], colors.rim),
    polyOp([box(grow - 0.03, 2, 0.05)], colors.earth),
    polyOp(spots(60, 3, 2.6), colors.clod),
    polyOp(spots(40, 9, 1.7), colors.pale),
    ...tufts.ops(false),
  ];
}

/** A few props in all, by depth, so a passer-by sorts well and the field stays cheap. `front` is the near left side and the near right. */
export function fieldOf(f: Plot, back: readonly Prop[], pieces: readonly Prop[], front: readonly [readonly Prop[], readonly Prop[]]): Prop[] {
  const near = f.x + f.y;
  const together = (list: readonly Prop[], depth: number): Prop[] => (list.length ? [{ depth, draw: (ctx) => list.forEach((p) => p.draw(ctx)) }] : []);
  // The two near sides stand before everything inside, so they follow its deepest piece.
  const inner = gathered(pieces);
  const last = inner[inner.length - 1]?.depth ?? near;
  const edge = Math.max(last, near + f.d) + 0.01;
  return [...together(back, near - 0.4), ...inner, ...together(front[0], edge), ...together(front[1], edge + 0.01)];
}

function gathered(pieces: readonly Prop[], bands = 4): Prop[] {
  if (pieces.length === 0) return [];
  const sorted = [...pieces].sort((a, b) => a.depth - b.depth);
  const [lo, hi] = [sorted[0]!.depth, sorted[sorted.length - 1]!.depth + 0.001];
  return Array.from({ length: bands }, (_, k) => sorted.filter((p) => Math.floor(((p.depth - lo) / (hi - lo)) * bands) === k)).flatMap((group) =>
    group.length ? [{ depth: group[0]!.depth, draw: (ctx) => group.forEach((p) => p.draw(ctx)) } satisfies Prop] : [],
  );
}

