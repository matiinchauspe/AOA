import { noise } from "./colors";
import { iso, type Pt } from "./iso";
import type { SurfaceOp } from "./surface";

export interface TilePt {
  x: number;
  y: number;
}

/** Tiles between two samples of a way. */
export const STEP = 0.14;
const CHUNK = 4;

export type WayKind = "avenue" | "lane" | "path";

/** One road as an even run of samples in tiles, with its half width on each side. */
export interface Way {
  kind: WayKind;
  pts: TilePt[];
  /** Unit normals, in tiles. */
  nrm: TilePt[];
  /** Half widths on the -1 and +1 side. */
  half: [number[], number[]];
  seed: number;
  /** The foot of the front wall's middle, when the road starts at a house. */
  door?: TilePt;
  ends: "avenue" | "square" | "lane" | "rim";
  /** The lane this one runs into. */
  into?: Way;
  /** First sample on the avenue's paving or the Square's; the length when there is none. */
  stop: number;
}

export const gap = (a: TilePt, b: TilePt) => Math.hypot(a.x - b.x, a.y - b.y);

/** Smooth noise along a line, 0..1. */
export function drift(x: number, seed: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const k = f * f * (3 - 2 * f);
  return noise(i * 1.37 + seed) * (1 - k) + noise((i + 1) * 1.37 + seed) * k;
}

/** Corners rounded off and then sampled every `STEP`, so widths and edges can vary along the way. */
export function even(line: readonly TilePt[]): TilePt[] {
  let soft = line.filter((p, i) => i === 0 || gap(p, line[i - 1]!) > 0.02);
  for (let k = 0; k < 2; k++) {
    const out: TilePt[] = [soft[0]!];
    for (let i = 0; i < soft.length - 1; i++) {
      const [a, b] = [soft[i]!, soft[i + 1]!];
      out.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 }, { x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    out.push(soft[soft.length - 1]!);
    soft = out;
  }
  const out: TilePt[] = [];
  let carried = 0;
  for (let i = 0; i < soft.length - 1; i++) {
    const [a, b] = [soft[i]!, soft[i + 1]!];
    const len = gap(a, b);
    for (; carried < len; carried += STEP) out.push({ x: a.x + ((b.x - a.x) * carried) / len, y: a.y + ((b.y - a.y) * carried) / len });
    carried -= len;
  }
  out.push(soft[soft.length - 1]!);
  return out;
}

export function normals(pts: readonly TilePt[]): TilePt[] {
  return pts.map((_, i) => {
    const a = pts[Math.max(0, i - 2)]!;
    const b = pts[Math.min(pts.length - 1, i + 2)]!;
    const len = gap(a, b) || 1;
    return { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
  });
}

/** The spot `s` tiles along the way and `t` tiles across it. */
export function at(way: Way, s: number, t: number): TilePt {
  const f = Math.max(0, Math.min(way.pts.length - 1.001, s / STEP));
  const i = Math.floor(f);
  const k = f - i;
  const [a, b, n, m] = [way.pts[i]!, way.pts[i + 1]!, way.nrm[i]!, way.nrm[i + 1]!];
  return { x: a.x + (b.x - a.x) * k + (n.x + (m.x - n.x) * k) * t, y: a.y + (b.y - a.y) * k + (n.y + (m.y - n.y) * k) * t };
}

export const lengthOf = (way: Way) => (way.pts.length - 1) * STEP;
export const stopOf = (way: Way) => Math.min(way.stop, way.pts.length - 1) * STEP;
export const halfAt = (way: Way, s: number, side: number) => way.half[side < 0 ? 0 : 1][Math.max(0, Math.min(way.pts.length - 1, Math.round(s / STEP)))]!;

/** Two scales of ragged edge, 0..1. */
export const rag = (way: Way, i: number, side: number, layer: number) => 0.6 * drift(i * STEP * 1.9, way.seed + side * 5.3 + layer * 31) + 0.4 * drift(i * STEP * 5.5, way.seed + side * 9.1 + layer * 47);

/** The part of a shape where x·a + y·b <= c. */
export function trim(poly: readonly TilePt[], a: number, b: number, c: number): TilePt[] {
  const out: TilePt[] = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length]!;
    const [dp, dq] = [p.x * a + p.y * b - c, q.x * a + q.y * b - c];
    if (dp <= 0) out.push(p);
    if (dp < 0 !== dq < 0 && dp !== dq) out.push({ x: p.x + ((q.x - p.x) * dp) / (dp - dq), y: p.y + ((q.y - p.y) * dp) / (dp - dq) });
  });
  return out;
}

/** Cuts a shape at the island's two near edges and puts it in world pixels. */
export function push(out: Pt[][], poly: readonly TilePt[], radius: number): void {
  let cut = poly;
  if (poly.some((p) => p.x > radius || p.y > radius)) cut = trim(trim(poly, 1, 0, radius), 0, 1, radius);
  if (cut.length > 2) out.push(cut.map((p) => iso(p.x, p.y)));
}

/** Pieces share their edges, so an opaque fill shows no seam. */
export function band(way: Way, from: number, to: number, lo: (i: number) => number, hi: (i: number) => number, radius: number, cut?: (poly: TilePt[], i: number) => TilePt[]): Pt[][] {
  const out: Pt[][] = [];
  const last = Math.min(to, way.pts.length - 1);
  const spot = (k: number, t: number): TilePt => ({ x: way.pts[k]!.x + way.nrm[k]!.x * t, y: way.pts[k]!.y + way.nrm[k]!.y * t });
  for (let i = Math.max(0, from); i < last; i += CHUNK) {
    const ks = Array.from({ length: Math.min(last, i + CHUNK) - i + 1 }, (_, k) => i + k);
    if (ks.every((k) => hi(k) - lo(k) < 0.004)) continue;
    const poly = [...ks.map((k) => spot(k, lo(k))), ...ks.reverse().map((k) => spot(k, hi(k)))];
    push(out, cut ? cut(poly, i) : poly, radius);
  }
  return out;
}

export const ribbon = (way: Way, from: number, to: number, width: (i: number, side: -1 | 1) => number, radius: number, cut?: (poly: TilePt[], i: number) => TilePt[]): Pt[][] =>
  band(way, from, to, (i) => -width(i, -1), (i) => width(i, 1), radius, cut);

/** A lumpy round shape in tiles. */
export function lump(c: TilePt, r: number, seed: number, corners = 7, long = 1): TilePt[] {
  const turn = noise(seed) * 6.28;
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  return Array.from({ length: corners }, (_, k) => {
    const a = ((k + 0.5 * (noise(seed + k * 2.3) - 0.5)) / corners) * Math.PI * 2;
    const d = r * (0.8 + 0.34 * noise(seed + k * 5.1 + 1));
    const [x, y] = [Math.cos(a) * d * long, Math.sin(a) * d];
    return { x: c.x + x * cos - y * sin, y: c.y + x * sin + y * cos };
  });
}

/** Rounds a shape's corners. */
export function soften(poly: readonly TilePt[], k = 0.22): TilePt[] {
  return poly.flatMap((p, i) => {
    const q = poly[(i + 1) % poly.length]!;
    return [
      { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k },
      { x: q.x + (p.x - q.x) * k, y: q.y + (p.y - q.y) * k },
    ];
  });
}

export interface Fitted {
  s: number;
  t: number;
  /** In (s, t). */
  poly: TilePt[];
  seed: number;
}

/** Each stone takes the ground nearest its own jittered centre, so none overlap. */
export function fitted(length: number, half: number, long: number, across: number, joint: number, seed: number): Fitted[] {
  const rows = Math.ceil(length / long);
  const wide = (half * 2) / across;
  const centre = (i: number, j: number) => ({
    x: (i + 0.5 + (noise(i * 3.17 + j * 7.7 + seed) - 0.5) * 0.6) * long,
    y: -half + (j + 0.5 + (i % 2 ? 0.22 : -0.22) + (noise(i * 5.3 + j * 2.9 + seed + 9) - 0.5) * 0.6) * wide,
  });
  const out: Fitted[] = [];
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < across; j++) {
      const c = centre(i, j);
      const [y0, y1] = [Math.max(-half, c.y - wide * 1.2), Math.min(half, c.y + wide * 1.2)];
      let poly: TilePt[] = [{ x: c.x - long * 1.2, y: y0 }, { x: c.x + long * 1.2, y: y0 }, { x: c.x + long * 1.2, y: y1 }, { x: c.x - long * 1.2, y: y1 }];
      for (let di = -2; di <= 2; di++) {
        for (let dj = -2; dj <= 2; dj++) {
          if ((di === 0 && dj === 0) || j + dj < 0 || j + dj >= across) continue;
          const o = centre(i + di, j + dj);
          const len = Math.hypot(o.x - c.x, o.y - c.y);
          const [a, b] = [(o.x - c.x) / len, (o.y - c.y) / len];
          poly = trim(poly, a, b, c.x * a + c.y * b + len / 2 - joint / 2);
        }
      }
      if (poly.length > 2) out.push({ s: c.x, t: c.y, poly: soften(poly), seed: seed + i * 13.1 + j * 71.7 });
    }
  }
  return out;
}

export const polyOp = (polys: readonly (readonly Pt[])[], fill: string): SurfaceOp => ({ op: "poly", polys, fill });

const SHADOW = "rgba(48,38,24,.38)";
const ROOTS = "rgba(74,112,46,.75)";

/** What stands on the ground, without the soft marks under it: painted a second time these come out the same, where a shadow would darken. */
export const standing = (ops: SurfaceOp[]) => ops.filter((op) => op.op !== "poly" || (op.fill !== SHADOW && op.fill !== ROOTS));

/** Stones of one kind, gathered by colour so a whole road's worth is a handful of ops. */
export class Stones {
  private readonly shadow: Pt[][] = [];
  private readonly flank: Pt[][] = [];
  private readonly tops: Pt[][][];
  private readonly lit: Pt[][] = [];

  constructor(
    private readonly tones: readonly string[],
    private readonly radius: number,
    private readonly side = "#6d6455",
  ) {
    this.tops = tones.map(() => []);
  }

  /** `poly` in tiles; `rise` lifts the top in pixels and shows the side under it. */
  add(poly: readonly TilePt[], pick: number, rise = 0): void {
    const flat: Pt[][] = [];
    push(flat, poly, this.radius);
    const base = flat[0];
    if (!base) return;
    const cx = base.reduce((sum, p) => sum + p[0], 0) / base.length;
    const cy = base.reduce((sum, p) => sum + p[1], 0) / base.length;
    const move = (dx: number, dy: number, k = 1): Pt[] => base.map(([x, y]) => [cx + (x - cx) * k + dx, cy + (y - cy) * k + dy]);
    this.shadow.push(move(0.7 + rise * 0.5, 0.9 + rise * 0.15, 1.04));
    if (rise > 0) this.flank.push(base);
    this.tops[Math.min(this.tones.length - 1, Math.floor(pick * this.tones.length))]!.push(rise > 0 ? move(0, -rise, 0.96) : base);
    this.lit.push(move(-0.5, -rise - 0.45, 0.62));
  }

  ops(lod: boolean): SurfaceOp[] {
    return [
      ...(lod ? [] : [polyOp(this.shadow, SHADOW)]),
      polyOp(this.flank, this.side),
      ...this.tops.map((polys, i) => polyOp(polys, this.tones[i]!)),
      ...(lod ? [] : [polyOp(this.lit, "rgba(255,250,228,.17)")]),
    ].filter((op) => op.op !== "poly" || op.polys.length > 0);
  }
}

const BLADES = ["#4f7f34", "#699a3f", "#8bb858"] as const;

/** Grass standing on a road's edge: a dark root, then blades. */
export class Tufts {
  private readonly roots: Pt[][] = [];
  private readonly blades: Pt[][][] = BLADES.map(() => []);

  add(p: TilePt, size: number, seed: number): void {
    const [x, y] = iso(p.x, p.y);
    this.roots.push(lump(p, 0.075 * size, seed, 6).map((q) => iso(q.x, q.y)));
    const n = 3 + Math.floor(noise(seed + 3) * 3);
    for (let k = 0; k < n; k++) {
      const o = (k - (n - 1) / 2) * 1.5 * size + (noise(seed + k) - 0.5);
      const h = (3.4 + noise(seed + k * 3.3) * 3.4) * size;
      const lean = o * 0.55 + (noise(seed + k * 1.9) - 0.5) * 1.6;
      this.blades[Math.floor(noise(seed + k * 7.7) * 3)]!.push([[x + o - 0.75, y + 0.5], [x + o + 0.75, y + 0.5], [x + o + lean, y - h]]);
    }
  }

  ops(lod: boolean): SurfaceOp[] {
    return lod ? [] : [polyOp(this.roots, ROOTS), ...this.blades.map((polys, i) => polyOp(polys, BLADES[i]!))];
  }
}
