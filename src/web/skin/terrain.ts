import { sitesInUse, spotOf, type Pocket } from "../../model/pockets";
import type { Village } from "../../model/village";
import { noise } from "./colors";
import type { Draw2D } from "./draw2d";
import type { GroundFrame } from "./ground";
import { iso, type Pt } from "./iso";
import { FORGE_BODY, footprintOf, islandRadius, keepClear, type Footprint } from "./layout";
import { byLayout } from "./layoutKey";
import { LEAF, sceneryPlan, type Scenery } from "./props";
import { groundFeatures } from "./roads";
import { campsOf } from "./camps";
import { paintLake } from "./paintwater";
import { sitesOf, type Ground, type Quarry } from "./sites";
import { radiusAt } from "./waterform";

const SOIL_DEPTH = 34;
const GRASS = ["#7ba84d", "#70a046", "#5f8c3b"];
const FLOWERS = ["#fff7d6", "#ffd84a", "#f29bb5", "#c6b6ff", "#ff9a6b"];

type Ctx = CanvasRenderingContext2D;

function ellipse(ctx: Draw2D, p: Pt, rx: number, ry: number, fill: string) {
  ctx.beginPath();
  ctx.ellipse(p[0], p[1], rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
}

/** One path and one fill for every ellipse of a tint: a redraw pays per fill, not per shape. */
function ellipses(ctx: Draw2D, list: number[][], fill: string) {
  if (!list.length) return;
  ctx.beginPath();
  for (const [x, y, rx, ry] of list) {
    ctx.ellipse(x!, y!, rx!, ry!, 0, 0, Math.PI * 2);
    ctx.closePath();
  }
  ctx.fillStyle = fill;
  ctx.fill();
}

function polygon(ctx: Draw2D, pts: Pt[], fill: string | CanvasGradient, stroke?: string, lw = 1) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

function distToSegment(px: number, py: number, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / len));
  return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy);
}

const TRUNK = "#5a3b24";

function oak(ctx: Draw2D, px: number, py: number, size: number, seed: number) {
  const th = 20 * size;
  polygon(ctx, [[px - 3, py], [px + 3, py], [px + 2, py - th], [px - 2, py - th]], TRUNK);
  ctx.strokeStyle = TRUNK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(px, py - th + 6);
  ctx.lineTo(px - 7 * size, py - th - 3);
  ctx.stroke();
  const blobs: Pt[] = [];
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2 + noise(seed + k);
    blobs.push([px + Math.cos(a) * 11 * size * (k ? 1 : 0), py - th + 4 - Math.sin(a) * 8 * size - 14 * size * (k ? 0.9 : 1.15)]);
  }
  ellipses(ctx, blobs.map(([bx, by]) => [bx, by + 2, 15 * size, 11.5 * size]), "rgba(0,0,0,.2)");
  for (let tone = 0; tone < 3; tone++) {
    const group = blobs.filter((_, k) => (k + seed) % 3 === tone);
    ellipses(ctx, group.map(([bx, by]) => [bx, by, 14.5 * size, 11 * size]), LEAF[tone]!);
  }
  ellipses(ctx, blobs.map(([bx, by]) => [bx - 4 * size, by - 4 * size, 7 * size, 5 * size]), LEAF[3]!);
  if (noise(seed + 5) > 0.7) {
    for (let k = 0; k < 4; k++) ellipse(ctx, [px + (noise(seed + k) - 0.5) * 22 * size, py - th + 4 - 18 * size - noise(seed + 7 + k) * 12], 1.4, 1.4, "#f29bb5");
  }
}

function pine(ctx: Draw2D, px: number, py: number, size: number) {
  const th = 8 * size;
  polygon(ctx, [[px - 2, py], [px + 2, py], [px + 1.5, py - th], [px - 1.5, py - th]], TRUNK);
  for (let k = 0; k < 4; k++) {
    const w = (15 - k * 2.8) * size;
    const base = py - th + 2 - k * 11 * size;
    polygon(ctx, [[px - w, base + 2], [px + w, base + 2], [px, base - 22 * size]], k % 2 ? "#2f6a35" : "#27582b", "rgba(0,0,0,.2)");
    polygon(ctx, [[px, base - 22 * size], [px + w, base + 2], [px + w * 0.35, base + 2], [px, base - 12 * size]], "rgba(0,0,0,.14)");
  }
}

/** The shadow ignores `lean` so it keeps lying flat on the ground while the crown tilts. */
export function tree(ctx: Draw2D, x: number, y: number, size: number, kind: number, lean = 0) {
  const [px, py] = iso(x, y);
  const round = kind % 2 === 1;
  ellipse(ctx, [px + 2, py], (round ? 16 : 12) * size, 5 * size, "rgba(20,30,10,.25)");
  if (lean !== 0) {
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(lean);
    ctx.translate(-px, -py);
  }
  if (round) oak(ctx, px, py, size, Math.abs(Math.round(x * 31 + y * 17)));
  else pine(ctx, px, py, size);
  if (lean !== 0) ctx.restore();
}

export function soilOf(R: number): { faces: { pts: Pt[]; fill: string }[]; strata: Pt[][] } {
  const [c, b, a] = [iso(R, -R), iso(R, R), iso(-R, R)];
  const strata: Pt[][] = [];
  for (let s = 10; s < SOIL_DEPTH; s += 9) strata.push([[a[0], a[1] + s], [b[0], b[1] + s], [c[0], c[1] + s]]);
  return {
    faces: [
      { pts: [a, b, [b[0], b[1] + SOIL_DEPTH], [a[0], a[1] + SOIL_DEPTH]], fill: "#6a4a2e" },
      { pts: [b, c, [c[0], c[1] + SOIL_DEPTH], [b[0], b[1] + SOIL_DEPTH]], fill: "#4f361f" },
    ],
    strata,
  };
}

export const STRATA = { color: "rgba(0,0,0,.18)", width: 2 };

export function paintSoil(ctx: Ctx, R: number): void {
  const { faces, strata } = soilOf(R);
  for (const face of faces) polygon(ctx, face.pts, face.fill);
  ctx.strokeStyle = STRATA.color;
  ctx.lineWidth = STRATA.width;
  ctx.beginPath();
  for (const line of strata) line.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.stroke();
}

export type PatchKind = "sunlit" | "shade" | "earth" | "gravel";

/** Position and radii in iso pixels. */
export interface Patch {
  kind: PatchKind;
  at: Pt;
  rx: number;
  ry: number;
}

export interface Pebble {
  at: Pt;
  r: number;
  tone: number;
}

export interface Blade {
  at: Pt;
  /** Tip offset from the foot. */
  tip: Pt;
  tone: number;
}

export interface FlowerDot {
  at: Pt;
  tone: number;
}

export interface GroundTexture {
  patches: Patch[];
  pebbles: Pebble[];
  /** Per-tile detail, thin enough to stay crisp where the bake is upscaled, and never dropped by a quality step. */
  blades: Blade[];
  stones: Pebble[];
  dots: FlowerDot[];
}

const BLADE_TONES = ["#5a8636", "#86b558", "#6c9a42", "#9bc067"];
const DOT_TONES = ["#fff7d6", "#ffd84a", "#f29bb5", "#c6b6ff"];

export const PATCH_TONES: Record<PatchKind, { rgb: string; alpha: number }> = {
  sunlit: { rgb: "176,204,104", alpha: 0.28 },
  shade: { rgb: "46,86,30", alpha: 0.26 },
  earth: { rgb: "139,107,68", alpha: 0.55 },
  gravel: { rgb: "160,152,134", alpha: 0.5 },
};

const textures = new Map<number, GroundTexture>();

/** Tones are blots with radial falloff, never cells: a grid of tinted tiles reads as squares. */
export function groundTexture(R: number): GroundTexture {
  const cached = textures.get(R);
  if (cached) return cached;
  const area = (2 * R * 2 * R) / 1600;
  const at = (seed: number): Pt => iso((noise(seed) * 2 - 1) * R, (noise(seed * 1.37 + 9) * 2 - 1) * R);
  const patches: Patch[] = [];
  const pebbles: Pebble[] = [];
  for (let i = 0; i < 30 * area; i++) {
    const rx = 140 + noise(i + 12500) * 240;
    patches.push({ kind: i % 2 ? "shade" : "sunlit", at: at(i + 12000), rx, ry: rx * 0.5 });
  }
  for (let i = 0; i < 40 * area; i++) {
    const rx = 30 + noise(i + 13500) * 60;
    const p = at(i + 13000);
    patches.push({ kind: "earth", at: p, rx, ry: rx * 0.5 });
    if (noise(i + 13700) < 0.5) pebbles.push({ at: [p[0] + rx * 0.55, p[1] + rx * 0.12], r: 1.6 + noise(i + 13800) * 1.6, tone: i % 3 });
  }
  for (let i = 0; i < 22 * area; i++) {
    const rx = 18 + noise(i + 14500) * 30;
    const [px, py] = at(i + 14000);
    patches.push({ kind: "gravel", at: [px, py], rx, ry: rx * 0.5 });
    for (let k = 0; k < 3 + noise(i + 14600) * 5; k++) {
      pebbles.push({ at: [px + (noise(i * 7 + k + 14700) - 0.5) * rx * 1.3, py + (noise(i * 5 + k + 14800) - 0.5) * rx * 0.6], r: 1.4 + noise(i + k + 14900) * 2.2, tone: (i + k) % 3 });
    }
  }
  const blades: Blade[] = [];
  const stones: Pebble[] = [];
  const dots: FlowerDot[] = [];
  const lo = -Math.ceil(R);
  const hi = Math.ceil(R);
  for (let i = lo; i < hi; i++)
    for (let j = lo; j < hi; j++) {
      const rnd = (k: number) => noise(i * 91 + j * 53 + k * 7.3);
      const spot = (k: number): Pt => iso(i + 0.1 + rnd(k) * 0.8, j + 0.1 + rnd(k + 40) * 0.8);
      if (rnd(7) < 0.5)
        for (let b = 0; b < 4; b++) {
          const foot = spot(10 + b);
          blades.push({ at: foot, tip: [(rnd(30 + b) - 0.5) * 3, -(3 + rnd(20 + b) * 4)], tone: b });
        }
      if (rnd(8) < 0.11) {
        const [x, y] = spot(12);
        for (let k = 0; k < 3; k++) stones.push({ at: [x + k * 3 - 3, y + (k % 2) * 1.5], r: 2.4 + rnd(k) * 1.6, tone: k });
      }
      if (rnd(9) < 0.07) dots.push({ at: spot(14), tone: Math.floor(rnd(15) * 4) });
    }
  const texture = { patches, pebbles, blades, stones, dots };
  textures.set(R, texture);
  return texture;
}

function blot(ctx: Ctx, { kind, at, rx, ry }: Patch) {
  const { rgb, alpha } = PATCH_TONES[kind];
  ctx.save();
  ctx.translate(at[0], at[1]);
  ctx.scale(1, ry / rx);
  const fall = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  fall.addColorStop(0, `rgba(${rgb},${alpha})`);
  fall.addColorStop(0.55, `rgba(${rgb},${(alpha * 0.6).toFixed(3)})`);
  fall.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = fall;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function pebble(ctx: Ctx, { at: [x, y], r, tone }: Pebble) {
  ellipse(ctx, [x + 0.6, y + 0.5], r * 1.1, r * 0.55, "rgba(20,30,10,.22)");
  ellipse(ctx, [x, y], r, r * 0.62, BANK_STONES[tone]!);
  ellipse(ctx, [x - r * 0.3, y - r * 0.22], r * 0.45, r * 0.25, "rgba(255,255,255,.2)");
}

/**
  * Roads, the Square and buildings are drawn live over it, so zooming in never shows a soft, upscaled road.
  */
export function paintGround(ctx: Ctx, frame: GroundFrame, radius: number, village: Village, fields: readonly { x: number; y: number }[], texture: GroundTexture, trees = true): void {
  const R = radius;
  ctx.setTransform(frame.scale, 0, 0, frame.scale, -frame.x * frame.scale, -frame.y * frame.scale);
  const top: Pt[] = [iso(-R, -R), iso(R, -R), iso(R, R), iso(-R, R)];
  const [t, , b] = top as [Pt, Pt, Pt, Pt];

  paintSoil(ctx, R);

  const grass = ctx.createLinearGradient(0, t[1], 0, b[1]);
  grass.addColorStop(0, GRASS[0]!);
  grass.addColorStop(0.5, GRASS[1]!);
  grass.addColorStop(1, GRASS[2]!);
  polygon(ctx, top, grass);

  ctx.save();
  ctx.beginPath();
  top.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.clip();

  const area = (2 * R * 2 * R) / 1600;
  const at = (seed: number): Pt => iso((noise(seed) * 2 - 1) * R, (noise(seed * 1.37 + 9) * 2 - 1) * R);
  for (const patch of texture.patches) if (patch.kind === "sunlit" || patch.kind === "shade") blot(ctx, patch);
  for (let i = 0; i < 10 * area; i++) {
    const [px, py] = at(i + 3000);
    const rx = 120 + noise(i + 3500) * 220;
    const ry = rx * 0.5;
    const lit = ctx.createRadialGradient(px - rx * 0.3, py - ry * 0.35, 4, px, py, rx);
    lit.addColorStop(0, "rgba(255,250,200,.09)");
    lit.addColorStop(0.55, "rgba(255,250,200,.02)");
    lit.addColorStop(1, "rgba(255,250,200,0)");
    ctx.fillStyle = lit;
    ctx.beginPath();
    ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    const dim = ctx.createRadialGradient(px + rx * 0.35, py + ry * 0.4, 4, px + rx * 0.2, py + ry * 0.25, rx * 0.8);
    dim.addColorStop(0, "rgba(25,45,10,.11)");
    dim.addColorStop(1, "rgba(25,45,10,0)");
    ctx.fillStyle = dim;
    ctx.beginPath();
    ctx.ellipse(px + rx * 0.2, py + ry * 0.25, rx * 0.8, ry * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const tones = ["rgba(95,140,60,.10)", "rgba(135,175,85,.09)", "rgba(65,105,42,.11)", "rgba(160,170,90,.07)"];
  for (let i = 0; i < 160 * area; i++) {
    const r = 30 + noise(i + 500) * 140;
    ellipse(ctx, at(i + 1000), r, r * 0.5, tones[i % 4]!);
  }
  for (let i = 0; i < 55 * area; i++) {
    const [px, py] = at(i + 4000);
    const r = 12 + noise(i + 4500) * 26;
    ellipse(ctx, [px, py], r, r * 0.5, "rgba(196,178,110,.20)");
    for (let j = 0; j < 8; j++) ellipse(ctx, [px + (noise(i * 11 + j) - 0.5) * r * 1.4, py + (noise(i * 13 + j) - 0.5) * r * 0.7], 2 + noise(i + j * 3) * 3, 1.2 + noise(i + j * 5) * 1.5, "rgba(205,190,125,.35)");
  }
  for (const patch of texture.patches) if (patch.kind === "earth" || patch.kind === "gravel") blot(ctx, patch);
  for (const stone of texture.pebbles) pebble(ctx, stone);
  for (const stone of texture.stones) ellipse(ctx, stone.at, stone.r, stone.r * 0.55, BANK_STONES[stone.tone]!);
  const depth = forestDepth(R, village, fields);
  for (let i = 0; i < 1400 * area; i++) {
    const x = (noise(i + 11000) * 2 - 1) * R;
    const y = (noise(i * 1.37 + 11500) * 2 - 1) * R;
    const t = depth(x, y);
    if (t > 0) ellipse(ctx, iso(x, y), 20, 10, `rgba(28,52,18,${(0.22 * t).toFixed(3)})`);
  }
  for (let i = 0; i < 700 * area; i++) ellipse(ctx, at(i + 2000), 5 + noise(i) * 8, 2.5 + noise(i + 7) * 4, "rgba(45,85,30,.16)");
  const tufts = Math.min(30000, 9000 * area);
  const blades = ["#5a8636", "#86b558", "#6c9a42", "#9bc067"];
  ctx.lineWidth = 1;
  for (let i = 0; i < tufts; i++) {
    const [px, py] = at(i + 5000);
    const h = noise(i + 3) < 0.08 ? 6 : 3;
    ctx.strokeStyle = blades[i % 4]!;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px - 1.5, py - h - noise(i + 4) * 2);
    ctx.moveTo(px, py);
    ctx.lineTo(px + 1.5, py - h - noise(i + 5) * 2);
    ctx.stroke();
  }
  for (let i = 0; i < 900 * area; i++) {
    const [px, py] = at(i + 7000);
    for (let k = 0; k < 3; k++) ellipse(ctx, [px + [-1.4, 1.4, 0][k]!, py - (k === 2 ? 1.2 : 0)], 1.3, 1, "rgba(110,165,85,.75)");
  }
  for (let i = 0; i < 130 * area; i++) {
    const [px, py] = at(i + 9000);
    const color = FLOWERS[i % FLOWERS.length]!;
    for (let j = 0; j < 6 + noise(i) * 9; j++) {
      const q: Pt = [px + (noise(i * 31 + j) - 0.5) * 24, py + (noise(i * 17 + j) - 0.5) * 12];
      ellipse(ctx, [q[0], q[1] + 0.8], 1.1, 0.6, "#3f7a2f");
      ellipse(ctx, q, 1.4, 1.1, color);
    }
  }
  ctx.lineWidth = 1.2;
  for (const { at: [x, y], tip, tone } of texture.blades) {
    ctx.strokeStyle = BLADE_TONES[tone]!;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + tip[0], y + tip[1]);
    ctx.stroke();
  }
  for (const { at, tone } of texture.dots) ellipse(ctx, at, 1.5, 1, DOT_TONES[tone]!);
  ctx.restore();
  polygon(ctx, top, "rgba(0,0,0,0)", "#4c7a2c", 3);

  paintGrounding(ctx, village, frame.scale);
  paintForest(ctx, village, trees);
}

const plot = (f: Pick<Footprint, "x" | "y" | "w" | "d">, pad: number): Pt[] => [
  iso(f.x - pad, f.y - pad),
  iso(f.x + f.w + pad, f.y - pad),
  iso(f.x + f.w + pad, f.y + f.d + pad),
  iso(f.x - pad, f.y + f.d + pad),
];

function paintGrounding(ctx: Ctx, village: Village, scale: number) {
  const homes = village.workshops.filter((w) => !w.inForge);
  const bodies: Footprint[] = homes.map(footprintOf);
  if (village.workshops.some((w) => w.inForge)) bodies.push(FORGE_BODY);
  ctx.save();
  // Canvas filters blur in canvas pixels, so scale the 6 world px.
  ctx.filter = `blur(${6 * scale}px)`;
  for (const f of bodies) polygon(ctx, plot(f, 0.35), "rgba(20,25,10,.32)");
  ctx.restore();
  for (const f of homes.map(footprintOf)) {
    const right = f.x + f.w + 0.7;
    ellipse(ctx, iso(right + 0.4, f.y + f.d * 0.35), 34, 16, "rgba(130,100,60,.38)");
    ellipse(ctx, iso(right + 0.3, f.y + f.d * 0.85), 30, 14, "rgba(130,100,60,.38)");
    ellipse(ctx, iso(f.x - 0.9, f.y + f.d * 0.55), 24, 11, "rgba(130,100,60,.30)");
  }
  for (const f of bodies) polygon(ctx, plot(f, 0.15), "#8b7e6b", "rgba(0,0,0,.25)");
  for (const w of homes) {
    if (w.tier === "cabin") continue;
    const f = footprintOf(w);
    const mid = f.x + f.w / 2;
    let seed = Math.round(f.x * 97 + f.y * 31);
    for (const [u0, u1] of [[f.x + 0.15, mid - 0.55], [mid + 0.55, f.x + f.w - 0.15]] as const) {
      if (u1 - u0 < 0.4) continue;
      polygon(ctx, [iso(u0, f.y + f.d + 0.14), iso(u1, f.y + f.d + 0.14), iso(u1, f.y + f.d + 0.52), iso(u0, f.y + f.d + 0.52)], "#5a3d26", "rgba(0,0,0,.25)");
      for (let k = 0; k < (u1 - u0) * 10; k++) {
        const q = iso(u0 + noise(seed++) * (u1 - u0), f.y + f.d + 0.2 + noise(seed++) * 0.28);
        ellipse(ctx, q, 1.4, 0.7, "#3f7a2f");
        ellipse(ctx, [q[0], q[1] - 1.6], 1.6, 1.3, FLOWERS[Math.floor(noise(seed++) * FLOWERS.length)]!);
      }
    }
  }
}

export interface Tree {
  x: number;
  y: number;
  size: number;
  kind: number;
}

// The meadow reaches this far past the village before the trees close in, as the prototype's clearing does.
const FOREST_NEAR = 5.5;
const FOREST_FAR = 7.5;
/** Close enough that the far ground reads as one canopy, as the prototype packs it. */
const FOREST_STEP = 1.05;

function reachGrid(R: number, clear: readonly { x0: number; y0: number; x1: number; y1: number }[], roads: readonly [Pt, Pt][], points: readonly Pt[]) {
  const size = Math.ceil(2 * R) + 1;
  const d = new Float32Array(size * size).fill(Infinity);
  const mark = (x: number, y: number) => {
    const i = Math.round(x + R);
    const j = Math.round(y + R);
    if (i >= 0 && j >= 0 && i < size && j < size) d[j * size + i] = 0;
  };
  for (const b of clear) for (let x = Math.ceil(b.x0); x <= b.x1; x++) for (let y = Math.ceil(b.y0); y <= b.y1; y++) mark(x, y);
  for (const [a, b] of roads) {
    const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.5);
    for (let k = 0; k <= steps; k++) mark(a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps);
  }
  for (const p of points) mark(p[0], p[1]);
  const pass = (from: number, to: number, dir: 1 | -1) => {
    for (let j = from; j !== to; j += dir) {
      for (let i = from; i !== to; i += dir) {
        let best = d[j * size + i]!;
        for (const [di, dj, w] of [[-dir, 0, 1], [0, -dir, 1], [-dir, -dir, Math.SQRT2], [dir, -dir, Math.SQRT2]] as const) {
          const ni = i + di;
          const nj = j + dj;
          if (ni >= 0 && nj >= 0 && ni < size && nj < size) best = Math.min(best, d[nj * size + ni]! + w);
        }
        d[j * size + i] = best;
      }
    }
  };
  pass(0, size, 1);
  pass(size - 1, -1, -1);
  return (x: number, y: number) => d[Math.min(size - 1, Math.max(0, Math.round(y + R))) * size + Math.min(size - 1, Math.max(0, Math.round(x + R)))]!;
}

function forestDepth(R: number, village: Village, fields: readonly { x: number; y: number }[]) {
  const { roads, sites } = groundFeatures(village);
  const reach = reachGrid(R, keepClear(village), roads, [...sites, ...fields.map((f): Pt => [f.x, f.y])]);
  return (x: number, y: number) => {
    const t = Math.min(1, Math.max(0, (reach(x, y) - FOREST_NEAR) / (FOREST_FAR - FOREST_NEAR)));
    return t * t * (3 - 2 * t);
  };
}

/** So a small village sits in a clearing. */
export function forestPlan(R: number, village: Village, fields: readonly { x: number; y: number }[]): Tree[] {
  const clear = keepClear(village);
  const { roads, sites, woods } = groundFeatures(village);
  const worked = [...sitesOf(village).values()];
  const camps = [...campsOf(village).values()];
  const fellers = inUse(village).filter((p) => p.kind === "forest").flatMap((p) => Array.from({ length: p.spots }, (_, n) => spotOf(p, n)));
  const depth = forestDepth(R, village, fields);
  const trees: Tree[] = [];
  const step = FOREST_STEP;
  for (let gx = -R + 1; gx < R - 0.5; gx += step) {
    for (let gy = -R + 1; gy < R - 0.5; gy += step) {
      const n = (gx + R) * 131 + (gy + R) * 7;
      const x = gx + (noise(n) - 0.5) * step;
      const y = gy + (noise(n + 1) - 0.5) * step;
      const density = 0.02 + 0.88 * depth(x, y);
      if (noise(n + 2) > density) continue;
      if (clear.some((b) => x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1)) continue;
      if (roads.some(([p, q]) => distToSegment(x, y, p, q) < 2.2)) continue;
      if (sites.some((p) => Math.hypot(p[0] - x, p[1] - y) < 2.6)) continue;
      if (woods.trails.some(([p, q]) => distToSegment(x, y, p, q) < 1.2)) continue;
      if (fellers.some((f) => Math.hypot(f.x - x, f.y - y) < 1.1)) continue;
      if (worked.some((site) => Math.hypot(site.at.x - x, site.at.y - y) < site.reach + 1)) continue;
      if (camps.some(({ box }) => x > box.x0 - 1 && x < box.x1 + 1 && y > box.y0 - 1 && y < box.y1 + 1)) continue;
      if (fields.some((f) => Math.hypot(f.x - x, f.y - y) < 2.4)) continue;
      trees.push({ x, y, size: 0.8 + noise(n + 3) * 0.6, kind: Math.floor(noise(n + 4) * 4) });
    }
  }
  return trees.sort((p, q) => p.x + p.y - (q.x + q.y));
}

/** The trees and the lakes' reeds are left out of the bake while the wind items draw them live. */
function paintForest(ctx: Ctx, village: Village, trees: boolean) {
  if (trees) for (const tr of treesOf(village)) tree(ctx, tr.x, tr.y, tr.size, tr.kind);
  for (const site of sitesOf(village).values()) {
    if (site.kind === "lake") paintLake(ctx, site, trees);
    else if (site.kind === "hunting") paintMeadow(ctx, site);
    else paintQuarry(ctx, site);
  }
}

const inUse = (village: Village) => sitesInUse(village.world, village.apprentices.flatMap((a) => (a.work ? [a.work.site] : [])));

function groveTrees(site: Pocket): Tree[] {
  const { x, y } = site.at;
  const seed = Math.round(x * 31 + y * 17);
  return Array.from({ length: 4 }, (_, i) => ({ x: x + (noise(seed + i) - 0.5) * 2.2, y: y + (noise(seed + i + 9) - 0.5) * 1.6, size: 0.75 + noise(seed + i + 3) * 0.3, kind: Math.floor(noise(seed + i + 5) * 4) }));
}

/** A dense stand on the far side of the forest site, so whoever fells it works at the treeline with the woods behind. */
function woodsTrees(site: Pocket): Tree[] {
  const { x, y } = site.at;
  const seed = Math.round(x * 31 + y * 17);
  const out = Math.atan2(y, x);
  const trees = Array.from({ length: 9 }, (_, i) => {
    const angle = out + (noise(seed + i) - 0.5) * 2.4;
    const r = 0.3 + noise(seed + i + 9) * 1.6;
    return { x: x + Math.cos(angle) * r, y: y + Math.sin(angle) * r, size: 0.85 + noise(seed + i + 3) * 0.35, kind: Math.floor(noise(seed + i + 5) * 4) };
  });
  return trees.sort((p, q) => p.x + p.y - (q.x + q.y));
}

const standOf = (site: Pocket) => (site.kind === "grove" ? groveTrees : woodsTrees)(site);

/** Also read by treesOf: the forest keeps off the fields. */
export function sceneryOf(village: Village): Scenery[] {
  const ground = groundFeatures(village);
  const sites: Pt[] = [...ground.sites, ...[...sitesOf(village).values()].map((site): Pt => [site.at.x, site.at.y]), ...[...campsOf(village).values()].map((camp): Pt => [camp.at.x, camp.at.y])];
  return sceneryPlan(islandRadius(village), keepClear(village), ground.roads, sites, village.workshops.length);
}

/** In paint order, so a tree drawn live lands where the baked one did. */
export const treesOf = byLayout((village): Tree[] => {
  const fields = sceneryOf(village).filter((s) => s.kind === "field");
  const groves = inUse(village).filter((p) => p.kind === "grove" || p.kind === "forest");
  groves.sort((p, q) => p.at.x + p.at.y - (q.at.x + q.at.y));
  return [...forestPlan(islandRadius(village), village, fields), ...groves.flatMap(standOf)];
});

const ring = (cx: number, cy: number, radius: (angle: number) => number, n: number): Pt[] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const r = radius(a);
    return iso(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  });

const BANK_STONES = ["#8d877c", "#a49d90", "#77716a"];

function paintMeadow(ctx: Ctx, g: Ground) {
  const { x, y } = g.at;
  const seed = Math.round(x * 31 + y * 17);
  const n = g.big ? 40 : 28;
  const rim = (a: number) => radiusAt(g.radii, a) * g.r * (0.95 + 0.05 * Math.sin(4 * a + seed));
  polygon(ctx, ring(x, y, rim, n), "rgba(150,170,80,.55)");
  polygon(ctx, ring(x, y, (a) => rim(a) * 0.92, n), "rgba(0,0,0,0)", "rgba(170,140,90,.5)", 3);
  polygon(ctx, ring(x, y, (a) => rim(a) * 0.7, n), "rgba(170,190,95,.5)");
  ctx.lineWidth = 1;
  for (let i = 0; i < (g.big ? 120 : 50); i++) {
    const a = noise(seed + i * 1.3) * Math.PI * 2;
    const d = Math.sqrt(noise(seed + i * 2.1)) * radiusAt(g.radii, a) * g.r * 0.75;
    const [px, py] = iso(x + Math.cos(a) * d, y + Math.sin(a) * d);
    ctx.strokeStyle = i % 3 ? "rgba(95,125,45,.7)" : "rgba(185,175,95,.7)";
    ctx.beginPath();
    ctx.moveTo(px - 2, py);
    ctx.lineTo(px - 1, py - 4);
    ctx.moveTo(px, py);
    ctx.lineTo(px + 0.5, py - 5);
    ctx.moveTo(px + 2, py);
    ctx.lineTo(px + 2, py - 3.5);
    ctx.stroke();
    if (i % 7 === 0) ellipse(ctx, [px + 1, py - 5], 1.3, 1, FLOWERS[i % FLOWERS.length]!);
  }
}

function paintQuarry(ctx: Ctx, q: Quarry) {
  const { x, y } = q.at;
  const seed = Math.round(x * 31 + y * 17);
  const n = q.big ? 40 : 24;
  const rim = (a: number) => q.r * (0.96 + 0.04 * Math.sin(3 * a + seed));
  polygon(ctx, ring(x, y, rim, n), "#8f8676");
  polygon(ctx, ring(x, y, (a) => rim(a) - 0.12, n), "#a39a89");
  polygon(ctx, ring(x + 0.12 * q.r, y + 0.12 * q.r, (a) => rim(a) * 0.62, n), "#b0a796");
  for (let i = 0; i < (q.big ? 140 : 40); i++) {
    const a = noise(seed + i * 1.3) * Math.PI * 2;
    const d = Math.sqrt(noise(seed + i * 2.1)) * q.r * 0.92;
    const p = iso(x + Math.cos(a) * d, y + Math.sin(a) * d);
    ellipse(ctx, p, 0.8 + noise(seed + i) * 1.6, 0.5 + noise(seed + i + 3) * 0.8, i % 3 ? "rgba(110,100,85,.45)" : "rgba(225,218,200,.55)");
  }
  ctx.strokeStyle = "rgba(80,70,58,.35)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < (q.big ? 9 : 3); i++) {
    const a = noise(seed + i * 9.1) * Math.PI * 2;
    const d = noise(seed + i * 4.7) * q.r * 0.7;
    const from = iso(x + Math.cos(a) * d, y + Math.sin(a) * d);
    ctx.moveTo(from[0], from[1]);
    ctx.lineTo(from[0] + (noise(seed + i) - 0.5) * 18, from[1] + (noise(seed + i + 1) - 0.5) * 7);
    ctx.lineTo(from[0] + (noise(seed + i + 2) - 0.5) * 26, from[1] + (noise(seed + i + 3) - 0.5) * 10);
  }
  ctx.stroke();
  const [mx, my] = iso(q.mine.x + q.mine.w / 2, q.mine.y + q.mine.d + 0.35);
  ellipse(ctx, [mx, my], 14 * Math.max(0.6, q.mine.w), 5 * Math.max(0.6, q.mine.w), "rgba(60,50,40,.28)");
}
