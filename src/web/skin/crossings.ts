import { extraSite, pocketsFor } from "../../model/pockets";
import type { Village } from "../../model/village";
import { byLayout } from "./layoutKey";
import { nearestOn } from "./paths";
import { riverFor, type Reach, type River } from "./river";
import { roadsOf, type Spot } from "./roads";

export interface Crossing {
  kind: "bridge" | "ford";
  /** Where it lands on each bank: `a` left of the current, `b` right of it, unless it lands back on the `same` one. */
  a: Spot;
  b: Spot;
  same?: boolean;
  path: readonly Spot[];
  half: number;
  index: number;
}

type Side = -1 | 1;

const DECK_HALF = { avenue: 0.95, lane: 0.6 };
const FORD_HALF = 0.55;
const LANDING = 0.35;
const AT_HAND = 4;
/** Closer than this along the water a ford is dropped, and its trail takes the crossing already there. */
const APART = 7;
const NARROW_LOOK = 12;
/** The ground a quarry's rocks hide: they stand on its far side and rise straight up the screen. */
const ROCKS_HIDE = { aside: 3.1, near: -0.5, far: 5.5 };
const EXTRA_QUARRIES = 8;
const SAMPLE = 0.1;
const FOOTING = 0.3;
const PACE = 3;

export const riverOf = (village: Village): River => riverFor(village.world);

export function nearestReach(line: readonly Reach[], p: Spot): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < line.length; i++) {
    const d = Math.hypot(line[i]!.x - p.x, line[i]!.y - p.y) - line[i]!.half;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

export function flowAt(line: readonly Reach[], i: number): Spot {
  const a = line[Math.max(0, i - 2)]!;
  const b = line[Math.min(line.length - 1, i + 2)]!;
  const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: (b.x - a.x) / d, y: (b.y - a.y) / d };
}

export function bankAt(line: readonly Reach[], i: number, side: Side, off: number): Spot {
  const at = line[Math.max(0, Math.min(line.length - 1, i))]!;
  const flow = flowAt(line, i);
  return { x: at.x - flow.y * side * (at.half + off), y: at.y + flow.x * side * (at.half + off) };
}

export function sideOf(line: readonly Reach[], p: Spot): Side {
  const i = nearestReach(line, p);
  const flow = flowAt(line, i);
  return flow.x * (p.y - line[i]!.y) - flow.y * (p.x - line[i]!.x) < 0 ? -1 : 1;
}

/** Each run includes the dry point on either side, so its ends tell which banks it joins. */
export function wetRuns(river: River, road: readonly Spot[], keep = 0): Spot[][] {
  const runs: Spot[][] = [];
  let dry: Spot | undefined;
  let run: Spot[] | undefined;
  for (let i = 1; i < road.length; i++) {
    const [a, b] = [road[i - 1]!, road[i]!];
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / SAMPLE));
    const pace = Math.hypot(b.x - a.x, b.y - a.y) / steps;
    for (let k = i === 1 ? 0 : 1; k <= steps; k++) {
      const p = { x: a.x + ((b.x - a.x) * k) / steps, y: a.y + ((b.y - a.y) * k) / steps };
      const gap = river.gap(p);
      if (gap < keep) {
        run ??= [dry ?? p];
        if (k === steps) run.push(p);
      } else {
        if (run) runs.push([...run, p]);
        run = undefined;
        dry = p;
        // Nothing nearer than the water's edge can be wet.
        const skip = pace > 0 ? Math.floor((gap - keep) / pace) : 0;
        if (k + skip > steps) dry = b;
        k += Math.max(0, skip - 1);
      }
    }
  }
  return runs;
}

/** Counts the quarries still to open too, so a ford stays put when one does. */
function rocksHide(world: number): (p: Spot) => boolean {
  const extras = (["quarry", "gold"] as const).flatMap((kind) => Array.from({ length: EXTRA_QUARRIES }, (_, k) => extraSite(kind, k, world)));
  const quarries = [...pocketsFor(world).filter((p) => p.kind === "quarry" || p.kind === "gold"), ...extras];
  return (p) =>
    quarries.some(({ at }) => {
      const [dx, dy] = [p.x - at.x, p.y - at.y];
      const back = -(dx + dy) * Math.SQRT1_2;
      return Math.abs(dx - dy) * Math.SQRT1_2 < ROCKS_HIDE.aside && back > ROCKS_HIDE.near && back < ROCKS_HIDE.far;
    });
}

export const crossingsOf = byLayout((village): Crossing[] => {
  const river = riverOf(village);
  const { line } = river;
  const roads = roadsOf(village);
  const hidden = rocksHide(village.world);
  const out: Crossing[] = [];
  const near = (i: number) => out.some((c) => Math.abs(line[c.index]!.along - line[i]!.along) < APART);
  const bridge = (road: readonly Spot[], half: number) => {
    for (const path of wetRuns(river, road, LANDING)) {
      if (wetRuns(river, path).length === 0) continue;
      const [from, to] = [path[0]!, path.at(-1)!];
      const [s, t] = [sideOf(line, from), sideOf(line, to)];
      const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
      if (s > 0) path.reverse();
      out.push({ kind: "bridge", a: path[0]!, b: path.at(-1)!, path, half, index: nearestReach(line, mid), ...(s === t && { same: true }) });
    }
  };
  bridge(roads.avenue, DECK_HALF.avenue);
  for (const lane of roads.lanes) bridge(lane, DECK_HALF.lane);
  const ford = (at: number) => {
    const banks = (i: number) => [bankAt(line, i, -1, LANDING), bankAt(line, i, 1, LANDING)] as const;
    const seen = (i: number) => ![...banks(i), line[i]!].some(hidden);
    let index: number | undefined;
    for (let i = Math.max(0, at - NARROW_LOOK); i <= Math.min(line.length - 1, at + NARROW_LOOK); i++) if (seen(i) && (index === undefined || line[i]!.half < line[index]!.half)) index = i;
    index ??= at;
    const [a, b] = banks(index);
    if (!near(index)) out.push({ kind: "ford", a, b, path: [a, b], half: FORD_HALF, index });
  };
  for (const trail of [...roads.grass, ...roads.trails, ...roads.footpaths]) {
    for (const run of wetRuns(river, trail)) {
      const [from, to] = [run[0]!, run.at(-1)!];
      if (sideOf(line, from) !== sideOf(line, to)) ford(nearestReach(line, { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }));
    }
  }
  if (out.every((c) => c.same)) ford(Math.floor(line.length / 2));
  return out;
});

function alongBank(river: River, side: Side, from: number, to: number): Spot[] {
  const out: Spot[] = [];
  const dir = to < from ? -1 : 1;
  for (let i = from; dir * (to - i) >= 0; i += dir * PACE) {
    const p = bankAt(river.line, i, side, FOOTING);
    // Inside a tight bend the offset folds over itself, and the fold lies in the water.
    if (river.gap(p) >= FOOTING * 0.6) out.push(p);
  }
  return out;
}

/** Both ends must be dry: `wetRuns` drops a run that never comes out of the water. */
export function dryWay(river: River, crossings: readonly Crossing[], a: Spot, b: Spot, depth = 0): Spot[] {
  const run = wetRuns(river, [a, b])[0];
  if (!run) return [];
  const { line } = river;
  const [from, to] = [run[0]!, run.at(-1)!];
  const [s, t] = [sideOf(line, from), sideOf(line, to)];
  const [i, j] = [nearestReach(line, from), nearestReach(line, to)];
  const rest = (p: Spot) => (depth < 6 ? dryWay(river, crossings, p, b, depth + 1) : []);
  if (s === t) return [...alongBank(river, s, i, j), to, ...rest(to)];
  const way = (c: Crossing) => Math.abs(c.index - i) + Math.abs(c.index - j);
  const over = crossings.reduce<Crossing | undefined>((best, c) => (!c.same && (!best || way(c) < way(best)) ? c : best), undefined);
  if (!over) return [];
  const ends = s < 0 ? over.path : [...over.path].reverse();
  const beside = (k: number) => Math.abs(k - over.index) <= AT_HAND;
  return [...(beside(i) ? [] : alongBank(river, s, i, over.index)), ...ends, ...(beside(j) ? [] : alongBank(river, t, over.index, j)), to, ...rest(to)];
}

export function onCrossing(crossings: readonly Crossing[], p: Spot, pad = 0): boolean {
  return crossings.some(({ path, half }) => {
    const q = nearestOn(path, p);
    return Math.hypot(p.x - q.x, p.y - q.y) < half + pad;
  });
}
