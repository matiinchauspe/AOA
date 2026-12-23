import type { Village } from "../../model/village";
import { byLayout } from "./layoutKey";
import { riverFor, type Reach, type River } from "./river";
import { roadsOf, type Spot } from "./roads";

export interface Crossing {
  kind: "bridge" | "ford";
  /** Where it lands on each bank: `a` left of the current, `b` right of it. */
  a: Spot;
  b: Spot;
  /** Half its width. */
  half: number;
  /** The reach it crosses at, in the river's `line`. */
  index: number;
}

type Side = -1 | 1;

const DECK_HALF = { avenue: 0.95, lane: 0.6 };
const FORD_HALF = 0.55;
/** Dry ground a crossing takes on each bank. */
const LANDING = 0.35;
/** Closer than this along the water, two crossings read as one. */
const APART = 7;
/** How far a ford moves along the water to find it narrow. */
const NARROW_LOOK = 12;
const SAMPLE = 0.1;
/** What a walker keeps between their feet and the water. */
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

/** The point `off` past the water's edge at a reach. */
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

/** The stretches of a polyline that are under water, each from its last dry point to its next one. */
export function wetRuns(river: River, road: readonly Spot[], keep = 0): [Spot, Spot][] {
  const runs: [Spot, Spot][] = [];
  let dry: Spot | undefined;
  let start: Spot | undefined;
  for (let i = 1; i < road.length; i++) {
    const [a, b] = [road[i - 1]!, road[i]!];
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / SAMPLE));
    for (let k = i === 1 ? 0 : 1; k <= steps; k++) {
      const p = { x: a.x + ((b.x - a.x) * k) / steps, y: a.y + ((b.y - a.y) * k) / steps };
      if (river.gap(p) < keep) start ??= dry ?? p;
      else {
        if (start) runs.push([start, p]);
        start = undefined;
        dry = p;
      }
    }
  }
  return runs;
}

/** Roads cross on bridges and trails on fords; a trail that would reach the water near a crossing uses that one. */
export const crossingsOf = byLayout((village): Crossing[] => {
  const river = riverOf(village);
  const { line } = river;
  const roads = roadsOf(village);
  const out: Crossing[] = [];
  const near = (i: number) => out.some((c) => Math.abs(line[c.index]!.along - line[i]!.along) < APART);
  const bridge = (road: readonly Spot[], half: number) => {
    for (const [from, to] of wetRuns(river, road, LANDING)) {
      const [s, t] = [sideOf(line, from), sideOf(line, to)];
      const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
      if (s !== t) out.push({ kind: "bridge", a: s < 0 ? from : to, b: s < 0 ? to : from, half, index: nearestReach(line, mid) });
    }
  };
  bridge(roads.avenue, DECK_HALF.avenue);
  for (const lane of roads.lanes) bridge(lane, DECK_HALF.lane);
  const ford = (at: number) => {
    let index = at;
    for (let i = Math.max(0, at - NARROW_LOOK); i <= Math.min(line.length - 1, at + NARROW_LOOK); i++) if (line[i]!.half < line[index]!.half) index = i;
    if (!near(index)) out.push({ kind: "ford", a: bankAt(line, index, -1, LANDING), b: bankAt(line, index, 1, LANDING), half: FORD_HALF, index });
  };
  for (const trail of [...roads.grass, ...roads.trails, ...roads.footpaths]) {
    for (const [from, to] of wetRuns(river, trail)) if (sideOf(line, from) !== sideOf(line, to)) ford(nearestReach(line, { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }));
  }
  if (out.length === 0) ford(Math.floor(line.length / 2));
  return out;
});

/** From one reach to another along a bank, a pace at a time. */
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

/** What to walk between `a` and `b`, both dry, so the straight way's wet part goes round by the bank or over a crossing. */
export function dryWay(river: River, crossings: readonly Crossing[], a: Spot, b: Spot, depth = 0): Spot[] {
  const run = wetRuns(river, [a, b])[0];
  if (!run) return [];
  const { line } = river;
  const [from, to] = run;
  const [s, t] = [sideOf(line, from), sideOf(line, to)];
  const [i, j] = [nearestReach(line, from), nearestReach(line, to)];
  const rest = (p: Spot) => (depth < 6 ? dryWay(river, crossings, p, b, depth + 1) : []);
  if (s === t) return [...alongBank(river, s, i, j), to, ...rest(to)];
  const way = (c: Crossing) => Math.abs(c.index - i) + Math.abs(c.index - j);
  const over = crossings.reduce<Crossing | undefined>((best, c) => (!best || way(c) < way(best) ? c : best), undefined);
  if (!over) return [];
  const ends = s < 0 ? [over.a, over.b] : [over.b, over.a];
  return [...alongBank(river, s, i, over.index), ...ends, ...alongBank(river, t, over.index, j), to, ...rest(to)];
}

/** On a deck or its landings, where the water below is no matter. */
export function onCrossing(crossings: readonly Crossing[], p: Spot, pad = 0): boolean {
  return crossings.some(({ a, b, half }) => {
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const len = Math.hypot(dx, dy) || 1;
    const along = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len;
    const across = Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / len;
    return along > -pad && along < len + pad && across < half + pad;
  });
}
