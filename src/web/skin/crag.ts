// A site's rock as broken crags: faceted peaks, ledges with moss, gold in jagged veins through browner stone.
import { noise } from "./colors";
import type { Pt } from "./iso";
import { frame, lantern, mouthOf, tub, tunnel } from "./minemouth";
import { blob, bodies, facets, INK, isGold, onSide, rings, seedAt, Sheet, tuft, type Ramp, type Ring, type Tier } from "./rockgeo";
import type { Block, Quarry } from "./sites";
import type { TilePt } from "./roadshapes";

const STONE: Ramp = ["#4d4a48", "#6f6b66", "#948d82", "#b4ab9b", "#d0c7b3"];
const HOST: Ramp = ["#3b332c", "#5b4f43", "#7d6d5a", "#9f8d73", "#c0ad8d"];
const GOLD = { edge: "#6f4a10", body: "#e0a51d", lit: "#ffd95e", spark: "#fff3b8" };
const MOSS = ["#4f7638", "#6d9845"];
const LEDGES = [13, 29, 45, 60];

type Box = Pick<Block, "x" | "y" | "w" | "d" | "h">;

function crag(b: Box, seed: number, lean = 0, steep = false): { stack: Ring[]; lips: number[] } {
  const tiers: Tier[] = [{ z: 0, k: 1 }];
  const lips: number[] = [];
  let k = 1;
  for (const z of LEDGES) {
    if (z > b.h - 9) break;
    k *= steep ? 0.98 : 0.93;
    lips.push(tiers.length);
    tiers.push({ z: z - 1, k, dx: lean * z * 0.001, dy: -lean * z * 0.001 });
    k *= (steep && z < 44 ? 0.95 : 0.8) + noise(seed + z) * (steep ? 0.03 : 0.12);
    tiers.push({ z: z + 1.5, k, dx: lean * z * 0.001, dy: -lean * z * 0.001, tilt: 3 });
  }
  lips.push(tiers.length);
  tiers.push({ z: b.h - 4, k: k * 0.84, tilt: 5 }, { z: b.h + 1, k: k * 0.4, tilt: 4 });
  return { stack: rings(b, tiers, { n: steep ? 11 : 9, square: steep ? 7 : 4.5, rough: steep ? 0.09 : 0.16, roughZ: 6, seed }), lips };
}

function vein(sheet: Sheet, stack: readonly Ring[], seed: number, from: [number, number], to: [number, number], wide: number) {
  const n = 7;
  const mid = Array.from({ length: n + 1 }, (_, i): Pt => {
    const t = i / n;
    const [x, y] = onSide(stack, from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t);
    return [x + (i % 2 ? 1 : -1) * (1 + noise(seed + i) * 2.2), y + (noise(seed + i * 2.3) - 0.5) * 4];
  });
  const turn = mid[n]![0] < mid[0]![0] ? -1 : 1;
  const normal = (i: number): Pt => {
    const [a, b] = [mid[Math.max(0, i - 1)]!, mid[Math.min(n, i + 1)]!];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(-(b[1] - a[1]) / len) * turn, ((b[0] - a[0]) / len) * turn];
  };
  const side = (k: number) => mid.map(([x, y], i): Pt => {
    const w = k * wide * (i === 0 || i === n ? 0.1 : 0.55 + noise(seed + i * 5.1) * 0.8);
    return [x + normal(i)[0] * w, y + normal(i)[1] * w];
  });
  const body = [...side(-1), ...side(1).reverse()];
  sheet.layer().poly(body, GOLD.body).line(body, GOLD.edge, 1.1, true);
  sheet.layer().line(side(-0.35).slice(1, -1), GOLD.lit, wide * 0.55);
  nuggets(sheet, [2, 5].map((i) => [mid[i]!, wide * 1.05, seed + i]));
}

/** Lumps in one layer share their paint, so they must not overlap. */
function nuggets(sheet: Sheet, list: readonly (readonly [Pt, number, number])[]) {
  sheet.layer();
  for (const [[x, y], r, seed] of list) {
    const out = blob([x, y], r * 1.15, r, seed, 6, 0.3);
    sheet.poly(out, GOLD.body).line(out, GOLD.edge, 0.9, true);
  }
  sheet.layer();
  for (const [[x, y], r, seed] of list) {
    sheet.poly(blob([x - r * 0.25, y - r * 0.3], r * 0.6, r * 0.45, seed + 1, 5, 0.3), GOLD.lit);
    sheet.poly([[x - r * 0.5, y - r * 0.5], [x - r * 0.1, y - r * 0.65], [x - r * 0.2, y - r * 0.2]], GOLD.spark);
  }
}

function moss(sheet: Sheet, stack: readonly Ring[], lip: number, seed: number) {
  const deep = lip >= stack.length - 2 ? 0.42 : 0.99;
  const a = noise(seed) * 0.45;
  const b = a + 0.3 + noise(seed + 1) * 0.35;
  const swell = (s: number) => Math.sin((Math.min(1, Math.max(0, (s - a) / (b - a)))) * Math.PI) ** 0.6;
  // It fills the ledge from the lip to the wall behind and hangs over the lip.
  const n = 14;
  const along = Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
  const back = (k: number) => along.map((s): Pt => { const [x, y] = onSide(stack, s, lip + swell(s) * deep * k); return [x, y - swell(s) * 1.4 * k]; });
  const edge = along.map((s, i): Pt => { const [x, y] = onSide(stack, s, lip); return [x, y + swell(s) * (0.6 + (i % 2 ? 1 : 0.25) * noise(seed + i * 3.1) * 5.5)]; });
  sheet.poly([...back(1), ...edge.reverse()], MOSS[0]!);
  sheet.poly([...back(1), ...along.map((s): Pt => { const [x, y] = onSide(stack, s, lip + swell(s) * 0.1 * deep); return [x, y]; }).reverse()], MOSS[1]!);
}

/** The underlay gives many stacks one common outline, so they read as one mass. */
function outline(sheet: Sheet, stacks: readonly (readonly Ring[])[], fill: string) {
  sheet.layer();
  for (const stack of stacks) for (const body of bodies(stack)) sheet.line(body, INK, 2.4, true);
  sheet.layer();
  for (const stack of stacks) for (const body of bodies(stack)) sheet.poly(body, fill);
}

function dress(sheet: Sheet, stack: Ring[], lips: number[], b: Box, seed: number, gold: boolean, mossy: number) {
  sheet.layer();
  for (const body of bodies(stack)) sheet.line(body, "rgba(34,27,22,.32)", 1.1, true);
  facets(sheet, stack, { ramp: gold ? HOST : STONE, seed, jitter: 0.11, sink: 0.24, tall: b.h });
  sheet.layer();
  for (const lip of lips) {
    const a = noise(seed + lip * 3) * 0.3;
    sheet.line(Array.from({ length: 7 }, (_, i) => onSide(stack, a + i * 0.085, lip)), "rgba(255,246,222,.4)", 0.9);
  }
  for (let i = 0; i < 2; i++) {
    const s = 0.2 + noise(seed + i * 8.3) * 0.6;
    const v = 0.3 + noise(seed + i * 4.1) * (stack.length - 2.6);
    sheet.line(Array.from({ length: 4 }, (_, k) => { const [x, y] = onSide(stack, s + (k % 2 ? 0.025 : -0.015), Math.max(0.05, v - k * 0.25)); return [x, y] as Pt; }), "rgba(34,27,22,.55)", 1);
  }
  sheet.layer();
  lips.forEach((lip, i) => { if (noise(seed + i * 6.7) < mossy) moss(sheet, stack, lip, seed + i * 13); });
}

const ore = (gold: boolean) => (gold ? [GOLD.body, GOLD.lit, "#8a7a64"] : ["#a39c8e", "#7d786f", "#bfb6a4"]);

/** One sheet for all the rock of a site. */
/** The mine and the chunks of a site as one drawing, with the mouth in it. */
export function rockMass(q: Quarry): Sheet {
  const gold = isGold(q);
  const sheet = new Sheet();
  const m = q.mine;
  const seedM = seedAt(m);
  const parts = q.chunks.map((b, i) => ({ b: b as Box, seed: seedAt(b) + i * 17, mine: false, shard: false }));
  for (const { b, seed } of [...parts]) {
    const left = noise(seed + 2) < 0.5;
    const [w, d] = [b.w * 0.5, b.d * 0.5];
    parts.push({ b: { x: left ? b.x + b.w * 0.05 : b.x + b.w * 0.5, y: left ? b.y + b.d * 0.5 : b.y + b.d * 0.35, w, d, h: b.h * (0.3 + noise(seed + 5) * 0.2) }, seed: seed + 5, mine: false, shard: true });
  }
  // Saddles between neighbours close the gaps, so the row is one ridge and not a line of pillars.
  const row = [...q.chunks].sort((p, r) => p.x - p.y - (r.x - r.y));
  row.slice(1).forEach((b, i) => {
    const a = row[i]!;
    const [w, d] = [(a.w + b.w) * 0.48, (a.d + b.d) * 0.48];
    const [x, y] = [(a.x + b.x + (a.w + b.w) / 2) / 2, (a.y + b.y + (a.d + b.d) / 2) / 2];
    parts.push({ b: { x: x - w / 2, y: y - d / 2, w, d, h: Math.min(a.h, b.h) * (0.72 + noise(i + a.h) * 0.16) }, seed: seedAt(a) + 77 + i, mine: false, shard: false });
  });
  // The rock left of the mouth, so that its frame stands in a wall.
  const crags = [
    { b: { x: m.x, y: m.y + m.d * 0.3, w: m.w * 0.5, d: m.d * 0.69, h: m.h * 0.84 }, seed: seedM + 5, mine: false, shard: true },
    { b: { x: m.x + m.w * 0.02, y: m.y, w: m.w * 0.72, d: m.d * 0.7, h: m.h * 1.1 }, seed: seedM + 9, mine: true, shard: false },
    { b: { x: m.x + m.w * 0.5, y: m.y + m.d * 0.05, w: m.w * 0.5, d: m.d * 0.6, h: m.h * 0.92 }, seed: seedM + 12, mine: false, shard: false },
    { b: { x: m.x + m.w * 0.3, y: m.y + m.d * 0.32, w: m.w * 0.7, d: m.d * 0.68, h: m.h * 0.74 }, seed: seedM, mine: true, shard: false },
  ];
  parts.push(...crags);
  parts.sort((p, r) => p.b.x + p.b.w / 2 + p.b.y + p.b.d / 2 - (r.b.x + r.b.w / 2 + r.b.y + r.b.d / 2));
  const built = parts.map((p) => ({ ...p, ...crag(p.b, p.seed, (noise(p.seed + 9) - 0.5) * (p.mine ? 2 : 7), p.mine) }));
  outline(sheet, built.map((p) => p.stack), gold ? HOST[1]! : STONE[1]!);
  for (const p of built) {
    dress(sheet, p.stack, p.lips, p.b, p.seed, gold, gold ? 0.2 : p.shard ? 0.3 : 0.55);
    const top = p.stack.length - 1;
    if (gold && p.mine) vein(sheet, p.stack, p.seed, p.b.h > m.h ? [0.15, 2.4] : [0.42, 0.25], p.b.h > m.h ? [0.62, top - 0.3] : [0.86, top - 0.6], 4.2); else if (gold && !p.shard) vein(sheet, p.stack, p.seed, noise(p.seed) < 0.5 ? [0.1, 0.3] : [0.9, 0.3], [0.45, top - 0.3], 4);
  }
  const o = mouthOf(m);
  tunnel(sheet, o);
  tub(sheet, o, seedAt(m), ore(gold));
  frame(sheet, o);
  lantern(sheet, m);
  return sheet;
}

export function boulder(b: Box, gold: boolean, extra = 0): Sheet {
  const sheet = new Sheet();
  const seed = seedAt(b) + extra;
  const big = rings({ x: b.x, y: b.y, w: b.w * 0.95, d: b.d * 0.95 }, [{ z: 0, k: 1 }, { z: b.h * 0.5, k: 0.98, tilt: 2 }, { z: b.h * 0.95, k: 0.56, tilt: 3 }], { n: 8, square: 3, rough: 0.22, roughZ: 4, seed });
  const small = rings({ x: b.x + b.w * 0.66, y: b.y + b.d * 0.3, w: b.w * 0.42, d: b.d * 0.55 }, [{ z: 0, k: 1 }, { z: b.h * 0.35, k: 0.95 }, { z: b.h * 0.62, k: 0.5 }], { n: 6, square: 2.4, rough: 0.22, roughZ: 2, seed: seed + 3 });
  outline(sheet, [big, small], STONE[1]!);
  for (const [i, stack] of [big, small].entries()) {
    sheet.layer();
    for (const body of bodies(stack)) sheet.line(body, "rgba(34,27,22,.5)", 1.4, true);
    facets(sheet, stack, { ramp: gold ? HOST : STONE, seed: seed + i, tall: b.h });
  }
  if (gold) vein(sheet, big, seed, [0.12, 0.6], [0.85, 1.3], 1.9);
  else { sheet.layer(); moss(sheet, big, 1, seed + 8); }
  return sheet;
}

export function looseStone({ x, y }: TilePt, index: number): Sheet {
  const sheet = boulder({ x: x - 0.3, y: y - 0.25, w: 0.6, d: 0.5, h: 14 }, false, index * 7);
  sheet.layer();
  for (let i = 0; i < 4; i++) {
    const [px, py] = [(x - y) * 32, (x + y) * 16];
    tuft(sheet, [px + [-15, -6, 9, 15][i]!, py + [3, 8, 8.5, 3][i]!], 0.9, index * 11 + i);
  }
  return sheet;
}
