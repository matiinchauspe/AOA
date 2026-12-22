import { scatterIndexOf } from "../../model/scatter";
import type { Village } from "../../model/village";
import type { Draw2D } from "./draw2d";
import { iso, TH, TW, type Pt } from "./iso";
import { pathOf } from "./paths";
import { roadsOf, type Spot } from "./roads";
import { wheel } from "./lanepaint";
import { KERB_OUT, owned, planOf, type Plan } from "./roadplan";
import { band, gap, rag, ribbon, STEP as SAMPLE, trim, type TilePt, type Way } from "./roadshapes";
import { offPaving, onPaving, stonesAlong } from "./squarepaving";
import { reliefOps, trace, type SurfaceOp } from "./surface";

export interface WornPath {
  kind: "lane" | "footpath" | "stones";
  /** The way's middle up to the paving, in iso pixels. */
  pts: Pt[];
  /** 0..1, how bare the earth is. */
  wear: number;
  /** A lane's trampled margin, bare middle, wheel lines and their lit lips. */
  halo?: Pt[][];
  bare?: Pt[][];
  ruts?: Pt[][];
  lips?: Pt[][];
  /** The ground's stones and grass, painted again over the earth. */
  stones?: SurfaceOp[];
}

/** Rounded, so a village that wore no further gives the painter the same item and it keeps what it drew. */
const STEP = 0.05;
const RUTS_FROM = 0.35;

type Layer = "halo" | "bare";

/** A straight edge the wear stops at: it keeps `off` tiles to the `n` side of `p`, over samples from `from` on. */
interface Edge {
  p: TilePt;
  n: TilePt;
  from: number;
  off: (layer: Layer) => number;
}

const haloHalf = (way: Way, i: number, side: -1 | 1, wear: number) => way.half[side < 0 ? 0 : 1][i]! * 1.05 + wear * (0.06 + 0.14 * rag(way, i, side, 8));
const bareHalf = (way: Way, i: number, side: -1 | 1, wear: number) => way.half[side < 0 ? 0 : 1][i]! * (0.36 + wear * 0.46) * (0.8 + 0.4 * rag(way, i, side, 9));

const nearest = (pts: readonly TilePt[], p: TilePt) => pts.reduce((best, q, i) => (gap(q, p) < gap(pts[best]!, p) ? i : best), 0);

/** The kerb, the Square's edge and the lanes it runs into: earth laid past one would cover stone, or lie twice. */
function edgesOf(plan: Plan, way: Way, wear: number): Edge[] {
  const out: Edge[] = [];
  const n = way.pts.length;
  const tail = (i: number) => Math.max(0, i - Math.ceil(3 / SAMPLE));
  const beside = (line: Way, q: number, i: number) => {
    const from = way.pts[Math.max(0, i - 7)]!;
    const [p, nrm] = [line.pts[q]!, line.nrm[q]!];
    const side: -1 | 1 = (from.x - p.x) * nrm.x + (from.y - p.y) * nrm.y < 0 ? -1 : 1;
    return { side, p, n: { x: nrm.x * side, y: nrm.y * side } };
  };
  if (way.ends === "avenue" && way.stop < n) {
    const { p, n: across } = beside(plan.avenue, nearest(plan.avenue.pts, way.pts[way.stop]!), way.stop);
    out.push({ p, n: across, from: tail(way.stop), off: () => KERB_OUT + 0.03 });
  }
  const into = way.into;
  if (!into) return out;
  const q = nearest(into.pts, way.pts[n - 1]!);
  // Only carrying on from the other's start: the two meet end to end.
  if (q > 0) {
    const { side, p, n: across } = beside(into, q, n - 1);
    out.push({ p, n: across, from: tail(n - 1), off: (layer) => (layer === "halo" ? haloHalf : bareHalf)(into, q, side, wear) });
  }
  return [...out, ...edgesOf(plan, into, wear).map((edge) => ({ ...edge, from: tail(n - 1) }))];
}

/** Loose flags lie this far past the Square's outline. */
const LOOSE_FLAGS = 0.3;

/** The Square's edge is round: earth is pushed out past it, and a piece wholly inside is dropped, lest it smear a crescent. */
const cutAt = (edges: readonly Edge[], layer: Layer) => (poly: TilePt[], i: number) => {
  if (poly.every((p) => onPaving(p, LOOSE_FLAGS))) return [];
  return edges.reduce((cut, { p, n, from, off }) => (i < from ? cut : trim(cut, -n.x, -n.y, -(n.x * p.x + n.y * p.y + off(layer)))), poly).map((p) => offPaving(p, LOOSE_FLAGS));
};

function worn(plan: Plan, way: Way, wear: number): WornPath {
  const to = way.pts.length - 1;
  const edges = edgesOf(plan, way, wear);
  const onBare = cutAt(edges, "bare");
  const ruts: Pt[][] = [];
  const lips: Pt[][] = [];
  if (wear >= RUTS_FROM) {
    const open = way.pts.map((p) => owned(plan, p, way));
    for (const side of [-1, 1] as const) {
      const { mid, worn } = wheel(way, side);
      const w = (i: number) => (open[i] ? (0.012 + wear * 0.014) * worn(i) : 0);
      ruts.push(...band(way, 0, to, (i) => mid(i) - w(i), (i) => mid(i) + w(i), plan.radius, onBare));
      lips.push(...band(way, 0, to, (i) => mid(i) + w(i), (i) => mid(i) + w(i) * 2.1, plan.radius, onBare));
    }
  }
  return {
    kind: "lane",
    pts: way.pts.slice(0, Math.min(way.stop, way.pts.length)).map((p) => iso(p.x, p.y)),
    wear,
    halo: ribbon(way, 0, to, (i, side) => haloHalf(way, i, side, wear), plan.radius, cutAt(edges, "halo")),
    bare: ribbon(way, 0, to, (i, side) => bareHalf(way, i, side, wear), plan.radius, onBare),
    ruts,
    lips,
  };
}

const cache = new WeakMap<Village, WornPath[]>();
/** The board hands a new village on every change, most of them no change of wear: the same wear keeps the same array, and its paint. */
const lastOf = new WeakMap<Plan, { levels: string; out: WornPath[] }>();

/** The avenue is paved and never wears. */
export function wornPaths(village: Village): WornPath[] {
  const held = cache.get(village);
  if (held) return held;
  const wear = village.memory?.wear ?? {};
  const roads = roadsOf(village);
  const onSlot = new Map<number, number>();
  let forge = 0;
  for (const w of village.workshops) {
    const worn = wear[w.project] ?? 0;
    if (worn <= 0) continue;
    if (w.inForge) {
      forge += worn;
      continue;
    }
    for (let slot: number | "avenue" | "square" | "none" = scatterIndexOf(w.plot); typeof slot === "number" && slot >= 0; slot = pathOf(slot).join) {
      onSlot.set(slot, (onSlot.get(slot) ?? 0) + worn);
    }
  }
  const level = (sum: number) => Math.round(Math.min(1, sum) / STEP) * STEP;
  const plan = planOf(village);
  const lanes = roads.laneSlots.map((slot) => level(onSlot.get(slot) ?? 0));
  const onForge = level(forge);
  const yard = village.workshops.some((w) => w.inForge);
  const levels = `${lanes.join()}|${onForge}|${yard}`;
  const last = lastOf.get(plan);
  if (last?.levels === levels) {
    cache.set(village, last.out);
    return last.out;
  }
  const out: WornPath[] = [];
  // The plan's first ways are the lanes, in the roads' own order.
  lanes.forEach((w, i) => {
    if (w > 0) out.push(worn(plan, plan.ways[i]!, w));
  });
  if (out.length > 0) out.push({ kind: "stones", pts: [], wear: 0, stones: reliefOps(plan, yard) });
  const step = roads.footpaths[0];
  if (step && onForge > 0) out.push({ kind: "footpath", pts: [step[0], step[1]].map((p) => iso(p.x, p.y)), wear: onForge });
  lastOf.set(plan, { levels, out });
  cache.set(village, out);
  return out;
}

/** Half the width in tiles of the way the feet keep polished. */
const TRODDEN_REACH = 0.38;

/** Stone does not turn to earth: the feet polish the flags along the way pale. */
function drawTrodden(ctx: Draw2D, [from, to]: readonly Pt[], wear: number): void {
  const tile = ([sx, sy]: Pt): Spot => ({ x: sx / TW + sy / TH, y: sy / TH - sx / TW });
  ctx.fillStyle = `rgba(250,238,208,${0.1 + wear * 0.22})`;
  ctx.beginPath();
  for (const stone of stonesAlong(tile(from!), tile(to!), TRODDEN_REACH)) {
    trace(ctx, stone);
    ctx.closePath();
  }
  ctx.fill();
}

function fillAll(ctx: Draw2D, polys: readonly (readonly Pt[])[], color: string): void {
  if (polys.length === 0) return;
  ctx.fillStyle = color;
  ctx.beginPath();
  for (const [first, ...rest] of polys) {
    ctx.moveTo(first![0], first![1]);
    for (const [x, y] of rest) ctx.lineTo(x, y);
    ctx.closePath();
  }
  ctx.fill();
}

export function drawWornPaths(ctx: Draw2D, paths: readonly WornPath[], lod: boolean): void {
  for (const { kind, pts, wear, halo = [], bare = [], ruts = [], lips = [], stones = [] } of paths) {
    if (kind === "stones") {
      if (!lod) for (const op of stones) if (op.op === "poly") fillAll(ctx, op.polys, op.fill);
      continue;
    }
    if (kind === "footpath") {
      drawTrodden(ctx, pts, wear);
      continue;
    }
    fillAll(ctx, halo, `rgba(163,130,80,${0.1 + wear * 0.4})`);
    fillAll(ctx, bare, `rgba(219,193,139,${0.1 + wear * 0.52})`);
    if (lod) continue;
    fillAll(ctx, ruts, `rgba(122,92,52,${0.2 + wear * 0.45})`);
    fillAll(ctx, lips, `rgba(244,232,196,${0.12 + wear * 0.28})`);
  }
}
