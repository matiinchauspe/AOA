import { noise } from "./colors";
import { iso, type Pt } from "./iso";
import { AVENUE_HALF, KERB_OUT, owned, type Plan } from "./roadplan";
import { at, band, drift, halfAt, lengthOf, lump, polyOp, rag, ribbon, soften, Stones, stopOf, Tufts, STEP, type TilePt, type Way } from "./roadshapes";
import { onPaving } from "./squarepaving";
import type { SurfaceOp } from "./surface";

/** Calls `fn` at jittered steps along a way, up to the paving it reaches. */
function along(way: Way, step: number, seed: number, fn: (s: number, r: (k: number) => number) => void): void {
  const end = stopOf(way);
  for (let k = 0; (k + 1) * step < end; k++) {
    const id = way.seed * 3.1 + seed + k * 1.73;
    fn((k + noise(id)) * step, (j) => noise(id + j * 19.7));
  }
}

/** Round ends where a way starts or stops on open ground or on another way. */
function caps(ways: readonly Way[], scale: number, grow: number): Pt[][] {
  return ways.flatMap((way) => {
    const ends = [...(way.door || way.kind === "path" ? [] : [0]), ...(way.ends === "lane" ? [way.pts.length - 1] : [])];
    return ends.map((i) => lump(way.pts[i]!, (Math.min(way.half[0][i]!, way.half[1][i]!) * scale + grow) * 1.03, way.seed + i, 14).map((p) => iso(p.x, p.y)));
  });
}

/** Trampled grass, a dark lip, then the earth: one colour a layer over every road, so joins show no seam. */
export function earthOps(plan: Plan): SurfaceOp[] {
  const { avenue, ways, radius } = plan;
  const lanes = (base: number, extra: number, layer: number) => [
    ...ways.flatMap((way) => ribbon(way, 0, way.pts.length, (i, side) => Math.max(0.02, way.half[side < 0 ? 0 : 1][i]! * 1.06 + base + extra * rag(way, i, side, layer)), radius)),
    ...caps(ways, 1.06, base + extra * 0.5),
  ];
  const verge = (base: number, extra: number, layer: number) => ribbon(avenue, 0, avenue.pts.length, (i, side) => KERB_OUT + base + extra * rag(avenue, i, side, layer), radius);
  return [
    polyOp([...lanes(0.07, 0.2, 1), ...verge(0, 0.2, 1)], "#7c8a45"),
    polyOp([...lanes(0, 0.13, 2), ...verge(-0.02, 0.11, 2)], "#86683d"),
    polyOp(lanes(-0.09, 0.1, 3), "#b3905a"),
  ];
}

/** The strip of grass left down the middle of a lane; the wear laid over the ground buries it. */
function crownStrip(plan: Plan): Pt[][] {
  return plan.ways.flatMap((way) => {
    if (way.kind === "path") return [];
    const w = (i: number) => {
      const s = i * STEP;
      if (s < 1.1 || stopOf(way) - s < 1.1 || !owned(plan, way.pts[i]!, way)) return 0;
      return 0.085 * Math.min(1, Math.max(0, (drift(s * 0.55, way.seed + 8) - 0.3) * 3.5));
    };
    return band(way, 0, way.stop, (i) => -w(i) * (0.6 + 0.8 * rag(way, i, -1, 12)), (i) => w(i) * (0.6 + 0.8 * rag(way, i, 1, 12)), plan.radius);
  });
}

/** One wheel line: where it runs across the way, and how much of it shows, 0..1, so it comes and goes. */
export function wheel(way: Way, side: -1 | 1) {
  return {
    mid: (i: number) => side * 0.17 + (drift(i * STEP * 0.7, way.seed + side * 2) - 0.5) * 0.07,
    worn: (i: number) => (i * STEP < 0.5 ? 0 : Math.min(1, Math.max(0, (drift(i * STEP * 1.6, way.seed + side * 6.6) - 0.46) * 5))),
  };
}

/** Two broken wheel lines, each with a lit far lip. */
function ruts(plan: Plan): { deep: Pt[][]; lip: Pt[][] } {
  const [deep, lip]: [Pt[][], Pt[][]] = [[], []];
  for (const way of plan.ways) {
    if (way.kind === "path") continue;
    const open = way.pts.map((p) => owned(plan, p, way));
    for (const side of [-1, 1] as const) {
      const { mid, worn } = wheel(way, side);
      const w = (i: number) => (open[i] ? 0.019 * worn(i) : 0);
      deep.push(...band(way, 0, way.stop - 1, (i) => mid(i) - w(i), (i) => mid(i) + w(i), plan.radius));
      lip.push(...band(way, 0, way.stop - 1, (i) => mid(i) + w(i), (i) => mid(i) + w(i) * 2.1, plan.radius));
    }
  }
  return { deep, lip };
}

/** What lies on the earth: the paler trodden core, the grass down the crown, ruts, scuffs and pebbles. */
export function treadOps(plan: Plan, lod: boolean): SurfaceOp[] {
  const { ways, radius } = plan;
  const core = ways.flatMap((way) =>
    ribbon(way, 0, way.pts.length, (i, side) => {
      const s = i * STEP;
      const here = Math.min(1, Math.max(0, (drift(s * 0.8, way.seed + 4) - 0.3) * 3.2));
      const near = Math.max(0, 1 - s / 0.8, way.ends === "lane" ? 0 : 1 - Math.max(0, stopOf(way) - s) / 0.9);
      return way.half[side < 0 ? 0 : 1][i]! * 0.42 * Math.max(here, near) * (0.75 + 0.5 * rag(way, i, side, 6));
    }, radius),
  );
  const ops = [polyOp(core, "#d0b07a")];
  if (lod) return ops;
  const { deep, lip } = ruts(plan);
  ops.push(polyOp(crownStrip(plan), "#84914a"), polyOp(deep, "#8f6e42"), polyOp(lip, "#e2c997"));
  const scuffs: Pt[][] = [];
  const dust: Pt[][] = [];
  for (const way of ways) {
    along(way, 0.13, 500, (s, r) => {
      const p = at(way, s, (r(1) * 2 - 1) * halfAt(way, s, 1) * 0.8);
      if (!owned(plan, p, way)) return;
      (r(2) < 0.55 ? scuffs : dust).push(lump(p, 0.02 + r(3) * 0.03, way.seed + s, 5, 1.8).map((q) => iso(q.x, q.y)));
    });
  }
  return [...ops, polyOp(scuffs, "#9a7848"), polyOp(dust, "#dfc592"), ...pebbleOps(plan, false)];
}

export function pebbleOps(plan: Plan, lod: boolean): SurfaceOp[] {
  const pebbles = new Stones(["#a29a8b", "#8d867a", "#bdb4a3"], plan.radius);
  for (const way of plan.ways) {
    along(way, 0.2, 300, (s, r) => {
      // More of them toward the edges, where feet and wheels push them.
      const side = r(1) < 0.5 ? -1 : 1;
      const p = at(way, s, side * (halfAt(way, s, side) + 0.03) * r(2) ** 0.45);
      if (owned(plan, p, way)) pebbles.add(lump(p, 0.042 * (0.55 + r(3) * 0.9), way.seed + s, 6), r(4));
    });
  }
  return pebbles.ops(lod);
}

/** Loose stones off the paving, thinning out up each lane that reaches it. */
export function spillOps(plan: Plan, lod: boolean): SurfaceOp[] {
  const stones = new Stones(["#a99d86", "#b8ac95", "#9b8f79", "#c4b9a2", "#b0a084"], plan.radius);
  for (const way of plan.ways) {
    if (way.ends === "lane") continue;
    for (let k = 0; k < 30; k++) {
      const r = (j: number) => noise(way.seed + k * 3.3 + j * 11.9);
      const far = r(1) ** 1.8;
      const s = stopOf(way) - 0.04 - 1.5 * far;
      const p = at(way, s, (r(2) * 2 - 1) * halfAt(way, s, 1) * 0.92);
      if (s > 0 && owned(plan, p, way)) stones.add(lump(p, 0.1 * (1 - 0.55 * far) * (0.7 + 0.5 * r(3)), way.seed + k), r(4), far < 0.15 ? 0.8 : 0);
    }
  }
  return stones.ops(lod);
}

/** One worn threshold stone before each front door a road reaches. */
export function doorstepOps(plan: Plan, lod: boolean): SurfaceOp[] {
  const steps = new Stones(["#b8ac95", "#c4b9a2", "#a99d86"], plan.radius);
  for (const { door, kind, seed } of plan.ways) {
    if (!door) continue;
    const w = kind === "path" ? 0.3 : 0.38;
    const slab: TilePt[] = [{ x: door.x - w, y: door.y + 0.06 }, { x: door.x + w * 0.9, y: door.y + 0.04 }, { x: door.x + w, y: door.y + 0.38 }, { x: door.x - w * 0.85, y: door.y + 0.42 }];
    steps.add(soften(slab, 0.12), noise(seed), 2);
  }
  return steps.ops(lod);
}

const grassRoom = (plan: Plan, p: TilePt, way: Way, room: number) => plan.clear(p, way) > room && !onPaving(p, 0.1) && Math.max(p.x, p.y) < plan.radius - 0.15;

/** Grass closing on the edges of every road. */
export function vergeOps(plan: Plan, lod: boolean): SurfaceOp[] {
  const { avenue, ways, mouths } = plan;
  const tufts = new Tufts();
  for (const way of [avenue, ...ways]) {
    for (const side of [-1, 1] as const) {
      along(way, way.kind === "avenue" ? 0.3 : 0.24, side * 40, (s, r) => {
        if (drift(s * 0.9, way.seed + side) + r(1) * 0.5 < 0.62) return;
        if (way.kind === "avenue" && mouths.some((m) => m.side === side && Math.abs(s - m.s) < m.half + 0.15)) return;
        const p = at(way, s, side * (halfAt(way, s, side) + 0.02 + r(2) * 0.12));
        // Lanes run on under the avenue to its middle, so beside it only their mouths count.
        if (way.kind === "avenue" ? s < lengthOf(way) && grassRoom(plan, p, way, -AVENUE_HALF * 2) : grassRoom(plan, p, way, 0.02)) tufts.add(p, 0.55 + r(3) ** 2 * 0.9, way.seed + s);
      });
    }
  }
  return tufts.ops(lod);
}

/** Grass down the crown of a lane, which wear treads under. */
export function crownTuftOps(plan: Plan, lod: boolean): SurfaceOp[] {
  const tufts = new Tufts();
  for (const way of plan.ways) {
    if (way.kind !== "lane") continue;
    along(way, 0.22, 77, (s, r) => {
      if (s < 1.1 || stopOf(way) - s < 1.1 || r(1) > 0.85 || drift(s * 0.55, way.seed + 8) < 0.4) return;
      const p = at(way, s, (r(2) - 0.5) * 0.1);
      if (grassRoom(plan, p, way, 0.1)) tufts.add(p, 0.5 + r(3) * 0.35, way.seed + s);
    });
  }
  return tufts.ops(lod);
}
