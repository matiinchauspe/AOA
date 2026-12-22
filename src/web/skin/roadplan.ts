import { scatterIndexOf } from "../../model/scatter";
import type { Village } from "../../model/village";
import { footprintOf, islandRadius } from "./layout";
import { pathOf } from "./paths";
import { roadsOf, type Roads } from "./roads";
import { drift, even, gap, normals, STEP, type TilePt, type Way } from "./roadshapes";
import { onPaving, squareOutline } from "./squarepaving";

/** Half the avenue's slabs in tiles, and where its kerb ends. */
export const AVENUE_HALF = 0.56;
export const KERB_OUT = 0.7;
/** How far a lane flares at a door and where it opens onto something. */
const FLARE = 0.36;

/** Where a lane opens onto the avenue, in the avenue's own run. */
export interface Mouth {
  way: Way;
  s: number;
  side: -1 | 1;
  half: number;
}

export interface Plan {
  avenue: Way;
  /** Lanes, then footpaths. */
  ways: Way[];
  mouths: Mouth[];
  radius: number;
  /** How far `p` stands outside every road but `except`, or only those before it in order; negative on one. */
  clear(p: TilePt, except: Way, before?: boolean): number;
}

function toLine(line: readonly TilePt[], p: TilePt, closed = false): number {
  let best = Infinity;
  for (let i = closed ? 0 : 1; i < line.length; i++) {
    const a = line[(i || line.length) - 1]!;
    const b = line[i]!;
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t));
  }
  return best;
}

function wayOf(line: readonly TilePt[], kind: Way["kind"], ends: Way["ends"], base: number, seed: number, door?: TilePt): Way {
  const pts = even(line);
  const half = [-1, 1].map((side) => pts.map((_, i) => base * (0.88 + 0.26 * drift(i * STEP * 0.8, seed + side * 3.1)))) as [number[], number[]];
  return { kind, ends, pts, nrm: normals(pts), half, seed, door, stop: pts.length };
}

const swell = (way: Way, i: number, by: number) => way.half.forEach((h) => (h[i] = h[i]! + by));
const flare = (near: number, reach: number) => Math.max(0, 1 - near / reach) ** 2;

/** A lane bound for the Square is carried just inside its paving, where the earth is covered. */
function intoSquare(line: TilePt[]): TilePt[] {
  const last = line.at(-1)!;
  if (onPaving(last, -0.4)) return line;
  const far = Math.hypot(last.x, last.y);
  for (let k = 1; k * 0.2 < far; k++) {
    const p = { x: last.x * (1 - (k * 0.2) / far), y: last.y * (1 - (k * 0.2) / far) };
    if (onPaving(p, -0.4)) return [...line, p];
  }
  return line;
}

/** Marks where the way reaches paving and widens it towards that edge. */
function arrive(way: Way, avenue: Way): void {
  const n = way.pts.length;
  for (let i = Math.max(0, n - Math.ceil(4 / STEP)); i < n; i++) {
    const p = way.pts[i]!;
    const d = way.ends === "avenue" ? toLine(avenue.pts, p) - KERB_OUT : onPaving(p) ? 0 : toLine(squareOutline, p, true);
    if (d <= 0.02 && way.stop === n) way.stop = i;
    swell(way, i, FLARE * flare(Math.max(0, d), 1.1));
  }
}

/** Each edge of the lane meets the kerb on its own, so a slanted lane gets a long mouth where it really is. */
function mouthOf(way: Way, avenue: Way): Mouth {
  const n = way.pts.length;
  const nearest = (p: TilePt) => avenue.pts.reduce((best, q, i) => (gap(q, p) < gap(avenue.pts[best]!, p) ? i : best), 0);
  const p = way.pts[Math.max(0, way.stop - 3)]!;
  const q = nearest(p);
  const side = (p.x - avenue.pts[q]!.x) * avenue.nrm[q]!.x + (p.y - avenue.pts[q]!.y) * avenue.nrm[q]!.y < 0 ? -1 : 1;
  const [a, b] = ([-1, 1] as const).map((edge) => {
    const spot = (i: number): TilePt => {
      const t = edge * way.half[edge < 0 ? 0 : 1][i]!;
      return { x: way.pts[i]!.x + way.nrm[i]!.x * t, y: way.pts[i]!.y + way.nrm[i]!.y * t };
    };
    let i = Math.max(0, n - Math.ceil(3 / STEP));
    while (i < n - 1 && toLine(avenue.pts, spot(i)) > KERB_OUT) i++;
    return nearest(spot(i)) * STEP;
  }) as [number, number];
  return { way, s: (a + b) / 2, side, half: Math.max(0.24, Math.min(0.8, Math.abs(a - b) / 2)) };
}

function build(roads: Roads, village: Village): Plan {
  const radius = islandRadius(village);
  // Past the corner, so the paving runs off the island's edge instead of stopping short of it.
  const avenue = wayOf([...roads.avenue, { x: radius + 0.6, y: radius + 0.6 }], "avenue", "rim", AVENUE_HALF, 5);
  avenue.half = [avenue.pts.map(() => KERB_OUT), avenue.pts.map(() => KERB_OUT)];

  const homes = new Map(village.workshops.filter((w) => !w.inForge).map((w) => [scatterIndexOf(w.plot), w]));
  const joined = new Set(roads.laneSlots.map((slot) => pathOf(slot).join));
  const bySlot = new Map<number, Way>();
  const parents = new Map<Way, number>();
  const ways: Way[] = roads.lanes.map((lane, i) => {
    const slot = roads.laneSlots[i]!;
    const { join } = pathOf(slot);
    const ends = typeof join === "number" ? "lane" : join === "avenue" ? "avenue" : "square";
    const line = ends === "square" ? intoSquare([...lane]) : lane;
    // A lane others join, or one that reaches the paving, is the wider one.
    const base = ends !== "lane" || joined.has(slot) ? 0.34 : 0.28;
    const way = wayOf(line, "lane", ends, base, 11 + i * 17.3, homes.has(slot) ? lane[0] : undefined);
    bySlot.set(slot, way);
    if (typeof join === "number") parents.set(way, join);
    return way;
  });
  // A house right by a road has no lane of its own, only the grass its people cross: that is drawn as its footpath.
  for (const [slot, home] of homes) {
    if (slot < 0 || pathOf(slot).join !== "none") continue;
    const door = { x: home.plot.x, y: home.plot.y + footprintOf(home).d / 2 };
    const link = roads.grass.find(([a]) => Math.abs(a.x - door.x) < 0.01 && Math.abs(a.y - door.y) < 0.5);
    if (link) ways.push(wayOf([door, { x: door.x, y: door.y + 0.5 }, link[1]], "path", toLine(avenue.pts, link[1]) < 0.5 ? "avenue" : "lane", 0.2, 401 + slot * 7, door));
  }
  for (const [a, b] of roads.footpaths) ways.push(wayOf([a, b], "path", "square", 0.22, 907));

  const mouths: Mouth[] = [];
  for (const way of ways) {
    const n = way.pts.length;
    if (way.ends === "avenue" || way.ends === "square") arrive(way, avenue);
    const paved = way.pts.findIndex((p) => onPaving(p));
    if (paved >= 0) way.stop = Math.min(way.stop, paved);
    const into = parents.get(way);
    const parent = into === undefined ? undefined : bySlot.get(into);
    way.into = parent;
    // A lane that only carries on from another's start needs no flare.
    if (parent && gap(way.pts[n - 1]!, parent.pts[0]!) > 0.6) {
      for (let i = Math.max(0, n - Math.ceil(4 / STEP)); i < n; i++) {
        // Widest at the other lane's edge, then in again, or the square end sticks out of its far side.
        const d = toLine(parent.pts, way.pts[i]!) - 0.34;
        swell(way, i, 0.26 * (d > 0 ? flare(d, 0.9) : Math.max(0, 1 + d / 0.34)));
      }
    }
    if (way.door) for (let i = 0; i * STEP < 1; i++) swell(way, i, (way.kind === "path" ? 0.16 : 0.22) * (1 - i * STEP) ** 1.4);
    if (way.ends === "avenue" && way.stop < n) mouths.push(mouthOf(way, avenue));
  }

  const cells = new Map<string, { x: number; y: number; half: number; way: Way }[]>();
  const rank = new Map<Way, number>();
  [avenue, ...ways].forEach((way, order) => {
    rank.set(way, order);
    way.pts.forEach((p, i) => {
      const key = `${Math.floor(p.x)},${Math.floor(p.y)}`;
      const held = cells.get(key) ?? [];
      cells.set(key, held);
      held.push({ x: p.x, y: p.y, half: Math.max(way.half[0][i]!, way.half[1][i]!), way });
    });
  });
  const clear = (p: TilePt, except: Way, before = false) => {
    const own = rank.get(except)!;
    let best = Infinity;
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (const q of cells.get(`${Math.floor(p.x) + i},${Math.floor(p.y) + j}`) ?? []) {
          if (q.way !== except && (!before || rank.get(q.way)! < own)) best = Math.min(best, Math.hypot(p.x - q.x, p.y - q.y) - q.half);
        }
      }
    }
    return best;
  };
  return { avenue, ways, mouths, radius, clear };
}

const cache = new WeakMap<Roads, Plan>();

/** Every road as it is drawn, shared by the baked ground and the wear laid over it. */
export function planOf(village: Village): Plan {
  const roads = roadsOf(village);
  let plan = cache.get(roads);
  if (!plan) cache.set(roads, (plan = build(roads, village)));
  return plan;
}

/** A spot on a lane's own ground: off the paving, and not already dressed by an earlier road. */
export const owned = (plan: Plan, p: TilePt, way: Way) => plan.clear(p, way, true) > 0 && !onPaving(p);
