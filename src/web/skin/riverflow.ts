import type { Village } from "../../model/village";
import { noise } from "./colors";
import { crossingsOf, flowAt, onCrossing, riverOf } from "./crossings";
import type { Draw2D } from "./draw2d";
import { iso, type Pt } from "./iso";
import { islandRadius } from "./layout";
import { byLayout } from "./layoutKey";
import { treesOf, type Tree } from "./terrain";

const STRETCH = 9;
const STREAKS_PER_TILE = 4.5;
const TILES_PER_RIPPLE = 2.2;
/** Tiles a second where the river is as wide as `EVEN`; narrower water runs faster. */
const SPEED = 0.75;
const EVEN = 1.2;
const LIFE = 3.2;
const LONG = 0.42;
const FLECK = 0.12;
const PARTS = 5;
/** Kept off the banks, as a share of the half width. */
const REACH = 0.76;
const LANES = 13;
/** A narrows whitens the water below it. */
const NARROW = 0.78;
const FOAM_PER_REACH = 0.55;
const FADES = [0.2, 0.38, 0.56];

interface Course {
  /** In world pixels, one to a reach: its middle, and the way from there to the left bank. */
  middle: readonly Pt[];
  across: readonly Pt[];
  /** By reach and lane, false where a deck, a ford or a tree covers the water. */
  open: readonly boolean[];
  step: number;
}

interface Drift {
  /** In reaches. */
  at: number;
  lane: number;
  seed: number;
  life: number;
  speed: number;
}

export interface Streak extends Drift {
  long: number;
  foam: boolean;
}

export interface FlowStretch {
  course: Course;
  streaks: readonly Streak[];
  ripples: readonly Drift[];
  /** Points along it, close enough together that a view's margin round one covers all it draws. */
  reach: readonly Pt[];
}

function pointAt({ middle, across }: Course, at: number, lane: number): Pt {
  const i = Math.max(0, Math.min(middle.length - 2, Math.floor(at)));
  const f = at - i;
  const [m, n, a, b] = [middle[i]!, middle[i + 1]!, across[i]!, across[i + 1]!];
  return [m[0] + (n[0] - m[0]) * f + (a[0] + (b[0] - a[0]) * f) * lane, m[1] + (n[1] - m[1]) * f + (a[1] + (b[1] - a[1]) * f) * lane];
}

const laneOf = (lane: number) => Math.round(((lane + 1) / 2) * (LANES - 1));
const isOpen = ({ open, middle }: Course, at: number, lane: number) => at >= 0 && at < middle.length - 1 && open[Math.floor(at) * LANES + laneOf(lane)]! && open[Math.ceil(at) * LANES + laneOf(lane)]!;

function phaseOf({ seed, life }: Drift, seconds: number) {
  const turn = seconds / life + noise(seed);
  // Kept small, or the clock's own size eats the noise's decimals.
  return { cycle: Math.floor(turn) % 997, age: turn - Math.floor(turn) };
}

/** Where a streak is at a moment, from tail to head: only the part nothing covers, so it slips under a deck. */
export function streakAt({ course }: FlowStretch, streak: Streak, seconds: number): { cycle: number; line: Pt[]; head: Pt; fade: number } | undefined {
  const { cycle, age } = phaseOf(streak, seconds);
  const lane = Math.max(-REACH, Math.min(REACH, streak.lane + (noise(streak.seed + cycle * 1.9) - 0.5) * (streak.foam ? 0.2 : 0.9)));
  const head = streak.at + (streak.speed * streak.life * (age - (streak.foam ? 0.1 : 0.5))) / course.step;
  const back = streak.long / course.step;
  const line: Pt[] = [];
  for (let k = PARTS; k >= 0; k--) {
    const at = head - (back * k) / PARTS;
    if (isOpen(course, at, lane)) line.push(pointAt(course, at, lane));
    else if (line.length > 0) break;
  }
  if (line.length < 2) return undefined;
  return { cycle, line, head: pointAt(course, head, lane), fade: streak.foam ? Math.min(1, age * 8) * (1 - age) : Math.min(1, Math.sin(age * Math.PI) * 1.6) };
}

export function rippleAt({ course }: FlowStretch, ripple: Drift, seconds: number): { at: Pt; age: number } | undefined {
  const { cycle, age } = phaseOf(ripple, seconds);
  const lane = ripple.lane * noise(ripple.seed + cycle * 2.3);
  const at = ripple.at + (ripple.speed * ripple.life * (age - 0.5)) / course.step;
  return isOpen(course, at, lane) ? { at: pointAt(course, at, lane), age } : undefined;
}

/** The crown over a point of water, as `treeBody` draws it. */
function underCrown(trees: readonly Tree[], [x, y]: Pt): boolean {
  return trees.some((t) => {
    const [px, py] = iso(t.x, t.y);
    return Math.abs(x - px) < 26 * t.size && y < py + 3 && y > py - 58 * t.size;
  });
}

export const riverFlowOf = byLayout((village): FlowStretch[] => {
  const R = islandRadius(village) - 0.1;
  const all = riverOf(village).line;
  const crossings = crossingsOf(village);
  const inside = all.map((r) => Math.max(Math.abs(r.x), Math.abs(r.y)) < R + r.half);
  const line = all.slice(inside.indexOf(true), inside.lastIndexOf(true) + 1);
  if (line.length < 8) return [];
  const step = line[1]!.along - line[0]!.along;
  const middle = line.map((r) => iso(r.x, r.y));
  const sides = line.map((r, i) => {
    const flow = flowAt(line, i);
    return { x: flow.y * r.half, y: -flow.x * r.half };
  });
  // Far trees cannot reach the water, and there are thousands of them.
  const trees = treesOf(village).filter((t) => riverOf(village).gap(t) < 5);
  const open = line.flatMap((r, i) =>
    Array.from({ length: LANES }, (_, k) => {
      const lane = (k / (LANES - 1)) * 2 - 1;
      const p = { x: r.x + sides[i]!.x * lane, y: r.y + sides[i]!.y * lane };
      return Math.max(Math.abs(p.x), Math.abs(p.y)) < R && riverOf(village).gap(p) < 0.05 && !onCrossing(crossings, p, 0.14) && !underCrown(trees, iso(p.x, p.y));
    }),
  );
  const course: Course = { middle, across: sides.map((s) => iso(s.x, s.y)), open, step };
  const paceAt = (at: number) => SPEED * Math.min(1.6, Math.max(0.7, EVEN / line[Math.floor(at)]!.half));
  const per = Math.round(STRETCH / step);
  const stretches: FlowStretch[] = [];
  for (let from = 0; from < line.length - 1; from += per) {
    const to = Math.min(line.length - 1, from + per);
    const tiles = (to - from) * step;
    const drift = (k: number, salt: number, life: number): Drift => {
      const seed = from * 13.7 + k * 3.1 + salt;
      const at = from + noise(seed * 1.7) * (to - from);
      return { at, lane: noise(seed * 2.9) * 2 - 1, seed, life: life * (0.8 + noise(seed * 4.3) * 0.5), speed: paceAt(at) * (0.8 + noise(seed * 5.3) * 0.5) };
    };
    const streaks: Streak[] = Array.from({ length: Math.round(tiles * STREAKS_PER_TILE) }, (_, k) => {
      const d = drift(k, 0, LIFE);
      return { ...d, lane: d.lane * REACH, long: (LONG * (0.6 + noise(d.seed * 6.1)) * d.speed) / SPEED, foam: false };
    });
    for (let i = from; i < to; i++) {
      if (line[i]!.half > NARROW || noise(i * 9.1) > FOAM_PER_REACH) continue;
      const d = drift(i, 71, 1.6);
      streaks.push({ ...d, at: i, lane: (noise(i * 3.7) < 0.5 ? -1 : 1) * (0.45 + noise(i * 7.3) * 0.3), long: FLECK, foam: true });
    }
    const ripples = Array.from({ length: Math.round(tiles / TILES_PER_RIPPLE) }, (_, k) => drift(k, 31, 3.8)).filter((r) => line[Math.floor(r.at)]!.half > NARROW).map((r) => ({ ...r, lane: r.lane * 0.6, speed: r.speed * 0.8 }));
    const spare = Math.round(2.2 / step);
    const reach: Pt[] = [];
    for (let i = Math.max(0, from - spare); i < Math.min(line.length, to + spare + 4); i += 4) reach.push(middle[i]!);
    stretches.push({ course, streaks, ripples, reach });
  }
  return stretches;
});

/** One path to a tone, since each stroke is a draw of its own. */
export function drawFlow(ctx: Draw2D, flow: FlowStretch, seconds: number, night: number) {
  const dim = 1 - night * 0.5;
  const lines: Pt[][][] = FADES.map(() => []);
  const foam: Pt[][] = [];
  for (const streak of flow.streaks) {
    const now = streakAt(flow, streak, seconds);
    if (!now || now.fade < 0.12) continue;
    if (streak.foam) foam.push(now.line);
    else lines[Math.min(FADES.length - 1, Math.floor(now.fade * FADES.length))]!.push(now.line);
  }
  const strokeAll = (group: readonly Pt[][], color: string, width: number) => {
    if (group.length === 0) return;
    ctx.beginPath();
    for (const pts of group) pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  };
  ctx.lineCap = "round";
  lines.forEach((group, i) => strokeAll(group, `rgba(225,242,250,${(FADES[i]! * dim).toFixed(3)})`, 1.3));
  strokeAll(foam, `rgba(240,248,250,${(0.6 * dim).toFixed(3)})`, 1.9);
  ctx.lineWidth = 1;
  for (const ripple of flow.ripples) {
    const now = rippleAt(flow, ripple, seconds);
    if (!now) continue;
    ctx.strokeStyle = `rgba(235,248,255,${((1 - now.age) * 0.5 * dim).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(now.at[0], now.at[1], 2 + now.age * 9, 1 + now.age * 4.5, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
}
