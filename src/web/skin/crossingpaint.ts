import type { Village } from "../../model/village";
import { solid } from "./buildings";
import { noise } from "./colors";
import { crossingsOf, riverOf, type Crossing } from "./crossings";
import { iso, TH, type Pt } from "./iso";
import { byLayout } from "./layoutKey";
import type { Prop } from "./props";
import { at, even, lump, normals, polyOp, STEP, type TilePt } from "./roadshapes";
import type { River } from "./river";
import type { SurfaceOp } from "./surface";

const PLANK = 0.2;
const JOINT = 0.014;
const PLANK_TONES = ["#8a6440", "#94704a", "#7f5b39"];
const BEAM = { color: "#4a2f1c", deep: 7 };
const SHADOW = { fill: "rgba(15,35,55,.35)", drop: BEAM.deep + 4 };
const RAIL = { gap: 0.95, post: 0.11, inset: 0.08, high: 9, foot: 6 };
const FORD_TONES = ["#8d877c", "#a49d90", "#77716a"];
const FORD_STEP = 0.4;

const lineOf = ({ path }: Crossing) => {
  const pts = even(path);
  return { pts, nrm: normals(pts), long: (pts.length - 1) * STEP };
};

const lifted = (p: TilePt, z: number): Pt => iso(p.x, p.y, z);

/** The deck's outline dropped onto the water, row by row, each cut to the part that is wet. */
function shadowOn(river: River, line: ReturnType<typeof lineOf>, half: number): Pt[][] {
  const down = SHADOW.drop / TH;
  const rows = line.pts.map((_, i) => {
    const wet: Pt[] = [];
    for (let t = -half; t <= half; t += 0.05) {
      const p = at(line, i * STEP, t);
      if (river.gap({ x: p.x + down, y: p.y + down }) < 0) wet.push(lifted(p, -SHADOW.drop));
    }
    return wet;
  });
  return rows.slice(1).flatMap((row, i) => {
    const last = rows[i]!;
    return row.length > 0 && last.length > 0 ? [[last[0]!, row[0]!, row.at(-1)!, last.at(-1)!]] : [];
  });
}

function bridgeOps(bridge: Crossing, lod: boolean, river: River): SurfaceOp[] {
  const line = lineOf(bridge);
  const { half } = bridge;
  const side = (t: number, z: number) => line.pts.map((_, i) => lifted(at(line, i * STEP, t), z));
  const between = (lo: Pt[], hi: Pt[]) => lo.slice(1).map((p, i): Pt[] => [lo[i]!, p, hi[i + 1]!, hi[i]!]);
  const seed = bridge.index * 1.7;
  const planks: Pt[][][] = PLANK_TONES.map(() => []);
  for (let s = 0, k = 0; s < line.long; s += PLANK, k++) {
    const [from, to] = [s + JOINT, Math.min(line.long, s + PLANK) - JOINT];
    if (to <= from) break;
    const [l, r] = [half + (noise(seed + k * 3.1) - 0.5) * 0.06, half + (noise(seed + k * 4.7) - 0.5) * 0.06];
    planks[Math.floor(noise(seed + k * 2.3) * PLANK_TONES.length)]!.push([at(line, from, -l), at(line, to, -l), at(line, to, r), at(line, from, r)].map((p) => iso(p.x, p.y)));
  }
  return [
    ...(lod ? [] : [polyOp(shadowOn(river, line, half), SHADOW.fill)]),
    polyOp([-half, half].flatMap((t) => between(side(t, 0), side(t, -BEAM.deep))), BEAM.color),
    polyOp(between(side(-half, 0), side(half, 0)), BEAM.color),
    ...planks.map((polys, tone) => polyOp(polys, PLANK_TONES[tone]!)),
  ];
}

function fordOps(ford: Crossing, lod: boolean): SurfaceOp[] {
  const line = lineOf(ford);
  const stones: { c: TilePt; r: number; seed: number }[] = [];
  const steps = Math.max(3, Math.round(line.long / FORD_STEP));
  for (let k = 0; k <= steps; k++) {
    const seed = ford.index * 3.3 + k * 7.9;
    const s = (line.long * k) / steps;
    stones.push({ c: at(line, s, (noise(seed) - 0.5) * 0.14), r: 0.16 + noise(seed + 1) * 0.04, seed });
    for (const side of [-1, 1]) {
      if (noise(seed + side * 2.7) < 0.35) continue;
      stones.push({ c: at(line, s + 0.2 * noise(seed + 4), side * (0.32 + noise(seed + side * 1.9) * 0.2)), r: 0.07 + noise(seed + side + 5) * 0.06, seed: seed + side });
    }
  }
  const lumps = (grow: number, dx: number, dy: number, of = stones) => of.map(({ c, r, seed }) => lump(c, r * grow, seed, 8).map((p): Pt => { const [x, y] = iso(p.x, p.y); return [x + dx, y + dy]; }));
  return [
    ...(lod ? [] : [polyOp(lumps(1.2, 0.8, 2), SHADOW.fill)]),
    polyOp(lumps(1.05, 0, 1.6), "#5b564f"),
    ...FORD_TONES.map((tone, t) => polyOp(lumps(1, 0, 0, stones.filter((_, i) => i % FORD_TONES.length === t)), tone)),
    ...(lod ? [] : [polyOp(lumps(0.55, -0.8, -0.7), "rgba(255,255,255,.18)")]),
  ];
}

/** Over the roads, whose earth would otherwise lie on the water. */
export function crossingOps(village: Village, lod: boolean): SurfaceOp[] {
  return crossingsOf(village).flatMap((c) => (c.kind === "bridge" ? bridgeOps(c, lod, riverOf(village)) : fordOps(c, lod)));
}

/** The decks alone, without their shadow, which would darken if painted twice. */
export const deckOps = (village: Village): SurfaceOp[] => crossingsOf(village).flatMap((c) => (c.kind === "bridge" ? bridgeOps(c, true, riverOf(village)) : []));

/** One prop to each length of rail, so a walker passes behind the near one and in front of the far one. */
const railsOf = byLayout((village): (Prop & { at: TilePt })[] =>
  crossingsOf(village).flatMap((bridge) => {
    if (bridge.kind !== "bridge") return [];
    const line = lineOf(bridge);
    const spans = Math.max(1, Math.round((line.long - 0.2) / RAIL.gap));
    const post = (k: number, t: number) => at(line, 0.1 + ((line.long - 0.2) * k) / spans, t);
    return [-1, 1].flatMap((side) =>
      Array.from({ length: spans + 1 }, (_, k) => {
        const from = post(k, side * (bridge.half - RAIL.inset));
        const to = k < spans ? post(k + 1, side * (bridge.half - RAIL.inset)) : undefined;
        const middle = to ? { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 } : from;
        return {
          at: from,
          depth: middle.x + middle.y,
          still: `rail|${from.x}|${from.y}|${to?.x}|${to?.y}`,
          draw: (ctx) => {
            if (to) {
              const [[ax, ay], [bx, by]] = [lifted(from, RAIL.high - 2), lifted(to, RAIL.high - 2)];
              for (const [width, color] of [[3.2, "#3f2817"], [2, "#8a6440"]] as const) {
                ctx.strokeStyle = color;
                ctx.lineWidth = width;
                ctx.beginPath();
                ctx.moveTo(ax, ay);
                ctx.lineTo(bx, by);
                ctx.stroke();
              }
            }
            solid(ctx, from.x - RAIL.post / 2, from.y - RAIL.post / 2, -RAIL.foot, RAIL.post, RAIL.post, RAIL.foot + RAIL.high, "#5a3b24");
          },
        } satisfies Prop & { at: TilePt };
      }),
    );
  }),
);

export const railProps = (village: Village, seen: (p: Pt) => boolean): Prop[] => railsOf(village).filter(({ at: p }) => seen(iso(p.x, p.y)));
