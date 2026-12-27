import type { Village } from "../../model/village";
import { avenueOps, kerb } from "./avenuepaint";
import { noise } from "./colors";
import { crossingOps } from "./crossingpaint";
import { iso, type Pt } from "./iso";
import { crownTuftOps, doorstepOps, earthOps, pebbleOps, spillOps, treadOps, vergeOps } from "./lanepaint";
import { FORGE_YARD } from "./layout";
import { planOf, type Plan } from "./roadplan";
import { standing } from "./roadshapes";
import { squareFlags, squarePaving } from "./squarepaving";

const TONES = ["#b2a893", "#a89e8a", "#bbb19c", "#a0957f"] as const;
const TONE_CUTS = [0.3, 0.6, 0.85];
const CELL = 0.25;

const toneOf = (v: number) => TONE_CUTS.filter((cut) => v >= cut).length;

/** Stone centres of one paved rectangle in tiles, one run per tone, jittered so the rows are not ruled. */
export function pave(x0: number, y0: number, w: number, d: number): number[][] {
  const runs: number[][] = TONES.map(() => []);
  for (let i = 0; i < w / CELL; i++) {
    for (let j = 0; j < d / CELL; j++) {
      const x = x0 + i * CELL + CELL / 2 + (noise(i * 7.1 + j * 3.3 + x0) - 0.5) * 0.1;
      const y = y0 + j * CELL + CELL / 2 + (noise(i * 2.9 + j * 8.1 + y0) - 0.5) * 0.1;
      const [px, py] = iso(x, y);
      runs[toneOf(noise(i * 13 + j * 7 + x0 * 3))]!.push(px, py);
    }
  }
  return runs;
}

const yardStones = pave(FORGE_YARD.x0, FORGE_YARD.y0, FORGE_YARD.x1 - FORGE_YARD.x0, FORGE_YARD.y1 - FORGE_YARD.y0);

export type SurfaceOp =
  /** Stride 2 reads centres, 3 adds a radius, 4 adds both radii. */
  | { op: "stamp"; runs: readonly (readonly number[])[]; stride: 2 | 3 | 4; fill: string; rx: number; ry: number; dx: number; dy: number }
  | { op: "plot"; x0: number; y0: number; x1: number; y1: number; fill: string }
  | { op: "poly"; polys: readonly (readonly Pt[])[]; fill: string };

export const stampOp = (runs: readonly (readonly number[])[], stride: 2 | 3 | 4, fill: string, rx: number, ry: number, dx = 0, dy = 0): SurfaceOp => ({ op: "stamp", runs, stride, fill, rx, ry, dx, dy });
const plotOp = (x0: number, y0: number, x1: number, y1: number, fill: string): SurfaceOp => ({ op: "plot", x0, y0, x1, y1, fill });

function stonesOps(runs: readonly number[][], lod: boolean): SurfaceOp[] {
  return [
    ...(lod ? [] : [stampOp(runs, 2, "rgba(55,45,32,.22)", 6.3, 3.2, 0, 0.7)]),
    ...runs.map((run, t) => stampOp([run], 2, TONES[t]!, 5.9, 2.9)),
    ...(lod ? [] : [stampOp(runs, 2, "rgba(255,255,240,.1)", 2.6, 1.1, -1.3, -0.8)]),
  ];
}

/** Lanes first, then the avenue over their ends, so no earth lies on its slabs or its kerb. */
function roadOps(plan: Plan, lod: boolean): SurfaceOp[] {
  return [...earthOps(plan), ...treadOps(plan, lod), ...avenueOps(plan, lod), ...spillOps(plan, lod), ...doorstepOps(plan, lod), ...vergeOps(plan, lod), ...crownTuftOps(plan, lod)];
}

/** The ground's small relief again, for whatever is laid over the ground not to veil it. */
export function reliefOps(plan: Plan, yard: boolean): SurfaceOp[] {
  const road = standing([...pebbleOps(plan, false), ...kerb(plan).ops(false), ...spillOps(plan, false), ...doorstepOps(plan, false), ...vergeOps(plan, false)]);
  // The Square's loose flags lie over the lanes' ends: repaint them, but only solid fills look the same painted twice.
  return [...road, ...squareFlags({ lod: false, yard }).filter((op) => op.op === "poly" && !op.fill.startsWith("rgba("))];
}

const opsCache = new WeakMap<Plan, SurfaceOp[][]>();

/** The same village and `lod` return the same array, so an engine can rebuild geometry only when it changes. */
export function surfaceOps(village: Village, lod: boolean): readonly SurfaceOp[] {
  const plan = planOf(village);
  const yard = village.workshops.some((w) => w.inForge);
  const cached = opsCache.get(plan) ?? [];
  opsCache.set(plan, cached);
  const slot = (lod ? 2 : 0) + (yard ? 1 : 0);
  if (cached[slot]) return cached[slot];
  const ops = [
    ...roadOps(plan, lod),
    ...crossingOps(village, lod),
    ...(yard ? [plotOp(FORGE_YARD.x0, FORGE_YARD.y0, FORGE_YARD.x1, FORGE_YARD.y1, "#62584a"), ...stonesOps(yardStones, lod)] : []),
    ...squarePaving({ lod, yard }),
  ];
  cached[slot] = ops;
  return ops;
}

export const plotCorners = ({ x0, y0, x1, y1 }: { x0: number; y0: number; x1: number; y1: number }): Pt[] => [iso(x0, y0), iso(x1, y0), iso(x1, y1), iso(x0, y1)];

/** Lanes are straight-sample polylines; curving through midpoints hides the facets. */
export function trace(path: { moveTo(x: number, y: number): unknown; quadraticCurveTo(cx: number, cy: number, x: number, y: number): unknown; lineTo(x: number, y: number): unknown }, pts: readonly Pt[]) {
  path.moveTo(pts[0]![0], pts[0]![1]);
  for (let i = 1; i < pts.length - 1; i++) {
    const [x, y] = pts[i]!;
    const [nx, ny] = pts[i + 1]!;
    path.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
  }
  const last = pts[pts.length - 1]!;
  path.lineTo(last[0], last[1]);
}
