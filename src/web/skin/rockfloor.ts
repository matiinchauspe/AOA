import type { Village } from "../../model/village";
import { noise } from "./colors";
import { iso, type Pt } from "./iso";
import { hull, isGold, seedAt } from "./rockgeo";
import { mouthOf } from "./minemouth";
import { lump, polyOp, soften, Stones, Tufts, type TilePt } from "./roadshapes";
import { sitesOf, type Quarry } from "./sites";
import type { SurfaceOp } from "./surface";

const px = (pts: readonly TilePt[]): Pt[] => pts.map((p) => iso(p.x, p.y));

/** A closed ragged edge in tiles round a circle of `r` tiles. `rough` is a share of the radius. */
function ragged(c: TilePt, r: number, seed: number, rough: number, n: number): TilePt[] {
  const wave = (a: number, k: number, s: number) => Math.sin(a * k + noise(seed + s) * 6.28);
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const d = r * (1 + rough * (0.5 * wave(a, 3, 1) + 0.35 * wave(a, 7, 2) + 0.3 * wave(a, 13, 3) + 0.5 * (noise(seed + i * 1.7) - 0.5)));
    return { x: c.x + Math.cos(a) * d, y: c.y + Math.sin(a) * d };
  });
}

/** The edge of a quarry's ground at `k` of its radius, in world pixels. */
export const quarryEdge = (q: Quarry, k: number): Pt[] => px(ragged(q.at, q.r * k, seedAt(q.at), 0.05, 120));

const blocksOf = (q: Quarry) => [q.mine, ...q.chunks, ...q.boulders];
const free = (q: Quarry, p: TilePt, pad: number) => !blocksOf(q).some((b) => p.x > b.x - pad && p.x < b.x + b.w + pad && p.y > b.y - pad && p.y < b.y + b.d + pad);

function beds(q: Quarry): SurfaceOp[] {
  const seed = seedAt(q.at);
  const gold = isGold(q);
  const tones: [k: number, fill: string, rough: number][] = [[1, "rgba(104,94,78,.55)", 0.07], [0.965, "#968c7b", 0.07], [0.86, "#a49a87", 0.09], [0.64, gold ? "#b0a07a" : "#aaa08c", 0.13], [0.54, gold ? "#bca56f" : "#b0a691", 0.15]];
  return tones.map(([k, fill, rough], i) => polyOp([px(soften(ragged({ x: q.at.x + (1 - k) * 0.25, y: q.at.y + (1 - k) * 0.25 }, q.r * k, seed + i * 7, rough, 64), 0.25))], fill));
}

function skirt(q: Quarry): SurfaceOp {
  const wide = 0.13;
  const corners = (b: (typeof q.chunks)[number], pad: number): TilePt[] => [{ x: b.x - pad, y: b.y - pad }, { x: b.x + b.w + pad, y: b.y - pad }, { x: b.x + b.w + pad, y: b.y + b.d + pad }, { x: b.x - pad, y: b.y + b.d + pad }];
  const round = (pts: TilePt[]) => soften(hull(pts.map((p): Pt => [p.x, p.y])).map(([x, y]) => ({ x, y })), 0.3);
  return polyOp([px(round(corners(q.mine, wide))), px(round(q.chunks.flatMap((b) => corners(b, wide)))), ...q.boulders.map((b) => px(round(corners(b, 0.08))))], "rgba(52,42,30,.26)");
}

function rails(q: Quarry): SurfaceOp[] {
  const o = mouthOf(q.mine);
  const wide = o.u1 - o.u0;
  let end = o.y + 1.15;
  while (Math.hypot(o.u0 + wide / 2 - q.at.x, end - q.at.y) > q.r * 0.9 && end > o.y + 0.35) end -= 0.05;
  const bar = (x0: number, x1: number, y0: number, y1: number, dx = 0) => px([{ x: x0 + dx, y: y0 }, { x: x1 + dx, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]);
  const sleepers: Pt[][] = [];
  for (let y = o.y + 0.08, i = 0; y < end; y += 0.17, i++) {
    const k = (noise(i * 3.1 + q.at.x) - 0.5) * 0.05;
    sleepers.push(bar(o.u0 + wide * 0.12 + k, o.u0 + wide * 0.86 + k, y, y + 0.075));
  }
  const lines = [0.3, 0.66].map((k) => o.u0 + wide * k);
  const lift = (p: Pt[], by: number) => p.map(([x, y]): Pt => [x, y - by]);
  return [
    polyOp(sleepers.map((p) => lift(p, -1.1)), "rgba(40,28,18,.45)"),
    polyOp(sleepers, "#6d4a2c"),
    polyOp(lines.map((x) => bar(x - 0.02, x + 0.025, o.y, end)), "#4b4641"),
    polyOp(lines.map((x) => lift(bar(x - 0.02, x + 0.008, o.y, end), 0.9)), "#a9a49a"),
  ];
}

const STONE = 0.085;

function litter(q: Quarry): SurfaceOp[] {
  const gold = isGold(q);
  const seed = seedAt(q.at);
  const stones = new Stones(["#8d8679", "#a59d8e", "#bab19f"], Infinity);
  const ore = new Stones(["#d9a520", "#efc13a", "#f7d768"], Infinity, "#8a6412");
  const put = (p: TilePt, r: number, s: number) => {
    if (gold && noise(s * 1.9) < 0.2) ore.add(lump(p, r * 0.75, s, 6), noise(s), 1.6);
    else stones.add(lump(p, r, s, 5, 1 + noise(s + 2) * 0.4), noise(s + 1), 1 + r * 12);
  };
  [q.mine, ...q.chunks].forEach((b, k) => {
    for (let i = 0; i < 11; i++) {
      const s = seed + k * 41 + i * 5.7;
      const side = noise(s) < 0.5;
      const t = noise(s + 1.3);
      const out = 0.02 + noise(s + 2.1) ** 2 * 0.16;
      const p = side ? { x: b.x + t * b.w, y: b.y + b.d + out } : { x: b.x + b.w + out, y: b.y + t * b.d };
      const o = mouthOf(q.mine);
      if (free(q, p, 0) && !(p.x > o.u0 - 0.1 && p.x < o.u1 + 0.1 && p.y < o.y + 1.2 && p.y > o.y - 0.1)) put(p, STONE * (0.5 + noise(s + 3) * 0.8) * (1 - out * 2), s);
    }
  });
  const n = Math.round(14 * q.r);
  for (let i = 0; i < n; i++) {
    const s = seed + 700 + i * 3.9;
    const a = ((i + noise(s)) / n) * Math.PI * 2;
    const d = q.r * (0.9 + noise(s + 1) * 0.1);
    const p = { x: q.at.x + Math.cos(a) * d, y: q.at.y + Math.sin(a) * d };
    if (free(q, p, 0.02)) put(p, STONE * (0.4 + noise(s + 2) * 0.9), s);
  }
  for (let i = 0; i < 16 * q.r; i++) {
    const s = seed + 300 + i * 6.3;
    const a = noise(s) * Math.PI * 2;
    const d = Math.sqrt(noise(s + 1)) * q.r * 0.88;
    const p = { x: q.at.x + Math.cos(a) * d, y: q.at.y + Math.sin(a) * d };
    if (free(q, p, 0.05)) put(p, STONE * (0.22 + noise(s + 2) * 0.35), s);
  }
  return [...stones.ops(false), ...ore.ops(false)];
}

function rimGrass(q: Quarry): SurfaceOp[] {
  const seed = seedAt(q.at) + 90;
  const tufts = new Tufts();
  const n = Math.round(13 * q.r);
  for (let i = 0; i < n; i++) {
    const s = seed + i * 4.3;
    if (noise(s + 5) < 0.25) continue;
    const a = ((i + noise(s) * 1.6) / n) * Math.PI * 2;
    const d = q.r * (1.01 - noise(s + 1) * 0.1);
    const p = { x: q.at.x + Math.cos(a) * d, y: q.at.y + Math.sin(a) * d };
    if (free(q, p, 0.02)) tufts.add(p, 0.95 * (0.7 + noise(s + 2) * 0.6), s);
  }
  return tufts.ops(false);
}

function cracks(q: Quarry): SurfaceOp {
  const n = Math.round(q.r * 4);
  const seed = seedAt(q.at) + 40;
  const out: Pt[][] = [];
  for (let i = 0; i < n; i++) {
    const s = seed + i * 9.1;
    const a = noise(s) * Math.PI * 2;
    let p = { x: q.at.x + Math.cos(a) * noise(s + 1) * q.r * 0.75, y: q.at.y + Math.sin(a) * noise(s + 1) * q.r * 0.75 };
    let turn = noise(s + 2) * 6.28;
    let w = 0.022;
    for (let k = 0; k < 4; k++) {
      turn += (noise(s + k * 1.7 + 3) - 0.5) * 1.5;
      const to = { x: p.x + Math.cos(turn) * 0.2, y: p.y + Math.sin(turn) * 0.2 };
      const [nx, ny] = [-Math.sin(turn), Math.cos(turn)];
      if (free(q, to, 0.02)) out.push(px([{ x: p.x + nx * w, y: p.y + ny * w }, { x: to.x + nx * w * 0.7, y: to.y + ny * w * 0.7 }, { x: to.x - nx * w * 0.7, y: to.y - ny * w * 0.7 }, { x: p.x - nx * w, y: p.y - ny * w }]));
      p = to;
      w *= 0.7;
    }
  }
  return polyOp(out, "rgba(70,60,48,.5)");
}

function floorOf(q: Quarry, lod: boolean): SurfaceOp[] {
  return lod ? beds(q) : [...beds(q), cracks(q), skirt(q), ...rails(q), ...litter(q), ...rimGrass(q)];
}

/** The sharp ground of every quarry and gold mine, over the soft base in the ground bake. */
export const quarryFloors = (village: Village, lod: boolean): SurfaceOp[] => [...sitesOf(village).values()].flatMap((site) => (site.kind === "quarry" ? floorOf(site, lod) : []));
