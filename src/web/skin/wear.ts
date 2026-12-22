import { scatterIndexOf } from "../../model/scatter";
import type { Village } from "../../model/village";
import { noise } from "./colors";
import type { Draw2D } from "./draw2d";
import { iso, type Pt } from "./iso";
import { pathOf } from "./paths";
import { roadsOf, type Spot } from "./roads";
import { onPaving } from "./squarepaving";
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
/** Half a worn lane's width in tiles, so its round end stops at the paved edge instead of on the stones. */
const PAVED_MARGIN = 0.3;
const FOOTFALL = 9;

const cache = new WeakMap<Village, WornPath[]>();

/** The parts of `line` that are on bare ground, each ending at the edge of the Square's paving. */
function offPaving(line: readonly Spot[]): Spot[][] {
  const runs: Spot[][] = [];
  let run: Spot[] = [];
  const close = () => {
    if (run.length > 1) runs.push(run);
    run = [];
  };
  line.forEach((p, i) => {
    const a = line[i - 1];
    if (a) {
      const steps = Math.max(1, Math.ceil(Math.hypot(p.x - a.x, p.y - a.y) / 0.1));
      for (let k = 1; k < steps; k++) {
        const at = { x: a.x + ((p.x - a.x) * k) / steps, y: a.y + ((p.y - a.y) * k) / steps };
        if (onPaving(at, PAVED_MARGIN)) close();
        else if (run.length === 0 || onPaving(line[i]!, PAVED_MARGIN)) run.push(at);
      }
    }
    if (onPaving(p, PAVED_MARGIN)) close();
    else run.push(p);
  });
  close();
  return runs;
}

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
    if (w > 0) for (const run of offPaving(roads.lanes[i]!)) out.push({ kind: "lane", pts: run.map((p) => iso(p.x, p.y)), wear: w });
  });
  const step = roads.footpaths[0];
  if (step && level(forge) > 0) out.push({ kind: "footpath", pts: [step[0], step[1]].map((p) => iso(p.x, p.y)), wear: level(forge) });
  cache.set(village, out);
  return out;
}

/** Stone does not turn to earth: the feet polish it pale, one footfall after another. */
function drawTrodden(ctx: Draw2D, [from, to]: readonly Pt[], wear: number): void {
  const [dx, dy] = [to![0] - from![0], to![1] - from![1]];
  const length = Math.hypot(dx, dy);
  const count = Math.floor(length / FOOTFALL);
  for (let i = 0; i < count; i++) {
    const at = (i + 0.5) / count;
    const side = (i % 2 ? 1 : -1) * 3 + (noise(i * 3.1) - 0.5) * 4;
    const [x, y] = [from![0] + dx * at - (dy / length) * side, from![1] + dy * at + (dx / length) * side];
    ctx.fillStyle = `rgba(74,62,48,${0.08 + wear * 0.14})`;
    ctx.beginPath();
    ctx.ellipse(x, y + 0.8, 5 + wear * 3, 2.4 + wear * 1.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(232,226,210,${0.16 + wear * 0.34})`;
    ctx.beginPath();
    ctx.ellipse(x, y, 4.2 + wear * 3, 2 + wear * 1.3, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function drawWornPaths(ctx: Draw2D, paths: readonly WornPath[], lod: boolean): void {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const { kind, pts, wear } of paths) {
    if (kind === "footpath") {
      drawTrodden(ctx, pts, wear);
      continue;
    }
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
