import { scatterIndexOf } from "../../model/scatter";
import type { Village } from "../../model/village";
import type { Draw2D } from "./draw2d";
import { iso, type Pt } from "./iso";
import { pathOf } from "./paths";
import { roadsOf } from "./roads";
import { offsetLine, trace } from "./surface";

export interface WornPath {
  kind: "lane" | "footpath";
  /** In iso pixels, as the ground's strokes are. */
  pts: Pt[];
  /** 0..1, how bare the earth is. */
  wear: number;
}

const BASE_WIDTH = { lane: 17, footpath: 9 };
/** Rounded, so a village that wore no further gives the painter the same item and it keeps what it drew. */
const STEP = 0.05;
const RUTS_FROM = 0.35;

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
  roads.laneSlots.forEach((slot, i) => {
    const w = level(onSlot.get(slot) ?? 0);
    if (w > 0) out.push({ kind: "lane", pts: roads.lanes[i]!.map((p) => iso(p.x, p.y)), wear: w });
  });
  const step = roads.footpaths[0];
  if (step && level(forge) > 0) out.push({ kind: "footpath", pts: [step[0], step[1]].map((p) => iso(p.x, p.y)), wear: level(forge) });
  cache.set(village, out);
  return out;
}

export function drawWornPaths(ctx: Draw2D, paths: readonly WornPath[], lod: boolean): void {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const { kind, pts, wear } of paths) {
    const width = BASE_WIDTH[kind];
    const stroke = (line: readonly Pt[], w: number, color: string) => {
      ctx.beginPath();
      trace(ctx, line);
      ctx.lineWidth = w;
      ctx.strokeStyle = color;
      ctx.stroke();
    };
    stroke(pts, width + 2 + wear * 9, `rgba(196,170,120,${0.18 + wear * 0.3})`);
    stroke(pts, width * (0.8 + wear * 0.2), `rgba(222,200,150,${0.25 + wear * 0.4})`);
    stroke(pts, width * 0.35, `rgba(240,226,184,${0.15 + wear * 0.3})`);
    if (lod || wear < RUTS_FROM) continue;
    const apart = width * 0.24 + wear * 1.5;
    for (const side of [-apart, apart]) {
      const rut = offsetLine(pts, side);
      stroke(rut, 1.6 + wear * 1.4, `rgba(104,78,44,${0.2 + wear * 0.35})`);
      stroke(offsetLine(pts, side + Math.sign(side) * 1.8), 1, `rgba(244,232,196,${0.12 + wear * 0.2})`);
    }
  }
}
