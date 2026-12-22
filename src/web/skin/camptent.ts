import { ellipse, fp, OUTLINE } from "./buildings";
import { add, CONTACT, lantern, line, peg, roll, rope, stick, type Ctx } from "./campkit";
import { lerp } from "./colors";
import { iso, type Pt } from "./iso";
import { hull } from "./shadows";
import { shade } from "./squarethings";

interface TilePt {
  x: number;
  y: number;
}

const run = (n: number, f: (t: number) => Pt): Pt[] => Array.from({ length: n + 1 }, (_, i) => f(i / n));
const DARK = "#2a1a13";

/** Ridge tent, in tiles from the camp's middle: the ridge runs along x and the door is the gable that faces the fire. */
export const RIDGE = { x0: -3.6, x1: -1.45, y0: 0.2, y1: 2.05, h: 66 };

export function ridgeTent(ctx: Ctx, o: TilePt) {
  const { h } = RIDGE;
  const [x0, x1, y0, y1] = [o.x + RIDGE.x0, o.x + RIDGE.x1, o.y + RIDGE.y0, o.y + RIDGE.y1];
  const ym = (y0 + y1) / 2;
  const cloth = "#ead9b4";
  const rust = "#b9603c";
  /** The near slope: u along the ridge, v from ridge to hem. Pegs pull the hem out at every third. */
  const slope = (u: number, v: number): Pt => {
    const slack = (1 - Math.cos(u * Math.PI * 6)) / 2;
    return iso(lerp(x0, x1, u), lerp(ym, y1 + 0.13 - 0.1 * slack, v), Math.max(0, (h - 7 * Math.sin(Math.PI * u)) * (1 - v) - 5 * Math.sin(Math.PI * v) + 3 * slack * v ** 3));
  };
  /** The gable's two edges, from its top to the ground. */
  const edge = (side: 1 | -1, v: number): Pt => iso(x1, lerp(ym, side > 0 ? y1 + 0.13 : y0 - 0.13, v), h * (1 - v) - 5 * Math.sin(Math.PI * v));
  const g = (y: number, z: number, x = x1): Pt => iso(x, ym + y, z);

  fp(ctx, hull([iso(x0 - 0.05, y1 + 0.24), iso(x1 + 0.05, y1 + 0.24), iso(x1 + 0.2, y0 - 0.1), iso(x0, y0 - 0.1)]), CONTACT);
  // Ropes and poles behind the cloth.
  const [backTop, frontTop] = [iso(x0, ym, h + 4), iso(x1, ym, h + 4)];
  const farPeg = iso(x0 - 0.42, y1 + 0.32);
  stick(ctx, iso(x0 - 0.02, y0, 0), iso(x0 - 0.02, ym + 0.14, h + 12), 3);
  rope(ctx, iso(x1, ym, h + 2), iso(x1 + 0.5, y0 - 0.3), 1.5);
  peg(ctx, iso(x1 + 0.5, y0 - 0.3), 2.6);

  // Inside, seen through the gable.
  fp(ctx, [...run(10, (t) => edge(-1, 1 - t)), ...run(10, (t) => edge(1, t))], DARK);
  fp(ctx, [g(-0.62, 0), g(0.62, 0), g(0.62, 0, x1 - 1.1), g(-0.62, 0, x1 - 1.1)], "#6b4c33");
  fp(ctx, [g(-0.5, 0.5, x1 - 0.06), g(0.42, 0.5, x1 - 0.06), g(0.42, 0.5, x1 - 0.95), g(-0.5, 0.5, x1 - 0.95)], "#8c4a35");
  roll(ctx, { x: x1 - 0.42, y: ym - 0.2, z: 5.5, long: 0.55, r: 5, axis: "y", color: "#4f7d8c", cap: "#9cc0c6", kind: "roll" });
  line(ctx, [g(-0.09, h - 12, x1 - 0.1), g(-0.09, 42, x1 - 0.1)], "#120b07", 1);
  lantern(ctx, g(-0.09, 42, x1 - 0.1));

  // Gable cloth on each side of the door, then each flap folded back on it.
  for (const side of [-1, 1] as const) {
    const at = (y: number, z: number) => g(side * y, z);
    const base = shade(cloth, side > 0 ? 0.8 : 0.7);
    fp(ctx, [...run(10, (t) => edge(side, t)), at(0.56, 0), at(0.4, 16), at(0.2, 38), g(0, h - 10)], base, OUTLINE);
    const fold: Pt[] = [g(0, h - 9), at(0.12, 45), at(0.24, 29), at(0.36, 15), at(0.52, 1), at(0.78, 3), at(0.64, 13), at(0.48, 25), at(0.4, 33), at(0.22, 48)];
    fp(ctx, fold, shade("#d9b98a", side > 0 ? 1.04 : 0.9), OUTLINE);
    line(ctx, [at(0.3, 27), at(0.44, 15), at(0.6, 5)], "rgba(70,42,22,.35)", 1.1);
    line(ctx, [at(0.235, 29.5), at(0.34, 27.5), at(0.45, 28.5)], "#6e2f1e", 3);
    line(ctx, [at(0.235, 29.5), at(0.34, 27.5), at(0.45, 28.5)], "#b9503c", 1.8);
    line(ctx, run(8, (t) => { const [a, b] = [edge(side, 0.12 + t * 0.84), g(0, 10)]; return [lerp(a[0], b[0], 0.05), lerp(a[1], b[1], 0.05)]; }), "rgba(80,52,28,.3)", 0.8);
  }

  // The near slope, one cloth width at a time.
  const widths = 7;
  for (let i = 0; i < widths; i++) {
    const [a, b] = [i / widths, (i + 1) / widths];
    const tone = i === 1 || i === 5 ? rust : shade(cloth, 1.02 - 0.035 * (i % 2));
    fp(ctx, [...run(8, (t) => slope(a, t)), ...run(4, (t) => slope(lerp(a, b, t), 1)), ...run(8, (t) => slope(b, 1 - t))], tone);
  }
  fp(ctx, [...run(24, (t) => slope(t, 0)), ...run(24, (t) => slope(1 - t, 0.2 + 0.03 * Math.sin(t * 19)))], "rgba(255,248,222,.15)");
  fp(ctx, [...run(30, (t) => slope(t, 0.74 + 0.05 * Math.cos(t * Math.PI * 6))), ...run(30, (t) => slope(1 - t, 1))], "rgba(88,52,26,.14)");
  // Folds run up from each peg.
  for (const u of [0.02, 1 / 3, 2 / 3, 0.98]) {
    for (const [du, v] of [[-0.05, 0.6], [0.045, 0.5]] as const) {
      const k = Math.max(0.01, Math.min(0.99, u + du));
      fp(ctx, [slope(u, 0.99), slope(lerp(u, k, 0.5), (v + 1) / 2), slope(k, v), slope(lerp(u, k, 0.7) + 0.012, (v + 1) / 2)], "rgba(90,56,30,.2)");
    }
  }
  for (let i = 1; i < widths; i++) {
    line(ctx, run(10, (t) => slope(i / widths, t)), "rgba(84,52,28,.38)", 0.9);
    ctx.setLineDash([2, 2.6]);
    line(ctx, run(10, (t) => slope(i / widths + 0.012, t)), "rgba(84,52,28,.3)", 0.7);
    ctx.setLineDash([]);
  }
  // Two patches, sewn on by hand.
  for (const [u, v, w, d, c] of [[0.36, 0.44, 0.115, 0.2, "#c8a35f"], [0.6, 0.66, 0.085, 0.15, "#7f9a86"]] as const) {
    const q = [slope(u, v), slope(u + w, v + 0.02), slope(u + w * 0.94, v + d), slope(u - 0.012, v + d * 0.93)];
    fp(ctx, q, c, "rgba(70,42,20,.6)", 0.9);
    ctx.setLineDash([1.6, 1.8]);
    fp(ctx, [slope(u + 0.013, v + 0.03), slope(u + w - 0.013, v + 0.045), slope(u + w * 0.94 - 0.013, v + d - 0.03), slope(u, v + d * 0.93 - 0.03)], null, "rgba(255,244,214,.75)", 0.8);
    ctx.setLineDash([]);
  }
  line(ctx, [...run(16, (t) => slope(0, 1 - t)), ...run(16, (t) => slope(t, 0)), ...run(12, (t) => slope(1, t))], "rgba(46,28,16,.7)", 1.2);
  line(ctx, run(40, (t) => slope(t, 1)), "rgba(46,28,16,.7)", 1.4);
  line(ctx, run(40, (t) => add(slope(t, 0.965), 0, 0)), "rgba(255,246,220,.5)", 0.9);

  // Front poles cross over the ridge, down both edges of the gable to the ground.
  stick(ctx, iso(x1 + 0.05, y0 - 0.1, 0), iso(x1 + 0.05, ym + 0.17, h + 13), 3.2);
  stick(ctx, iso(x1 + 0.05, y1 + 0.1, 0), iso(x1 + 0.05, ym - 0.17, h + 13), 3.2, "#8a5e3a");
  stick(ctx, iso(x0 - 0.02, ym + 0.06, h - 1), iso(x0 - 0.02, ym - 0.17, h + 13), 3, "#8a5e3a");
  for (const [p, dx] of [[frontTop, 1.4], [backTop, 0]] as const) for (const k of [-1.6, 0, 1.6]) line(ctx, [[p[0] - 3 + dx, p[1] + 2 + k], [p[0] + 3.4 + dx, p[1] + 1 + k]], "#e2cf9f", 1.1);
  for (const u of [0, 1 / 3, 2 / 3, 1]) {
    const p = slope(u, 1);
    const q = iso(lerp(x0, x1, u) + (u - 0.5) * 0.1, y1 + 0.46);
    rope(ctx, add(p, 0, -0.5), q, 0);
    ellipse(ctx, p[0], p[1] - 1, 1.3, 1, "#6b4a2c");
    peg(ctx, q, -2.4);
  }
  rope(ctx, add(backTop, -1, 4), farPeg, 3);
  peg(ctx, farPeg, -3);
}

export const ridgeOutline = (o: TilePt): Pt[] => {
  const { x0, x1, y0, y1, h } = RIDGE;
  const ym = (y0 + y1) / 2;
  return hull(([[x0, ym, h + 6], [x1, ym, h + 6], [x1, y0, 0], [x1, y1 + 0.15, 0], [x0, y1 + 0.15, 0], [x0, y0, 0]] as const).map(([x, y, z]) => iso(o.x + x, o.y + y, z)));
};
/** Where the ridge tent's lantern hangs. */
export const ridgeLamp = (o: TilePt): Pt => iso(o.x + RIDGE.x1 - 0.1, o.y + (RIDGE.y0 + RIDGE.y1) / 2 - 0.09, 34);
