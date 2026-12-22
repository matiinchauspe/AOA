import { noise } from "./colors";
import { iso, type Pt } from "./iso";
import type { Block } from "./sites";
import { blob, pole, timber, type Sheet } from "./rockgeo";

export interface Mouth {
  u0: number;
  u1: number;
  /** The face it opens in. */
  y: number;
  tall: number;
}

export function mouthOf(m: Block): Mouth {
  const mid = m.x + m.w * 0.47;
  return { u0: mid - m.w * 0.24, u1: mid + m.w * 0.24, y: m.y + m.d + 0.02, tall: Math.min(42, m.h * 0.64) };
}

export const lanternAt = (m: Block): Pt => {
  const o = mouthOf(m);
  return iso(o.u1 + 0.05, o.y + 0.2, o.tall - 8);
};

const WALLS = ["#5a534b", "#3d3731", "#27221e"];

export function tunnel(sheet: Sheet, o: Mouth): void {
  const f = (u: number, v: number) => iso(u, o.y, v);
  const wide = o.u1 - o.u0;
  sheet.layer().poly([f(o.u0, 0), f(o.u1, 0), f(o.u1, o.tall), f(o.u0, o.tall)], "#14100d");
  const steps = [0, 0.14, 0.28, 0.42].map((t) => t * Math.min(1, wide / 0.6));
  const floors = ["#6b5c49", "#463b2f", "#2a231c"];
  for (let i = 0; i < 3; i++) {
    const [a, b] = [steps[i]!, steps[i + 1]!];
    sheet.layer().poly([f(o.u0 + a, a * 32), f(o.u1, a * 32), f(o.u1, b * 32), f(o.u0 + b, b * 32)], floors[i]!);
    sheet.poly([f(o.u0 + a, a * 32), f(o.u0 + b, b * 32), f(o.u0 + b, o.tall), f(o.u0 + a, o.tall * (i ? 1 : 0.98))], WALLS[i]!);
  }
  sheet.layer();
  for (const r of [0.3, 0.66]) sheet.line([f(o.u0 + wide * r, 0), f(o.u0 + wide * r + steps[2]!, steps[2]! * 32)], "#8d8880", 1.3);
  for (const t of [steps[1]!, steps[2]!]) {
    sheet.line([f(o.u0 + t, t * 32), f(o.u0 + t, o.tall)], t === steps[1] ? "#5b3f26" : "#36271a", 2.6);
    sheet.line([f(o.u0 + t, o.tall - 1), f(o.u1, o.tall - 1)], t === steps[1] ? "#4a331f" : "#2b1f15", 2);
  }
}

export function frame(sheet: Sheet, o: Mouth): void {
  const [p, out] = [0.085, 0.14];
  timber(sheet, o.u0 - p, o.y - 0.02, 0, p, out, o.tall);
  timber(sheet, o.u1, o.y - 0.02, 0, p, out, o.tall);
  const f = (u: number, v: number) => iso(u, o.y + out - 0.02, v);
  pole(sheet, f(o.u0, o.tall - 10), f(o.u0 + 0.16, o.tall), 2.6);
  pole(sheet, f(o.u1, o.tall - 10), f(o.u1 - 0.16, o.tall), 2.6);
  timber(sheet, o.u0 - p * 2.2, o.y - 0.04, o.tall, o.u1 - o.u0 + p * 4.4, out + 0.08, 5.5);
  sheet.layer();
  for (const u of [o.u0 - p / 2, o.u1 + p / 2]) sheet.poly(blob(iso(u, o.y + out + 0.04, o.tall + 2.8), 1, 1, 3, 6, 0), "#2b2723");
}

export function lantern(sheet: Sheet, m: Block): void {
  const [x, y] = lanternAt(m);
  sheet.layer().line([[x, y - 9], [x, y - 4]], "#2b2723", 1);
  sheet.shape([[x - 2.4, y - 3], [x + 2.4, y - 3], [x + 2.8, y + 3.4], [x - 2.8, y + 3.4]], "#f3cf7a", "#2b2723", 1);
  sheet.layer().poly([[x - 3.6, y - 3], [x, y - 6], [x + 3.6, y - 3]], "#35302b").poly([[x - 3.2, y + 3], [x + 3.2, y + 3], [x + 2.8, y + 5], [x - 2.8, y + 5]], "#35302b");
}

export function tub(sheet: Sheet, o: Mouth, seed: number, ore: readonly string[]): void {
  const w = (o.u1 - o.u0) * 0.56;
  const x = o.u0 + (o.u1 - o.u0) * 0.2;
  const [y0, y1] = [o.y - 0.02, o.y + 0.26];
  const [lo, hi] = [3, 13];
  const s = 0.03;
  sheet.layer();
  for (const y of [y0 + 0.06, y1 - 0.06]) sheet.poly(blob(iso(x + w, y, 2.6), 2, 2.5, 1, 9, 0), "#26221f");
  for (const u of [x + 0.07, x + w - 0.07]) sheet.poly(blob(iso(u, y1, 2.6), 2, 2.5, 1, 9, 0), "#26221f");
  const left = [iso(x + s, y1 - s, lo), iso(x + w - s, y1 - s, lo), iso(x + w, y1, hi), iso(x, y1, hi)];
  const right = [iso(x + w - s, y1 - s, lo), iso(x + w - s, y0, lo), iso(x + w, y0, hi), iso(x + w, y1, hi)];
  sheet.shape(left, "#7a5230").shape(right, "#523620");
  sheet.layer().line([iso(x + s / 2, y1, 8), iso(x + w - s / 2, y1, 8), iso(x + w - s / 2, y0, 8)], "#3b3733", 1.5);
  sheet.shape([iso(x, y0, hi), iso(x + w, y0, hi), iso(x + w, y1, hi), iso(x, y1, hi)], "#2e2119");
  for (let i = 0; i < 7; i++) {
    const p = iso(x + w * (0.18 + 0.64 * noise(seed + i * 3.1)), y0 + (y1 - y0) * (0.2 + 0.1 * i), hi + 1.5);
    sheet.shape(blob(p, 3.1, 2.4, seed + i, 6), ore[i % ore.length]!, "rgba(30,20,12,.5)", 0.7);
  }
}
