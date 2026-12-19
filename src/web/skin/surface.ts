import type { Village } from "../../model/village";
import { noise } from "./colors";
import { iso, type Pt } from "./iso";
import { FORGE_YARD, SQUARE_HALF } from "./layout";
import { roadsOf, type Roads, type Spot } from "./roads";
import { sitesOf, trailStart, type Site } from "./sites";

type Ctx = CanvasRenderingContext2D;

/** World pixels: what the camera can see, plus a margin so a stone on the edge is not clipped. */
export interface Viewport {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

type Class = "trail" | "path" | "lane" | "avenue";

const LOOK: Record<Class, { width: number; fill: string; verge: number }> = {
  trail: { width: 6, fill: "rgba(178,150,104,.55)", verge: 9 },
  path: { width: 9, fill: "#c4a877", verge: 12 },
  lane: { width: 17, fill: "#bfa06a", verge: 18 },
  avenue: { width: 36, fill: "#9a9284", verge: 20 },
};

const STONE_STEP = 4.4;
const TONES = ["#b2a893", "#a89e8a", "#bbb19c", "#a0957f"] as const;
const TONE_CUTS = [0.3, 0.6, 0.85];
const COBBLE_TONES = ["#aea48f", "#a49a86", "#b7ad98"] as const;
const CELL = 0.25;
const ORDER: readonly Class[] = ["trail", "path", "lane", "avenue"];

export interface Road {
  kind: Class;
  pts: Pt[];
  box: Viewport;
}

/** Flat [x, y, rx, ry] runs, one set per road class so a smaller road's wear sits under a larger road. */
interface Wear {
  grass: number[];
  dirt: number[];
  dark: number[];
  light: number[];
  puddles: number[];
  sheen: number[];
  flags: number[];
}

interface Net {
  roads: Record<Class, Road[]>;
  wear: Record<Class, Wear>;
  ruts: Road[];
  curbs: Road[];
  gutters: Road[];
  cobbles: number[][];
  ends: Record<"trail" | "path", number[]>;
}

const toneOf = (v: number) => TONE_CUTS.filter((cut) => v >= cut).length;

export function offsetLine(line: readonly Pt[], d: number): Pt[] {
  return line.map((p, i) => {
    const a = line[Math.max(0, i - 1)]!;
    const b = line[Math.min(line.length - 1, i + 1)]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [p[0] - ((b[1] - a[1]) / len) * d, p[1] + ((b[0] - a[0]) / len) * d];
  });
}

export function walkLine(line: readonly Pt[], step: number, fn: (x: number, y: number, nx: number, ny: number) => void): void {
  let carried = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i]!;
    const b = line[i + 1]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!len) continue;
    const nx = -(b[1] - a[1]) / len;
    const ny = (b[0] - a[0]) / len;
    while (carried < len) {
      const t = carried / len;
      fn(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, nx, ny);
      carried += step;
    }
    carried -= len;
  }
}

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

export function cobble(line: readonly Pt[], half: number): number[][] {
  const runs: number[][] = COBBLE_TONES.map(() => []);
  walkLine(line, STONE_STEP, (x, y, nx, ny) => {
    const row = Math.round(x * 0.37 + y * 0.21);
    for (let k = -4; k <= 4; k++) {
      const o = k * STONE_STEP + (row % 2 ? STONE_STEP / 2 : 0) + (noise(x * 0.13 + k) - 0.5) * 1.6;
      if (Math.abs(o) > half) continue;
      // Slid along the road too, or the stones line up in rows that read as rails at close zoom.
      const along = (noise(x * 0.29 + y * 0.17 + k * 1.3) - 0.5) * 2.4;
      const v = noise(x * 0.7 + y * 0.3 + k);
      runs[v < 0.33 ? 0 : v < 0.66 ? 1 : 2]!.push(x + nx * o + ny * along, y + ny * o - nx * along);
    }
  });
  return runs;
}

const boxOf = (pts: readonly Pt[], pad: number): Viewport => {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { x0: Math.min(...xs) - pad, y0: Math.min(...ys) - pad, x1: Math.max(...xs) + pad, y1: Math.max(...ys) + pad };
};

const road = (kind: Class, pts: Pt[]): Road => ({ kind, pts, box: boxOf(pts, LOOK[kind].width + LOOK[kind].verge) });

function build(roads: Roads, sites: Map<string, Site>): Net {
  const lines: Road[] = [];
  for (const [a, b] of roads.trails) {
    const start = trailStart(a, b, sites);
    if (start) lines.push(road("trail", [start, b].map((p) => iso(p.x, p.y))));
  }
  for (const [a, b] of roads.footpaths) lines.push(road("path", [a, b].map((p) => iso(p.x, p.y))));
  for (const lane of roads.lanes) lines.push(road("lane", lane.map((p) => iso(p.x, p.y))));
  const avenue = road("avenue", roads.avenue.map((p) => iso(p.x, p.y)));
  lines.push(avenue);

  let n = 1;
  const rnd = () => noise(n++);
  const blank = (): Wear => ({ grass: [], dirt: [], dark: [], light: [], puddles: [], sheen: [], flags: [] });
  const net: Net = {
    roads: { trail: [], path: [], lane: [], avenue: [] },
    wear: { trail: blank(), path: blank(), lane: blank(), avenue: blank() },
    ruts: [],
    curbs: [],
    gutters: [],
    cobbles: cobble(avenue.pts, LOOK.avenue.width / 2 - 3.5),
    ends: { trail: [], path: [] },
  };
  for (const line of lines) {
    const { kind, pts } = line;
    net.roads[kind].push(line);
    const wear = net.wear[kind];
    const { width } = LOOK[kind];
    const wide = kind === "lane" || kind === "avenue";
    walkLine(pts, wide ? 6 : 9, (x, y, nx, ny) => {
      const side = (rnd() < 0.5 ? -1 : 1) * (width / 2 + 0.5 + rnd() * 2.5);
      (rnd() < 0.6 ? wear.grass : wear.dirt).push(x + nx * side, y + ny * side, 1.8 + rnd() * 2.4, 1 + rnd());
      if (rnd() >= 0.5 || kind === "avenue") return;
      // Across the road along its normal, not in screen x, or a diagonal road strings them into a line.
      const across = (rnd() - 0.5) * width * 0.75;
      const along = (rnd() - 0.5) * 4;
      (rnd() < 0.5 ? wear.dark : wear.light).push(x + nx * across + ny * along, y + ny * across - nx * along, 0.7 + rnd() * 0.8, 0.5 + rnd() * 0.4);
    });
    if (wide) walkLine(pts, 150, (x, y) => {
      if (rnd() >= 0.4) return;
      const r = 6 + rnd() * 5;
      wear.puddles.push(x, y, r);
      wear.sheen.push(x - r * 0.25, y - 1, r * 0.45, r * 0.15);
    });
    if (kind === "path") {
      let placed = 0;
      walkLine(pts, 13, (x, y) => {
        if (placed++ < 4) wear.flags.push(x, y);
      });
    }
    if (kind === "lane") for (const side of [-4, 4]) net.ruts.push(road("lane", offsetLine(pts, side)));
    if ((kind === "trail" || kind === "path") && pts.length > 1) net.ends[kind].push(...pts[pts.length - 1]!);
  }
  for (const side of [-LOOK.avenue.width / 2 + 1.4, LOOK.avenue.width / 2 - 1.4]) {
    net.curbs.push(road("avenue", offsetLine(avenue.pts, side)));
    net.gutters.push(road("avenue", offsetLine(avenue.pts, side + (side < 0 ? -1.4 : 1.4))));
  }
  return net;
}

const cache = new WeakMap<Roads, Net>();

function netOf(roads: Roads, sites: Map<string, Site>): Net {
  let net = cache.get(roads);
  if (!net) cache.set(roads, (net = build(roads, sites)));
  return net;
}

const squareStones = pave(-SQUARE_HALF, -SQUARE_HALF, SQUARE_HALF * 2, SQUARE_HALF * 2);
const yardStones = pave(FORGE_YARD.x0, FORGE_YARD.y0, FORGE_YARD.x1 - FORGE_YARD.x0, FORGE_YARD.y1 - FORGE_YARD.y0);

export type SurfaceOp =
  | { op: "stroke"; roads: readonly Road[]; width: number; color: string; dash: readonly number[] }
  /** Stride 2 reads centres, 3 adds a radius, 4 adds both radii. */
  | { op: "stamp"; runs: readonly (readonly number[])[]; stride: 2 | 3 | 4; fill: string; rx: number; ry: number; dx: number; dy: number }
  | { op: "plot"; x0: number; y0: number; x1: number; y1: number; fill: string };

const strokeOp = (roads: readonly Road[], width: number, color: string, dash: readonly number[] = []): SurfaceOp => ({ op: "stroke", roads, width, color, dash });
const stampOp = (runs: readonly (readonly number[])[], stride: 2 | 3 | 4, fill: string, rx: number, ry: number, dx = 0, dy = 0): SurfaceOp => ({ op: "stamp", runs, stride, fill, rx, ry, dx, dy });
const plotOp = (x0: number, y0: number, x1: number, y1: number, fill: string): SurfaceOp => ({ op: "plot", x0, y0, x1, y1, fill });

function stonesOps(runs: readonly number[][], lod: boolean): SurfaceOp[] {
  return [
    ...(lod ? [] : [stampOp(runs, 2, "rgba(55,45,32,.22)", 6.3, 3.2, 0, 0.7)]),
    ...runs.map((run, t) => stampOp([run], 2, TONES[t]!, 5.9, 2.9)),
    ...(lod ? [] : [stampOp(runs, 2, "rgba(255,255,240,.1)", 2.6, 1.1, -1.3, -0.8)]),
  ];
}

function wearOps(wear: Wear): SurfaceOp[] {
  return [
    stampOp([wear.grass], 4, "rgba(92,125,55,.55)", 0, 0),
    stampOp([wear.dirt], 4, "rgba(160,130,85,.45)", 0, 0),
    stampOp([wear.dark], 4, "#a89068", 0, 0),
    stampOp([wear.light], 4, "#e6d6ae", 0, 0),
    stampOp([wear.puddles], 3, "rgba(85,110,125,.55)", 0, 0),
    stampOp([wear.sheen], 4, "rgba(200,225,240,.45)", 0, 0),
    stampOp([wear.flags], 2, "rgba(50,42,32,.35)", 4.6, 2.3, 0, 0.8),
    stampOp([wear.flags], 2, "#b7ad9a", 4.3, 2.1),
    stampOp([wear.flags], 2, "rgba(255,255,240,.2)", 1.8, 0.8, -1, -0.6),
  ];
}

function roadOps(net: Net, lod: boolean): SurfaceOp[] {
  const ops: SurfaceOp[] = [];
  const byKind = net.roads;
  for (const kind of ORDER) ops.push(strokeOp(byKind[kind], LOOK[kind].width + LOOK[kind].verge, "rgba(70,85,35,.07)"));
  for (const kind of ORDER) ops.push(strokeOp(byKind[kind], LOOK[kind].width + LOOK[kind].verge * 0.5, "rgba(95,90,45,.12)"));
  for (const kind of ORDER) {
    const roads = byKind[kind];
    const { width, fill } = LOOK[kind];
    if (kind === "trail") ops.push(strokeOp(roads, width, fill, [10, 5]));
    else {
      if (kind !== "avenue") ops.push(strokeOp(roads, width + 3, fill.startsWith("#") ? `${fill}66` : fill));
      ops.push(strokeOp(roads, width, fill));
    }
    if (kind === "path") ops.push(strokeOp(roads, width * 0.45, "rgba(225,205,160,.35)"));
    if (kind === "lane") {
      ops.push(strokeOp(roads, width * 0.5, "rgba(225,205,160,.28)"));
      if (!lod) ops.push(strokeOp(net.ruts, 1.5, "rgba(110,85,48,.38)"));
    }
    if (kind === "avenue") {
      ops.push(strokeOp(roads, width, "#847c6e"));
      if (!lod) ops.push(stampOp(net.cobbles, 2, "rgba(40,34,26,.25)", 2.4, 1.3, 0, 0.5));
      net.cobbles.forEach((run, t) => ops.push(stampOp([run], 2, COBBLE_TONES[t]!, 2.2, 1.2)));
      if (!lod) ops.push(stampOp(net.cobbles, 2, "rgba(255,255,240,.12)", 1, 0.45, -0.7, -0.45));
      ops.push(strokeOp(net.curbs, 3.2, "#c8bea9"));
      ops.push(strokeOp(net.gutters, 1.2, "rgba(60,50,38,.3)"));
    }
    if (!lod) ops.push(...wearOps(net.wear[kind]));
  }
  for (const kind of ["trail", "path"] as const) {
    const { width, fill } = LOOK[kind];
    ops.push(stampOp([net.ends[kind]], 2, fill, width * 0.9, width * 0.45));
  }
  return ops;
}

const opsCache = new WeakMap<Net, SurfaceOp[][]>();

/** The same village and `lod` return the same array, so an engine can rebuild geometry only when it changes. */
export function surfaceOps(village: Village, lod: boolean): readonly SurfaceOp[] {
  const net = netOf(roadsOf(village), sitesOf(village));
  const yard = village.workshops.some((w) => w.inForge);
  const cached = opsCache.get(net) ?? [];
  opsCache.set(net, cached);
  const slot = (lod ? 2 : 0) + (yard ? 1 : 0);
  if (cached[slot]) return cached[slot];
  const near = SQUARE_HALF + 0.25;
  const ops = [
    ...roadOps(net, lod),
    plotOp(-near, -near, near, near, "#7d7262"),
    plotOp(-SQUARE_HALF, -SQUARE_HALF, SQUARE_HALF, SQUARE_HALF, "#7f7564"),
    ...stonesOps(squareStones, lod),
    ...(yard ? [plotOp(FORGE_YARD.x0, FORGE_YARD.y0, FORGE_YARD.x1, FORGE_YARD.y1, "#62584a"), ...stonesOps(yardStones, lod)] : []),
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

const seen = (box: Viewport, at: Viewport) => box.x1 > at.x0 && box.x0 < at.x1 && box.y1 > at.y0 && box.y0 < at.y1;

function paintOp(ctx: Ctx, op: SurfaceOp, at: Viewport) {
  ctx.beginPath();
  if (op.op === "stroke") {
    for (const { pts, box } of op.roads) if (seen(box, at)) trace(ctx, pts);
    ctx.setLineDash(op.dash as number[]);
    ctx.strokeStyle = op.color;
    ctx.lineWidth = op.width;
    ctx.stroke();
    if (op.dash.length > 0) ctx.setLineDash([]);
    return;
  }
  if (op.op === "plot") {
    plotCorners(op).forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = op.fill;
    ctx.fill();
    return;
  }
  const { stride, rx, ry, dx, dy } = op;
  for (const run of op.runs) {
    for (let i = 0; i < run.length; i += stride) {
      const x = run[i]!;
      const y = run[i + 1]!;
      if (x < at.x0 || x > at.x1 || y < at.y0 || y > at.y1) continue;
      const w = stride === 2 ? rx : run[i + 2]!;
      const h = stride === 4 ? run[i + 3]! : stride === 3 ? w * 0.42 : ry;
      ctx.moveTo(x + dx + w, y + dy);
      ctx.ellipse(x + dx, y + dy, w, h, 0, 0, Math.PI * 2);
    }
  }
  ctx.fillStyle = op.fill;
  ctx.fill();
}

/** Roads, the cobbled Square and the Forge's yard, drawn live so they stay sharp at any zoom. */
export function drawSurface(ctx: Ctx, village: Village, at: Viewport, lod: boolean): void {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const op of surfaceOps(village, lod)) paintOp(ctx, op, at);
}
