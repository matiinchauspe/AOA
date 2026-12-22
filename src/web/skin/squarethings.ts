// What stands on the Town Square, painted.
import { ellipse, fp, OUTLINE, seg, solid } from "./buildings";
import { lerp, noise, parseHex } from "./colors";
import type { Draw2D } from "./draw2d";
import { iso, type Pt } from "./iso";

type Ctx = Draw2D;

/** Like colors.ts's `shade`, but the result is hex again, so `solid` and `drum` can shade it further. */
export const shade = (color: string, by: number): string => `#${parseHex(color).map((c) => Math.max(0, Math.min(255, Math.round(c * by))).toString(16).padStart(2, "0")).join("")}`;

/** Light falls from the left: 1 on the left flank of something round, dark on the right. */
const lightAt = (a: number) => 0.9 - Math.cos(a) * 0.17 + Math.sin(a) * 0.04;

interface Drum {
  /** Half width at the foot and at the top, in px; height over width is always half. */
  r0: number;
  r1: number;
  /** Heights over the ground, in px. */
  z0: number;
  z1: number;
  color: string;
  /** Rows of blocks; none leaves it smooth. */
  courses?: number;
  blocks?: number;
  sides?: number;
}

/** The visible half of a round (or many-sided) wall. */
export function drum(ctx: Ctx, cx: number, cy: number, d: Drum) {
  const at = (a: number, z: number): Pt => {
    const r = lerp(d.r0, d.r1, (z - d.z0) / (d.z1 - d.z0));
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.5 - z];
  };
  const n = d.sides ?? 14;
  for (let i = 0; i < n; i++) {
    const [a, b] = [(i / n) * Math.PI, ((i + 1) / n) * Math.PI];
    const over = i < n - 1 ? b + 0.03 : b;
    fp(ctx, [at(a, d.z0), at(over, d.z0), at(over, d.z1), at(a, d.z1)], shade(d.color, lightAt((a + b) / 2)));
  }
  const rows = d.courses ?? 0;
  if (rows) {
    const blocks = d.blocks ?? 8;
    ctx.beginPath();
    for (let row = 0; row < rows; row++) {
      const [z0, z1] = [lerp(d.z0, d.z1, row / rows), lerp(d.z0, d.z1, (row + 1) / rows)];
      for (let i = 0; i < blocks; i++) {
        const a = ((i + (row % 2 ? 0.5 : 0.05)) / blocks) * Math.PI;
        seg(ctx, at(a, z0), at(a, z1));
      }
      if (row) {
        for (let i = 0; i < n; i++) seg(ctx, at((i / n) * Math.PI, z0), at(((i + 1) / n) * Math.PI, z0));
      }
    }
    ctx.strokeStyle = "rgba(48,34,22,.32)";
    ctx.lineWidth = 0.9;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(...at(Math.PI, d.z1));
  for (let i = n; i >= 0; i--) ctx.lineTo(...at((i / n) * Math.PI, d.z0));
  ctx.lineTo(...at(0, d.z1));
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1;
  ctx.stroke();
}

export function disc(ctx: Ctx, cx: number, cy: number, r: number, fill: string, line = true) {
  ellipse(ctx, cx, cy, r, r / 2, fill);
  if (!line) return;
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1;
  ctx.stroke();
}

/** A round rim with a hole: top face, lit inner wall and what lies inside. */
function rim(ctx: Ctx, cx: number, cy: number, r: number, inner: number, stone: string, deep: string, drop: number) {
  disc(ctx, cx, cy, r, shade(stone, 1.1));
  disc(ctx, cx, cy, inner, shade(stone, 0.62));
  ellipse(ctx, cx, cy + drop, inner - 1, (inner - 1) / 2 - drop * 0.35, deep);
}

export const WATER = { deep: "#27658f", mid: "#3f8fbd", light: "#7cc3dc", foam: "#e6f6f8" };

/** Still water: dark at the rim, light where the sky falls. */
export function pool(ctx: Ctx, cx: number, cy: number, r: number) {
  ellipse(ctx, cx, cy, r, r * 0.48, WATER.deep);
  ellipse(ctx, cx - r * 0.02, cy + r * 0.03, r * 0.9, r * 0.42, WATER.mid);
  ellipse(ctx, cx - r * 0.2, cy + r * 0.06, r * 0.56, r * 0.25, "rgba(124,195,220,.55)");
}

export function ripples(ctx: Ctx, cx: number, cy: number, from: number, to: number, now: number, rings = 3) {
  for (let i = 0; i < rings; i++) {
    const k = (now / 2600 + i / rings) % 1;
    const r = lerp(from, to, k);
    ctx.beginPath();
    ctx.ellipse(cx, cy, r, r * 0.48, 0, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(230,246,248,${(0.6 * (1 - k)).toFixed(2)})`;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  for (let i = 0; i < 7; i++) {
    const a = i * 2.4 + 0.5;
    const r = to * (0.62 + noise(i * 3.1) * 0.26);
    const blink = 0.35 + 0.3 * Math.sin(now / 700 + i * 1.9);
    ellipse(ctx, cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.46, 3.4, 0.8, `rgba(240,250,252,${blink.toFixed(2)})`);
  }
}

/** Water falling in an arc: a pale body, bright threads that run down it, and foam where it lands. */
export function spout(ctx: Ctx, from: Pt, to: Pt, rise: number, width: number, now: number, seed = 0) {
  const top: Pt = [lerp(from[0], to[0], 0.55), Math.min(from[1], to[1]) - rise];
  const arc = () => {
    ctx.beginPath();
    ctx.moveTo(...from);
    ctx.quadraticCurveTo(top[0], top[1], to[0], to[1]);
  };
  ctx.lineCap = "round";
  arc();
  ctx.strokeStyle = "rgba(140,205,226,.75)";
  ctx.lineWidth = width;
  ctx.stroke();
  arc();
  ctx.strokeStyle = "rgba(244,252,253,.92)";
  ctx.lineWidth = width * 0.42;
  ctx.setLineDash([6, 4]);
  ctx.lineDashOffset = -((now / 28 + seed * 3) % 10);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
  const pop = Math.sin(now / 160 + seed) * 0.6;
  ellipse(ctx, to[0], to[1], width * 1.7 + pop, width * 0.8, "rgba(236,248,250,.8)");
}

/** A basin on the ground: footing, block wall, rim, water. */
export function basin(ctx: Ctx, cx: number, cy: number, r: number, h: number, stone: string, sides = 14) {
  ellipse(ctx, cx + 3, cy + 3, r + 8, (r + 8) / 2, "rgba(40,26,14,.26)");
  drum(ctx, cx, cy, { r0: r + 3, r1: r + 3, z0: 0, z1: 3, color: shade(stone, 0.86), sides });
  disc(ctx, cx, cy - 3, r + 3, shade(stone, 0.98), false);
  drum(ctx, cx, cy, { r0: r - 1, r1: r - 1, z0: 3, z1: h - 3, color: stone, courses: 1, blocks: 9, sides });
  drum(ctx, cx, cy, { r0: r + 2, r1: r + 2, z0: h - 4, z1: h, color: shade(stone, 1.08), courses: 1, blocks: 7, sides });
  rim(ctx, cx, cy - h, r + 2, r - 5, stone, WATER.deep, 2);
  pool(ctx, cx, cy - h + 2.5, r - 6.5);
}

export function well(ctx: Ctx, x: number, y: number, stone: string) {
  const [cx, cy] = iso(x, y);
  ellipse(ctx, cx + 3, cy + 2, 25, 11.5, "rgba(40,26,14,.3)");
  drum(ctx, cx, cy, { r0: 21, r1: 21, z0: 0, z1: 2.5, color: shade(stone, 0.84) });
  disc(ctx, cx, cy - 2.5, 21, stone, false);
  const wood = "#6b4a2c";
  const post = (side: number, z0: number, z1: number, c: string) => {
    ctx.fillStyle = c;
    ctx.fillRect(cx + side * 16 - 1.7, cy - z1, 3.4, z1 - z0);
    ctx.fillStyle = "rgba(0,0,0,.25)";
    ctx.fillRect(cx + side * 16 + 0.3, cy - z1, 1.4, z1 - z0);
  };
  drum(ctx, cx, cy, { r0: 18, r1: 18, z0: 2.5, z1: 15, color: stone, courses: 2, blocks: 6 });
  disc(ctx, cx, cy - 15, 19, shade(stone, 1.14));
  disc(ctx, cx, cy - 15, 13, "#1c3444");
  ellipse(ctx, cx, cy - 13.4, 11.5, 4.6, "#2b6896");
  ellipse(ctx, cx - 3, cy - 13.4, 5, 1.8, "#63a9c8");
  post(-1, 15, 39, wood);
  post(1, 15, 39, wood);
  ctx.fillStyle = "#7d5836";
  ctx.fillRect(cx - 18, cy - 34, 36, 3.2);
  ctx.strokeStyle = "#e0d2ac";
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  seg(ctx, [cx, cy - 34], [cx, cy - 24]);
  ctx.stroke();
  fp(ctx, [[cx - 4, cy - 24], [cx + 4, cy - 24], [cx + 3, cy - 17], [cx - 3, cy - 17]], "#8a5f38", OUTLINE);
  const apex: Pt = [cx, cy - 60];
  const [w, front, s]: [Pt, Pt, Pt] = [[cx - 26, cy - 37], [cx, cy - 25], [cx + 26, cy - 37]];
  fp(ctx, [w, front, apex], "#c9a45c", OUTLINE);
  fp(ctx, [front, s, apex], "#9a7a40", OUTLINE);
  ctx.beginPath();
  for (const t of [0.25, 0.5, 0.75]) {
    const cut = (p: Pt): Pt => [lerp(p[0], apex[0], t), lerp(p[1], apex[1], t)];
    seg(ctx, cut(w), cut(front));
    seg(ctx, cut(front), cut(s));
  }
  ctx.strokeStyle = "rgba(40,18,10,.35)";
  ctx.lineWidth = 1;
  ctx.stroke();
}

export interface OvenLook {
  body: string;
  brick: string;
}

/** A clay dome on a stone bench, its fire facing the square. Centre in tiles. */
export function domeOven(ctx: Ctx, x: number, y: number, look: OvenLook) {
  const [gx, gy] = iso(x, y);
  ellipse(ctx, gx + 4, gy + 4, 34, 16, "rgba(40,26,14,.28)");
  const [w, d] = [1.1, 0.95];
  solid(ctx, x - w / 2, y - d / 2, 0, w, d, 10, "#a2988a");
  ctx.beginPath();
  for (const u of [0.25, 0.52, 0.78]) seg(ctx, iso(x - w / 2 + w * u, y + d / 2, 0), iso(x - w / 2 + w * u, y + d / 2, 10));
  for (const u of [0.3, 0.66]) seg(ctx, iso(x + w / 2, y - d / 2 + d * u, 0), iso(x + w / 2, y - d / 2 + d * u, 10));
  ctx.strokeStyle = "rgba(40,28,18,.35)";
  ctx.lineWidth = 1;
  ctx.stroke();
  solid(ctx, x - w / 2 - 0.04, y - d / 2 - 0.04, 10, w + 0.08, d + 0.08, 2.5, "#b8ad9b");
  const [cx, cy] = [gx, gy - 12.5];
  const steps = 6;
  for (let i = 0; i < steps; i++) {
    const [t0, t1] = [(i / steps) * 1.45, ((i + 1) / steps) * 1.45];
    const [r0, r1, z0, z1] = [Math.cos(t0) * 25, Math.cos(t1) * 25, Math.sin(t0) * 24, Math.sin(t1) * 24];
    for (let k = 0; k < 10; k++) {
      const [a, b] = [(k / 10) * Math.PI, ((k + 1) / 10) * Math.PI + (k < 9 ? 0.04 : 0)];
      const p = (ang: number, r: number, z: number): Pt => [cx + Math.cos(ang) * r, cy + Math.sin(ang) * r * 0.5 - z];
      fp(ctx, [p(a, r0, z0), p(b, r0, z0), p(b, r1, z1 + 0.4), p(a, r1, z1 + 0.4)], shade(look.body, lightAt((a + b) / 2) + 0.03 + i * 0.022));
    }
  }
  ctx.beginPath();
  ctx.moveTo(cx - 25, cy);
  ctx.bezierCurveTo(cx - 25, cy - 32, cx + 25, cy - 32, cx + 25, cy);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.1;
  ctx.stroke();
  const stack = iso(x + 0.12, y - 0.2);
  drum(ctx, stack[0], stack[1], { r0: 5.5, r1: 4.8, z0: 32, z1: 50, color: look.brick, courses: 4, blocks: 3 });
  drum(ctx, stack[0], stack[1], { r0: 6.8, r1: 6.8, z0: 49, z1: 52.5, color: shade(look.brick, 0.86) });
  disc(ctx, stack[0], stack[1] - 52.5, 6.8, shade(look.brick, 1.1));
  ellipse(ctx, stack[0], stack[1] - 52.5, 4.2, 2.1, "#1c120d");
  const [mx, my] = [cx - 10, cy + 9];
  const arch = (r: number, h: number, fill: string) => {
    ctx.beginPath();
    ctx.moveTo(mx - r, my - r * 0.24);
    ctx.lineTo(mx - r, my - h * 0.5);
    ctx.quadraticCurveTo(mx - r * 0.8, my - h, mx + r * 0.1, my - h * 0.98);
    ctx.quadraticCurveTo(mx + r, my - h * 0.8, mx + r, my - h * 0.36);
    ctx.lineTo(mx + r, my + r * 0.26);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  arch(11.5, 20, look.brick);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.beginPath();
  for (const [ax, ay, bx, by] of [[-11, -9, -7.5, -8], [-9, -15.5, -6, -12], [-2.5, -19.5, -1.5, -15], [5, -17.5, 4, -13.5], [10, -12, 7.5, -9.5]] as const) seg(ctx, [mx + ax, my + ay], [mx + bx, my + by]);
  ctx.strokeStyle = "rgba(40,18,10,.45)";
  ctx.stroke();
  arch(7.5, 14.5, "#1c120d");
  ellipse(ctx, mx, my - 2.4, 5.6, 3, "#e8742a");
  ellipse(ctx, mx - 0.4, my - 2.2, 3.2, 1.9, "#ffd27a");
}

export interface StallLook {
  stripe: string;
  pale: string;
}

const PRODUCE = ["#d8472f", "#e9a13a", "#7fa83c", "#b84a6a", "#e8c84a"];

/** The market stall: crates tilted towards the square, scalloped awning, a lantern under it. */
export function marketStall(ctx: Ctx, x: number, y: number, w: number, d: number, look: StallLook) {
  const [cx, cy] = iso(x + w / 2, y + d / 2);
  ellipse(ctx, cx + 3, cy + 3, w * 30, d * 15, "rgba(40,26,14,.28)");
  const post = (px: number, py: number, h: number) => solid(ctx, px - 0.045, py - 0.045, 0, 0.09, 0.09, h, "#7a5232");
  post(x + 0.05, y + 0.05, 58);
  post(x + w - 0.05, y + 0.05, 58);
  fp(ctx, [iso(x + 0.05, y + 0.05, 14), iso(x + w - 0.05, y + 0.05, 14), iso(x + w - 0.05, y + 0.05, 52), iso(x + 0.05, y + 0.05, 52)], "#5b3f29", OUTLINE);
  solid(ctx, x + 0.04, y + d - 0.52, 0, w - 0.08, 0.46, 14, "#a4784a");
  ctx.beginPath();
  for (let i = 1; i < 5; i++) seg(ctx, iso(x + (w * i) / 5, y + d - 0.06, 1), iso(x + (w * i) / 5, y + d - 0.06, 13));
  ctx.strokeStyle = "rgba(50,28,12,.4)";
  ctx.lineWidth = 1;
  ctx.stroke();
  const bins = 3;
  for (let b = 0; b < bins; b++) {
    const bw = (w - 0.16) / bins;
    const bx = x + 0.08 + b * bw;
    solid(ctx, bx + 0.02, y + d - 0.48, 14, bw - 0.04, 0.38, 4, "#c29760");
    for (let i = 0; i < 7; i++) {
      const [gx, gy] = iso(bx + 0.09 + ((i % 4) * (bw - 0.16)) / 3.4, y + d - 0.38 + (i > 3 ? 0.16 : 0), 19);
      ellipse(ctx, gx, gy, 3, 2.7, shade(PRODUCE[(b * 2) % 5]!, i % 2 ? 1 : 0.88));
      ellipse(ctx, gx - 0.8, gy - 0.9, 0.9, 0.7, "rgba(255,255,255,.4)");
    }
  }
  post(x + 0.05, y + d - 0.05, 44);
  post(x + w - 0.05, y + d - 0.05, 44);
  const n = 7;
  const [a0, a1, back, front] = [x - 0.14, x + w + 0.14, y - 0.08, y + d + 0.16];
  for (let i = 0; i < n; i++) {
    const [a, b] = [lerp(a0, a1, i / n), lerp(a0, a1, (i + 1) / n)];
    const cloth = i % 2 ? look.pale : look.stripe;
    fp(ctx, [iso(a, back, 60), iso(b, back, 60), iso(b, front, 44), iso(a, front, 44)], cloth);
    const [l, r] = [iso(a, front, 44), iso(b, front, 44)];
    ctx.beginPath();
    ctx.moveTo(...l);
    ctx.lineTo(...r);
    ctx.lineTo(r[0], r[1] + 4);
    ctx.quadraticCurveTo((l[0] + r[0]) / 2 + 0.5, (l[1] + r[1]) / 2 + 11, l[0], l[1] + 4);
    ctx.closePath();
    ctx.fillStyle = shade(cloth, 0.84);
    ctx.fill();
  }
  fp(ctx, [iso(a1, back, 60), iso(a1, front, 44), iso(a1, front, 39), iso(a1, back, 55)], shade(look.stripe, 0.66), OUTLINE);
  fp(ctx, [iso(a0, back, 60), iso(a1, back, 60), iso(a1, front, 44), iso(a0, front, 44)], null, OUTLINE);
  const [hx, hy] = iso(x + w * 0.5, y + d + 0.1, 34);
  smallLantern(ctx, hx, hy);
}

/** A hanging lantern; its light is a glow of the caller's. */
export function smallLantern(ctx: Ctx, x: number, y: number) {
  ctx.fillStyle = "#2a2523";
  ctx.fillRect(x - 0.5, y - 8, 1, 4);
  fp(ctx, [[x - 3.4, y - 3], [x, y - 5.5], [x + 3.4, y - 3]], "#2a2523");
  ctx.fillStyle = "#f3cf7a";
  ctx.fillRect(x - 2.5, y - 3, 5, 5.4);
  ctx.fillStyle = "#2a2523";
  ctx.fillRect(x - 3, y + 2.2, 6, 1.4);
}

/** A bench with a back, along x (`turn` false) or along y. */
export function seat(ctx: Ctx, x: number, y: number, turn: boolean, wood = "#a5743f", leg = "#4a4038") {
  const [px, py] = iso(x, y);
  ellipse(ctx, px + 2, py + 2, 20, 7.5, "rgba(40,26,14,.26)");
  const [L, D] = [0.56, 0.17];
  const box = (u0: number, v0: number, z: number, u: number, v: number, h: number, c: string) => (turn ? solid(ctx, x + v0, y + u0, z, v, u, h, c) : solid(ctx, x + u0, y + v0, z, u, v, h, c));
  for (const u of [-L + 0.06, L - 0.14]) box(u, -D, 0, 0.08, D * 2, 7, leg);
  for (const u of [-L + 0.06, L - 0.14]) box(u, -D - 0.03, 7, 0.07, 0.05, 11, leg);
  box(-L, -D - 0.02, 12, L * 2, 0.04, 6, wood);
  box(-L, -D + 0.02, 7, L * 2, 0.15, 2, shade(wood, 1.06));
  box(-L, 0.02, 7, L * 2, 0.15, 2, wood);
}

export function basket(ctx: Ctx, x: number, y: number, fruit: string) {
  const [cx, cy] = iso(x, y);
  ellipse(ctx, cx + 1.5, cy + 1, 9.5, 4.5, "rgba(40,26,14,.28)");
  drum(ctx, cx, cy, { r0: 5.6, r1: 8, z0: 0, z1: 7.5, color: "#b98a4c", courses: 3, blocks: 6 });
  disc(ctx, cx, cy - 7.5, 8, "#d2a563");
  for (let i = 0; i < 7; i++) {
    const a = i * 2.4;
    const r = i === 0 ? 0 : 4.6;
    ellipse(ctx, cx + Math.cos(a) * r, cy - 9.4 + Math.sin(a) * r * 0.42 - (i === 0 ? 1.6 : 0), 2.7, 2.5, shade(fruit, 0.88 + noise(i) * 0.24));
  }
}

/** A cask with bulging staves and iron hoops. */
export function cask(ctx: Ctx, x: number, y: number) {
  const [cx, cy] = iso(x, y);
  ellipse(ctx, cx + 2, cy + 1.5, 11, 5, "rgba(40,26,14,.28)");
  const wood = "#8f5f36";
  drum(ctx, cx, cy, { r0: 7.4, r1: 9, z0: 0, z1: 9, color: wood, courses: 1, blocks: 6 });
  drum(ctx, cx, cy, { r0: 9, r1: 7.4, z0: 9, z1: 19, color: wood, courses: 1, blocks: 6 });
  for (const [z, r] of [[3, 8.1], [14.5, 8.3]] as const) drum(ctx, cx, cy, { r0: r, r1: r, z0: z, z1: z + 2, color: "#4a4a50" });
  disc(ctx, cx, cy - 19, 7.4, "#b98650");
  ellipse(ctx, cx, cy - 19, 5.4, 2.6, "#a37141");
}

/** The notices, under a little pitched roof, facing the square. */
export function noticeBoard(ctx: Ctx, x: number, y: number) {
  const w = 1.0;
  const [cx, cy] = iso(x + w / 2, y);
  ellipse(ctx, cx + 2, cy + 2, 21, 8, "rgba(40,26,14,.26)");
  const at = (u: number, z: number) => iso(x + u, y + 0.05, z);
  for (const u of [0.06, w - 0.06]) solid(ctx, x + u - 0.05, y - 0.05, 0, 0.1, 0.1, 44, "#6b4a2c");
  fp(ctx, [at(0, 14), at(w, 14), at(w, 39), at(0, 39)], "#a87b4b", OUTLINE);
  fp(ctx, [at(0.07, 17), at(w - 0.07, 17), at(w - 0.07, 36), at(0.07, 36)], "#86603a");
  const notes = [[0.13, 24, 0.2, 10, "#f4ead0"], [0.4, 20, 0.18, 13, "#fbf5e6"], [0.65, 26, 0.2, 8, "#ecd9a6"], [0.66, 18, 0.17, 6, "#f4ead0"]] as const;
  for (const [u, z, nw, nh, paper] of notes) {
    fp(ctx, [at(u, z), at(u + nw, z), at(u + nw, z + nh), at(u, z + nh)], paper, "rgba(60,40,20,.35)");
    ctx.beginPath();
    for (let k = 1; k < nh / 3; k++) seg(ctx, at(u + 0.03, z + k * 3 - 0.8), at(u + nw - 0.04, z + k * 3 - 0.8));
    ctx.strokeStyle = "rgba(90,70,50,.5)";
    ctx.lineWidth = 0.7;
    ctx.stroke();
    const [sx, sy] = at(u + nw / 2, z + nh - 1);
    ellipse(ctx, sx, sy, 1.1, 1.1, "#c0392b");
  }
  fp(ctx, [iso(x - 0.12, y - 0.2, 42), iso(x + w + 0.12, y - 0.2, 42), iso(x + w + 0.12, y, 52), iso(x - 0.12, y, 52)], "#5f3f28", OUTLINE);
  fp(ctx, [iso(x - 0.12, y + 0.24, 40), iso(x + w + 0.12, y + 0.24, 40), iso(x + w + 0.12, y, 52), iso(x - 0.12, y, 52)], "#96603a", OUTLINE);
}

const FLAGS = ["#c9402f", "#f1e6cc", "#3f7fae", "#e3a936", "#5b9a48"];

const ropeAt = (a: Pt, b: Pt, sag: number, t: number): Pt => [lerp(a[0], b[0], t), lerp(a[1], b[1], t) + sag * 4 * t * (1 - t)];

/** Where the small lanterns hang between the pennants. */
export const ropeLanterns = (a: Pt, b: Pt, sag: number): Pt[] => [0.18, 0.45, 0.72].map((t) => ropeAt(a, b, sag, t)).map(([x, y]) => [x, y + 8]);

/** Pennants on a sagging rope between two heights in world pixels. */
export function bunting(ctx: Ctx, a: Pt, b: Pt, sag: number, now: number, seed = 0) {
  const at = (t: number) => ropeAt(a, b, sag, t);
  ctx.beginPath();
  ctx.moveTo(...a);
  for (let i = 1; i <= 12; i++) ctx.lineTo(...at(i / 12));
  ctx.strokeStyle = "#5b4630";
  ctx.lineWidth = 1.1;
  ctx.stroke();
  const n = Math.max(4, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 12));
  for (let i = 0; i < n; i++) {
    const [p, q] = [at((i + 0.12) / n), at((i + 0.88) / n)];
    const sway = Math.sin(now / 420 + i * 0.8 + seed) * 1.5;
    fp(ctx, [p, q, [(p[0] + q[0]) / 2 + sway, (p[1] + q[1]) / 2 + 10]], FLAGS[(i + seed) % FLAGS.length]!, "rgba(40,25,12,.4)", 0.8);
  }
  for (const [x, y] of ropeLanterns(a, b, sag)) smallLantern(ctx, x, y);
}

export function pole(ctx: Ctx, x: number, y: number, h: number) {
  const [cx, cy] = iso(x, y);
  ellipse(ctx, cx + 1, cy + 1, 7, 3.2, "rgba(40,26,14,.3)");
  drum(ctx, cx, cy, { r0: 5, r1: 4, z0: 0, z1: 5, color: "#8f8677" });
  ctx.fillStyle = "#7a5232";
  ctx.fillRect(cx - 1.7, cy - h, 3.4, h - 4);
  ctx.fillStyle = "rgba(0,0,0,.24)";
  ctx.fillRect(cx + 0.4, cy - h, 1.3, h - 4);
  ellipse(ctx, cx, cy - h - 1.5, 2.8, 2.8, "#d8a63c");
}
