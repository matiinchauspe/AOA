// Timber, cloth and goods of the markets and the work camps.
import { ellipse, fp, OUTLINE, seg } from "./buildings";
import { lerp, noise } from "./colors";
import type { Draw2D } from "./draw2d";
import { iso, type Pt } from "./iso";
import { disc, drum, shade } from "./squarethings";

export type Ctx = Draw2D;
export const INK = "rgba(38,22,12,.72)";
export const WOOD = "#8a5e38";
export const DARK = "#5f4029";
export const PALE = "#b98d58";

export const contact = (ctx: Ctx, x: number, y: number, rx: number, ry: number, dark = 0.28) => {
  const [cx, cy] = iso(x, y);
  ellipse(ctx, cx + 2, cy + 1.5, rx, ry, `rgba(40,26,14,${dark})`);
};

/** A line with thickness, its lit side up and its outline. World pixels. */
export function stick(ctx: Ctx, a: Pt, b: Pt, w: number, color: string) {
  ctx.lineCap = "round";
  for (const [width, ink, dx, dy] of [[w + 1.5, INK, 0, 0], [w, shade(color, 0.86), 0, 0], [w * 0.42, shade(color, 1.18), -w * 0.18, -w * 0.18]] as const) {
    ctx.beginPath();
    seg(ctx, [a[0] + dx, a[1] + dy], [b[0] + dx, b[1] + dy]);
    ctx.strokeStyle = ink;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  ctx.lineCap = "butt";
}

/** A standing round pole with its foot in a dark patch. */
export function pole(ctx: Ctx, x: number, y: number, h: number, w = 3, color = WOOD, lean: Pt = [0, 0]) {
  const [px, py] = iso(x, y);
  ellipse(ctx, px + 1, py + 0.5, w * 1.5, w * 0.7, "rgba(40,26,14,.35)");
  stick(ctx, [px, py - 1], [px + lean[0], py - h + lean[1]], w, color);
}

export function rope(ctx: Ctx, a: Pt, b: Pt, sag = 0, color = "#cdb68a", w = 0.9) {
  ctx.beginPath();
  ctx.moveTo(...a);
  ctx.quadraticCurveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + sag * 2, ...b);
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.stroke();
}

export function lines(ctx: Ctx, list: readonly (readonly [Pt, Pt])[], color: string, w = 0.9) {
  ctx.beginPath();
  for (const [a, b] of list) seg(ctx, a, b);
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.stroke();
}

/** A box of planks: seams along the length of each face. `n` planks wide. */
export function planked(ctx: Ctx, x: number, y: number, z: number, w: number, d: number, h: number, color: string, n = 4, upright = true) {
  fp(ctx, [iso(x, y + d, z), iso(x + w, y + d, z), iso(x + w, y + d, z + h), iso(x, y + d, z + h)], shade(color, 0.94));
  fp(ctx, [iso(x + w, y, z), iso(x + w, y + d, z), iso(x + w, y + d, z + h), iso(x + w, y, z + h)], shade(color, 0.7));
  fp(ctx, [iso(x, y, z + h), iso(x + w, y, z + h), iso(x + w, y + d, z + h), iso(x, y + d, z + h)], shade(color, 1.14));
  const seams: [Pt, Pt][] = [];
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if (upright) seams.push([iso(x + w * t, y + d, z + 0.6), iso(x + w * t, y + d, z + h)]);
    else seams.push([iso(x, y + d, z + h * t), iso(x + w, y + d, z + h * t)], [iso(x + w, y, z + h * t), iso(x + w, y + d, z + h * t)]);
  }
  if (upright && d > 0.3) seams.push([iso(x + w, y + d / 2, z + 0.6), iso(x + w, y + d / 2, z + h)]);
  lines(ctx, seams, "rgba(45,25,12,.42)");
  outline(ctx, x, y, z, w, d, h);
}

export function outline(ctx: Ctx, x: number, y: number, z: number, w: number, d: number, h: number) {
  fp(ctx, [iso(x, y, z + h), iso(x + w, y, z + h), iso(x + w, y, z), iso(x + w, y + d, z), iso(x, y + d, z), iso(x, y + d, z + h)], null, INK, 1);
  lines(ctx, [[iso(x, y + d, z + h), iso(x + w, y + d, z + h)], [iso(x + w, y + d, z + h), iso(x + w, y, z + h)], [iso(x + w, y + d, z), iso(x + w, y + d, z + h)]], OUTLINE, 0.9);
}

/** A cylinder lying along x or y, its cut end towards the camera. `c` is the middle of the far end, in tiles and px; 40 px of radius make a tile. */
export function roll(ctx: Ctx, x: number, y: number, z: number, along: "x" | "y", len: number, r: number, color: string, end: string, rings: "wood" | "cloth" | "none" = "wood") {
  const a = iso(x, y, z);
  const b = along === "x" ? iso(x + len, y, z) : iso(x, y + len, z);
  const side = along === "x" ? -0.8 : 0.8;
  const N = 18;
  const at = (c: Pt, i: number, k = 1): Pt => {
    const t = (i / N) * Math.PI * 2;
    return [c[0] + Math.cos(t) * side * r * k, c[1] + Math.cos(t) * 0.4 * r * k - Math.sin(t) * r * k];
  };
  const dir: Pt = [b[0] - a[0], b[1] - a[1]];
  const across = (i: number) => (at([0, 0], i)[0] * dir[1] - at([0, 0], i)[1] * dir[0]) * (along === "x" ? 1 : -1);
  let top = 0;
  let low = 0;
  for (let i = 0; i < N; i++) {
    if (across(i) > across(top)) top = i;
    if (across(i) < across(low)) low = i;
  }
  // The near flank runs over the top from one tangent to the other, by way of angle 0 or of its far side.
  const front = along === "x" ? 0 : 0;
  const path: number[] = [];
  for (let i = low; ; i = (i + 1) % N) {
    path.push(i);
    if (i === top) break;
  }
  const run = path.includes(front) ? path : Array.from({ length: N - path.length + 2 }, (_, k) => (top + k) % N);
  fp(ctx, Array.from({ length: N }, (_, i) => at(a, i)), shade(color, 0.8), INK, 1);
  for (let k = 0; k < run.length - 1; k++) {
    const [i, j] = [run[k]!, run[k + 1]!];
    const up = Math.sin(((i + 0.5) / N) * Math.PI * 2);
    fp(ctx, [at(a, i), at(b, i), at(b, j), at(a, j)], shade(color, 0.84 + up * 0.26 + (along === "y" ? -0.06 : 0)));
  }
  lines(ctx, [[at(a, run[0]!), at(b, run[0]!)], [at(a, run[run.length - 1]!), at(b, run[run.length - 1]!)]], INK, 1);
  if (rings === "wood" && len > 0.3) {
    const bark: [Pt, Pt][] = [];
    for (let k = 1; k < run.length - 1; k += 2) {
      const [s, e] = [noise(k * 3.1 + len + x) * 0.4, 0.55 + noise(k * 5.7 + y) * 0.4];
      const [p, q] = [at(a, run[k]!), at(b, run[k]!)];
      bark.push([[lerp(p[0], q[0], s), lerp(p[1], q[1], s)], [lerp(p[0], q[0], e), lerp(p[1], q[1], e)]]);
    }
    lines(ctx, bark, "rgba(45,25,12,.35)", 0.8);
  }
  fp(ctx, Array.from({ length: N }, (_, i) => at(b, i)), end, INK, 1);
  if (rings === "none") return;
  if (r > 2.4) fp(ctx, Array.from({ length: N }, (_, i) => at(b, i, 0.58)), null, shade(end, 0.72), 0.8);
  if (r > 4) fp(ctx, Array.from({ length: N }, (_, i) => at(b, i, 0.24)), shade(end, 0.8));
}

export const LOG = { bark: "#7d5534", cut: "#dcb67e" };
export const log = (ctx: Ctx, x: number, y: number, z: number, along: "x" | "y", len: number, r: number, tone = 1) => roll(ctx, x, y, z, along, len, r, shade(LOG.bark, tone), shade(LOG.cut, 0.94 + (tone - 1) * 0.5));

const blob = (ctx: Ctx, x: number, y: number, rx: number, ry: number, fill: string, line = true) => {
  ellipse(ctx, x, y, rx, ry, fill);
  if (!line) return;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.9;
  ctx.stroke();
};

// Goods, all placed in world pixels by the middle of their foot.

export function loaf(ctx: Ctx, x: number, y: number, k = 1, tone = 1) {
  const crust = shade("#c98a3f", tone);
  ctx.beginPath();
  ctx.moveTo(x - 6 * k, y - 3.4 * k);
  ctx.bezierCurveTo(x - 7 * k, y - 8 * k, x + 2 * k, y - 6 * k, x + 6 * k, y - 0.6 * k);
  ctx.bezierCurveTo(x + 6 * k, y + 2.4 * k, x - 3 * k, y + 1.4 * k, x - 6 * k, y - 3.4 * k);
  ctx.fillStyle = crust;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.9;
  ctx.stroke();
  lines(ctx, [-2.6, 0, 2.6].map((o) => [[x + (o - 0.9) * k, y + (o * 0.5 - 1.6) * k], [x + (o + 1.1) * k, y + (o * 0.5 - 4) * k]]), "#f3d69a", 1.2 * k);
}

/** A wheel lying flat; a wedge cut out shows the paste. */
export function cheese(ctx: Ctx, x: number, y: number, r = 6, h = 4.5, color = "#e6b440", cut = false) {
  ctx.beginPath();
  ctx.moveTo(x - r, y - h);
  ctx.lineTo(x - r, y);
  ctx.ellipse(x, y, r, r * 0.5, 0, Math.PI, 0, true);
  ctx.lineTo(x + r, y - h);
  ctx.closePath();
  ctx.fillStyle = shade(color, 0.84);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.9;
  ctx.stroke();
  blob(ctx, x, y - h, r, r * 0.5, shade(color, 1.1));
  if (!cut) return;
  const [p, q]: [Pt, Pt] = [[x - r * 0.62, y - h + r * 0.39], [x + r * 0.55, y - h + r * 0.42]];
  fp(ctx, [[x, y - h], p, [p[0], p[1] + h], [x, y]], "#fbe7a0", OUTLINE, 0.8);
  fp(ctx, [[x, y - h], q, [q[0], q[1] + h], [x, y]], "#f0d27c", OUTLINE, 0.8);
  for (const [dx, dy] of [[-0.35, 0.55], [0.3, 0.5]] as const) ellipse(ctx, x + dx * r, y - h + dy * r + 1.4, 0.8, 0.8, "#c99a3a");
}

export function cabbage(ctx: Ctx, x: number, y: number, r = 5, color = "#7fae4a") {
  blob(ctx, x, y - r * 0.75, r, r * 0.86, shade(color, 0.78));
  ellipse(ctx, x - r * 0.12, y - r * 0.9, r * 0.74, r * 0.66, color);
  ellipse(ctx, x - r * 0.2, y - r * 1.05, r * 0.42, r * 0.38, shade(color, 1.25));
  ctx.beginPath();
  for (const a of [0.5, 1.3, 2.1, 2.9]) {
    ctx.moveTo(x, y - r * 0.2);
    ctx.quadraticCurveTo(x + Math.cos(a) * r * 0.5, y - r * 0.5, x + Math.cos(a) * r * 0.86, y - r * 0.55 - Math.sin(a) * r * 0.5);
  }
  ctx.strokeStyle = "rgba(226,240,190,.65)";
  ctx.lineWidth = 0.8;
  ctx.stroke();
}

/** `turn` in radians, the head at the far end of it. */
export function fish(ctx: Ctx, x: number, y: number, len: number, turn: number, color = "#8fb2c4") {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const p = (u: number, v: number): Pt => [x + (u * c - v * s) * len, y + (u * s + v * c) * len];
  ctx.beginPath();
  ctx.moveTo(...p(-0.3, 0));
  ctx.lineTo(...p(-0.52, -0.17));
  ctx.lineTo(...p(-0.46, 0));
  ctx.lineTo(...p(-0.52, 0.17));
  ctx.lineTo(...p(-0.3, 0));
  ctx.bezierCurveTo(...p(-0.1, -0.24), ...p(0.32, -0.24), ...p(0.5, 0));
  ctx.bezierCurveTo(...p(0.32, 0.24), ...p(-0.1, 0.24), ...p(-0.3, 0));
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.9;
  ctx.stroke();
  fp(ctx, [p(-0.24, 0.02), p(0.1, 0.05), p(0.36, 0.05), p(0.2, 0.13), p(-0.05, 0.12)], "rgba(255,255,255,.55)");
  lines(ctx, [[p(0.26, -0.12), p(0.24, 0.1)]], "rgba(30,40,55,.5)", 0.8);
  ellipse(ctx, ...p(0.38, -0.03), Math.max(0.6, len * 0.045), Math.max(0.6, len * 0.045), "#1c2430");
}

export function apple(ctx: Ctx, x: number, y: number, color: string) {
  ellipse(ctx, x, y - 1.4, 3.1, 2.9, INK);
  ellipse(ctx, x, y - 1.5, 2.5, 2.3, color);
  ellipse(ctx, x - 0.8, y - 2.4, 0.9, 0.7, "rgba(255,255,255,.5)");
}

export function pot(ctx: Ctx, x: number, y: number, k = 1, color = "#b8653c", band = "#e9cfa0") {
  ctx.beginPath();
  ctx.moveTo(x - 2.6 * k, y);
  ctx.bezierCurveTo(x - 7 * k, y - 4 * k, x - 5.4 * k, y - 9.6 * k, x - 2.6 * k, y - 10.6 * k);
  ctx.lineTo(x - 3.3 * k, y - 12.6 * k);
  ctx.lineTo(x + 3.3 * k, y - 12.6 * k);
  ctx.lineTo(x + 2.6 * k, y - 10.6 * k);
  ctx.bezierCurveTo(x + 5.4 * k, y - 9.6 * k, x + 7 * k, y - 4 * k, x + 2.6 * k, y);
  ctx.quadraticCurveTo(x, y + 1.3 * k, x - 2.6 * k, y);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  ctx.stroke();
  ellipse(ctx, x - 2 * k, y - 6.6 * k, 1.1 * k, 2.6 * k, "rgba(255,232,200,.4)");
  ctx.beginPath();
  ctx.moveTo(x - 5 * k, y - 6 * k);
  ctx.quadraticCurveTo(x, y - 3.6 * k, x + 5 * k, y - 6 * k);
  ctx.strokeStyle = band;
  ctx.lineWidth = 1.3 * k;
  ctx.stroke();
  blob(ctx, x, y - 12.6 * k, 3.3 * k, 1.4 * k, "#3a2016");
}

export function sack(ctx: Ctx, x: number, y: number, k = 1, color = "#d9c396", fill?: string) {
  ctx.beginPath();
  ctx.moveTo(x - 7 * k, y - 1 * k);
  ctx.bezierCurveTo(x - 9 * k, y - 8 * k, x - 6 * k, y - 13 * k, x - 3.4 * k, y - 14 * k);
  ctx.lineTo(x + 3.4 * k, y - 14 * k);
  ctx.bezierCurveTo(x + 6 * k, y - 13 * k, x + 9 * k, y - 8 * k, x + 7 * k, y - 0.6 * k);
  ctx.quadraticCurveTo(x, y + 2.4 * k, x - 7 * k, y - 1 * k);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  ctx.stroke();
  fp(ctx, [[x + 2 * k, y - 13.6 * k], [x + 6.4 * k, y - 10 * k], [x + 7 * k, y - 1.4 * k], [x + 2.6 * k, y + 0.4 * k], [x + 4 * k, y - 7 * k]], "rgba(90,60,25,.2)");
  if (fill) {
    blob(ctx, x, y - 14 * k, 5 * k, 2.5 * k, shade(color, 1.1));
    ellipse(ctx, x, y - 14.6 * k, 3.9 * k, 2 * k, fill);
    ellipse(ctx, x - 0.8 * k, y - 15.2 * k, 2 * k, 1 * k, shade(fill, 1.18));
    return;
  }
  fp(ctx, [[x - 3.2 * k, y - 14 * k], [x - 4.6 * k, y - 18 * k], [x - 0.6 * k, y - 16.8 * k], [x + 3.4 * k, y - 18.4 * k], [x + 3 * k, y - 14 * k]], shade(color, 1.08), INK, 0.9);
  rope(ctx, [x - 3.6 * k, y - 14 * k], [x + 3.6 * k, y - 14 * k], 0.5, "#8a6236", 1.4 * k);
}

/** A bolt of cloth on its side, a tongue of it hanging over the edge. */
export function bolt(ctx: Ctx, x: number, y: number, z: number, len: number, r: number, color: string) {
  roll(ctx, x, y, z + r, "y", len, r, color, shade(color, 1.24), "cloth");
}

/** A slatted crate; its goods come after it. */
export function slats(ctx: Ctx, x: number, y: number, z: number, w: number, d: number, h: number, color = PALE) {
  planked(ctx, x, y, z, w, d, h, color, 2, false);
  fp(ctx, [iso(x + 0.03, y + 0.03, z + h), iso(x + w - 0.03, y + 0.03, z + h), iso(x + w - 0.03, y + d - 0.03, z + h), iso(x + 0.03, y + d - 0.03, z + h)], "#4a3120");
}

/** A round of goods laid in rows over a box's top, back to front. */
export function heap(x: number, y: number, z: number, w: number, d: number, nx: number, ny: number, put: (x: number, y: number, i: number) => void) {
  let i = 0;
  for (let r = 0; r < ny; r++) {
    for (let c = 0; c < nx; c++, i++) {
      const [px, py] = iso(x + (w * (c + 0.5)) / nx, y + (d * (r + 0.5)) / ny, z);
      put(px + (noise(i * 3.3 + x) - 0.5) * 1.2, py + (noise(i * 7.1 + y) - 0.5) * 0.8, i);
    }
  }
}

export function appleBasket(ctx: Ctx, x: number, y: number) {
  const r = 9;
  const h = 8;
  const [cx, cy] = iso(x, y);
  ellipse(ctx, cx + 2, cy + 1.4, r * 1.12, r * 0.56, "rgba(40,26,14,.3)");
  drum(ctx, cx, cy, { r0: r * 0.8, r1: r, z0: 0, z1: h, color: "#b98a4c", courses: 3, blocks: 7 });
  disc(ctx, cx, cy - h, r, "#d6ab69");
  ellipse(ctx, cx, cy - h + 0.3, r * 0.8, r * 0.38, "#6b4826");
  Array.from({ length: 10 }, (_, i): Pt => [Math.cos(i * 2.4 + 0.6) * r * 0.86 * Math.sqrt((i + 0.4) / 10), Math.sin(i * 2.4 + 0.6) * r * 0.43 * Math.sqrt((i + 0.4) / 10)])
    .sort((a, b) => a[1] - b[1])
    .forEach(([dx, dy], i) => apple(ctx, cx + dx, cy - h + dy, i % 3 ? "#cf4030" : "#e0862f"));
}
