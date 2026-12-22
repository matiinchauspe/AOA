import { ellipse, fp, OUTLINE } from "./buildings";
import { lerp, noise } from "./colors";
import type { Draw2D } from "./draw2d";
import { iso, type Pt } from "./iso";
import { hull } from "./shadows";
import { disc, drum, shade, smallLantern } from "./squarethings";

export type Ctx = Draw2D;
export const CONTACT = "rgba(40,26,14,.26)";
const INK = "#3a2617";

export const add = (p: Pt, x: number, y: number): Pt => [p[0] + x, p[1] + y];

export function line(ctx: Ctx, pts: readonly Pt[], color: string, w: number) {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke();
}

/** A round stick, lit on its left. */
export function stick(ctx: Ctx, a: Pt, b: Pt, w: number, color = "#7a5232") {
  line(ctx, [a, b], INK, w + 1.3);
  line(ctx, [a, b], color, w);
  line(ctx, [add(a, -w * 0.22, 0), add(b, -w * 0.22, 0)], shade(color, 1.28), w * 0.3);
}

export function rope(ctx: Ctx, a: Pt, b: Pt, sag = 2, color = "#d9c79c") {
  const pts = Array.from({ length: 9 }, (_, i): Pt => [lerp(a[0], b[0], i / 8), lerp(a[1], b[1], i / 8) + sag * 4 * (i / 8) * (1 - i / 8)]);
  line(ctx, pts, "rgba(58,38,22,.75)", 1.9);
  line(ctx, pts, color, 0.9);
}

/** A peg driven in at `p`, leaning away from its rope. */
export function peg(ctx: Ctx, p: Pt, lean: number) {
  ellipse(ctx, p[0] + 1, p[1] + 0.6, 3.4, 1.5, CONTACT);
  stick(ctx, p, add(p, lean, -5), 1.7, "#a0764a");
}

type Axis = "x" | "y";
/** A point on the rim of a disc that faces along `axis`; `t` 0 is the ground side towards the viewer. */
const onDisc = (axis: Axis, c: Pt, r: number, t: number): Pt => [c[0] + (axis === "x" ? -0.78 : 0.78) * r * Math.cos(t), c[1] + 0.39 * r * Math.cos(t) - 0.95 * r * Math.sin(t)];
const discPts = (axis: Axis, c: Pt, r: number, n = 18) => Array.from({ length: n }, (_, i) => onDisc(axis, c, r, (i / n) * Math.PI * 2));

export interface Roll {
  /** Middle, in tiles, and the height of the centre line in px. */
  x: number;
  y: number;
  z: number;
  /** Tiles. */
  long: number;
  /** Pixels. */
  r: number;
  axis: Axis;
  color: string;
  cap: string;
  kind: "log" | "roll";
}

/** Something round lying down: a log with bark and rings, or a rolled blanket with straps. */
export function roll(ctx: Ctx, o: Roll) {
  const end = (s: number) => (o.axis === "x" ? iso(o.x + (s * o.long) / 2, o.y, o.z) : iso(o.x, o.y + (s * o.long) / 2, o.z));
  const [far, near] = [end(-1), end(1)];
  fp(ctx, hull([...discPts(o.axis, far, o.r), ...discPts(o.axis, near, o.r)]), shade(o.color, 0.82), OUTLINE);
  const strip = (t0: number, t1: number, k: number) => fp(ctx, [onDisc(o.axis, far, o.r, t0), onDisc(o.axis, near, o.r, t0), onDisc(o.axis, near, o.r, t1), onDisc(o.axis, far, o.r, t1)], shade(o.color, k));
  const dark = o.axis === "x" ? 1 : 0.86;
  strip(-0.5, 0.5, 0.94 * dark);
  strip(0.5, 1.2, 1.08 * dark);
  strip(1.2, 2.1, 1.22);
  if (o.kind === "log") {
    const n = Math.round(o.long * 9);
    for (let i = 0; i < n; i++) {
      const [u, t] = [noise(i * 3.1 + o.x * 7) * 0.8 + 0.03, noise(i * 5.7 + o.y * 3) * 2.2 - 0.3];
      const at = (k: number): Pt => { const c: Pt = [lerp(far[0], near[0], k), lerp(far[1], near[1], k)]; return onDisc(o.axis, c, o.r, t); };
      line(ctx, [at(u), at(u + 0.08 + noise(i) * 0.1)], i % 3 ? "rgba(48,28,14,.42)" : "rgba(255,226,170,.22)", 0.9);
    }
  } else {
    for (const u of [0.24, 0.74]) {
      const c: Pt = [lerp(far[0], near[0], u), lerp(far[1], near[1], u)];
      line(ctx, Array.from({ length: 9 }, (_, i) => onDisc(o.axis, c, o.r + 0.3, -0.7 + (i / 8) * 3)), "#5b3a22", 1.8);
    }
  }
  fp(ctx, discPts(o.axis, near, o.r), o.cap, OUTLINE);
  if (o.kind === "log") {
    for (const k of [0.66, 0.34]) fp(ctx, discPts(o.axis, near, o.r * k), null, "rgba(110,70,34,.6)", 0.8);
  } else {
    line(ctx, Array.from({ length: 26 }, (_, i) => onDisc(o.axis, near, o.r * (0.86 - (i / 26) * 0.75), i * 0.55)), shade(o.color, 0.55), 0.9);
  }
}

/** A lumpy stone standing on the ground. */
export function rock(ctx: Ctx, c: Pt, r: number, seed: number, tone = "#a39b8c") {
  const ring = (k: number, up: number, flat = 0.66): Pt[] =>
    Array.from({ length: 9 }, (_, i) => {
      const a = ((i + 0.4 * noise(seed + i)) / 9) * Math.PI * 2;
      const d = r * k * (0.84 + 0.3 * noise(seed * 3 + i * 2.7));
      return [c[0] + Math.cos(a) * d, c[1] + Math.sin(a) * d * flat - up] as Pt;
    });
  ellipse(ctx, c[0] + r * 0.2, c[1] + r * 0.25, r * 1.15, r * 0.62, CONTACT);
  fp(ctx, hull([...ring(1, r * 0.1), ...ring(0.8, r * 0.75)]), shade(tone, 0.7), OUTLINE);
  fp(ctx, ring(0.8, r * 0.75), tone);
  fp(ctx, ring(0.48, r * 0.86).map((p) => add(p, -r * 0.14, 0)), shade(tone, 1.14));
}

export function lantern(ctx: Ctx, at: Pt) {
  smallLantern(ctx, at[0], at[1] + 8);
}

/** A sawn stump to sit on. */
export function stump(ctx: Ctx, x: number, y: number, h = 11, r = 8.5, cloth?: string) {
  const [cx, cy] = iso(x, y);
  ellipse(ctx, cx + 2, cy + 1.5, r + 3, (r + 3) / 2, CONTACT);
  drum(ctx, cx, cy, { r0: r * 1.12, r1: r * 0.95, z0: 0, z1: h, color: "#7d5636", courses: 1, blocks: 7 });
  disc(ctx, cx, cy - h, r * 0.95, cloth ?? "#d8b077");
  if (cloth) {
    drum(ctx, cx, cy, { r0: r * 1.02, r1: r * 1.02, z0: h, z1: h + 3, color: cloth });
    disc(ctx, cx, cy - h - 3, r * 1.02, shade(cloth, 1.12));
    ellipse(ctx, cx, cy - h - 3, 1.3, 0.8, shade(cloth, 0.6));
    return;
  }
  for (const k of [0.66, 0.34]) {
    ctx.beginPath();
    ctx.ellipse(cx - 0.4, cy - h, r * 0.95 * k, r * 0.47 * k, 0, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(120,78,38,.6)";
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }
}

export function chopping(ctx: Ctx, x: number, y: number) {
  stump(ctx, x, y, 12, 10);
  const [cx, cy] = iso(x, y, 12);
  stick(ctx, [cx - 1, cy - 1], [cx + 15, cy - 17], 2.2, "#a87a4a");
  fp(ctx, [[cx - 5, cy + 1], [cx - 3, cy - 5.5], [cx + 3.6, cy - 5.2], [cx + 2, cy + 0.6], [cx - 1, cy + 3]], "#9aa1a8", "#2b2523");
  fp(ctx, [[cx - 5, cy + 1], [cx - 1, cy + 3], [cx - 0.4, cy + 1.2], [cx - 4, cy - 0.6]], "#d9dfe3");
  for (const [dx, dy] of [[-15, 15], [14, 17], [-6, 21], [19, 11]] as const) fp(ctx, [[cx + dx, cy + dy], [cx + dx + 4, cy + dy - 1.4], [cx + dx + 5, cy + dy + 0.6], [cx + dx + 1, cy + dy + 1.6]], "#dcb57c", "rgba(70,40,18,.4)", 0.7);
}

export function logPile(ctx: Ctx, x: number, y: number) {
  const [cx, cy] = iso(x, y);
  ellipse(ctx, cx + 3, cy + 3, 27, 13, CONTACT);
  const R = 0.105;
  [[0, 1, 2, 3], [0.5, 1.5, 2.5], [1, 2]].forEach((row, k) => {
    for (const i of row) {
      const o = noise(i * 3 + k * 5);
      roll(ctx, { x: x + (o - 0.5) * 0.12, y: y - 0.3 + i * R * 1.95, z: 4.4 + k * 7.4, long: 0.85, r: 4.5, axis: "x", color: ["#85603d", "#77512f", "#8f6a45"][Math.floor(o * 3)]!, cap: ["#dcb57c", "#cfa468"][Math.floor(o * 2)]!, kind: "log" });
    }
  });
}

export function backpack(ctx: Ctx, x: number, y: number) {
  const [cx, cy] = iso(x, y);
  ellipse(ctx, cx + 2, cy + 1, 13, 5.5, CONTACT);
  roll(ctx, { x, y, z: 22.5, long: 0.56, r: 4.4, axis: "y", color: "#8c4a35", cap: "#c98b6a", kind: "roll" });
  ctx.beginPath();
  ctx.moveTo(cx - 9, cy);
  ctx.bezierCurveTo(cx - 12, cy - 12, cx - 9, cy - 22, cx, cy - 22);
  ctx.bezierCurveTo(cx + 9, cy - 22, cx + 12, cy - 12, cx + 9, cy + 1);
  ctx.quadraticCurveTo(cx, cy + 5, cx - 9, cy);
  ctx.fillStyle = "#94683d";
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.1;
  ctx.stroke();
  fp(ctx, [[cx - 9.6, cy - 12], [cx - 7, cy - 20], [cx + 1, cy - 22.5], [cx + 8, cy - 19], [cx + 10, cy - 11], [cx, cy - 8]], "#ad7d4c", OUTLINE);
  fp(ctx, [[cx - 5, cy - 6], [cx + 5, cy - 6], [cx + 5, cy + 0.5], [cx - 5, cy + 0.5]], "#7e5731", OUTLINE, 0.9);
  line(ctx, [[cx, cy - 10], [cx, cy - 4]], "#4e321d", 1.7);
  ellipse(ctx, cx, cy - 6.6, 1.3, 1.3, "#d9b35a");
}

/** The cold half of a fire: ash bed, coals and the stones behind it. The flames stand between this and `hearthFront`. */
export function hearthBack(ctx: Ctx, c: Pt, r: number) {
  ellipse(ctx, c[0] + 1, c[1] + 1, r * 1.06, r * 0.54, "#4a3f36");
  ellipse(ctx, c[0], c[1], r * 0.8, r * 0.4, "#2b211c");
  ellipse(ctx, c[0], c[1] + 1, r * 0.56, r * 0.26, "#8e2f14");
  for (let i = 0; i < 9; i++) ellipse(ctx, c[0] + (noise(i * 3.3) - 0.5) * r * 1.1, c[1] + (noise(i * 5.1) - 0.5) * r * 0.45, 1.6, 1, i % 2 ? "#ff8b2e" : "#d8501c");
  stones(ctx, c, r, true);
  for (const [x, y] of [[-9, 3], [9, 3], [-4, -4], [5, -4]] as const) stick(ctx, add(c, x, y), add(c, -x * 0.12, -15), 3.4, "#5e3d25");
}

export function hearthFront(ctx: Ctx, c: Pt, r: number) {
  stones(ctx, c, r, false);
}

function stones(ctx: Ctx, c: Pt, r: number, back: boolean) {
  const n = 11;
  const all = Array.from({ length: n }, (_, i) => ((i + 0.3 * noise(i * 2.1)) / n) * Math.PI * 2).filter((a) => Math.sin(a) < 0.05 === back);
  for (const a of all.sort((p, q) => Math.sin(p) - Math.sin(q))) rock(ctx, [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r * 0.5], r * 0.26 * (0.85 + 0.35 * noise(a * 9)), a * 11, ["#a39b8c", "#8f887c", "#b3a894"][Math.floor(noise(a * 5) * 3)]);
}

/** Five tongues, a yellow heart and sparks; `now` 0 is a still, well-shaped flame. */
export function flames(ctx: Ctx, c: Pt, size: number, now: number) {
  const tongue = (x: number, w: number, h: number, i: number, fill: string) => {
    const tall = h * size * (1 + 0.13 * Math.sin(now / 95 + i * 2.1) + 0.07 * Math.sin(now / 41 + i));
    const lean = (Math.sin(now / 210 + i * 1.7) * 0.12 + x * 0.018) * tall;
    const [px, py, pw] = [c[0] + x * size, c[1] + 2, w * size];
    ctx.beginPath();
    ctx.moveTo(px - pw, py - pw * 0.4);
    ctx.bezierCurveTo(px - pw * 1.25, py - tall * 0.42, px - pw * 0.05 + lean * 0.2, py - tall * 0.5, px + lean, py - tall);
    ctx.bezierCurveTo(px + pw * 0.5 + lean * 0.6, py - tall * 0.62, px + pw * 1.3, py - tall * 0.38, px + pw, py - pw * 0.4);
    ctx.quadraticCurveTo(px, py + pw * 0.45, px - pw, py - pw * 0.4);
    ctx.fillStyle = fill;
    ctx.fill();
  };
  tongue(-6, 4, 17, 1, "#d9481c");
  tongue(6.5, 4, 19, 2, "#d9481c");
  tongue(0, 7.5, 31, 0, "#e9601f");
  tongue(-3.6, 4, 21, 3, "#f68a2a");
  tongue(3.4, 4.2, 23, 4, "#f68a2a");
  tongue(0, 4.6, 19, 5, "#ffc044");
  tongue(0.3, 2.5, 11, 6, "#fff0b0");
  for (let i = 0; i < 5; i++) {
    const k = (now / 1500 + noise(i * 4.4)) % 1;
    const x = c[0] + (noise(i * 2.9) - 0.5) * 14 * size + Math.sin(now / 300 + i * 2) * 3 * k;
    ellipse(ctx, x, c[1] - (16 + k * 34) * size, 1.1 * (1.2 - k), 1.1 * (1.2 - k), k < 0.6 ? "#ffc24a" : "rgba(240,120,50,.7)");
  }
}
