// The Town Square's floor: irregular flagstones, grass in the joints and a worn edge.
import { noise, shade } from "./colors";
import { iso, type Pt } from "./iso";
import type { SurfaceOp } from "./surface";

export type TilePt = { x: number; y: number };

const TAU = Math.PI * 2;

const px = (pts: readonly TilePt[]): Pt[] => pts.map((p) => iso(p.x, p.y));
const polyOp = (polys: readonly (readonly Pt[])[], fill: string): SurfaceOp => ({ op: "poly", polys, fill });
const polar = (a: number, r: number): TilePt => ({ x: Math.cos(a) * r, y: Math.sin(a) * r });

/** Cuts every sharp corner, so a stone reads as cut by hand. */
function soften(pts: readonly Pt[], cut: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    for (const q of [pts[(i + pts.length - 1) % pts.length]!, pts[(i + 1) % pts.length]!]) {
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      const t = Math.min(0.35, cut / d);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out;
}

const moved = (pts: readonly Pt[], dx: number, dy: number): Pt[] => pts.map(([x, y]) => [x + dx, y + dy]);

/** Collects stones by tone, so the whole floor is a few ops however many stones it has. */
class Floor {
  private readonly tones = new Map<string, Pt[][]>();
  private readonly all: Pt[][] = [];
  constructor(private readonly lod: boolean) {}

  /** `seed` picks one of five near tones of `color`. */
  stone(corners: readonly TilePt[], color: string, seed: number, cut = 2.2, spread = 0.07) {
    const pts = soften(px(corners), cut);
    const step = Math.floor(noise(seed * 7.31 + 3.7) * 5) - 2;
    const tone = shade(color, 1 + step * spread * 0.5);
    const held = this.tones.get(tone);
    if (held) held.push(pts);
    else this.tones.set(tone, [pts]);
    this.all.push(pts);
  }

  ops(): SurfaceOp[] {
    const flat = [...this.tones].map(([tone, polys]) => polyOp(polys, tone));
    if (this.lod) return flat;
    return [polyOp(this.all.map((p) => moved(p, 0.4, 1.1)), "rgba(52,38,26,.5)"), polyOp(this.all.map((p) => moved(p, -0.4, -0.8)), "rgba(255,246,222,.42)"), ...flat];
  }
}

/** The part of a convex `poly` nearer to `at` than to `other`, less half a joint. */
function clipNearer(poly: TilePt[], at: TilePt, other: TilePt, joint: number): TilePt[] {
  const [nx, ny] = [other.x - at.x, other.y - at.y];
  const len = Math.hypot(nx, ny);
  const limit = len / 2 - joint;
  const side = (p: TilePt) => ((p.x - at.x) * nx + (p.y - at.y) * ny) / len - limit;
  const out: TilePt[] = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length]!;
    const [a, b] = [side(p), side(q)];
    if (a <= 0) out.push(p);
    if (a * b < 0) out.push({ x: p.x + ((q.x - p.x) * a) / (a - b), y: p.y + ((q.y - p.y) * a) / (a - b) });
  });
  return out;
}

interface Flag {
  at: TilePt;
  corners: TilePt[];
}

/** Irregular flagstones over a square of `half` tiles: the cells round jittered points. */
function flagstones(half: number, pitch: number, joint: (at: TilePt) => number): Flag[] {
  const n = Math.ceil((half * 2) / pitch);
  const at = (i: number, j: number): TilePt => {
    const s = i * 57.3 + j * 13.9;
    return { x: -half + (i + 0.5 + (j % 2) * 0.35 + (noise(s) - 0.5) * 0.78) * pitch, y: -half + (j + 0.5 + (noise(s + 5.1) - 0.5) * 0.78) * pitch };
  };
  const flags: Flag[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const c = at(i, j);
      const gap = joint(c);
      let cell: TilePt[] = [-1, 1, 1, -1].map((sx, k) => ({ x: c.x + sx * pitch * 1.2, y: c.y + (k < 2 ? -1 : 1) * pitch * 1.2 }));
      for (let di = -2; di <= 2; di++) for (let dj = -2; dj <= 2; dj++) if (di || dj) cell = clipNearer(cell, c, at(i + di, j + dj), gap);
      if (cell.length > 2) flags.push({ at: c, corners: cell });
    }
  }
  return flags;
}

const LEAN = [-1.6, 0.4, 1.8];

/** Blades growing at a spot, collected by the caller into one op per green. */
function tuft(at: TilePt, seed: number, size = 1): Pt[][] {
  const [x, y] = iso(at.x, at.y);
  return LEAN.map((lean, i) => {
    const h = (4 + noise(seed + i) * 3.5) * size;
    const base = x + (i - 1) * 1.9 * size;
    return [[base - 1 * size, y], [base + lean * size, y - h], [base + 1 * size, y]];
  });
}

/** Whether a direction from the centre is one of the two mouths where roads come in. */
function mouth(a: number, spare = 0): boolean {
  const off = (to: number) => Math.abs(Math.atan2(Math.sin(a - to), Math.cos(a - to)));
  return off(Math.PI / 4) < 0.13 + spare || off(-Math.PI / 4) < 0.2 + spare;
}

/** Grass creeping over an edge, away from the mouths and the Forge yard. */
function creepingGrass(edge: readonly TilePt[], perSide: number, spread: number): SurfaceOp[] {
  const greens: Pt[][][] = [[], [], []];
  edge.forEach((p, i) => {
    const q = edge[(i + 1) % edge.length]!;
    for (let k = 0; k < perSide; k++) {
      const s = i * 31.7 + k * 5.3;
      const t = noise(s);
      const out = 1 + (noise(s + 1) - 0.35) * spread;
      const at = { x: (p.x + (q.x - p.x) * t) * out, y: (p.y + (q.y - p.y) * t) * out };
      if (at.x < -2.7 || mouth(Math.atan2(at.y, at.x), 0.03)) continue;
      greens[Math.floor(noise(s + 2) * 3)]!.push(...tuft(at, s, 0.9 + noise(s + 3) * 0.5));
    }
  });
  return ["#5c8f3a", "#6fa648", "#86b558"].map((green, i) => polyOp(greens[i]!, green));
}

const grown = (edge: readonly TilePt[], by: number): TilePt[] => edge.map((p) => ({ x: p.x * by, y: p.y * by }));

const around = (n: number, r: (a: number) => number): TilePt[] => Array.from({ length: n }, (_, i) => polar((i / n) * TAU, r((i / n) * TAU)));
const wornReach = (a: number) => 4.25 + Math.sin(a * 3 + 1.1) * 0.14 + Math.sin(a * 5 + 2.3) * 0.11 + Math.sin(a * 11) * 0.05;

/** The paved edge in tiles, clockwise. */
export const squareOutline: readonly TilePt[] = around(80, wornReach);

/** `p`, or the spot straight out from it, `margin` past the paving's edge. */
export function offPaving(p: TilePt, margin: number): TilePt {
  const far = Math.hypot(p.x, p.y);
  const edge = wornReach(Math.atan2(p.y, p.x)) + margin;
  return far >= edge || far === 0 ? p : { x: (p.x * edge) / far, y: (p.y * edge) / far };
}

/** `margin`: how far past the edge, in tiles, still counts. */
export function onPaving(p: TilePt, margin = 0): boolean {
  return Math.hypot(p.x, p.y) < wornReach(Math.atan2(p.y, p.x)) + margin;
}

// Joints widen towards the edge, where fewer feet keep the grass down.
const joint = (at: TilePt) => 0.022 + Math.max(0, Math.hypot(at.x, at.y) - 2.2) * 0.02;

/** The stones that are laid; `yard`: the Forge's cobbles border the west side, so none strays onto them. */
function laid(yard: boolean): (Flag & { i: number })[] {
  return flagstones(5.2, 0.62, joint).flatMap(({ at, corners }, i) => {
    const r = Math.hypot(at.x, at.y);
    const a = Math.atan2(at.y, at.x);
    const onYard = yard && at.x < -2.7;
    const past = r - wornReach(a) + (mouth(a, 0.06) ? -0.35 : 0);
    if (past > 0.55 || (past > 0.02 && (onYard || noise(i * 9.7) < 0.35 + past)) || (r > 3.5 && !onYard && !mouth(a, 0.1) && noise(i * 4.1) < 0.09)) return [];
    const shrink = past > 0.02 ? 0.78 : 1;
    return [{ at, i, corners: corners.map((p) => ({ x: at.x + (p.x - at.x) * shrink, y: at.y + (p.y - at.y) * shrink })) }];
  });
}

const CUT = 3.4;
let trodden: (Flag & { i: number })[] | undefined;

/** The outlines of the stones within `reach` tiles of the way from `from` to `to`, as they are drawn. */
export function stonesAlong(from: TilePt, to: TilePt, reach: number): Pt[][] {
  trodden ??= laid(true);
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  return trodden
    .filter(({ at }) => {
      const t = Math.max(0, Math.min(1, ((at.x - from.x) * dx + (at.y - from.y) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(at.x - from.x - dx * t, at.y - from.y - dy * t) < reach;
    })
    .map(({ corners }) => soften(px(corners), CUT));
}

/** The flags and the grass between them, without the bed they are laid on. */
export function squareFlags({ lod, yard }: { lod: boolean; yard: boolean }): SurfaceOp[] {
  const floor = new Floor(lod);
  const greens: Pt[][][] = [[], [], []];
  for (const { at, corners, i } of laid(yard)) {
    const r = Math.hypot(at.x, at.y);
    const a = Math.atan2(at.y, at.x);
    const hue = noise(i * 2.9);
    const trodden = r < 2.3 || mouth(a, 0.1) || Math.abs(at.y) < 0.8;
    floor.stone(corners, hue < 0.14 ? "#b08a68" : hue < 0.3 ? "#98927f" : trodden ? "#c0b291" : "#ada184", i, CUT, 0.09);
    if (r > 1.6 && noise(i * 6.3) < (r > 3 ? 0.62 : 0.24)) {
      const corner = corners[0]!;
      greens[i % 3]!.push(...tuft(corner, i, 0.75 + noise(i) * 0.4));
    }
  }
  return [...floor.ops(), ...(lod ? [] : ["#5c8f3a", "#6fa648", "#86b558"].map((green, i) => polyOp(greens[i]!, green))), ...(lod ? [] : creepingGrass(squareOutline, 4, 0.14))];
}

/** `lod`: the far view, where fine detail is not worth its geometry. */
export function squarePaving(view: { lod: boolean; yard: boolean }): SurfaceOp[] {
  return [
    polyOp([px(grown(squareOutline, 1.07))], "rgba(104,92,48,.28)"),
    polyOp([px(grown(squareOutline, 1.03))], "rgba(110,96,54,.5)"),
    polyOp([px(squareOutline)], "#6f7440"),
    polyOp([px(around(48, (a) => wornReach(a) * 0.72))], "#76694a"),
    ...squareFlags(view),
  ];
}

