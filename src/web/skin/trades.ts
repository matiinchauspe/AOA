// What a work camp's trade leaves lying about. Every painter takes the middle of its thing, in tiles.
import { ellipse, fp, OUTLINE } from "./buildings";
import type { CampKind } from "./camps";
import { lerp, noise } from "./colors";
import { iso, type Pt } from "./iso";
import { disc, drum, shade } from "./squarethings";
import { contact, DARK, fish, INK, lines, log, PALE, planked, pole, slats, stick, WOOD, type Ctx } from "./marketkit";

export type Item = (ctx: Ctx, x: number, y: number) => void;
const STEEL = "#aab4bb";

// Tools, in world pixels.

/** An axe with its haft from `a` to the head at `b`. */
export function axe(ctx: Ctx, a: Pt, b: Pt, k = 1) {
  stick(ctx, a, b, 1.7 * k, "#9a6b3e");
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [ux, uy] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  const p = (along: number, out: number): Pt => [b[0] - ux * along * k - uy * out * k, b[1] - uy * along * k + ux * out * k];
  fp(ctx, [p(-0.5, -2), p(4.5, -2), p(4.5, 1.5), p(7.5, 6.5), p(-3, 7), p(-0.5, 1.5)], STEEL, INK, 0.9);
  fp(ctx, [p(7.5, 6.5), p(-3, 7), p(-2.2, 5.2), p(6.4, 4.8)], "#e6ecef");
}

export function pick(ctx: Ctx, a: Pt, b: Pt, k = 1) {
  stick(ctx, a, b, 1.7 * k, "#9a6b3e");
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [ux, uy] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  const p = (along: number, out: number): Pt => [b[0] - ux * along * k - uy * out * k, b[1] - uy * along * k + ux * out * k];
  ctx.beginPath();
  ctx.moveTo(...p(5, -10.5));
  ctx.quadraticCurveTo(...p(-4.5, 0), ...p(5, 10.5));
  ctx.quadraticCurveTo(...p(0.5, 0), ...p(5, -10.5));
  ctx.fillStyle = "#8f9aa3";
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  ctx.stroke();
}

export function shovel(ctx: Ctx, a: Pt, b: Pt) {
  stick(ctx, a, b, 1.6, "#9a6b3e");
  const [x, y] = b;
  fp(ctx, [[x - 3.4, y - 1], [x + 3, y - 1.8], [x + 3.4, y - 7], [x + 0.4, y - 10], [x - 3, y - 6.4]], STEEL, INK, 0.9);
}

const ROCK = ["#a29b8e", "#8d877b", "#b5ae9f"];
/** An angular stone, its lit top apart from its flank. World pixels, by its foot. */
export function stone(ctx: Ctx, x: number, y: number, r: number, seed: number, color?: string, vein?: string) {
  const c = color ?? ROCK[Math.floor(noise(seed) * 3)]!;
  const n = 7;
  const rim = Array.from({ length: n }, (_, i): Pt => {
    const a = (i / n) * Math.PI * 2 + noise(seed + i) * 0.5;
    const d = r * (0.84 + noise(seed + i * 2.7) * 0.28);
    return [x + Math.cos(a) * d, y - r * 0.55 + Math.sin(a) * d * 0.72];
  });
  const peak: Pt = [x - r * 0.12, y - r * 0.72];
  fp(ctx, rim, shade(c, 0.7), INK, 0.9);
  const lit = rim.filter((p) => p[1] < y - r * 0.4 || p[0] < x - r * 0.5);
  if (lit.length > 1) fp(ctx, [...lit, [x + r * 0.35, y - r * 0.4], [x - r * 0.3, y - r * 0.25]], shade(c, 1.06));
  lines(ctx, [[peak, [x + r * 0.3, y - r * 0.35]], [peak, [x - r * 0.62, y - r * 0.5]]], "rgba(255,250,235,.3)", 0.8);
  if (vein) for (const k of [0, 1]) fp(ctx, [[x - r * 0.4 + k * r * 0.6, y - r * 0.5 - k * 1.4], [x - r * 0.05 + k * r * 0.6, y - r * 0.75 - k], [x + r * 0.1 + k * r * 0.5, y - r * 0.35]], vein);
}

const ORE = "#c9793e";

function oreHeap(ctx: Ctx, px: number, py: number, k: number, seed: number) {
  for (const [i, [dx, dy, r]] of ([[-6, -3, 4.6], [5, -3.4, 4.8], [-1, -7, 5], [0, -0.5, 5], [8, 0.6, 3.6], [-9, 0.4, 3.4]] as const).entries()) stone(ctx, px + dx * k, py + dy * k, r * k, seed + i * 3.1, undefined, i % 2 ? undefined : ORE);
}

// Lumber.

export const sawhorse: Item = (ctx, x, y) => {
  contact(ctx, x, y + 0.05, 25, 11);
  for (const u of [-0.3, 0.26]) {
    stick(ctx, iso(x + u, y - 0.2, 0), iso(x + u, y + 0.12, 20), 2.4, WOOD);
    stick(ctx, iso(x + u, y + 0.2, 0), iso(x + u, y - 0.12, 20), 2.4, WOOD);
  }
  log(ctx, x - 0.52, y, 18, "x", 1.02, 6.2);
  // The saw stands in the cut, across the log.
  const s = (u: number, z: number) => iso(x + 0.02, y + u, z);
  fp(ctx, [s(-0.27, 24), s(0.3, 24), s(0.3, 28.6), s(0.03, 30), s(-0.27, 28.6)], STEEL, INK, 0.9);
  stick(ctx, s(-0.29, 23), s(-0.29, 32), 2, PALE);
  stick(ctx, s(0.32, 22), s(0.32, 31.6), 2, PALE);
  const [dx, dy] = iso(x + 0.06, y + 0.26);
  for (let i = 0; i < 6; i++) ellipse(ctx, dx + (noise(i) - 0.5) * 15, dy + (noise(i * 3) - 0.5) * 6, 2, 1, "#e6c88f");
};

export const logPile: Item = (ctx, x, y) => {
  contact(ctx, x, y, 27, 12);
  const r = 6;
  for (const [row, n] of [[0, 3], [1, 2], [2, 1]] as const) {
    for (let i = 0; i < n; i++) log(ctx, x - 0.42 - noise(row * 3 + i) * 0.08, y + (i - (n - 1) / 2) * 0.29, r + row * 9.6, "x", 0.88, r, 0.92 + noise(row + i * 7) * 0.24);
  }
};

export const stump: Item = (ctx, x, y) => {
  contact(ctx, x, y, 13, 6);
  const [px, py] = iso(x, y);
  for (const [dx, dy, t] of [[-14, 1, 0.3], [12, 4, -0.5], [-6, 8, 0.1]] as const) stick(ctx, [px + dx - 4, py + dy + t * 4], [px + dx + 4, py + dy - t * 4], 3.6, "#d3a96e");
  drum(ctx, px, py, { r0: 10, r1: 8.6, z0: 0, z1: 12, color: "#7d5534", courses: 1, blocks: 5 });
  disc(ctx, px, py - 12, 8.6, "#dcb67e");
  ellipse(ctx, px, py - 12, 5, 2.4, "#c79a60");
  ellipse(ctx, px, py - 12, 2.2, 1.1, "#dcb67e");
  axe(ctx, [px + 13, py - 28], [px + 2, py - 14.5], 1.05);
};

function wheel(ctx: Ctx, x: number, y: number, r: number, rim = "#4b4a4e", hub = "#8d8a86") {
  ellipse(ctx, x, y, r * 0.82, r, rim);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.9;
  ctx.stroke();
  ellipse(ctx, x, y, r * 0.5, r * 0.62, hub);
  ellipse(ctx, x, y, r * 0.2, r * 0.25, "#2e2b2a");
}

/** An iron-bound tub on a stub of track. */
export const oreCart: Item = (ctx, x, y) => {
  contact(ctx, x, y + 0.04, 27, 12);
  for (let u = -0.5; u < 0.56; u += 0.2) planked(ctx, x + u, y - 0.3, 0, 0.09, 0.6, 1.6, DARK, 1);
  for (const v of [-0.2, 0.18]) stick(ctx, iso(x - 0.58, y + v, 2.4), iso(x + 0.62, y + v, 2.4), 1.7, "#7f868c");
  for (const u of [-0.2, 0.24]) wheel(ctx, ...iso(x + u, y + 0.22, 5.6), 4.6);
  const box = (g: number, z: number) => [iso(x - 0.36 - g, y - 0.18 - g, z), iso(x + 0.36 + g, y - 0.18 - g, z), iso(x + 0.36 + g, y + 0.18 + g, z), iso(x - 0.36 - g, y + 0.18 + g, z)] as const;
  const [lo, hi] = [box(0, 7), box(0.07, 23)];
  fp(ctx, [lo[3], lo[2], hi[2], hi[3]], "#8a6240", INK, 1);
  fp(ctx, [lo[1], lo[2], hi[2], hi[1]], "#5f422b", INK, 1);
  lines(ctx, [0.36, 0.68].flatMap((t): [Pt, Pt][] => [[lo[3], hi[3], lo[2], hi[2]], [lo[2], hi[2], lo[1], hi[1]]].map(([a, b, c, d]) => [[lerp(a![0], b![0], t), lerp(a![1], b![1], t)], [lerp(c![0], d![0], t), lerp(c![1], d![1], t)]])), "rgba(40,22,10,.45)");
  for (const t of [0.12, 0.88]) stick(ctx, [lerp(lo[3][0], lo[2][0], t), lerp(lo[3][1], lo[2][1], t)], [lerp(hi[3][0], hi[2][0], t), lerp(hi[3][1], hi[2][1], t)], 1.9, "#5c6066");
  fp(ctx, [...hi], "#3a2a1e", INK, 1.4);
  const [px, py] = iso(x, y, 21);
  oreHeap(ctx, px, py + 3, 0.98, x);
  lines(ctx, [[hi[3], hi[2]], [hi[2], hi[1]]], "#6d7278", 2.2);
};

export const orePile: Item = (ctx, x, y) => {
  contact(ctx, x, y, 24, 11);
  const [px, py] = iso(x, y);
  for (const [i, [dx, dy, r]] of ([[4, -8, 8], [-10, -4, 8], [15, -2, 7], [2, -13, 6.4], [-1, 3, 8.4], [-16, 4, 5], [12, 6, 5.4]] as const).entries()) stone(ctx, px + dx, py + dy, r, x * 3 + i * 2.9, undefined, i % 3 === 0 ? ORE : undefined);
};

/** Picks and a shovel leaning in a rack. */
export const pickRack: Item = (ctx, x, y) => {
  contact(ctx, x, y, 20, 9);
  pole(ctx, x - 0.36, y, 24, 2.6);
  pole(ctx, x + 0.36, y, 24, 2.6);
  stick(ctx, iso(x - 0.44, y, 21), iso(x + 0.44, y, 21), 2.4, WOOD);
  pick(ctx, iso(x - 0.2, y + 0.18, 0), iso(x - 0.2, y - 0.02, 29));
  pick(ctx, iso(x + 0.26, y + 0.2, 0), iso(x + 0.24, y - 0.02, 30));
  shovel(ctx, iso(x + 0.04, y + 0.2, 0), iso(x + 0.02, y, 21));
};

/** Along x, keel down, its thwarts and a pair of oars inside. */
export const boat: Item = (ctx, x, y) => {
  contact(ctx, x, y + 0.03, 33, 13);
  const L = 0.66;
  const N = 12;
  const half = (t: number) => 0.27 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(t), 2.6)), 0.8);
  const edge = (side: number, z: number, k = 1) => Array.from({ length: N + 1 }, (_, i): Pt => {
    const t = (i / N) * 2 - 1;
    return iso(x + t * L * (z < 4 ? 0.82 : 1), y + side * half(t) * k * (z < 4 ? 0.55 : 1), z + (z < 4 ? 0 : Math.pow(Math.abs(t), 3) * 6));
  });
  const [keel, rim, far, mid] = [edge(1, 1), edge(1, 12), edge(-1, 12), edge(1, 7, 0.9)];
  fp(ctx, [...keel, ...[...rim].reverse()], "#a4683c", INK, 1);
  fp(ctx, [...keel, ...[...mid].reverse()], "rgba(40,20,8,.2)");
  fp(ctx, [...far, ...[...rim].reverse()], "#5a3b26", INK, 1);
  fp(ctx, [...edge(-1, 12), ...[...edge(-1, 9, 0.3)].reverse()], "#8a5c38");
  for (const t of [-0.34, 0.24]) fp(ctx, [iso(x + t * L - 0.05, y - half(t), 11), iso(x + t * L + 0.07, y - half(t), 11), iso(x + t * L + 0.07, y + half(t), 11), iso(x + t * L - 0.05, y + half(t), 11)], "#c99a5e", INK, 0.9);
  ctx.beginPath();
  for (const list of [rim, far]) list.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
  ctx.strokeStyle = "#d8ad6f";
  ctx.lineWidth = 1.7;
  ctx.stroke();
  stick(ctx, iso(x - 0.62, y + 0.08, 15), iso(x + 0.34, y - 0.06, 14), 1.7, PALE);
  fp(ctx, [iso(x + 0.3, y - 0.12, 14), iso(x + 0.58, y - 0.14, 14), iso(x + 0.58, y - 0.03, 14), iso(x + 0.3, y, 14)], "#cfa266", INK, 0.8);
};

/** A net drying between two poles, corks along its head rope. */
export const netRack: Item = (ctx, x, y) => {
  contact(ctx, x, y, 21, 8, 0.2);
  const w = 0.46;
  const at = (t: number, v: number): Pt => {
    const sag = 4 * t * (1 - t);
    return iso(x - w + t * 2 * w, y + v * 0.1, lerp(33 - sag * 5, 6 - sag * 2 + Math.sin(t * 9) * 1.6, v));
  };
  const N = 8;
  const edge = (v: number) => Array.from({ length: N + 1 }, (_, i) => at(i / N, v));
  pole(ctx, x - w, y, 36, 2.6);
  fp(ctx, [...edge(0), ...edge(1).reverse()], "rgba(214,196,150,.3)");
  const mesh: [Pt, Pt][] = [];
  for (let i = -5; i < N; i++) {
    for (let r = 0; r < 5; r++) {
      const [a, b] = [i + r, i + r + 1];
      if (a >= 0 && b <= N) mesh.push([at(a / N, r / 5), at(b / N, (r + 1) / 5)]);
      const [c, d] = [N - a, N - b];
      if (d >= 0 && c <= N) mesh.push([at(c / N, r / 5), at(d / N, (r + 1) / 5)]);
    }
  }
  lines(ctx, mesh, "rgba(236,222,184,.95)", 0.9);
  ctx.beginPath();
  edge(0).forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
  ctx.strokeStyle = "#7a5a34";
  ctx.lineWidth = 1.3;
  ctx.stroke();
  for (let i = 1; i < N; i += 2) ellipse(ctx, ...at(i / N, 0), 2.3, 2, i % 4 === 1 ? "#d2502f" : "#f0e2c0");
  pole(ctx, x + w, y, 36, 2.6);
};

export const fishCrate: Item = (ctx, x, y) => {
  contact(ctx, x, y, 17, 8);
  planked(ctx, x - 0.27, y - 0.22, 0, 0.54, 0.44, 9, PALE, 2, false);
  fp(ctx, [iso(x - 0.23, y - 0.18, 9), iso(x + 0.23, y - 0.18, 9), iso(x + 0.23, y + 0.18, 9), iso(x - 0.23, y + 0.18, 9)], "#dfe9ec", OUTLINE);
  const [px, py] = iso(x, y, 11);
  for (const [dx, dy, a, c] of [[4, -5, 0.5, "#8fb2c4"], [-5, -1, 0.42, "#7ea1b8"], [4, 1.6, 0.52, "#c98a72"], [-3, 4.4, 0.5, "#8fb2c4"]] as const) fish(ctx, px + dx, py + dy, 14, a, c);
};

/** A hide laced into a frame. */
export const hideFrame: Item = (ctx, x, y) => {
  contact(ctx, x, y, 21, 8, 0.24);
  const w = 0.42;
  stick(ctx, iso(x - w, y - 0.3, 0), iso(x - w, y, 36), 2, DARK);
  pole(ctx, x - w, y, 39, 2.8);
  pole(ctx, x + w, y, 39, 2.8);
  stick(ctx, iso(x - w - 0.08, y, 35), iso(x + w + 0.08, y, 35), 2.4, WOOD);
  stick(ctx, iso(x - w, y, 5), iso(x + w, y, 5), 2.2, WOOD);
  const at = (u: number, z: number) => iso(x + u, y, z);
  const hide: Pt[] = [at(-0.3, 31), at(-0.1, 29), at(0.1, 29), at(0.3, 31), at(0.24, 24), at(0.27, 15), at(0.33, 9), at(0.14, 11), at(0, 7.4), at(-0.14, 11), at(-0.33, 9), at(-0.27, 15), at(-0.24, 24)];
  fp(ctx, hide, "#bd8450", INK, 1.1);
  fp(ctx, [at(-0.12, 27), at(0.08, 27), at(0.13, 19), at(0.06, 11), at(-0.1, 12), at(-0.15, 20)], "#d6a470");
  lines(ctx, [[at(-0.3, 31), at(-w, 34)], [at(0.3, 31), at(w, 34)], [at(-0.33, 9), at(-w, 6)], [at(0.33, 9), at(w, 6)], [at(-0.25, 20), at(-w, 20)], [at(0.25, 20), at(w, 20)], [at(0, 7.4), at(0, 5)]], "#efe0bb", 1);
};

/** Straw rings on a tripod, two arrows in it. */
export const target: Item = (ctx, x, y) => {
  contact(ctx, x, y, 17, 8);
  stick(ctx, iso(x, y - 0.36, 0), iso(x, y, 34), 2.2, DARK);
  for (const u of [-0.24, 0.24]) stick(ctx, iso(x + u, y + 0.08, 0), iso(x + u * 0.2, y, 36), 2.4, WOOD);
  const [px, py] = iso(x, y + 0.06, 21);
  const ring = (r: number, c: string, line = false) => fp(ctx, Array.from({ length: 22 }, (_, i): Pt => { const a = (i / 22) * Math.PI * 2; return [px + Math.cos(a) * r * 0.9, py + Math.cos(a) * r * 0.45 - Math.sin(a) * r]; }), c, line ? INK : undefined, 1);
  ctx.save();
  ctx.translate(2.4, -1.2);
  ring(13, "#a07f3e", true);
  ctx.restore();
  ring(13, "#e2c477", true);
  ring(9.4, "#c9452f");
  ring(6, "#f1e6cc");
  ring(2.8, "#c9452f");
  for (const [dx, dy] of [[-1, 1], [4.6, -3]] as const) {
    lines(ctx, [[[px + dx, py + dy], [px + dx - 12, py + dy + 4.4]]], "#4a3120", 1.3);
    fp(ctx, [[px + dx - 9.4, py + dy + 3.4], [px + dx - 13, py + dy + 2], [px + dx - 15, py + dy + 5.2], [px + dx - 11, py + dy + 6]], "#f4ead0", INK, 0.7);
  }
};

export function antlers(ctx: Ctx, x: number, y: number, k = 1) {
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(x + s * 1.4 * k, y);
    ctx.quadraticCurveTo(x + s * 9 * k, y - 2 * k, x + s * 8 * k, y - 13 * k);
    ctx.moveTo(x + s * 5.6 * k, y - 2.4 * k);
    ctx.lineTo(x + s * 4 * k, y - 8.4 * k);
    ctx.moveTo(x + s * 8.2 * k, y - 6 * k);
    ctx.lineTo(x + s * 12.4 * k, y - 11 * k);
    for (const [ink, w] of [["rgba(60,38,20,.85)", 3.1], ["#efe0c0", 1.8]] as const) {
      ctx.strokeStyle = ink;
      ctx.lineWidth = w * k;
      ctx.stroke();
    }
  }
}

/** A stag's skull on a carved post. */
export const trophy: Item = (ctx, x, y) => {
  pole(ctx, x, y, 34, 4.4, WOOD);
  const [px, py] = iso(x, y, 34);
  lines(ctx, [10, 16].map((z) => [[px - 2, py + z], [px + 2, py + z + 0.8]]), "#c9452f", 1.8);
  antlers(ctx, px, py - 1, 1.05);
  fp(ctx, [[px - 3.6, py - 3], [px + 3.6, py - 3], [px + 2.6, py + 3], [px + 1.4, py + 7.4], [px - 1.4, py + 7.4], [px - 2.6, py + 3]], "#efe3c8", INK, 1);
  for (const s of [-1, 1]) ellipse(ctx, px + s * 1.7, py + 0.6, 0.9, 1.1, "#3a2618");
};

/** Kept dry under a camp's roof: small enough to show below the front edge. Takes its far-left corner, 0.85 wide. */
export function store(ctx: Ctx, kind: CampKind, x: number, y: number) {
  if (kind === "lumber") {
    for (const [dx, z] of [[0.08, 4.4], [0.3, 4.4], [0.52, 4.4], [0.74, 4.4], [0.19, 11.6], [0.41, 11.6]] as const) log(ctx, x + dx, y, z, "y", 0.34, 4.3, 0.94 + dx * 0.2);
  } else if (kind === "mining") {
    for (const dx of [0.02, 0.44]) {
      slats(ctx, x + dx, y, 0, 0.36, 0.34, 9);
      const [px, py] = iso(x + dx + 0.18, y + 0.19, 9);
      for (const [i, [ox, oy]] of ([[-3.4, -1], [3.4, -1.6], [0, 1]] as const).entries()) stone(ctx, px + ox, py + oy, 4, dx * 9 + i * 3, undefined, i === 2 ? ORE : undefined);
    }
  } else if (kind === "dock") {
    for (const [dx, k] of [[0.2, 1], [0.64, 0.9]] as const) {
      const [px, py] = iso(x + dx, y + 0.2);
      for (const [r, z] of [[9, 0], [8, 2.6], [7, 5.2]] as const) drum(ctx, px, py, { r0: r * k, r1: r * k, z0: z, z1: z + 2.6, color: "#c9aa70" });
      disc(ctx, px, py - 7.8, 7 * k, "#dcc28a");
      ellipse(ctx, px, py - 7.8, 3 * k, 1.5 * k, "#5a4022");
    }
  } else {
// Folded pelts, two piles tied with cord.
    for (const [dx, n] of [[0.02, 5], [0.45, 3]] as const) {
      for (let i = 0; i < n; i++) planked(ctx, x + dx + noise(i + dx) * 0.03, y + noise(i * 3 + dx) * 0.03, i * 3.4, 0.36, 0.32, 3.4, ["#8c5a34", "#b3aa9c", "#bd7a3c", "#6e4a30", "#d0b48a"][(i + n) % 5]!, 1);
      const h = n * 3.4;
      lines(ctx, [[iso(x + dx + 0.19, y + 0.02, h), iso(x + dx + 0.19, y + 0.34, h)], [iso(x + dx + 0.19, y + 0.345, h), iso(x + dx + 0.19, y + 0.345, 0)]], "#efe0bb", 1.3);
    }
  }
}
