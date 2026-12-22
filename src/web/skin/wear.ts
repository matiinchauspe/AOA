import { scatterIndexOf } from "../../model/scatter";
import type { Village } from "../../model/village";
import type { Draw2D } from "./draw2d";
import { iso, TH, TW, type Pt } from "./iso";
import { pathOf } from "./paths";
import { roadsOf, type Spot } from "./roads";
import { planOf, type Plan } from "./roadplan";
import { band, rag, ribbon, type Way } from "./roadshapes";
import { stonesAlong } from "./squarepaving";
import { trace } from "./surface";

export interface WornPath {
  kind: "lane" | "footpath";
  /** The way's middle up to the paving, in iso pixels. */
  pts: Pt[];
  /** 0..1, how bare the earth is. */
  wear: number;
  /** A lane's trampled margin, bare middle, wheel lines and their lit lips. */
  halo?: Pt[][];
  bare?: Pt[][];
  ruts?: Pt[][];
  lips?: Pt[][];
}

/** Rounded, so a village that wore no further gives the painter the same item and it keeps what it drew. */
const STEP = 0.05;
const RUTS_FROM = 0.35;

function worn(plan: Plan, way: Way, wear: number): WornPath {
  const half = (i: number, side: number) => way.half[side < 0 ? 0 : 1][i]!;
  const to = Math.min(way.stop, way.pts.length) - 1;
  const rut = 0.018 + wear * 0.024;
  const ruts: Pt[][] = [];
  const lips: Pt[][] = [];
  if (wear >= RUTS_FROM) {
    for (const side of [-0.17, 0.17]) {
      ruts.push(...band(way, 3, to, (i) => side - rut, (i) => side + rut, plan.radius));
      lips.push(...band(way, 3, to, (i) => side + rut, (i) => side + rut * 2.1, plan.radius));
    }
  }
  return {
    kind: "lane",
    pts: way.pts.slice(0, to + 1).map((p) => iso(p.x, p.y)),
    wear,
    halo: ribbon(way, 0, to, (i, side) => half(i, side) * 1.05 + wear * (0.06 + 0.14 * rag(way, i, side, 8)), plan.radius),
    bare: ribbon(way, 0, to, (i, side) => half(i, side) * (0.36 + wear * 0.46) * (0.8 + 0.4 * rag(way, i, side, 9)), plan.radius),
    ruts,
    lips,
  };
}

const cache = new WeakMap<Village, WornPath[]>();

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
  const out: WornPath[] = [];
  // The plan's first ways are the lanes, in the roads' own order.
  const plan = planOf(village);
  roads.laneSlots.forEach((slot, i) => {
    const w = level(onSlot.get(slot) ?? 0);
    if (w > 0) out.push(worn(plan, plan.ways[i]!, w));
  });
  const step = roads.footpaths[0];
  if (step && level(forge) > 0) out.push({ kind: "footpath", pts: [step[0], step[1]].map((p) => iso(p.x, p.y)), wear: level(forge) });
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
  for (const { kind, pts, wear, halo = [], bare = [], ruts = [], lips = [] } of paths) {
    if (kind === "footpath") {
      drawTrodden(ctx, pts, wear);
      continue;
    }
    fillAll(ctx, halo, `rgba(163,130,80,${0.1 + wear * 0.45})`);
    fillAll(ctx, bare, `rgba(219,193,139,${0.12 + wear * 0.76})`);
    if (lod) continue;
    fillAll(ctx, ruts, `rgba(122,92,52,${0.25 + wear * 0.55})`);
    fillAll(ctx, lips, `rgba(244,232,196,${0.2 + wear * 0.45})`);
  }
}
