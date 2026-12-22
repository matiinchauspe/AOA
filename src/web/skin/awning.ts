// Striped canvas that sags between leaning poles, over a market stall or a camp's shelter.
import { ellipse, fp } from "./buildings";
import { lerp } from "./colors";
import { iso, type Pt } from "./iso";
import { DARK, INK, lines, pole, rope, WOOD, type Ctx } from "./marketkit";
import { shade } from "./squarethings";

export interface Sheet {
  x0: number;
  x1: number;
  yb: number;
  yf: number;
  zb: number;
  zf: number;
  /** How far the middle hangs under the poles, in px. */
  sag: number;
  dip: number;
  stripes: number;
  color: string;
  pale: string;
  valance: number;
  patch?: number;
}

const surface = (s: Sheet) => (u: number, v: number, drop = 0): Pt => {
  const belly = 4 * u * (1 - u);
  const z = lerp(s.zb, s.zf, v) - s.sag * 4 * v * (1 - v) - s.dip * belly * (0.35 + 0.65 * v) - drop;
  // The cloth is pulled in between the poles, so no edge is straight.
  const inset = 0.06 * 4 * v * (1 - v) * (u - 0.5) * -2;
  return iso(lerp(s.x0, s.x1, u) + inset, lerp(s.yb, s.yf, v) - 0.05 * belly * (v - 0.5) * 2, z);
};

const STEPS = [0, 0.14, 0.3, 0.46, 0.62, 0.78, 0.9, 1];

export function sheet(ctx: Ctx, s: Sheet) {
  const at = surface(s);
  const strip = (u0: number, u1: number, v0 = 0, v1 = 1): Pt[] => {
    const vs = [v0, ...STEPS.filter((v) => v > v0 && v < v1), v1];
    return [...vs.map((v) => at(u0, v)), ...[...vs].reverse().map((v) => at(u1, v))];
  };
  const across = (v: number, drop = 0) => Array.from({ length: 13 }, (_, i) => at(i / 12, v, drop));
  const n = s.stripes;
  for (let i = 0; i < n; i++) {
    const [u0, u1] = [i / n, (i + 1) / n];
    const cloth = i % 2 ? s.pale : s.color;
    fp(ctx, strip(u0, u1 + (i < n - 1 ? 0.008 : 0)), cloth);
    if (!s.valance) continue;
    const [l, r, m] = [at(u0, 1), at(u1, 1), at((u0 + u1) / 2, 1)];
    ctx.beginPath();
    ctx.moveTo(...l);
    ctx.lineTo(...m);
    ctx.lineTo(...r);
    ctx.lineTo(r[0], r[1] + s.valance * 0.5);
    ctx.quadraticCurveTo(m[0] + 0.5, m[1] + s.valance * 1.5, l[0], l[1] + s.valance * 0.5);
    ctx.closePath();
    ctx.fillStyle = shade(cloth, 0.8);
    ctx.fill();
    ctx.strokeStyle = "rgba(38,22,12,.5)";
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }
  const bandOf = (v0: number, v1: number) => [...across(v0), ...across(v1).reverse()];
  fp(ctx, bandOf(0, 0.16), "rgba(255,250,235,.2)");
  fp(ctx, bandOf(0.42, 0.86), "rgba(60,34,14,.11)");
  fp(ctx, bandOf(0.54, 0.76), "rgba(60,34,14,.1)");
  // Folds run from each pole's head into the belly.
  for (const u of [0, 1]) {
    const k = (t: number) => (u ? 1 - t : t);
    for (const [v, a, b] of [[0, 0.3, 0.42], [1, 0.72, 0.6]] as const) {
      const head = at(u, v);
      fp(ctx, [head, at(k(0.24), a), at(k(0.34), b)], "rgba(60,34,14,.13)");
    }
  }
  if (s.patch) {
    const [u, v] = [s.patch, 0.52];
    const q = [at(u, v), at(u + 0.16, v + 0.02), at(u + 0.17, v + 0.26), at(u + 0.01, v + 0.24)];
    fp(ctx, q, shade(s.pale, 0.86), "rgba(70,44,22,.55)", 0.8);
  }
  // The hem on the right edge shows the cloth's thickness.
  const right = STEPS.map((v) => at(1, v));
  fp(ctx, [...right, ...right.map(([x, y]): Pt => [x, y + 3]).reverse()], shade(s.color, 0.58));
  fp(ctx, [...across(0), ...right, ...across(1).reverse(), ...STEPS.map((v) => at(0, v)).reverse()], null, INK, 1.1);
}

/** Poles stick out over the cloth and lean outward; ropes run down to pegs. */
export function rig(ctx: Ctx, s: Sheet, part: "back" | "front", guys: readonly number[] = [-1, 1]) {
  const [y, z, out] = part === "back" ? [s.yb + 0.03, s.zb, 0] : [s.yf - 0.03, s.zf, 0.1];
  for (const [x, side] of [[s.x0 + 0.04, -1], [s.x1 - 0.04, 1]] as const) {
    const head = iso(x, y, z);
    if (guys.includes(side) && part === "front") {
      const peg = iso(x + side * 0.12, y + 0.34, 0);
      rope(ctx, [head[0], head[1] + 1], peg, 0.8);
      lines(ctx, [[[peg[0] - 0.8, peg[1] + 1], [peg[0] + 1, peg[1] - 4]]], DARK, 2);
    }
    const foot = iso(x + side * 0.02, y - out * 0.3, 0);
    ellipse(ctx, foot[0] + 1, foot[1], 4.4, 2, "rgba(40,26,14,.35)");
    pole(ctx, x + side * 0.02, y - out * 0.3, z, 3, WOOD, [head[0] - foot[0], head[1] - (foot[1] - z)]);
  }
}

export function knobs(ctx: Ctx, s: Sheet) {
  for (const [x, y, z] of [[s.x0 + 0.04, s.yb + 0.03, s.zb], [s.x1 - 0.04, s.yb + 0.03, s.zb], [s.x0 + 0.04, s.yf - 0.03, s.zf], [s.x1 - 0.04, s.yf - 0.03, s.zf]] as const) {
    const [px, py] = iso(x, y, z);
    ellipse(ctx, px, py - 1.4, 2.5, 2.8, "#d8a63c");
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.9;
    ctx.stroke();
  }
}
