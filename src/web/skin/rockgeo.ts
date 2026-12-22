// Rock as stacks of rings in tiles: each ring is a closed outline at some height, the faces between two rings are shaded by their normal.
import { mixHex, noise } from "./colors";
import type { Draw2D } from "./draw2d";
import { iso, type Pt } from "./iso";
import type { Block, Quarry } from "./sites";

export type P3 = [number, number, number];
export type Ring = P3[];
type Op = { polys: (readonly Pt[])[]; fill?: string; stroke?: string; lw: number; open: boolean };

export const INK = "#2c251f";
export const at3 = ([x, y, z]: P3): Pt => iso(x, y, z);
export const seedAt = (b: { x: number; y: number }) => Math.round(b.x * 31 + b.y * 17);

/** Collects shapes and paints them with one fill per colour and layer. */
export class Sheet {
  readonly ops: Op[] = [];
  private from = 0;

  /** What comes next lies over all there is. */
  layer(): this {
    this.from = this.ops.length;
    return this;
  }

  private slot(key: Omit<Op, "polys">): Op {
    for (let i = this.from; i < this.ops.length; i++) {
      const op = this.ops[i]!;
      if (op.fill === key.fill && op.stroke === key.stroke && op.lw === key.lw && op.open === key.open) return op;
    }
    const op = { ...key, polys: [] };
    this.ops.push(op);
    return op;
  }

  poly(pts: readonly Pt[], fill: string): this {
    this.slot({ fill, lw: 0, open: false }).polys.push(pts);
    return this;
  }

  line(pts: readonly Pt[], stroke: string, lw = 1, closed = false): this {
    this.slot({ stroke, lw, open: !closed }).polys.push(pts);
    return this;
  }

  shape(pts: readonly Pt[], fill: string, edge = "rgba(30,20,12,.6)", lw = 0.9): this {
    return this.layer().poly(pts, fill).line(pts, edge, lw, true);
  }

  draw(ctx: Draw2D): void {
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    for (const op of this.ops) {
      ctx.beginPath();
      for (const pts of op.polys) {
        pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        if (!op.open) ctx.closePath();
      }
      if (op.fill) {
        ctx.fillStyle = op.fill;
        ctx.fill();
      }
      if (op.stroke) {
        ctx.strokeStyle = op.stroke;
        ctx.lineWidth = op.lw;
        ctx.stroke();
      }
    }
    ctx.lineJoin = "miter";
    ctx.lineCap = "butt";
  }
}

const TONES = 8;

/** Dark to light. */
export type Ramp = readonly string[];

/** `f` 0..1 along the ramp, in flat tones so that faces share fills. */
function tone(ramp: Ramp, f: number): string {
  const q = Math.round(Math.max(0, Math.min(1, f)) * TONES) / TONES;
  const s = q * (ramp.length - 1);
  const i = Math.min(ramp.length - 2, Math.floor(s));
  return mixHex(ramp[i]!, ramp[i + 1]!, s - i);
}

function light(a: P3, b: P3, c: P3): number {
  const k = 1 / 38;
  const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], (b[2] - a[2]) * k];
  const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], (c[2] - a[2]) * k];
  let [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  const len = Math.hypot(nx, ny, nz) || 1;
  if (nz < 0) [nx, ny, nz] = [-nx, -ny, -nz];
  [nx, ny, nz] = [nx / len, ny / len, nz / len];
  return nx * nx * (nx > 0 ? 0.14 : 0.7) + ny * ny * (ny > 0 ? 0.6 : 0.4) + nz * nz * 0.96;
}

export interface Tier {
  /** Height in pixels. */
  z: number;
  /** Share of the block's half size. */
  k: number;
  /** Shift of the whole ring, in tiles. */
  dx?: number;
  dy?: number;
  /** Pixels the ring rises toward the back. */
  tilt?: number;
}

export interface Shape {
  n: number;
  /** 2 is an ellipse, 6 nearly the block's own rectangle. */
  square: number;
  rough: number;
  roughZ: number;
  seed: number;
}

/** Rings on a block's footprint, from the ground up. Vertex 0 looks along +x and they turn toward +y. */
export function rings(b: Pick<Block, "x" | "y" | "w" | "d">, tiers: readonly Tier[], s: Shape): Ring[] {
  const [cx, cy, hx, hy] = [b.x + b.w / 2, b.y + b.d / 2, b.w / 2, b.d / 2];
  return tiers.map((t, j) =>
    Array.from({ length: s.n }, (_, i): P3 => {
      const a = ((i + 0.55 * (noise(s.seed + i * 3.7) - 0.5)) / s.n) * Math.PI * 2;
      const [c, d] = [Math.cos(a), Math.sin(a)];
      const r = (Math.abs(c) ** s.square + Math.abs(d) ** s.square) ** (-1 / s.square);
      const wob = 1 - s.rough * noise(s.seed + i * 5.3 + j * 11.9);
      const z = t.z + (j ? (noise(s.seed + i * 7.1 + j * 3.3) - 0.5) * s.roughZ : 0) - (t.tilt ?? 0) * (c + d) * 0.5;
      return [cx + (t.dx ?? 0) + c * r * hx * t.k * wob, cy + (t.dy ?? 0) + d * r * hy * t.k * wob, Math.max(0, z)];
    }),
  );
}

const cross = (a: Pt, b: Pt, c: Pt) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

export function hull(points: readonly Pt[]): Pt[] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Pt[]) => {
    const out: Pt[] = [];
    for (const p of list) {
      while (out.length > 1 && cross(out[out.length - 2]!, out[out.length - 1]!, p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(pts), ...half([...pts].reverse())];
}

export const bodies = (stack: readonly Ring[]): Pt[][] => stack.slice(1).map((ring, j) => hull([...stack[j]!, ...ring].map(at3)));

export interface Skin {
  ramp: Ramp;
  seed: number;
  jitter?: number;
  /** How dark the foot gets, 0..1. */
  sink?: number;
  tall: number;
}

export function facets(sheet: Sheet, stack: readonly Ring[], skin: Skin): void {
  const { ramp, seed, jitter = 0.1, sink = 0.2, tall } = skin;
  const paint = (pts: P3[], id: number) => {
    const flat = pts.map(at3);
    let area = 0;
    for (let i = 1; i < flat.length - 1; i++) area += cross(flat[0]!, flat[i]!, flat[i + 1]!);
    if (area <= 0.2) return;
    const mid = pts.reduce((sum, p) => sum + p[2], 0) / pts.length / tall;
    const f = light(pts[0]!, pts[1]!, pts[2]!) + (noise(seed + id * 1.7) - 0.5) * jitter * 2 - sink * (1 - mid) ** 2;
    sheet.poly(flat, tone(ramp, f));
  };
  sheet.layer();
  for (let j = 0; j < stack.length - 1; j++) {
    const [lo, hi] = [stack[j]!, stack[j + 1]!];
    for (let i = 0; i < lo.length; i++) {
      const k = (i + 1) % lo.length;
      // The far side of a ledge lies behind the next tier; left out, no two faces overlap and one layer holds them all.
      const mid = ((i + 0.5) / lo.length) * Math.PI * 2;
      if (j < stack.length - 2 && Math.cos(mid) + Math.sin(mid) < -0.3) continue;
      const id = j * 50 + i * 2;
      const [a, b, c, d] = [lo[i]!, hi[i]!, hi[k]!, lo[k]!];
      if (noise(seed + id) > 0.5) { paint([a, c, b], id); paint([a, d, c], id + 1); }
      else { paint([a, d, b], id); paint([b, d, c], id + 1); }
    }
  }
  const top = stack[stack.length - 1]!;
  const mid = centre(top);
  top.forEach((p, i) => paint([mid, p, top[(i + 1) % top.length]!], 900 + i));
}

const centre = (ring: Ring): P3 => {
  const sum = ring.reduce<P3>((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]], [0, 0, 0]);
  return [sum[0] / ring.length, sum[1] / ring.length, sum[2] / ring.length];
};

const mix3 = (a: P3, b: P3, t: number): P3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** A point on the side seen by the camera: `s` 0 at the left of the screen, 1 at the right; `v` counts rings from the ground. */
export function onSide(stack: readonly Ring[], s: number, v: number): Pt {
  const n = stack[0]!.length;
  const u = (((0.375 - 0.5 * s) * n) % n + n) % n;
  const i = Math.floor(u);
  const j = Math.max(0, Math.min(stack.length - 2, Math.floor(v)));
  const along = (ring: Ring) => mix3(ring[i % n]!, ring[(i + 1) % n]!, u - i);
  return at3(mix3(along(stack[j]!), along(stack[j + 1]!), v - j));
}

const BLADES = ["#4f7f34", "#699a3f", "#8bb858"];

export function tuft(sheet: Sheet, [x, y]: Pt, size: number, seed: number, blades: readonly string[] = BLADES): void {
  const n = 3 + Math.floor(noise(seed + 3) * 3);
  for (let k = 0; k < n; k++) {
    const o = (k - (n - 1) / 2) * 1.5 * size + noise(seed + k) - 0.5;
    const h = (3.4 + noise(seed + k * 3.3) * 3.4) * size;
    const lean = o * 0.55 + (noise(seed + k * 1.9) - 0.5) * 1.6;
    sheet.poly([[x + o - 0.8, y + 0.5], [x + o + 0.8, y + 0.5], [x + o + lean, y - h]], blades[Math.floor(noise(seed + k * 7.7) * 3)]!);
  }
}

export const blob = ([x, y]: Pt, rx: number, ry: number, seed: number, n = 9, rough = 0.25): Pt[] =>
  Array.from({ length: n }, (_, i): Pt => {
    const a = (i / n) * Math.PI * 2 + noise(seed) * 6;
    const r = 1 - rough * noise(seed + i * 2.7);
    return [x + Math.cos(a) * rx * r, y + Math.sin(a) * ry * r];
  });

const WOOD = { lit: "#9a6c40", left: "#7d5531", right: "#583a22" };

export function timber(sheet: Sheet, x: number, y: number, z: number, w: number, d: number, h: number, wood = WOOD): void {
  const p = (a: number, b: number, c: number) => iso(x + a * w, y + b * d, z + c * h);
  const faces: [Pt[], string][] = [
    [[p(0, 1, 0), p(1, 1, 0), p(1, 1, 1), p(0, 1, 1)], wood.left],
    [[p(1, 0, 0), p(1, 1, 0), p(1, 1, 1), p(1, 0, 1)], wood.right],
    [[p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1)], wood.lit],
  ];
  sheet.layer();
  for (const [pts, fill] of faces) sheet.poly(pts, fill);
  for (const [pts] of faces) sheet.line(pts, "rgba(38,24,14,.75)", 0.8, true);
  const grain = h > w * 38 ? [[p(0.4, 1, 0.08), p(0.45, 1, 0.9)]] : [[p(0.06, 1, 0.45), p(0.9, 1, 0.5)]];
  for (const g of grain) sheet.line(g, "rgba(40,24,12,.35)", 0.6);
}

export function pole(sheet: Sheet, a: Pt, b: Pt, w: number, fill = "#7d5531"): void {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const [nx, ny] = [(-(b[1] - a[1]) / len) * (w / 2), ((b[0] - a[0]) / len) * (w / 2)];
  sheet.shape([[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny]], fill, "rgba(38,24,14,.75)", 0.8);
}

export const isGold = (q: Quarry) => q.pocket.kind === "gold";
