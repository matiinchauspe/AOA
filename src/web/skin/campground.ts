import { noise } from "./colors";
import { iso, type Pt } from "./iso";
import type { Village } from "../../model/village";
import { OUTSKIRTS_HALF } from "./layout";
import { campBare, fireAt } from "./outskirtscamp";
import { lump, polyOp, Stones, Tufts } from "./roadshapes";
import type { SurfaceOp } from "./surface";

interface TilePt {
  x: number;
  y: number;
}

const px = (pts: readonly TilePt[]): Pt[] => pts.map((p) => iso(p.x, p.y));

/** A bulge of the edge: where it points, how wide it is (radians) and how far it moves the edge (a share of the radius). */
type Lobe = readonly [angle: number, wide: number, by: number];

const SEED = 11;
const LOBES: readonly Lobe[] = [[2.5, 0.5, 0.06], [1.45, 0.38, -0.2], [-2.3, 0.45, -0.16], [-0.35, 0.5, 0.03]];
/** Bare spots worn pale by feet: tiles from the middle, half length, half width, turn. */
const WORN = [[0.4, 0.1, 1.9, 1.25, 0.8], [2.1, -1.1, 1.25, 1.1, 0.2], [-0.8, 1.2, 0.8, 0.6, 0.1]] as const;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** The clearing's radius in tiles at angle `a`, `base` tiles before its lobes; `layer` picks another ragged edge. */
function reach(a: number, base: number, layer: number, rough: number): number {
  const wave = (k: number, s: number) => Math.sin(a * k + noise(SEED + s) * 6.28);
  const lobes = LOBES.reduce((sum, [at, wide, by]) => sum + by * Math.exp(-((wrap(a - at) / wide) ** 2)), 1);
  const s = layer * 7.3;
  return base * lobes + rough * (0.4 * wave(4, 1) + 0.3 * wave(7, 2) + 0.45 * wave(13, 3 + s) + 0.4 * wave(23, 4 + s) + 0.35 * wave(41, 5 + s) + 0.2 * wave(67, 6 + s));
}

const ring = (at: TilePt, base: number, layer: number, rough: number, n = 320): TilePt[] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const r = reach(a, base, layer, rough);
    return { x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r };
  });

/** A ragged patch, long and turned. */
function patch(c: TilePt, long: number, wide: number, turn: number, seed: number, n = 120): TilePt[] {
  const wave = (a: number, k: number, s: number) => Math.sin(a * k + noise(seed + s) * 6.28);
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const r = 1 + 0.1 * wave(a, 3, 1) + 0.07 * wave(a, 7, 2) + 0.05 * wave(a, 15, 3) + 0.03 * wave(a, 29, 4);
    const [x, y] = [Math.cos(a) * long * r, Math.sin(a) * wide * r];
    return { x: c.x + x * Math.cos(turn) - y * Math.sin(turn), y: c.y + x * Math.sin(turn) + y * Math.cos(turn) };
  });
}

function groundOps(at: TilePt, lod: boolean): SurfaceOp[] {
  const R = OUTSKIRTS_HALF * 0.9;
  const fire = fireAt(at);
  const bare = campBare(at);
  const ops: SurfaceOp[] = [
    polyOp([px(ring(at, R + 0.2, 1, 0.13))], "rgba(124,138,69,.6)"),
    polyOp([px(ring(at, R, 2, 0.13))], "#86683d"),
    polyOp([px(ring(at, R - 0.16, 3, 0.12))], "#a5814f"),
    polyOp([px(ring(at, R - 0.36, 4, 0.12))], "#b3905a"),
    polyOp(WORN.map(([x, y, l, w, t], i) => px(patch({ x: at.x + x, y: at.y + y }, l, w, t, SEED + i * 9))), "#c19e67"),
    polyOp(WORN.map(([x, y, l, w, t], i) => px(patch({ x: at.x + x, y: at.y + y }, l * 0.68, w * 0.62, t, SEED + i * 9 + 4))), "#cfae78"),
  ];
  if (lod) return ops;
  ops.push(polyOp([px(patch(fire, 0.86, 0.82, 0, 5))], "rgba(84,66,48,.35)"), polyOp([px(patch(fire, 0.62, 0.6, 0, 8))], "rgba(52,42,34,.5)"));
  const [scuffs, dust]: [Pt[][], Pt[][]] = [[], []];
  const pebbles = new Stones(["#a29a8b", "#8d867a", "#bdb4a3"], Infinity);
  const r = (i: number, j: number) => noise(SEED + i * 3.7 + j * 17.3);
  const spot = (i: number, from: number, to: number): TilePt => {
    const a = r(i, 1) * Math.PI * 2;
    const d = reach(a, R, 2, 0.13) * (from + (to - from) * Math.sqrt(r(i, 2)));
    return { x: at.x + Math.cos(a) * d, y: at.y + Math.sin(a) * d };
  };
  for (let i = 0; i < 190; i++) (r(i, 3) < 0.55 ? scuffs : dust).push(px(lump(spot(i, 0, 0.94), 0.02 + r(i, 4) * 0.036, i, 7, 2)));
  for (let i = 300; i < 400; i++) pebbles.add(lump(spot(i, 0.55, 1.02), 0.03 + r(i, 4) ** 2 * 0.06, i, 7), r(i, 5), r(i, 4) > 0.8 ? 1 : 0);
  // Grass comes in from the rim: tongues of turf first, then blades on them.
  const turf: Pt[][] = [];
  const tufts = new Tufts();
  const clear = (p: TilePt) => bare.every(({ x0, y0, x1, y1 }) => p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1);
  const stand: [TilePt, number, number][] = [];
  for (let i = 500; i < 544; i++) {
    const p = spot(i, 0.88, 0.99);
    if (!clear(p)) continue;
    const s = 0.1 + r(i, 6) * 0.2;
    turf.push(px(patch(p, s * 1.5, s, r(i, 7) * 3, i, 36)));
    for (let k = 0; k < 3; k++) stand.push([{ x: p.x + (r(i, 8 + k) - 0.5) * s * 2, y: p.y + (r(i, 12 + k) - 0.5) * s * 1.6 }, 0.6 + r(i, 16 + k) * 0.8, i + k * 0.31]);
  }
  for (let i = 0; i < 210; i++) {
    const a = (i / 210) * Math.PI * 2 + (r(i, 20) - 0.5) * 0.04;
    if (r(Math.floor(i / 5), 21) + r(i, 22) * 0.5 < 0.42) continue;
    const d = reach(a, R, 2, 0.13) + 0.02 + r(i, 23) * 0.2;
    stand.push([{ x: at.x + Math.cos(a) * d, y: at.y + Math.sin(a) * d }, 0.65 + r(i, 24) ** 2 * 1.0, i]);
  }
  stand.sort(([p], [q]) => p.x + p.y - q.x - q.y).forEach(([p, size, seed]) => clear(p) && tufts.add(p, size, seed));
  return [...ops, polyOp(scuffs, "rgba(134,104,61,.6)"), polyOp(dust, "rgba(232,208,158,.6)"), ...pebbles.ops(false), polyOp(turf, "#73843f"), ...tufts.ops(false)];
}


export const campFloor = (village: Village, lod: boolean): SurfaceOp[] => groundOps(village.outskirts, lod);
