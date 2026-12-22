// Two carved dwarves hold a bowed beam between living hedges.
import { noise } from "./colors";
import type { Draw2D } from "./draw2d";
import type { Pt } from "./iso";
import { keptProps } from "./keptprops";
import { byLayout } from "./layoutKey";
import { gateOf, type Gate } from "./layout";
import type { Prop } from "./props";
import type { SurfaceOp } from "./surface";
import { bar, dots, leaf, LINE, lines, lumpy, polys, round } from "./inks";
import { corner, footGrass, type Front, frontOf, pool, POST, shadowOnly } from "./gatefront";
import { polyOp } from "./roadshapes";

const WOOD = "#a1713f";
const DEEP = "#5c3b21";
const PALE = "#d2a86c";
const ROSES = ["#e2536b", "#f2a3b0", "#fbeee0"];

/** Clipped high by the gate and sweeping down to a round end. */
const top = (t: number) => 38 - 15 * Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.5) - (t > 0.78 ? ((t - 0.78) / 0.22) ** 2.4 * 17 : 0);

function hedge(p: Front, side: number): Prop["draw"] {
  const seed = side > 0 ? 3 : 41;
  const at = (t: number, v: number, q: number) => p(side * (80 + t * 82), v, q);
  const leafy = (list: Pt[], amp: number, k: number) => list.map(([x, y], i): Pt => [x + (noise(seed + i * 2.3 + k) - 0.5) * amp, y + (i % 2 ? amp * 0.45 : -amp * 0.4) + (noise(seed + i * 3.1 + k) - 0.5) * amp]);
  const n = 34;
  const ts = Array.from({ length: n + 1 }, (_, i) => i / n);
  const back = leafy(ts.map((t) => at(t, top(t) + 1, -7)), 2.6, 1);
  const lip = leafy(ts.map((t) => at(t, top(t) - 1, 8)), 2.6, 2);
  const foot = leafy(ts.map((t) => at(t, 1.6, 9)), 2, 3);
  const flecks = (count: number, k: number, face: boolean): Pt[][] =>
    Array.from({ length: count }, (_, i) => {
      const t = noise(seed + i * 1.7 + k) * 0.98;
      const f = noise(seed + i * 2.9 + k);
      const [x, y] = face ? at(t, 3 + f * (top(t) - 5), 9) : at(t, top(t), 7 - f * 13);
      const a = noise(seed + i * 4.3 + k) * Math.PI;
      return leaf(x, y, x + Math.cos(a) * 4, y - 1 - Math.sin(a) * 2.4, 1.3);
    });
  const clumps = Array.from({ length: 13 }, (_, i): Pt[] => { const t = 0.05 + (i / 13) * 0.9; const [x, y] = at(t, 5 + noise(seed + i * 3.7) * (top(t) - 12), 9); return lumpy(x, y, 7 + noise(i + seed) * 3, 4.4 + noise(i * 2 + seed) * 2, i + seed, 15, 0.2); });
  const roses = Array.from({ length: 15 }, (_, i) => { const t = 0.03 + noise(seed + i * 5.7) * 0.86; const [x, y] = i % 3 ? at(t, 5 + noise(seed + i * 2.1) * (top(t) - 6), 9) : at(t, top(t), 5 - noise(i) * 9); return { x, y, k: i }; });
  return (ctx) => {
    pool(ctx, p, side * 122, 45, 10);
    polys(ctx, [0.06, 0.2, 0.35, 0.5, 0.66, 0.82].map((t) => bar(at(t, -1, 8), at(t + 0.01, 8, 8), 2.6, 2)), "#5a3f28", LINE, 0.6);
    polys(ctx, [[...lip, ...[...foot].reverse()]], "#2f6329", "rgba(18,36,14,.9)", 1.3);
    polys(ctx, [[...back, ...[...lip].reverse()]], "#5b9742");
    lines(ctx, [back], "rgba(18,36,14,.9)", 1.2);
    lines(ctx, [lip], "rgba(22,48,16,.4)", 1.2);
    polys(ctx, clumps, "#3d7633");
    polys(ctx, flecks(90, 1, true), "#24501f");
    polys(ctx, flecks(90, 2, true), "#558f3e");
    polys(ctx, flecks(44, 3, true), "#7db254");
    polys(ctx, flecks(46, 4, false), "#457f36");
    polys(ctx, flecks(56, 5, false), "#8fc262");
    dots(ctx, roses.map(({ x, y }) => [x, y, 2.5, 2.3]), "rgba(60,16,24,.75)");
    ROSES.forEach((c, i) => dots(ctx, roses.filter(({ k }) => k % 3 === i).map(({ x, y }) => [x, y - 0.2, 2, 1.8]), c));
    dots(ctx, roses.map(({ x, y }) => [x - 0.4, y - 0.5, 0.7, 0.6]), "rgba(120,20,40,.45)");
    footGrass(ctx, p, side > 0 ? 82 : -163, side > 0 ? 163 : -82, side * 7 + 19, 12, 5);
  };
}

/** A bearded head with a helm, cut from the top of the post. */
function carvedHead(ctx: Draw2D, at: (u: number, v: number) => Pt, side: number) {
  const beard: Pt[] = [at(-11.4, 69), at(-12.4, 61), at(-9.6, 51), at(-5, 43), at(0, 38), at(5, 43), at(9.6, 51), at(12.4, 61), at(11.4, 69)];
  polys(ctx, [round([at(-11.5, 66), at(11.5, 66), at(12, 79), at(-12, 79)], 0.12)], "#c08f56", LINE, 1.1);
  polys(ctx, [round(beard, 0.16)], WOOD, LINE, 1.2);
  const locks = [-8.4, -5.2, -1.8, 1.8, 5.2, 8.4].map((u): Pt[] => [at(u * 1.12, 63), at(u * 0.95, 54), at(u * 0.5, 45 - (6 - Math.abs(u)) * 0.5)]);
  lines(ctx, locks, DEEP, 1);
  lines(ctx, locks.map((l) => l.map(([x, y]): Pt => [x - 0.9, y])), "rgba(255,222,164,.4)", 0.7);
  polys(ctx, [round([at(-2.6, 50), at(2.6, 50), at(2.6, 46.6), at(-2.6, 46.6)], 0.2)], "#d8b35c", LINE, 0.7);
  polys(ctx, [round([at(0, 66.8), at(-5, 67.4), at(-10.6, 62.6), at(-5.4, 62), at(0, 63.6), at(5.4, 62), at(10.6, 62.6), at(5, 67.4)], 0.2)], PALE, LINE, 0.9);
  dots(ctx, [[...at(-4.6, 71.2), 1.9, 1.5], [...at(4.6, 71.2), 1.9, 1.5]], "#3a2413");
  dots(ctx, [[...at(-4.2, 71.5), 0.6, 0.6], [...at(5, 71.5), 0.6, 0.6]], "#f0dcae");
  polys(ctx, [round([at(-2, 73), at(2, 73), at(3.6, 67.4), at(0, 65.4), at(-3.6, 67.4)], 0.24)], "#d6a869", LINE, 0.9);
  polys(ctx, [[at(-9, 74.2), at(-2, 73), at(-2, 75.2), at(-8.6, 76.6)], [at(9, 74.2), at(2, 73), at(2, 75.2), at(8.6, 76.6)]], PALE, LINE, 0.7);
  polys(ctx, [round([at(-13.4, 77), at(13.4, 77), at(12.4, 88), at(6.6, 96), at(0, 98.4), at(-6.6, 96), at(-12.4, 88)], 0.18)], "#8b5f35", LINE, 1.2);
  polys(ctx, [[at(3, 77.4), at(12.8, 77.4), at(11.6, 88), at(6, 95.4), at(3.6, 96.4)]], "rgba(40,20,8,.26)");
  polys(ctx, [[at(-2, 77), at(2, 77), at(1.6, 98), at(-1.6, 98)]], "#c49a5c", LINE, 0.7);
  polys(ctx, [round([at(-14, 76.4), at(0, 75), at(14, 76.4), at(14, 80.4), at(0, 79.2), at(-14, 80.4)], 0.1)], "#c49a5c", LINE, 0.9);
  dots(ctx, [-10.4, -5.4, 5.4, 10.4].map((u) => [...at(u, 78.4 - (14 - Math.abs(u)) * 0.07), 1.1, 1.1] as const), "#5c3b21");
  // Horns curl outwards, so the pair reads as one outline from afar.
  for (const s of [-1, 1]) polys(ctx, [round([at(s * 11.6, 83), at(s * 12.4, 88.6), at(s * 17, 91), at(s * 18.6, 98), at(s * 21, 91), at(s * 18.4, 85)], 0.2)], s === side ? "#e6d6b0" : "#efe2c2", LINE, 1);
}

function post(ctx: Draw2D, p: Front, side: number) {
  const at = (u: number, v: number) => p(side * (POST + 2) + u, v, 10);
  pool(ctx, p, side * (POST + 2), 18, 9);
  corner(ctx, p, side * (POST + 2), 0, 17, 5, 16, "#9d9280");
  corner(ctx, p, side * (POST + 2), 5, 14, 11, 13, "#b0a590");
  polys(ctx, [[at(-10, 6), at(10, 6), at(10.6, 68), at(-10.6, 68)]], WOOD, LINE, 1.2);
  polys(ctx, [[at(4.6, 6), at(10, 6), at(10.6, 68), at(4.8, 68)]], "rgba(50,26,8,.3)");
  polys(ctx, [[at(-10, 6), at(-7.6, 6), at(-7.8, 68), at(-10.6, 68)]], "rgba(255,226,170,.24)");
  // Two straps twined down the shaft.
  const twist = (phase: number): Pt[] => Array.from({ length: 17 }, (_, i) => at(Math.sin(i * 0.62 + phase) * 6, 10 + i * 1.75));
  for (const phase of [0, Math.PI]) { lines(ctx, [twist(phase)], DEEP, 4); lines(ctx, [twist(phase)], PALE, 2.2); }
  polys(ctx, [[at(-11.4, 6), at(11.4, 6), at(11.4, 9.6), at(-11.4, 9.6)]], "#7b5230", LINE, 0.9);
  carvedHead(ctx, at, side);
}

function bow(p: Front): Prop["draw"] {
  const v = (u: number) => 62 + 17 * Math.cos((u / 58) * (Math.PI / 2)) ** 1.3;
  const us = Array.from({ length: 41 }, (_, i) => -58 + i * 2.9);
  const strip = (lo: number, hi: number, q: number): Pt[] => [...us.map((u) => p(u, v(u) + lo, q)), ...us.map((u) => p(u, v(u) + hi, q)).reverse()];
  return (ctx) => {
    polys(ctx, [strip(10.4, 14.4, 4)], "#c99a5e", LINE, 1);
    polys(ctx, [strip(-1, 11, 9)], "#8b5f35", LINE, 1.3);
    polys(ctx, [strip(0.8, 9.2, 9)], "#6b4527", "rgba(36,18,8,.6)", 0.7);
    // Knotwork: two waves over and under each other.
    const wave = (phase: number): Pt[] => Array.from({ length: 117 }, (_, i) => { const u = -56 + i * 0.965; return p(u, v(u) + 5 + Math.sin(u * 0.34 + phase) * 2.9, 9); });
    for (const phase of [0, Math.PI]) lines(ctx, [wave(phase)], "#3a2110", 3);
    for (const phase of [0, Math.PI]) lines(ctx, [wave(phase)], "#dcb272", 1.6);
    const c = (u: number, w: number) => p(u, v(0) + w, 10);
    const shield: Pt[] = [c(-13.6, 17), c(-7, 19), c(0, 22.4), c(7, 19), c(13.6, 17), c(12.4, 4), c(7, -4.4), c(0, -8.4), c(-7, -4.4), c(-12.4, 4)];
    polys(ctx, [round(shield, 0.12)], "#8c4a34", LINE, 1.3);
    polys(ctx, [round(shield.map(([x, y]): Pt => { const [mx, my] = c(0, 7); return [mx + (x - mx) * 0.8, my + (y - my) * 0.8]; }), 0.12)], "#a65b3e", "#e0b771", 1.3);
    const anvil = [[-7.6, 13], [7.4, 13], [7.2, 10.8], [2.8, 9], [2.2, 5.4], [5, 3.6], [5, 1.6], [-5, 1.6], [-5, 3.6], [-2.2, 5.4], [-2.8, 8.8], [-5, 10.2]].map(([u, w]) => c(u!, w!));
    polys(ctx, [anvil], "#f0dcae", LINE, 0.9);
    for (const side of [-1, 1]) post(ctx, p, side);
    // A rose has climbed the left post and gone along the bow.
    const stem = Array.from({ length: 24 }, (_, i): Pt => { const t = i / 23; return t < 0.5 ? p(-84 + Math.sin(t * 16) * 3 + t * 6, 8 + t * 112, 11) : p(-81 + (t - 0.5) * 104, v(Math.max(-58, -81 + (t - 0.5) * 104)) + 9 + Math.sin(t * 20) * 2.6 - (t < 0.62 ? (0.62 - t) * 40 : 0), 11); });
    const vine = stem.slice(0, 11);
    lines(ctx, [vine], "#4a6a2c", 1.6);
    const leaves = vine.flatMap(([x, y], i) => [0, 1, 2].map((k): Pt[] => { const a = noise(i * 3 + k) * 6.28; return leaf(x, y, x + Math.cos(a) * 5, y + Math.sin(a) * 3.4, 1.8); }));
    polys(ctx, leaves.filter((_, i) => i % 2), "#3d7633", "rgba(18,36,14,.8)", 0.5);
    polys(ctx, leaves.filter((_, i) => i % 2 === 0), "#74aa4c", "rgba(18,36,14,.8)", 0.5);
    const blooms = vine.filter((_, i) => i % 2 === 0).map(([x, y], i): Pt => [x + (i % 2 ? 2.6 : -2), y - 1]);
    dots(ctx, blooms.map(([x, y]) => [x, y, 3, 2.8]), "rgba(60,16,24,.8)");
    dots(ctx, blooms.map(([x, y]) => [x, y - 0.2, 2.4, 2.2]), ROSES[0]!);
    dots(ctx, blooms.map(([x, y]) => [x - 0.5, y - 0.7, 1.1, 0.9]), ROSES[1]!);
    lines(ctx, [-30, 30].map((u): Pt[] => [p(u, v(u), 9), p(u, 54, 0)]), "#2b2520", 1.4);
    for (const side of [-1, 1]) footGrass(ctx, p, side * (POST + 2) - 17, side * (POST + 2) + 17, side + 71, 18, 6);
  };
}

/** Static; the two lamp posts are drawn as lanterns. */
export function gateProps(gate: Gate): Prop[] {
  const p = frontOf(gate);
  const depth = gate.g.x + gate.g.y;
  const [a, b] = gate.posts.map(({ x, y }) => ({ kind: "box" as const, x: x - 0.18, y: y - 0.18, w: 0.36, d: 0.36, reach: 1.9 }));
  return [
    ...[-1, 1].map((side): Prop => ({ depth: depth - 0.02, draw: hedge(p, side) })),
    { depth: depth - 0.01, draw: () => {}, cast: a },
    { depth, draw: bow(p), cast: b },
    ...[-1, 1].flatMap((side) => [92, 104, 116, 128, 140, 152].map((u, i) => shadowOnly(gate, side * u, 0.85 - i * 0.07, 7))),
  ];
}

export function gateFloor(gate: Gate): SurfaceOp[] {
  const p = frontOf(gate);
  const bed = (g: number) => [-1, 1].flatMap((side) => { const [x, y] = p(side * 120, 0, 9); const [a, b] = p(side * (POST + 2), 0, 6); return [lumpy(x, y, 48 + g, 9 + g * 0.6, side + 3, 60, 0.05), lumpy(a, b, 22 + g, 11 + g * 0.6, side + 8, 44, 0.05)]; });
  const petals = Array.from({ length: 24 }, (_, i): Pt[] => { const side = i % 2 ? 1 : -1; const [x, y] = p(side * (86 + noise(i * 2.7) * 70), 0, 17 + noise(i * 1.9) * 12); return lumpy(x, y, 1.3, 0.8, i, 6, 0.2); });
  return [polyOp(bed(4), "rgba(96,84,40,.35)"), polyOp(bed(0), "#6f5a36"), polyOp(petals, "#f0a9b4")];
}


export const gateScene = byLayout((village) => {
  const gate = gateOf(village);
  return keptProps(gate, `gate|${gate.g.x}`, () => gateProps(gate));
});
