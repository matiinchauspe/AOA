// Open ploughland in relief behind a low stone edge; maize when ripe, a plough at rest when not.
import { noise } from "./colors";
import type { Draw2D } from "./draw2d";
import { iso, type Pt } from "./iso";
import type { Prop, Scenery } from "./props";
import { basket, shade } from "./squarethings";
import { drift, polyOp, type TilePt } from "./roadshapes";
import type { SurfaceOp } from "./surface";
import { fieldOf, flat, plotOf, roll, soil, type Plot } from "./fieldplot";
import { keptProps } from "./keptprops";
import { bar, dots, leaf, LINE, lines, lumpy, polys, round, shadeUnder } from "./inks";

const ROWS = 7;

/** Rows run along y and swing together, as an ox team turns. */
function rowAt(f: Plot, i: number, t: number): TilePt {
  const swing = (roll(f, 1) < 0.5 ? -1 : 1) * 0.1 * Math.sin(t * Math.PI * 1.15 + roll(f, 2));
  const u = (i + 0.5) / ROWS;
  return { x: f.x + 0.12 + u * (f.w - 0.24) + swing, y: f.y + 0.08 + t * (f.d - 0.16) };
}

/** A few plants of one row together, so a stand of maize costs a third of the fills. */
function maize(plants: readonly { p: TilePt; k: number }[], lift: number): Prop {
  const [feet, dark, stems, light, cobs, husks, tassels]: [[number, number, number, number][], Pt[][], Pt[][], Pt[][], Pt[][], Pt[][], Pt[][]] = [[], [], [], [], [], [], []];
  for (const { p, k } of plants) {
    const [x, y] = iso(p.x, p.y, lift);
    const h = 29 + noise(k) * 7;
    const lean = (noise(k + 1) - 0.4) * 3;
    const on = (t: number): Pt => [x + lean * t, y - h * t];
    const blade = (i: number): Pt[] => {
      const t = 0.12 + i * 0.13;
      const dir = (i % 2 ? 1 : -1) * (noise(k + i * 3) < 0.12 ? -1 : 1);
      const reach = 8 + noise(k + i) * 3;
      const [sx, sy] = on(t);
      const top: Pt = [sx + dir * reach * 0.45, sy - 6.4];
      return [[sx, sy + 1], [top[0], top[1] + 2.4], [sx + dir * reach, sy - 2.5 + noise(k + i * 2) * 5], [top[0] + dir * 0.6, top[1] - 0.4], [sx, sy - 1.8]];
    };
    feet.push([x + 1, y + 0.6, 5, 2.2]);
    dark.push(...[0, 2, 4].map(blade));
    stems.push(bar([x, y], on(0.95), 2.1, 1.2));
    light.push(...[1, 3, 5].map(blade));
    for (const [t, side] of noise(k + 7) < 0.5 ? [[0.42, 1], [0.56, -1]] : [[0.48, noise(k) < 0.5 ? 1 : -1]]) {
      const [cx, cy] = on(t!);
      cobs.push(leaf(cx, cy, cx + side! * 4.6, cy - 8.6, 2.3));
      husks.push(leaf(cx, cy + 0.8, cx + side! * 4.6, cy - 4.6, 1.3, side! * 0.8));
    }
    const [tx, ty] = on(0.94);
    for (let i = 0; i < 5; i++) tassels.push(leaf(tx, ty, tx + (i - 2) * 2.3, ty - 7.4 + Math.abs(i - 2) * 1.7, 0.75));
  }
  const edge = "rgba(24,48,18,.85)";
  return {
    depth: Math.max(...plants.map(({ p }) => p.x + p.y)),
    draw: (ctx) => {
      dots(ctx, feet, "rgba(30,20,8,.26)");
      polys(ctx, dark, "#3f7430", edge, 0.6);
      polys(ctx, stems, "#7c9c42", edge, 0.6);
      polys(ctx, light, "#6da544", edge, 0.6);
      polys(ctx, cobs, "#f0bf3a", "rgba(110,64,8,.85)", 0.6);
      polys(ctx, husks, "#a9c765", "rgba(24,48,18,.7)", 0.5);
      polys(ctx, tassels, "#e3bd62", "rgba(110,70,20,.6)", 0.4);
    },
  };
}

/** A cut stalk left in the ground. */
function stub(p: TilePt, k: number, lift: number): Pt[] {
  const [x, y] = iso(p.x, p.y, lift);
  return bar([x, y], [x + (noise(k) - 0.5) * 3, y - 4 - noise(k + 1) * 2], 2, 1.6);
}

/** A wheeled wooden plough pointing up the row; `a` runs along it, `b` across, both in tiles. */
function plough(p: TilePt): Prop {
  const at = (a: number, b: number, z: number): Pt => iso(p.x + b, p.y - a, z);
  const wheel = at(0.78, 0, 6.4);
  return {
    depth: p.x + p.y + 0.3,
    draw: (ctx) => {
      polys(ctx, [[at(-0.75, -0.12, 0), at(0.9, -0.1, 0), at(0.9, 0.14, 0), at(-0.4, 0.2, 0)]], "rgba(30,20,8,.28)");
      const handle = (b: number, tone: string) => {
        const [foot, elbow, grip, end] = [at(-0.02, b * 0.3, 4), at(-0.46, b, 14), at(-0.74, b * 1.25, 21), at(-0.92, b * 1.3, 21.5)];
        polys(ctx, [bar(foot, elbow, 3, 2.7), bar(elbow, grip, 2.7, 2.5)], tone, LINE, 0.9);
        polys(ctx, [bar(grip, end, 3.2, 3)], "#4e331e", LINE, 0.7);
      };
      handle(-0.13, "#7b5230");
      polys(ctx, [bar(at(-0.4, -0.13, 13), at(-0.4, 0.13, 13), 2)], "#8a5f38", LINE, 0.7);
      // The wheel stands under the beam's nose.
      polys(ctx, [Array.from({ length: 14 }, (_, i): Pt => { const t = (i / 14) * Math.PI * 2; return [wheel[0] + Math.cos(t) * 5.6, wheel[1] - Math.cos(t) * 2.4 + Math.sin(t) * 6.6]; })], "#6d4828", LINE, 1);
      polys(ctx, [Array.from({ length: 12 }, (_, i): Pt => { const t = (i / 12) * Math.PI * 2; return [wheel[0] + Math.cos(t) * 3.7, wheel[1] - Math.cos(t) * 1.6 + Math.sin(t) * 4.5]; })], "#a98a5a");
      lines(ctx, [0, 1, 2].map((i): Pt[] => { const t = i * 1.05 + 0.3; const [dx, dy] = [Math.cos(t) * 4, -Math.cos(t) * 1.7 + Math.sin(t) * 5]; return [[wheel[0] - dx, wheel[1] - dy], [wheel[0] + dx, wheel[1] + dy]]; }), "#4e331e", 1.2);
      dots(ctx, [[...wheel, 1.7, 1.8]], "#3a2616");
      polys(ctx, [bar(at(-0.12, 0, 9), at(0.86, 0, 14.4), 4.4, 3.4)], "#96683c", LINE, 1);
      polys(ctx, [bar(at(-0.1, 0, 10), at(0.84, 0, 15.2), 1.1)], "#cf9f66");
      polys(ctx, [[at(0.4, 0.02, 14), at(0.46, 0.02, 14), at(0.42, 0.02, 1), at(0.34, 0.02, 2.4)]], "#7d868a", LINE, 0.8);
      // The share, then the board that turns the sod over.
      polys(ctx, [[at(0.34, 0, 0.4), at(0.04, 0.15, 0), at(-0.02, 0.02, 3.4), at(0.08, -0.02, 5)]], "#aab3b6", LINE, 0.9);
      polys(ctx, [[at(0.3, 0.01, 1), at(0.07, 0.12, 0.6), at(0.06, 0.02, 3)]], "#dfe5e5");
      polys(ctx, [round([at(0.1, 0.03, 3), at(0.02, 0.05, 11), at(-0.22, 0.1, 12.4), at(-0.42, 0.24, 9), at(-0.34, 0.22, 1.4), at(-0.04, 0.12, 0.4)], 0.18)], "#8a5c34", LINE, 1);
      lines(ctx, [[at(0.03, 0.06, 7.4), at(-0.2, 0.12, 8.6), at(-0.38, 0.22, 6)], [at(0.03, 0.08, 4), at(-0.18, 0.14, 5), at(-0.35, 0.22, 3.6)]], "rgba(50,28,12,.55)", 0.8);
      handle(0.13, "#a5743f");
    },
  };
}

function cobBasket(ctx: Draw2D, x: number, y: number) {
  basket(ctx, x, y, "#c99a2e");
  const [cx, cy] = iso(x, y, 9);
  // Stood on end and fanned, husks still on.
  const cobs = [-2.6, 2.8, -4.6, 0.2, 4.8].map((u, i) => ({ foot: [cx + u * 0.9, cy + (i < 2 ? -0.6 : 1.4)] as Pt, tip: [cx + u * 1.75, cy - (i < 2 ? 11 : 8.4) + Math.abs(u) * 0.4] as Pt }));
  polys(ctx, cobs.map(({ foot, tip }) => leaf(...foot, ...tip, 2.3)), "#f0bf3a", "rgba(110,64,8,.85)", 0.6);
  polys(ctx, cobs.map(({ foot, tip }) => leaf(foot[0] - 1, foot[1] + 0.8, foot[0] + (tip[0] - foot[0]) * 0.5 - 1.8, foot[1] + (tip[1] - foot[1]) * 0.55, 1.2)), "#a9c765", "rgba(24,48,18,.7)", 0.5);
}

function crow(p: TilePt, dir: number): Prop {
  const [x, y] = iso(p.x, p.y, 4);
  const at = (u: number, v: number): Pt => [x + dir * u, y - v];
  return {
    depth: p.x + p.y,
    draw: (ctx) => {
      dots(ctx, [[x, y + 0.4, 4.4, 1.7]], "rgba(30,20,8,.3)");
      lines(ctx, [[at(-0.8, 0), at(-0.4, 3)], [at(1, 0), at(1, 3)]], "#2c2420", 0.8);
      polys(ctx, [round([at(-8, 2.4), at(-3, 2.2), at(2, 2.4), at(4, 5.6), at(3.4, 8.4), at(-1.6, 6.8)], 0.2)], "#2d2b33", LINE, 0.7);
      dots(ctx, [[...at(4, 9), 2.2, 2.1]], "#34323c");
      polys(ctx, [[at(5.6, 9.8), at(9, 8.4), at(5.6, 8)]], "#c49a3c", LINE, 0.4);
      polys(ctx, [leaf(...at(2, 6.2), ...at(-6.4, 3.2), 1.6)], "#4d4c5a");
      dots(ctx, [[...at(4.7, 9.5), 0.5, 0.5]], "#f0e6c8");
    },
  };
}

function sack(p: TilePt, k: number): Prop {
  const [x, y] = iso(p.x, p.y);
  return {
    depth: p.x + p.y,
    draw: (ctx) => {
      shadeUnder(ctx, x + 1.4, y + 0.6, 8, 3.6);
      polys(ctx, [round([[x - 6.6, y + 0.6], [x + 6.6, y + 0.8], [x + 7.2, y - 6], [x + 5.4, y - 11.4], [x - 5, y - 11.6], [x - 7.4, y - 5.6]], 0.26)], "#d2b88a", LINE, 1);
      polys(ctx, [round([[x + 1.6, y + 0.8], [x + 6.4, y + 0.6], [x + 6.8, y - 6], [x + 5, y - 11], [x + 2.2, y - 11]], 0.2)], "rgba(110,76,36,.3)");
      dots(ctx, [[x, y - 11.6, 5.4, 2.5]], "#a98c5c");
      dots(ctx, [[x, y - 12, 4.2, 1.9]], k ? "#efc33e" : "#8f6a34");
      lines(ctx, [[[x - 3.4, y - 7], [x - 2.4, y - 2]], [[x + 0.6, y - 8], [x + 0.4, y - 3]]], "rgba(110,76,36,.5)", 0.7);
    },
  };
}

/** How much of each row still stands, by where the cutting began. */
const uncut = (f: Plot, i: number, t: number) => (f.index % 4 < 2 ? i / ROWS < 0.58 || (i < 5 && t < 0.4) : t < 0.6 + 0.16 * Math.sin(i * 1.9));

const ROCK = ["#a89d88", "#bfb49e", "#958b7b"];

/** One side of the low dry-stone edge: a course of big stones, then a broken one of smaller stones set on their joints. */
function stoneRow(a: TilePt, b: TilePt, seed: number, dim: number, gap?: [number, number]): Prop {
  const total = Math.hypot(b.x - a.x, b.y - a.y);
  const on = (s: number): Pt => iso(a.x + ((b.x - a.x) * s) / total, a.y + ((b.y - a.y) * s) / total);
  const slope = (on(1)[1] - on(0)[1]) / (on(1)[0] - on(0)[0]);
  const course = (from: number, z: number, size: number, high: number, k: number, keep: number) => {
    const out: { pts: Pt[]; top: Pt[]; tone: number }[] = [];
    for (let s = from, i = 0; s < total - 0.12; i++) {
      const long = size * (0.72 + noise(seed + k + i * 2.3) * 0.66);
      const m = s + long / 2;
      s += long;
      if ((gap && m > gap[0] * total && m < gap[1] * total) || noise(seed + k + i * 7.1) > keep) continue;
      const [x, y0] = on(m);
      const y = y0 - z + (noise(seed + i) - 0.5);
      const [r, h] = [long * 16.4, high * (0.8 + noise(seed + k + i * 3.9) * 0.45)];
      const j = (n: number) => (noise(seed + k + i * 5 + n) - 0.5) * 1.5;
      const lean = (u: number) => u * slope * 0.8;
      const base: Pt[] = [[x - r, y + lean(-r) + 1.6], [x + r, y + lean(r) + 1.6], [x + r * 0.96, y + lean(r) - h * 0.72 + j(1)], [x + r * 0.5, y + lean(r * 0.5) - h - 1.6 + j(2)], [x - r * 0.5, y - lean(r * 0.5) - h - 1.6 + j(3)], [x - r * 0.96, y - lean(r) - h * 0.72 + j(4)]];
      const top: Pt[] = [[x - r * 0.72, y - lean(r * 0.72) - h * 0.66 + j(4)], [x + r * 0.7, y + lean(r * 0.7) - h * 0.66 + j(1)], [x + r * 0.42, y + lean(r * 0.42) - h - 0.8 + j(2)], [x - r * 0.42, y - lean(r * 0.42) - h - 0.8 + j(3)]];
      out.push({ pts: round(base, 0.24), top: round(top, 0.24), tone: Math.floor(noise(seed + k + i * 9.7) * 3) });
    }
    return out;
  };
  const low = course(0.06, 0, 0.27, 5.4, 0, 1);
  const high = course(0.16, 5, 0.22, 4, 60, 0.52);
  const [x0, y0] = on(0);
  const [x1, y1] = on(total);
  return {
    depth: 0,
    draw: (ctx) => {
      const shadeAt = (t0: number, t1: number) => lines(ctx, [[[x0 + (x1 - x0) * t0 + 1.5, y0 + (y1 - y0) * t0 + 2], [x0 + (x1 - x0) * t1 + 1.5, y0 + (y1 - y0) * t1 + 2]]], "rgba(30,24,8,.26)", 5.5);
      if (gap) { shadeAt(0, gap[0]); shadeAt(gap[1], 1); } else shadeAt(0, 1);
      for (const row of [low, high]) {
        ROCK.forEach((c, k) => polys(ctx, row.filter((r) => r.tone === k).map((r) => r.pts), shade(c, 0.8 * dim), LINE, 0.9));
        ROCK.forEach((c, k) => polys(ctx, row.filter((r) => r.tone === k).map((r) => r.top), shade(c, 1.12 * (dim + 1) / 2)));
      }
    },
  };
}

/** A bigger stone holds each corner. */
function cornerStone(p: TilePt, seed: number, dim: number): Prop {
  const [x, y] = iso(p.x, p.y);
  const [r, h] = [6 + noise(seed) * 1.2, 6.4 + noise(seed + 1) * 1.6];
  const j = (n: number) => (noise(seed + n) - 0.5) * 2.2;
  const slab = (cy: number, k: number, high: number, n: number): [Pt[], Pt[]] => [
    round([[x - r * k, cy - 0.6], [x - r * k * 0.35, cy + 2.4], [x + r * k * 0.6, cy + 2], [x + r * k, cy - 1], [x + r * k * 0.94 + j(n) * 0.4, cy - high + j(n + 1) * 0.5], [x + r * k * 0.3, cy - high - 2 + j(n + 2) * 0.4], [x - r * k * 0.7, cy - high - 1 + j(n + 3) * 0.4]], 0.13),
    round([[x - r * k * 0.86, cy - high * 0.72], [x - r * k * 0.1, cy - high * 0.5 + 0.6], [x + r * k * 0.86, cy - high * 0.8], [x + r * k * 0.3, cy - high - 1.4], [x - r * k * 0.64, cy - high - 0.5]], 0.13),
  ];
  const [under, over] = [slab(y, 1, h, 3), slab(y - h + 0.6, 0.74, 4, 11)];
  return {
    depth: 0,
    draw: (ctx) => {
      dots(ctx, [[x + 1.4, y + 1.2, r + 2.4, 4]], "rgba(30,24,8,.26)");
      for (const [i, [body, top]] of [under, over].entries()) {
        const tone = ROCK[Math.floor(noise(seed + i * 5) * 3)]!;
        polys(ctx, [body], shade(tone, 0.8 * dim), LINE, 1);
        polys(ctx, [top], shade(tone, 1.13 * dim));
      }
    },
  };
}

/** The team comes in through a gap in one of the near sides. */
function edging(f: Plot): { back: Prop[]; left: Prop[]; right: Prop[] } {
  const { x, y, w, d, index } = f;
  const g = 0.18;
  const [nw, ne, se, sw] = [{ x: x - g, y: y - g }, { x: x + w + g, y: y - g }, { x: x + w + g, y: y + d + g }, { x: x - g, y: y + d + g }];
  const gap: [number, number] = [0.6, 0.86];
  const onRight = index % 4 < 2;
  return {
    back: [stoneRow(nw, ne, index + 3, 0.9), stoneRow(nw, sw, index + 11, 1.04), cornerStone(nw, index, 1)],
    left: [stoneRow(sw, se, index + 19, 1.04, onRight ? undefined : gap), cornerStone(sw, index + 5, 1.02)],
    right: [stoneRow(ne, se, index + 27, 0.82, onRight ? gap : undefined), cornerStone(ne, index + 7, 0.92), cornerStone(se, index + 9, 0.98)],
  };
}

export function plotProps(f: Plot): Prop[] {
  const { x, y, w, d, index, ripe } = f;
  const pieces: Prop[] = [];
  if (ripe) {
    const stubs: Pt[][] = [];
    for (let i = 0; i < ROWS; i++) {
      const stands: { p: TilePt; k: number }[][] = [];
      for (let j = 0; j < 9; j++) {
        const t = (j + 0.5 + (noise(index + i * 7 + j * 3) - 0.5) * 0.4) / 9;
        const k = index * 3 + i * 17 + j * 2.3;
        if (uncut(f, i, t)) (stands[Math.floor(j / 3)] ??= []).push({ p: rowAt(f, i, t), k });
        else stubs.push(stub(rowAt(f, i, t), k, 3));
      }
      for (const group of stands) if (group) pieces.push(maize(group, 3));
    }
    pieces.push({ depth: x + y - 0.1, draw: (ctx) => polys(ctx, stubs, "#c3aa62", "rgba(70,50,16,.8)", 0.5) });
    if (index % 4 < 2) {
      for (const [u, v] of [[0.8, 0.52], [0.9, 0.66]] as const) pieces.push({ depth: x + w * u + y + d * v, draw: (ctx) => cobBasket(ctx, x + w * u, y + d * v) });
      pieces.push(sack({ x: x + w * 0.72, y: y + d * 0.93 }, 1));
    } else {
      pieces.push(sack({ x: x + w * 0.3, y: y + d * 0.9 }, 1), sack({ x: x + w * 0.46, y: y + d * 0.95 }, 1));
      pieces.push(crow({ x: x + w * 0.8, y: y + d * 0.84 }, -1));
    }
  } else {
    const sown = 3 + (Math.floor(index / 2) % 3);
    const [dark, light]: [Pt[][], Pt[][]] = [[], []];
    for (let i = 0; i < sown; i++) {
      for (let j = 0; j < 13; j++) {
        const p = rowAt(f, index % 4 < 2 ? i : ROWS - 1 - i, (j + 0.5) / 13);
        const k = index + i * 13 + j * 1.9;
        const [px, py] = iso(p.x, p.y, 3.4);
        const s = 0.85 + noise(k) * 0.5;
        dark.push(leaf(px, py + 0.6, px - 5 * s, py - 4 * s, 1.4 * s, 1), leaf(px, py + 0.6, px + 0.6, py - 6.4 * s, 1.1 * s));
        light.push(leaf(px, py + 0.6, px + 5 * s, py - 4.4 * s, 1.5 * s, -1));
      }
    }
    pieces.push({ depth: x + y - 0.1, draw: (ctx) => { polys(ctx, dark, "#5b973c", "rgba(24,48,18,.7)", 0.5); polys(ctx, light, "#93c558", "rgba(24,48,18,.7)", 0.5); } });
    const bare = index % 4 < 2 ? 5 : 1;
    pieces.push(plough(rowAt(f, bare, 0.48 + roll(f, 6) * 0.14)));
    pieces.push(crow(rowAt(f, bare === 5 ? 5 : 2, 0.93), -1));
    if (bare === 5) pieces.push(crow(rowAt(f, 6, 0.2), 1));
    pieces.push(sack(index % 4 < 2 ? { x: x + w * 0.92, y: y + d * 0.92 } : { x: x + 0.1, y: y + d * 0.9 }, 0));
  }
  const { back, left, right } = edging(f);
  return fieldOf(f, back, pieces, [left, right]);
}

export function plotFloor(f: Plot, lod: boolean): SurfaceOp[] {
  const base = soil(f, 0.1, { rim: "#7b5f37", earth: "#5e4229", clod: "#4c341f", pale: "#80603d" }, lod);
  if (lod) return base;
  const N = 22;
  const strip = (i: number, a: number, b: number, lift: number, rough: number): Pt[] => {
    const side = (u: number, k: number) => Array.from({ length: N + 1 }, (_, j): TilePt => { const p = rowAt(f, i, j / N); return { x: p.x + u + (drift(j * 1.3, i * 9 + k + f.index) - 0.5) * rough, y: p.y }; });
    return [...flat(side(a, 1), lift), ...flat(side(b, 2), lift).reverse()];
  };
  const rows = Array.from({ length: ROWS }, (_, i) => i);
  const crumbs = rows.flatMap((i) => Array.from({ length: 16 }, (_, j): Pt[] => { const p = rowAt(f, i, (j + noise(i + j)) / 16); const [px, py] = iso(p.x + (noise(j * 3 + i) - 0.5) * 0.12, p.y, 2.5); return lumpy(px, py, 1.7 + noise(j + i * 5) * 1.3, 1.1, i * 9 + j, 6, 0.2); }));
  return [
    ...base,
    polyOp(rows.map((i) => strip(i, -0.15, 0.155, 0, 0.05)), "#46301c"),
    polyOp(rows.map((i) => strip(i, -0.125, 0.12, 2, 0.05)), "#6f4f31"),
    polyOp(rows.map((i) => strip(i, -0.11, 0.0, 3, 0.05)), "#8b6741"),
    polyOp(crumbs.filter((_, i) => i % 2), "#5a3f26"),
    polyOp(crumbs.filter((_, i) => i % 2 === 0), "#a07a50"),
  ];
}

/** All that stands on a field, stone edge included. The index is in the name: a new plan may sow the same ground differently. */
export const fieldProps = (item: Scenery, index: number): Prop[] => keptProps(item, `field|${item.x},${item.y},${index}`, () => plotProps(plotOf(item, index)));
