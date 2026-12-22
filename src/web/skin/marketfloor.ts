// Trodden earth that frays into the grass, and the docks' decks.
import type { Box } from "./camps";
import { lerp, noise } from "./colors";
import { iso, type Pt } from "./iso";
import { lump, polyOp, soften, Stones, Tufts, type TilePt } from "./roadshapes";
import type { SurfaceOp } from "./surface";

export interface Ground {
  c: TilePt;
  rx: number;
  ry: number;
  seed: number;
  /** 0..1: how bare the middle is. */
  bare: number;
  straw: number;
  /** Where the feet go; prints point there. */
  way: TilePt;
  prints: number;
}

const px = (pts: readonly TilePt[]): Pt[] => pts.map((p) => iso(p.x, p.y));

/** A smooth edge with bays and tongues, so it reads neither as an oval nor as a cut shape. */
function edge(g: Ground, k: number, rough: number): TilePt[] {
  const n = 180;
  const wave = (a: number, f: number) => Math.sin(a * f + noise(g.seed * 1.3 + f) * 6.28);
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const r = k * (1 + rough * (0.6 * wave(a, 2) + 0.5 * wave(a, 3) + 0.3 * wave(a, 5) + 0.4 * wave(a, 9) + 0.34 * wave(a, 14) + 0.2 * wave(a, 23) + 0.1 * wave(a, 37)));
    return { x: g.c.x + Math.cos(a) * g.rx * r, y: g.c.y + Math.sin(a) * g.ry * r };
  });
}

/** A thin stroke as a polygon, in world pixels. */
const dash = ([x, y]: Pt, len: number, turn: number, w: number): Pt[] => {
  const [c, s] = [Math.cos(turn) * len * 0.5, Math.sin(turn) * len * 0.5];
  return [[x - c, y - s], [x + s * (w / len), y - c * (w / len)], [x + c, y + s], [x - s * (w / len), y + c * (w / len)]];
};

export function earth(g: Ground, lod: boolean): SurfaceOp[] {
  const ops: SurfaceOp[] = [
    polyOp([px(edge({ ...g, seed: g.seed + 9 }, 1.12, 0.12))], "rgba(124,138,69,.3)"),
    polyOp([px(edge(g, 1.05, 0.1))], "rgba(124,128,66,.6)"),
    polyOp([px(edge(g, 0.96, 0.105))], "rgba(134,104,61,.8)"),
    polyOp([px(edge(g, 0.88, 0.115))], "#a98652"),
  ];
  if (lod) return ops;
  const any = (i: number, k = 1): TilePt => {
    const a = noise(g.seed + i * 3.7) * Math.PI * 2;
    const r = Math.sqrt(noise(g.seed + i * 5.9)) * k;
    return { x: g.c.x + Math.cos(a) * g.rx * r, y: g.c.y + Math.sin(a) * g.ry * r };
  };
  const pale: Pt[][] = [];
  const dark: Pt[][] = [];
  const n = Math.round(g.rx * g.ry * 5);
  for (let i = 0; i < n; i++) {
    const p = any(i, 0.66);
    (i % 3 ? pale : dark).push(px(soften(soften(lump(p, 0.16 + noise(i + g.seed) * 0.24, g.seed + i * 11, 8, 1.7)))));
  }
  ops.push(polyOp([px(edge({ ...g, seed: g.seed + 4 }, 0.62, 0.13))], `rgba(208,176,122,${(0.35 + g.bare * 0.4).toFixed(2)})`));
  ops.push(polyOp(pale, "rgba(223,197,146,.42)"), polyOp(dark, "rgba(134,104,61,.3)"));
  const prints: Pt[][] = [];
  const len = Math.hypot(g.way.x, g.way.y) || 1;
  const [ux, uy] = [g.way.x / len, g.way.y / len];
  for (let i = 0; i < g.prints; i++) {
    const from = any(i + 60, 0.5);
    for (let k = 0; k < 4; k++) {
      const side = k % 2 ? 0.055 : -0.055;
      const c = { x: from.x + ux * k * 0.17 - uy * side, y: from.y + uy * k * 0.17 + ux * side };
      prints.push(px(Array.from({ length: 8 }, (_, j) => {
        const a = (j / 8) * Math.PI * 2;
        const [l, w] = [Math.cos(a) * 0.062, Math.sin(a) * 0.03 * (1.1 + Math.cos(a) * 0.3)];
        return { x: c.x + ux * l - uy * w, y: c.y + uy * l + ux * w };
      })));
    }
  }
  ops.push(polyOp(prints, "rgba(96,68,36,.42)"));
  const straws: Pt[][][] = [[], []];
  for (let i = 0; i < g.straw; i++) {
    const p = any(i + 200, i % 4 ? 0.8 : 1);
    const [x, y] = iso(p.x, p.y);
    straws[i % 2]!.push(dash([x, y], 4 + noise(i) * 4, noise(i * 2.9 + g.seed) * 3.1, 1));
  }
  ops.push(polyOp(straws[0]!, "#e9cf86"), polyOp(straws[1]!, "#c79f50"));
  const stones = new Stones(["#a29a8b", "#8d867a", "#bdb4a3"], 1e6);
  const tufts = new Tufts();
  for (let i = 0; i < Math.round((g.rx + g.ry) * 5); i++) {
    const p = any(i + 400, 0.98);
    stones.add(lump(p, 0.03 + noise(i * 1.7) * 0.035, g.seed + i * 7, 6), noise(i + 3), 0.8);
  }
  const rim = edge(g, 0.97, 0.1);
  for (let i = 0; i < Math.round((g.rx + g.ry) * 13); i++) {
    const p = rim[Math.floor(noise(g.seed + i * 9.1) * rim.length)]!;
    const k = 0.9 + noise(i * 2.3 + g.seed) * 0.18;
    tufts.add({ x: g.c.x + (p.x - g.c.x) * k, y: g.c.y + (p.y - g.c.y) * k }, 0.8 + noise(i) * 0.5, g.seed + i * 17);
  }
  return [...ops, ...stones.ops(false), ...tufts.ops(false)];
}

export const DECK = 4;

/** Loose boards over the ground. Floor, so the shadows fall on it. */
export function deck(box: Box, lod: boolean): SurfaceOp[] {
  const seed = box.x0 * 5 + box.y0;
  const [x0, x1, y0, y1] = [box.x0, box.x1, box.y0, box.y1];
  const n = 9;
  const tones = ["#ae8453", "#9d7547", "#bb9260"];
  const tops: Pt[][][] = [[], [], []];
  const fronts: Pt[][] = [];
  const sides: Pt[][] = [];
  const joints: Pt[][] = [];
  const shadow: Pt[][] = [];
  for (let i = 0; i < n; i++) {
    const [a, b] = [i / n, (i + 0.93) / n];
    const [s, e] = [noise(seed + i * 3.3) * 0.12, noise(seed + i * 5.1) * 0.12];
    const r = { x0: lerp(x0, x1, a), x1: lerp(x0, x1, b), y0: y0 + s, y1: y1 - e };
    const z = DECK + (noise(seed + i * 7.7) - 0.5) * 0.8;
    shadow.push([iso(r.x0, r.y0, -1), iso(r.x1 + 0.05, r.y0, -1), iso(r.x1 + 0.05, r.y1 + 0.05, -2), iso(r.x0, r.y1 + 0.05, -2)]);
    fronts.push([iso(r.x0, r.y1, 0), iso(r.x1, r.y1, 0), iso(r.x1, r.y1, z), iso(r.x0, r.y1, z)]);
    sides.push([iso(r.x1, r.y0, 0), iso(r.x1, r.y1, 0), iso(r.x1, r.y1, z), iso(r.x1, r.y0, z)]);
    tops[Math.floor(noise(seed + i * 2.1) * 3)]!.push([iso(r.x0, r.y0, z), iso(r.x1, r.y0, z), iso(r.x1, r.y1, z), iso(r.x0, r.y1, z)]);
    for (const t of [0.12, 0.88]) {
      const c = iso((r.x0 + r.x1) / 2, lerp(r.y0, r.y1, t), z);
      joints.push(dash(c, 1.8, 0, 1.6));
    }
    const g = 0.3 + noise(seed + i * 9.9) * 0.3;
    const at2 = (t: number) => iso(lerp(r.x0, r.x1, 0.4), lerp(r.y0, r.y1, t), z);
    const [p, q] = [at2(g - 0.2), at2(g + 0.2)];
    joints.push(dash([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], Math.hypot(q[0] - p[0], q[1] - p[1]), Math.atan2(q[1] - p[1], q[0] - p[0]), 0.8));
  }
  // A dark bed under the boards shows as the gaps between them.
  const bed: Pt[] = [iso(x0 + 0.12, y0 + 0.12, 1), iso(x1 - 0.12, y0 + 0.12, 1), iso(x1 - 0.12, y1 - 0.12, 1), iso(x0 + 0.12, y1 - 0.12, 1)];
  return [
    ...(lod ? [] : [polyOp(shadow, "rgba(48,34,20,.28)")]),
    polyOp([bed], "#3f2b1b"),
    polyOp(fronts, "#7d5835"),
    polyOp(sides, "#5f422a"),
    ...tops.map((polys, i) => polyOp(polys, tones[i]!)),
    ...(lod ? [] : [polyOp(joints, "rgba(50,28,12,.5)")]),
  ];
}
