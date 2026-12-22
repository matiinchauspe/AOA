// Batched drawing: many shapes of one colour cost one fill.
import { noise } from "./colors";
import type { Draw2D } from "./draw2d";
import type { Pt } from "./iso";

export const LINE = "rgba(24,14,8,.75)";
export const FINE = "rgba(34,22,10,.5)";
export const SOFT = "rgba(30,24,8,.085)";

export function polys(ctx: Draw2D, list: readonly (readonly Pt[])[], fill: string | null, stroke?: string, width = 0.8) {
  if (list.length === 0) return;
  ctx.beginPath();
  for (const pts of list) {
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
  }
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

export function lines(ctx: Draw2D, list: readonly (readonly Pt[])[], color: string, width: number) {
  if (list.length === 0) return;
  ctx.beginPath();
  for (const pts of list) pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

/** [x, y, rx, ry] each. */
export function dots(ctx: Draw2D, list: readonly (readonly [number, number, number, number])[], fill: string) {
  if (list.length === 0) return;
  ctx.beginPath();
  for (const [x, y, rx, ry] of list) {
    ctx.moveTo(x + rx, y);
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  }
  ctx.fillStyle = fill;
  ctx.fill();
}

/** A soft pool of shade under something, in pixels. */
export function shadeUnder(ctx: Draw2D, x: number, y: number, rx: number, ry: number) {
  for (let k = 0; k < 5; k++) dots(ctx, [[x, y, rx * (1.25 - k * 0.12), ry * (1.25 - k * 0.12)]], SOFT);
}

/** A lumpy closed outline in pixels; `bumps` big enough makes it leafy. */
export function lumpy(cx: number, cy: number, rx: number, ry: number, seed: number, n = 16, rough = 0.16): Pt[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const r = 1 + (noise(seed + i * 2.7) - 0.5) * 2 * rough;
    return [cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r];
  });
}

/** A leaf from a foot to a tip, bowed sideways by `bow` pixels, `w` its half width. */
export function leaf(x0: number, y0: number, x1: number, y1: number, w: number, bow = 0): Pt[] {
  const len = Math.hypot(x1 - x0, y1 - y0) || 1;
  const [nx, ny] = [-(y1 - y0) / len, (x1 - x0) / len];
  const on = (t: number, side: number): Pt => {
    const b = bow * 4 * t * (1 - t) + side * w * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.12));
    return [x0 + (x1 - x0) * t + nx * b, y0 + (y1 - y0) * t + ny * b];
  };
  return [on(0, 1), on(0.35, 1), on(0.7, 1), [x1, y1], on(0.7, -1), on(0.35, -1), on(0, -1)];
}

/** Rounds a polygon in pixels. */
export function round(pts: readonly Pt[], k = 0.24): Pt[] {
  return pts.flatMap((p, i): Pt[] => {
    const q = pts[(i + 1) % pts.length]!;
    return [
      [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k],
      [q[0] + (p[0] - q[0]) * k, q[1] + (p[1] - q[1]) * k],
    ];
  });
}

/** A bar of even thickness between two points. */
export function bar(a: Pt, b: Pt, w0: number, w1 = w0): Pt[] {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const [nx, ny] = [-(b[1] - a[1]) / len / 2, (b[0] - a[0]) / len / 2];
  return [[a[0] + nx * w0, a[1] + ny * w0], [b[0] + nx * w1, b[1] + ny * w1], [b[0] - nx * w1, b[1] - ny * w1], [a[0] - nx * w0, a[1] - ny * w0]];
}

export const pickOf = <T>(list: readonly T[], v: number): T => list[Math.min(list.length - 1, Math.floor(v * list.length))]!;
