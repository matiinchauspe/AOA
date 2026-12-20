import type { Tier, Workshop } from "../../model/village";
import { lerp, mixHex, noise, roofColor, shade, workshopColor } from "./colors";
import { BOARD_CARDS, cardFill, DESKS, screenFill, screenGlow, type Screen } from "./desks";
import { iso, type Pt } from "./iso";
import { footprintOf, styleFor, type Footprint, type Style } from "./layout";
import type { BuildingHit } from "./pick";
import type { Draw2D } from "./draw2d";

type Ctx = Draw2D;
export type Face = (u: number, v: number) => Pt;

export const STUB = 9;
export const ROOF_LIFT = 44;
export const OUTLINE = "rgba(30,18,10,.45)";

/**
 * Tiles and courses cost a path per tile and per block. The village opens near zoom 0.36, where they
 * blur into the shade; shot at 0.6 and 0.8 they are still faint, and from 1 they read as tiles and stones.
 */
export const FINE_ZOOM = 1;

export interface BuildingLook {
  /** 0 closed, 1 fully cut away. */
  open: number;
  lit: boolean;
  lod: boolean;
  /** Zoomed in past `FINE_ZOOM`, where tiles and courses can be seen. */
  fine: boolean;
  highlight: "none" | "hover" | "selected";
  inside?: Inside;
}

export interface Inside {
  desks: readonly Screen[];
  board: readonly boolean[];
  seconds: number;
}

export const colorOf = (workshop: Workshop) => workshop.color ?? workshopColor(workshop.project);

export function fp(ctx: Ctx, pts: Pt[], fill: string | CanvasGradient | null, stroke?: string, lw = 1) {
  ctx.beginPath();
  pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

export function ellipse(ctx: Ctx, x: number, y: number, rx: number, ry: number, fill: string) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
}

export function seg(ctx: Ctx, a: Pt, b: Pt) {
  ctx.moveTo(a[0], a[1]);
  ctx.lineTo(b[0], b[1]);
}

export const lp = (a: Pt, b: Pt, t: number): Pt => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];

export function solid(ctx: Ctx, x: number, y: number, z: number, w: number, d: number, h: number, color: string) {
  const edge = "rgba(0,0,0,.25)";
  fp(ctx, [iso(x, y + d, z), iso(x + w, y + d, z), iso(x + w, y + d, z + h), iso(x, y + d, z + h)], shade(color, 0.92), edge);
  fp(ctx, [iso(x + w, y, z), iso(x + w, y + d, z), iso(x + w, y + d, z + h), iso(x + w, y, z + h)], shade(color, 0.7), edge);
  fp(ctx, [iso(x, y, z + h), iso(x + w, y, z + h), iso(x + w, y + d, z + h), iso(x, y + d, z + h)], shade(color, 1.12), edge);
}

export const faceY = (x0: number, y: number): Face => (u, v) => iso(x0 + u, y, v);
export const faceX = (x: number, y0: number): Face => (u, v) => iso(x, y0 + u, v);

function texture(ctx: Ctx, pf: Face, U: number, V: number, tex: Style["tex"], f: number) {
  ctx.beginPath();
  if (tex === "stone") {
    ctx.strokeStyle = "rgba(40,25,15,.2)";
    ctx.lineWidth = 1;
    let row = 0;
    for (let v = 0; v < V; v += 8, row++) {
      seg(ctx, pf(0, v), pf(U, v));
      for (let u = (row % 2) * 0.32; u < U; u += 0.64) seg(ctx, pf(u, v), pf(u, Math.min(V, v + 8)));
    }
    ctx.stroke();
  } else if (tex === "plank") {
    ctx.strokeStyle = "rgba(0,0,0,.22)";
    ctx.lineWidth = 1;
    for (let u = 0.26; u < U; u += 0.26) seg(ctx, pf(u, 0), pf(u, V));
    ctx.stroke();
    ctx.beginPath();
    ctx.strokeStyle = "rgba(255,240,220,.55)";
    ctx.lineWidth = 2.5;
    seg(ctx, pf(0, V - 2), pf(U, V - 2));
    seg(ctx, pf(0.05, 0), pf(0.05, V));
    seg(ctx, pf(U - 0.05, 0), pf(U - 0.05, V));
    ctx.stroke();
  } else if (tex === "timber") {
    ctx.strokeStyle = shade("#5a3b24", f);
    ctx.lineWidth = 3;
    const n = Math.max(2, Math.round(U / 1.1));
    seg(ctx, pf(0, 2), pf(U, 2));
    seg(ctx, pf(0, V * 0.52), pf(U, V * 0.52));
    seg(ctx, pf(0, V - 1.5), pf(U, V - 1.5));
    for (let i = 0; i <= n; i++) seg(ctx, pf((U * i) / n, 0), pf((U * i) / n, V));
    for (let i = 0; i < n; i++) {
      if (i % 2) seg(ctx, pf((U * i) / n, V * 0.52), pf((U * (i + 1)) / n, V - 1.5));
      else seg(ctx, pf((U * i) / n, V - 1.5), pf((U * (i + 1)) / n, V * 0.52));
    }
    ctx.stroke();
  } else {
    ctx.strokeStyle = "rgba(120,100,70,.35)";
    ctx.lineWidth = 4;
    seg(ctx, pf(0, 3), pf(U, 3));
    ctx.stroke();
    ctx.beginPath();
    ctx.strokeStyle = "rgba(255,255,255,.35)";
    ctx.lineWidth = 3;
    seg(ctx, pf(0, V - 2), pf(U, V - 2));
    ctx.stroke();
  }
}

export function face(ctx: Ctx, pf: Face, U: number, V: number, color: string, tex: Style["tex"] | undefined, f: number, lod: boolean) {
  const pts = [pf(0, 0), pf(U, 0), pf(U, V), pf(0, V)];
  fp(ctx, pts, shade(color, f));
  if (lod) {
    fp(ctx, pts, null, OUTLINE);
    return;
  }
  if (V > 5 && tex) {
    ctx.save();
    fp(ctx, pts, null);
    ctx.clip();
    texture(ctx, pf, U, V, tex, f);
    ctx.restore();
  }
  const g0 = pf(0, 0);
  const g1 = pf(0, Math.min(V, 10));
  const gr = ctx.createLinearGradient(g0[0], g0[1], g1[0], g1[1]);
  gr.addColorStop(0, "rgba(0,0,0,.22)");
  gr.addColorStop(1, "rgba(0,0,0,0)");
  fp(ctx, [pf(0, 0), pf(U, 0), pf(U, Math.min(V, 10)), pf(0, Math.min(V, 10))], gr);
  fp(ctx, pts, null, OUTLINE);
}

const quad = (pf: Face, u0: number, u1: number, v0: number, v1: number): Pt[] => [pf(u0, v0), pf(u1, v0), pf(u1, v1), pf(u0, v1)];
/** Tiles share a few tints, filled one path per tint: a fill per tile costs more than the whole roof gains in looks. */
class Tint {
  private readonly paths = new Map<string, Pt[][]>();
  add(fill: string, pts: Pt[]) {
    const list = this.paths.get(fill);
    if (list) list.push(pts);
    else this.paths.set(fill, [pts]);
  }
  flush(ctx: Ctx, outline?: string, lw = 0.8) {
    for (const [fill, polys] of this.paths) {
      ctx.beginPath();
      for (const pts of polys) pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (!outline) return;
    ctx.beginPath();
    for (const polys of this.paths.values()) {
      for (const pts of polys) {
        pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
        ctx.closePath();
      }
    }
    ctx.strokeStyle = outline;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

/** Snaps a 0..1 noise value to one of `steps` levels. */
const level = (n: number, steps: number) => Math.min(steps - 1, Math.floor(n * steps));

const TRIM = "#e6d9bd";
const STONE_TRIM = "#cfc2a4";

export function windowOn(ctx: Ctx, pf: Face, u: number, w: number, v0: number, v1: number, lit: boolean, shutter?: string) {
  if (shutter) {
    for (const [a, b] of [[u - 0.27, u - 0.06], [u + w + 0.06, u + w + 0.27]] as const) {
      fp(ctx, quad(pf, a, b, v0 - 2, v1 + 2), shade(shutter, 0.9), "rgba(0,0,0,.4)", 0.8);
      ctx.beginPath();
      ctx.strokeStyle = "rgba(0,0,0,.28)";
      ctx.lineWidth = 0.8;
      for (let v = v0; v < v1 + 1; v += 3.2) seg(ctx, pf(a, v), pf(b, v));
      ctx.stroke();
    }
  }
  fp(ctx, quad(pf, u - 0.07, u + w + 0.07, v0 - 2, v1 + 2), TRIM, "rgba(0,0,0,.4)", 0.9);
  fp(ctx, quad(pf, u, u + w, v0, v1), lit ? "#ffc060" : "#2c3442");
  if (!lit) fp(ctx, [pf(u, v1), pf(u + w * 0.55, v1), pf(u, v0 + (v1 - v0) * 0.4)], "rgba(255,255,255,.14)");
  ctx.beginPath();
  ctx.strokeStyle = "#4a3020";
  ctx.lineWidth = 1.4;
  seg(ctx, pf(u + w / 2, v0), pf(u + w / 2, v1));
  seg(ctx, pf(u, (v0 + v1) / 2), pf(u + w, (v0 + v1) / 2));
  ctx.stroke();
  fp(ctx, quad(pf, u - 0.12, u + w + 0.12, v0 - 4.5, v0 - 2), STONE_TRIM, "rgba(0,0,0,.4)", 0.8);
  fp(ctx, quad(pf, u - 0.1, u + w + 0.1, v0 - 7, v0 - 4.5), "rgba(0,0,0,.22)");
  fp(ctx, quad(pf, u - 0.1, u + w + 0.1, v1 + 2, v1 + 4), STONE_TRIM, "rgba(0,0,0,.35)", 0.8);
}

export function doorOn(ctx: Ctx, pf: Face, u: number, w: number, h: number) {
  fp(ctx, quad(pf, u - 0.1, u + w + 0.1, 0, h + 4), TRIM, "rgba(0,0,0,.4)", 0.9);
  fp(ctx, quad(pf, u, u + w, 0, h), "#5a3a22");
  ctx.beginPath();
  ctx.strokeStyle = "rgba(0,0,0,.3)";
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) seg(ctx, pf(u + (w * i) / 4, 0), pf(u + (w * i) / 4, h));
  seg(ctx, pf(u, h * 0.3), pf(u + w, h * 0.3));
  seg(ctx, pf(u, h * 0.72), pf(u + w, h * 0.72));
  ctx.stroke();
  fp(ctx, quad(pf, u - 0.14, u + w + 0.14, h + 4, h + 6.5), STONE_TRIM, "rgba(0,0,0,.4)", 0.8);
  const knob = pf(u + w * 0.8, h * 0.45);
  ellipse(ctx, knob[0], knob[1], 1.6, 1.6, "#e8c26a");
}

/** A stone step in front of the door, on the ground the +y wall stands on. */
function doorStep(ctx: Ctx, f: Footprint, u: number, w: number) {
  const yF = f.y + f.d;
  const at = (a: number, b: number, d: number): Pt[] => [iso(f.x + a, yF, 0), iso(f.x + b, yF, 0), iso(f.x + b, yF + d, 0), iso(f.x + a, yF + d, 0)];
  fp(ctx, at(u - 0.14, u + w + 0.14, 0.34), "#a39a8a", "rgba(0,0,0,.35)", 0.8);
  fp(ctx, [iso(f.x + u - 0.14, yF + 0.34, 0), iso(f.x + u + w + 0.14, yF + 0.34, 0), iso(f.x + u + w + 0.14, yF + 0.34, 3), iso(f.x + u - 0.14, yF + 0.34, 3)], "#7d7466", "rgba(0,0,0,.35)", 0.8);
}

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Staggered shingle tiles; rows and columns follow the slope's pixel size, so a bigger roof gets finer tiles. */
function shingles(ctx: Ctx, e0: Pt, e1: Pt, r1: Pt, r0: Pt) {
  const rows = Math.max(5, Math.min(12, Math.round(dist(e0, r0) / 9)));
  const cols = Math.max(5, Math.min(12, Math.round(Math.max(dist(e0, e1), dist(r0, r1)) / 14)));
  const seed = e0[0] * 0.13 + e0[1] * 0.07;
  const tiles = new Tint();
  for (let i = 0; i < rows; i++) {
    const a0 = lp(e0, r0, i / rows);
    const a1 = lp(e1, r1, i / rows);
    const b0 = lp(e0, r0, (i + 1) / rows);
    const b1 = lp(e1, r1, (i + 1) / rows);
    const off = (i % 2) * 0.5;
    for (let c = 0; c < cols; c++) {
      const s0 = (c + off) / cols;
      const s1 = (c + off + 1) / cols;
      if (s1 > 1.001) continue;
      const k = level(noise(seed + i * 7.3 + c * 3.1), 6);
      tiles.add(k < 3 ? `rgba(0,0,0,${(3 - k) * 0.037})` : `rgba(255,235,210,${(k - 2) * 0.03})`, [lp(a0, a1, s0), lp(a0, a1, s1), lp(b0, b1, s1), lp(b0, b1, s0)]);
    }
  }
  tiles.flush(ctx);
  const rowAt = (i: number) => [lp(e0, r0, i / rows), lp(e1, r1, i / rows)] as const;
  const stroke = (color: string, lw: number, draw: (i: number) => void) => {
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    for (let i = 0; i < rows; i++) draw(i);
    ctx.stroke();
  };
  stroke("rgba(0,0,0,.3)", 1.1, (i) => seg(ctx, ...rowAt(i)));
  stroke("rgba(0,0,0,.16)", 0.8, (i) => {
    const [a0, a1] = rowAt(i);
    const [b0, b1] = rowAt(i + 1);
    for (let c = 0; c <= cols; c++) {
      const t = (c + (i % 2) * 0.5) / cols;
      if (t <= 1) seg(ctx, lp(a0, a1, t), lp(b0, b1, t));
    }
  });
  stroke("rgba(255,240,220,.14)", 0.8, (i) => {
    const [a0, a1] = rowAt(i);
    seg(ctx, [a0[0], a0[1] + 1.2], [a1[0], a1[1] + 1.2]);
  });
}

/** `near` marks the slopes the camera sees; the others sit behind them and stay plain. */
function slope(ctx: Ctx, e0: Pt, e1: Pt, r1: Pt, r0: Pt, color: string, f: number, lod: boolean, fine: boolean, near = false) {
  fp(ctx, [e0, e1, r1, r0], shade(color, f), "rgba(25,12,6,.5)");
  if (lod || !near) return;
  if (fine) shingles(ctx, e0, e1, r1, r0);
  fp(ctx, [e0, e1, [e1[0], e1[1] + 3.5], [e0[0], e0[1] + 3.5]], shade(color, 0.45), "rgba(0,0,0,.4)", 0.8);
}

function roundVent(ctx: Ctx, at: Pt, lod: boolean) {
  if (lod) {
    ellipse(ctx, at[0], at[1], 5, 5, "#3b2616");
    return;
  }
  ellipse(ctx, at[0], at[1], 3.8, 3.8, TRIM);
  ellipse(ctx, at[0], at[1], 2.4, 2.4, "#3b2616");
}

/** Vertical boards on a gable end: `along(t)` is the wall point at fraction t, `up(t)` the same point at the rake's height. */
function gableBoards(ctx: Ctx, along: (t: number) => Pt, up: (t: number) => Pt) {
  ctx.beginPath();
  ctx.strokeStyle = "rgba(0,0,0,.2)";
  ctx.lineWidth = 0.9;
  for (let k = 1; k < 8; k++) seg(ctx, along(k / 8), up(k / 8));
  ctx.stroke();
}

/** Barge boards on the rake, then the ridge cap, or hip caps and a finial on a pyramid roof. */
function roofTrim(ctx: Ctx, f: Footprint, style: Style, color: string) {
  const { x, y, w, d, H, rh } = f;
  const top = H + rh;
  const o = 0.28;
  ctx.lineCap = "round";
  const rake = (a: Pt, apex: Pt, b: Pt) => {
    ctx.beginPath();
    ctx.strokeStyle = shade(color, 0.6);
    ctx.lineWidth = 3;
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(apex[0], apex[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
  };
  const tent = (t: number) => H + (top - 1 - H) * (1 - Math.abs(2 * t - 1));
  let ridge: Pt[][];
  if (style.roof === "gableX") {
    gableBoards(ctx, (t) => iso(x + w, y + d * t, H), (t) => iso(x + w, y + d * t, tent(t)));
    roundVent(ctx, iso(x + w, y + d / 2, H + rh * 0.38), false);
    rake(iso(x + w, y, H), iso(x + w, y + d / 2, top - 1), iso(x + w, y + d, H));
    ridge = [[iso(x - o, y + d / 2, top), iso(x + w, y + d / 2, top)]];
  } else if (style.roof === "gableY") {
    gableBoards(ctx, (t) => iso(x + w * t, y + d, H), (t) => iso(x + w * t, y + d, tent(t)));
    roundVent(ctx, iso(x + w / 2, y + d, H + rh * 0.45), false);
    rake(iso(x, y + d, H), iso(x + w / 2, y + d, top - 1), iso(x + w, y + d, H));
    ridge = [[iso(x + w / 2, y - o, top), iso(x + w / 2, y + d, top)]];
  } else {
    const apex = iso(x + w / 2, y + d / 2, top);
    ridge = [iso(x - o, y + d + o, H - 4), iso(x + w + o, y + d + o, H - 4), iso(x + w + o, y - o, H - 4)].map((corner) => [corner, apex]);
  }
  const cap = mixHex(color, "#e9d9bd", 0.3);
  for (const [stroke, lw] of [["rgba(0,0,0,.4)", 5.5], [cap, 3.4]] as const) {
    ctx.beginPath();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    for (const [a, b] of ridge) seg(ctx, a!, b!);
    ctx.stroke();
  }
  if (style.roof === "pyramid") {
    const apex = iso(x + w / 2, y + d / 2, top);
    ctx.beginPath();
    ctx.strokeStyle = "#2b2520";
    ctx.lineWidth = 1.6;
    seg(ctx, apex, [apex[0], apex[1] - 11]);
    ctx.stroke();
    ellipse(ctx, apex[0], apex[1] - 12, 2.6, 2.6, "#e8c26a");
  } else {
    for (const [, b] of ridge) ellipse(ctx, b![0], b![1], 2.4, 2.4, cap);
  }
  ctx.lineCap = "butt";
}

export function roof(ctx: Ctx, f: Footprint, style: Style, color: string, lod: boolean, fine: boolean) {
  const { x, y, w, d, H, rh } = f;
  const o = 0.28;
  const top = H + rh;
  if (style.roof === "gableX") {
    slope(ctx, iso(x - o, y - o, H - 4), iso(x + w, y - o, H - 4), iso(x + w, y + d / 2, top), iso(x - o, y + d / 2, top), color, 0.72, lod, fine);
    fp(ctx, [iso(x + w, y, H), iso(x + w, y + d, H), iso(x + w, y + d / 2, top - 1)], shade(style.wall, style.kind === "hall" ? 0.85 : 0.68), OUTLINE);
    slope(ctx, iso(x - o, y + d + o, H - 4), iso(x + w, y + d + o, H - 4), iso(x + w, y + d / 2, top), iso(x - o, y + d / 2, top), color, 1, lod, fine, true);
    ctx.beginPath();
    ctx.strokeStyle = shade(color, 0.55);
    ctx.lineWidth = 3;
    seg(ctx, iso(x - o, y + d / 2, top), iso(x + w, y + d / 2, top));
    ctx.stroke();
  } else if (style.roof === "gableY") {
    slope(ctx, iso(x - o, y - o, H - 4), iso(x - o, y + d, H - 4), iso(x + w / 2, y + d, top), iso(x + w / 2, y - o, top), color, 0.9, lod, fine);
    fp(ctx, [iso(x, y + d, H), iso(x + w, y + d, H), iso(x + w / 2, y + d, top - 1)], shade(style.wall, 0.88), OUTLINE);
    if (lod) roundVent(ctx, iso(x + w / 2, y + d, H + rh * 0.45), true);
    slope(ctx, iso(x + w + o, y - o, H - 4), iso(x + w + o, y + d, H - 4), iso(x + w / 2, y + d, top), iso(x + w / 2, y - o, top), color, 0.68, lod, fine, true);
    ctx.beginPath();
    ctx.strokeStyle = shade(color, 0.5);
    ctx.lineWidth = 3;
    seg(ctx, iso(x + w / 2, y - o, top), iso(x + w / 2, y + d, top));
    ctx.stroke();
  } else {
    const apex = iso(x + w / 2, y + d / 2, top);
    const e = (a: number, b: number) => iso(a, b, H - 4);
    slope(ctx, e(x - o, y - o), e(x + w + o, y - o), apex, apex, color, 0.8, lod, fine);
    slope(ctx, e(x - o, y + d + o), e(x - o, y - o), apex, apex, color, 0.9, lod, fine);
    slope(ctx, e(x - o, y + d + o), e(x + w + o, y + d + o), apex, apex, color, 1, lod, fine, true);
    slope(ctx, e(x + w + o, y + d + o), e(x + w + o, y - o), apex, apex, color, 0.7, lod, fine, true);
  }
  if (!lod) roofTrim(ctx, f, style, color);
}

/** `lod` drops the brick courses along with the rest of the close-up detail. */
export function chimney(ctx: Ctx, f: Footprint, cx: number, cy: number, lod: boolean) {
  const s = 0.22;
  const top = f.H + f.rh * 0.6;
  solid(ctx, cx - s, cy - s, f.H - 6, 2 * s, 2 * s, top - f.H + 22, "#8a5a44");
  solid(ctx, cx - s - 0.05, cy - s - 0.05, top + 14, 2 * s + 0.1, 2 * s + 0.1, 5, "#6b4434");
  if (lod) return;
  ctx.beginPath();
  ctx.strokeStyle = "rgba(40,20,12,.3)";
  ctx.lineWidth = 0.8;
  for (let z = f.H - 2; z < top + 16; z += 4.5) {
    seg(ctx, iso(cx - s, cy + s, z), iso(cx + s, cy + s, z));
    seg(ctx, iso(cx + s, cy - s, z), iso(cx + s, cy + s, z));
  }
  ctx.stroke();
}

function hangSign(ctx: Ctx, f: Footprint, color: string) {
  const z = f.H * 0.66;
  const p0 = iso(f.x + 0.5, f.y + f.d, z);
  const p1 = iso(f.x + 0.5, f.y + f.d + 0.5, z);
  ctx.strokeStyle = "#2b2520";
  ctx.lineWidth = 2;
  ctx.beginPath();
  seg(ctx, p0, p1);
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(p1[0] - 10, p1[1] + 3, 18, 12, 2);
  ctx.fill();
  ctx.strokeStyle = "#2b1a10";
  ctx.lineWidth = 1.2;
  ctx.stroke();
}

function barnDoors(ctx: Ctx, front: Face, w: number, H: number) {
  const u = w * 0.33;
  const bw = w * 0.34;
  const h = H * 0.68;
  fp(ctx, [front(u, 0), front(u + bw, 0), front(u + bw, h), front(u, h)], "#6a2018", "rgba(0,0,0,.4)");
  ctx.beginPath();
  ctx.strokeStyle = "#f3e6c8";
  ctx.lineWidth = 2.5;
  seg(ctx, front(u, 0), front(u + bw, h));
  seg(ctx, front(u + bw, 0), front(u, h));
  seg(ctx, front(u, h), front(u + bw, h));
  seg(ctx, front(u, 0), front(u, h));
  seg(ctx, front(u + bw, 0), front(u + bw, h));
  ctx.stroke();
}

function pilasters(ctx: Ctx, f: Footprint) {
  const { x, y, w, d, H } = f;
  const plane = faceY(x, y + d + 0.25);
  const n = w > 3.5 ? 5 : 4;
  for (let i = 0; i < n; i++) {
    const u = 0.3 + (i * (w - 0.6)) / (n - 1);
    fp(ctx, [plane(u - 0.11, 0), plane(u + 0.11, 0), plane(u + 0.11, H - 2), plane(u - 0.11, H - 2)], "#fbf6ea", "rgba(0,0,0,.25)");
    fp(ctx, [plane(u - 0.16, H - 6), plane(u + 0.16, H - 6), plane(u + 0.16, H - 1), plane(u - 0.16, H - 1)], "#e6dcc6");
  }
  fp(ctx, [iso(x, y + d, H), iso(x + w, y + d, H), iso(x + w, y + d + 0.3, H), iso(x, y + d + 0.3, H)], "#e6dcc6", "rgba(0,0,0,.25)");
}

/** A lean-to over the door: two posts, a railing and a roof in the building's own roof colour. */
function porch(ctx: Ctx, f: Footprint, color: string) {
  const { x, y, w, d, H } = f;
  const cx = x + w / 2;
  const y1 = y + d + 0.8;
  const eave = H * 0.72;
  const rc = roofColor(color);
  fp(ctx, [iso(cx - 0.75, y + d), iso(cx + 0.75, y + d), iso(cx + 0.75, y1), iso(cx - 0.75, y1)], "#8a6440", "rgba(0,0,0,.3)");
  ctx.beginPath();
  ctx.strokeStyle = "rgba(60,35,15,.4)";
  for (let k = 1; k < 5; k++) seg(ctx, iso(cx - 0.75 + k * 0.3, y + d), iso(cx - 0.75 + k * 0.3, y1));
  ctx.stroke();
  for (const px of [cx - 0.7, cx + 0.62]) {
    solid(ctx, px, y1 - 0.1, 0, 0.09, 0.09, eave - 6, "#5a3b24");
    solid(ctx, px - 0.03, y1 - 0.13, eave - 12, 0.15, 0.15, 5, "#7a5232");
  }
  ctx.beginPath();
  ctx.strokeStyle = "#5a3b24";
  ctx.lineWidth = 1.6;
  seg(ctx, iso(cx - 0.62, y1 - 0.05, 10), iso(cx - 0.3, y1 - 0.05, 10));
  seg(ctx, iso(cx + 0.3, y1 - 0.05, 10), iso(cx + 0.62, y1 - 0.05, 10));
  ctx.stroke();
  fp(ctx, [iso(cx - 0.88, y + d, eave), iso(cx + 0.88, y + d, eave), iso(cx + 0.88, y1 + 0.14, eave - 8), iso(cx - 0.88, y1 + 0.14, eave - 8)], shade(rc, 0.92), "rgba(0,0,0,.45)");
  fp(ctx, [iso(cx + 0.88, y + d, eave), iso(cx + 0.88, y1 + 0.14, eave - 8), iso(cx + 0.88, y1 + 0.14, eave - 11.5), iso(cx + 0.88, y + d, eave - 3.5)], shade(rc, 0.5));
}

function ivy(ctx: Ctx, side: Face, U: number, V: number, seed: number) {
  const u0 = 0.15 + noise(seed) * U * 0.35;
  ctx.beginPath();
  ctx.strokeStyle = "rgba(60,85,35,.7)";
  ctx.lineWidth = 0.9;
  for (let i = 0; i < 4; i++) seg(ctx, side(u0 + i * 0.28, 0), side(u0 + i * 0.28 + 0.15, V * (0.55 + noise(i + seed) * 0.4)));
  ctx.stroke();
  for (let i = 0; i < 26; i++) {
    const q = side(u0 + noise(i * 1.7 + seed) * 1.0, noise(i * 2.3 + seed) * V * (1 - noise(i * 0.7) * 0.4));
    ellipse(ctx, q[0], q[1], 2.3, 1.8, i % 3 ? "#3f7a2f" : "#5a9842");
  }
}

function sails(ctx: Ctx, f: Footprint) {
  const hub = iso(f.x + f.w / 2, f.y + f.d + 0.12, f.H + 4);
  ctx.save();
  ctx.translate(hub[0], hub[1]);
  ctx.rotate(0.6);
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 2);
    ctx.fillStyle = "#5b3a1e";
    ctx.fillRect(0, -1.5, 40, 3);
    ctx.fillStyle = "rgba(250,244,230,.95)";
    ctx.fillRect(10, 1.5, 29, 8);
    ctx.strokeStyle = "#5b3a1e";
    ctx.lineWidth = 1;
    ctx.strokeRect(10, 1.5, 29, 8);
  }
  ctx.restore();
  ellipse(ctx, hub[0], hub[1], 4.5, 4.5, "#3b2616");
}

/** Clipped to the wall: the eave's shade, courses, quoins and the base course. */
function wallDetail(ctx: Ctx, pf: Face, U: number, V: number, style: Style, side: boolean, fine: boolean) {
  ctx.save();
  fp(ctx, quad(pf, 0, U, 0, V), null);
  ctx.clip();
  fp(ctx, quad(pf, 0, U, V - 3, V), mixHex(style.wall, "#2a1a10", 0.45));
  const a = pf(0, V - 3);
  const b = pf(0, V - 14);
  const g = ctx.createLinearGradient(a[0], a[1], b[0], b[1]);
  g.addColorStop(0, "rgba(0,0,0,.42)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  fp(ctx, quad(pf, 0, U, V - 14, V - 3), g);
  if (fine && style.tex === "stone") {
    const blocks = new Tint();
    for (let r = 0, v = 12; v < V - 4; v += 7, r++) {
      for (let u = (r % 2) * 0.2; u < U; u += 0.42) {
        const k = level(noise(u * 9 + v * 3 + (side ? 40 : 0)), 6);
        blocks.add(k < 3 ? `rgba(0,0,0,${0.05 + k * 0.05})` : `rgba(255,245,220,${(k - 2) * 0.05})`, quad(pf, u, Math.min(U, u + 0.4), v, v + 6));
      }
    }
    blocks.flush(ctx, "rgba(20,12,6,.22)");
  } else if (fine && style.tex !== "timber") {
    ctx.beginPath();
    ctx.strokeStyle = "rgba(0,0,0,.17)";
    ctx.lineWidth = 1;
    for (let v = 13; v < V - 4; v += 5.5) seg(ctx, pf(0, v), pf(U, v));
    ctx.stroke();
    ctx.beginPath();
    ctx.strokeStyle = "rgba(255,248,230,.2)";
    for (let v = 14.2; v < V - 4; v += 5.5) seg(ctx, pf(0, v), pf(U, v));
    ctx.stroke();
  }
  const qu = side ? 0 : U - 0.2;
  for (let i = 0, v = 10; v < V - 4; v += 7, i++) fp(ctx, quad(pf, qu, qu + 0.2, v, Math.min(V - 4, v + 6.5)), i % 2 ? "#d8cbb0" : "#bfb298", "rgba(0,0,0,.25)", 0.8);
  fp(ctx, quad(pf, 0, U, 9.5, 11), "rgba(255,245,220,.35)");
  const plinth = new Tint();
  for (let i = 0; i < U / 0.5; i++) plinth.add(`rgba(0,0,0,${0.05 + level(noise(i * 5.1 + (side ? 9 : 0)), 4) * 0.06})`, quad(pf, i * 0.5, Math.min(U, i * 0.5 + 0.48), 0, 9.5));
  plinth.flush(ctx, "rgba(20,12,6,.3)");
  fp(ctx, quad(pf, 0, U, 0, 1.6), "rgba(0,0,0,.28)");
  ctx.restore();
}

/** Doors and windows sit on the +y wall, the one that faces the camera. */
function decorate(ctx: Ctx, f: Footprint, style: Style, color: string, look: BuildingLook, tier: Tier) {
  const { x, y, w, d, H } = f;
  const front = faceY(x, y + d);
  const side = faceX(x + w, y);
  const lit = look.lit;
  const grown = tier !== "cabin";
  const shutter = mixHex(color, "#ffffff", 0.08);
  wallDetail(ctx, front, w, H, style, false, look.fine);
  wallDetail(ctx, side, d, H, style, true, look.fine);
  const wv0 = H * 0.4;
  const wv1 = H * 0.74;
  if (style.kind === "barn") {
    barnDoors(ctx, front, w, H);
    windowOn(ctx, side, d / 2 - 0.3, 0.6, wv0, wv1, lit, shutter);
  } else if (style.kind === "tower") {
    doorStep(ctx, f, w / 2 - 0.3, 0.6);
    doorOn(ctx, front, w / 2 - 0.3, 0.6, 24);
    windowOn(ctx, front, w / 2 - 0.22, 0.45, H * 0.62, H * 0.86, lit, shutter);
    windowOn(ctx, side, d / 2 - 0.22, 0.45, H * 0.62, H * 0.86, lit, shutter);
    windowOn(ctx, side, d / 2 - 0.22, 0.45, H * 0.22, H * 0.4, lit, shutter);
  } else if (style.kind === "hall") {
    doorStep(ctx, f, w / 2 - 0.35, 0.7);
    doorOn(ctx, front, w / 2 - 0.35, 0.7, Math.min(26, H * 0.55));
    windowOn(ctx, side, 0.5, 0.5, H * 0.38, H * 0.7, lit, shutter);
    windowOn(ctx, side, Math.max(0.6, d - 1.0), 0.5, H * 0.38, H * 0.7, lit, shutter);
    pilasters(ctx, f);
  } else {
    doorStep(ctx, f, w / 2 - 0.35, 0.7);
    doorOn(ctx, front, w / 2 - 0.35, 0.7, Math.min(24, H * 0.5));
    windowOn(ctx, front, 0.4, 0.55, wv0, wv1, lit, shutter);
    windowOn(ctx, front, w - 0.95, 0.55, wv0, wv1, lit, shutter);
    windowOn(ctx, side, d / 2 - 0.27, 0.55, wv0, wv1, lit, shutter);
    if (tier === "house") porch(ctx, f, color);
  }
  if (grown && style.kind !== "hall" && noise(f.x * 3.1 + f.y * 1.7) < 0.55) ivy(ctx, side, d, H * 0.8, f.x + f.y);
  hangSign(ctx, f, color);
}


export function floor(ctx: Ctx, f: Footprint, style: Style) {
  const { x, y, w, d } = f;
  const pts: Pt[] = [iso(x, y), iso(x + w, y), iso(x + w, y + d), iso(x, y + d)];
  if (style.floor === "stone") {
    const st = 0.7;
    for (let i = 0; i < w / st; i++) {
      for (let j = 0; j < d / st; j++) {
        const x0 = x + i * st;
        const y0 = y + j * st;
        const x1 = Math.min(x + w, x0 + st);
        const y1 = Math.min(y + d, y0 + st);
        const v = noise(i * 13 + j * 7 + x);
        fp(ctx, [iso(x0, y0), iso(x1, y0), iso(x1, y1), iso(x0, y1)], v < 0.33 ? "#8e8576" : v < 0.66 ? "#9a9081" : "#857c6e", "rgba(40,30,20,.4)");
      }
    }
  } else {
    fp(ctx, pts, "#b88a58");
    ctx.save();
    fp(ctx, pts, null);
    ctx.clip();
    ctx.beginPath();
    ctx.strokeStyle = "rgba(70,40,15,.35)";
    ctx.lineWidth = 1;
    for (let yy = y + 0.28; yy < y + d; yy += 0.28) seg(ctx, iso(x, yy), iso(x + w, yy));
    for (let j = 0; j < d / 0.28; j++) {
      for (let xx = x + noise(j + x) * 1.5; xx < x + w; xx += 1.5) seg(ctx, iso(xx, y + j * 0.28), iso(xx, y + (j + 1) * 0.28));
    }
    ctx.stroke();
    ctx.restore();
  }
}

export function backWalls(ctx: Ctx, f: Footprint, style: Style, lod: boolean) {
  const { x, y, w, d, H } = f;
  const tex = style.kind === "forge" ? "stone" : "plaster";
  face(ctx, faceX(x, y), d, H, style.inner, tex, 0.78, lod);
  face(ctx, faceY(x, y), w, H, style.inner, tex, 0.95, lod);
}

function shelves(ctx: Ctx, f: Footprint) {
  const { x, y } = f;
  solid(ctx, x + 0.04, y + 0.3, 0, 0.32, 1.1, 36, "#6f4a2c");
  const cols = ["#b0413e", "#2f6c8f", "#d9a441", "#4b8a4a", "#7a4f9a", "#c96f33"];
  for (let r = 0; r < 3; r++) {
    const z = 4 + r * 11;
    for (let i = 0; i < 7; i++) {
      const yy = y + 0.36 + i * 0.14;
      const h = 7 + noise(i + r) * 2;
      fp(ctx, [iso(x + 0.36, yy, z), iso(x + 0.36, yy + 0.11, z), iso(x + 0.36, yy + 0.11, z + h), iso(x + 0.36, yy, z + h)], cols[(i + r * 2) % cols.length]!);
    }
  }
}

function wallCaps(ctx: Ctx, f: Footprint, style: Style) {
  const { x, y, w, d, H } = f;
  fp(ctx, [iso(x, y, H), iso(x + w, y, H), iso(x + w, y + 0.14, H), iso(x + 0.14, y + 0.14, H), iso(x + 0.14, y + d, H), iso(x, y + d, H)], shade(style.wall, 1.15), "rgba(0,0,0,.3)");
}

function lightPool(ctx: Ctx, f: Footprint) {
  const { x, y, w, d } = f;
  const [cx, cy] = iso(x + w / 2, y + d / 2);
  const pool = ctx.createRadialGradient(cx, cy, 4, cx, cy, w * 30);
  pool.addColorStop(0, "rgba(255,220,160,.22)");
  pool.addColorStop(1, "rgba(255,220,160,0)");
  fp(ctx, [iso(x, y), iso(x + w, y), iso(x + w, y + d), iso(x, y + d)], pool);
}

function ticketBoard(ctx: Ctx, f: Footprint, board: readonly boolean[]) {
  const { x, y, w } = f;
  const u0 = w * 0.42;
  const uw = Math.min(1.9, w * 0.5);
  const wall = faceY(x, y + 0.03);
  fp(ctx, [wall(u0 - 0.06, 16), wall(u0 + uw + 0.06, 16), wall(u0 + uw + 0.06, 38), wall(u0 - 0.06, 38)], "#5a3a22");
  fp(ctx, [wall(u0, 18), wall(u0 + uw, 18), wall(u0 + uw, 36), wall(u0, 36)], "#c99a5c");
  board.slice(0, BOARD_CARDS).forEach((afk, i) => {
    const cu = u0 + 0.12 + (i % 4) * ((uw - 0.2) / 4);
    const cv = i < 4 ? 27 : 19;
    fp(ctx, [wall(cu, cv), wall(cu + 0.3, cv), wall(cu + 0.3, cv + 7), wall(cu, cv + 7)], cardFill(afk), "rgba(0,0,0,.25)");
    const pin = wall(cu + 0.15, cv + 6.5);
    ellipse(ctx, pin[0], pin[1], 1.3, 1.3, "#c0392b");
  });
}

function plant(ctx: Ctx, px: number, py: number) {
  solid(ctx, px - 0.12, py - 0.12, 0, 0.24, 0.24, 8, "#a0522d");
  const [sx, sy] = iso(px, py, 8);
  ellipse(ctx, sx, sy - 7, 8, 8, "#3f7d34");
  ellipse(ctx, sx - 3, sy - 10, 5, 5, "#56a044");
}

const screenQuad = (dx: number, dy: number): Pt[] => [iso(dx - 0.24, dy - 0.19, 16.5), iso(dx - 0.24, dy + 0.19, 16.5), iso(dx - 0.24, dy + 0.19, 24.5), iso(dx - 0.24, dy - 0.19, 24.5)];

function desk(ctx: Ctx, dx: number, dy: number, screen: Screen, seconds: number) {
  solid(ctx, dx - 0.45, dy - 0.3, 0, 0.9, 0.6, 13, "#8a5a34");
  solid(ctx, dx - 0.4, dy - 0.25, 0, 0.06, 0.06, 12, "#5a3a22");
  solid(ctx, dx - 0.34, dy - 0.22, 13, 0.08, 0.44, 2, "#333");
  solid(ctx, dx - 0.3, dy - 0.22, 15, 0.06, 0.44, 11, "#2a2a2e");
  fp(ctx, screenQuad(dx, dy), screenFill(screen, seconds, dx));
  if (screen === "working") {
    ctx.strokeStyle = "rgba(20,60,90,.6)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const v = 18.5 + i * 2;
      seg(ctx, iso(dx - 0.24, dy - 0.15, v), iso(dx - 0.24, dy - 0.03 + noise(i + Math.floor(seconds * 4)) * 0.18, v));
    }
    ctx.stroke();
  }
  fp(ctx, [iso(dx - 0.05, dy - 0.17, 13), iso(dx + 0.18, dy - 0.17, 13), iso(dx + 0.18, dy + 0.17, 13), iso(dx - 0.05, dy + 0.17, 13)], "#e9e3d6", "rgba(0,0,0,.2)");
  const [mx, my] = iso(dx + 0.3, dy + 0.2, 13);
  ellipse(ctx, mx, my, 2.5, 1.5, "#f2efe8");
}

function deskSpots(f: Footprint, style: Style): Pt[] {
  const { x, y, w, d } = f;
  if (style.kind === "tower") return [[x + 1, y + 1], [x + 1, y + Math.max(1.6, d - 0.85)]];
  const cols = [x + 0.95, x + 0.95 + Math.max(0.9, Math.min(1.75, w - 2.1))];
  const rows = [y + d * 0.33, y + d * 0.72];
  return [
    [cols[0]!, rows[0]!],
    [cols[1]!, rows[0]!],
    [cols[0]!, rows[1]!],
    [cols[1]!, rows[1]!],
  ];
}

export function screenGlows(workshop: Workshop, desks: readonly Screen[]): { at: Pt; rgb: string }[] {
  return deskSpots(footprintOf(workshop), styleFor(workshop)).flatMap(([dx, dy], i) => {
    const rgb = screenGlow(desks[i] ?? "off");
    return rgb ? [{ at: lp(iso(dx - 0.24, dy - 0.19, 16.5), iso(dx - 0.24, dy + 0.19, 24.5), 0.5), rgb }] : [];
  });
}

function interior(ctx: Ctx, f: Footprint, style: Style, inside: Inside | undefined, lod: boolean) {
  const { x, y, w, d } = f;
  floor(ctx, f, style);
  lightPool(ctx, f);
  backWalls(ctx, f, style, lod);
  wallCaps(ctx, f, style);
  ticketBoard(ctx, f, inside?.board ?? []);
  const rug: Pt[] = [iso(x + w * 0.25, y + d * 0.45), iso(x + w * 0.8, y + d * 0.45), iso(x + w * 0.8, y + d * 0.95), iso(x + w * 0.25, y + d * 0.95)];
  fp(ctx, rug, "rgba(150,50,40,.55)", "rgba(240,200,120,.5)", 2);
  const seconds = inside?.seconds ?? 0;
  const items: { depth: number; draw: () => void }[] = [
    { depth: x + y + 0.8, draw: () => shelves(ctx, f) },
    { depth: x + w + y, draw: () => plant(ctx, x + w - 0.35, y + 0.35) },
  ];
  deskSpots(f, style)
    .slice(0, DESKS)
    .forEach(([dx, dy], i) => items.push({ depth: dx + dy, draw: () => desk(ctx, dx, dy, inside?.desks[i] ?? "off", seconds) }));
  items.sort((a, b) => a.depth - b.depth).forEach((item) => item.draw());
}

export interface Parts {
  interior(): void;
  decorate(): void;
  crown(): void;
}

/** Takes `f` and `style` rather than a workshop, because the Forge is no single workshop's. */
export function drawShell(ctx: Ctx, f: Footprint, style: Style, look: BuildingLook, parts: Parts) {
  const { x, y, w, d, H } = f;
  const { open, lod } = look;
  const wallH = lerp(H, STUB, open);

  const ring: Pt[] = [iso(x - 0.3, y - 0.3), iso(x + w + 0.3, y - 0.3), iso(x + w + 0.3, y + d + 0.3), iso(x - 0.3, y + d + 0.3)];
  if (look.highlight !== "none") {
    fp(ctx, ring, null, look.highlight === "selected" ? "#f5c45e" : "rgba(255,245,220,.85)", look.highlight === "selected" ? 3 : 2);
  }
  if (open > 0.01) parts.interior();

  face(ctx, faceY(x, y + d), w, wallH, style.wall, style.tex, 0.95, lod);
  face(ctx, faceX(x + w, y), d, wallH, style.wall, style.tex, 0.74, lod);
  if (style.kind !== "hall" && style.kind !== "forge" && wallH > 14 && !lod) {
    face(ctx, faceY(x, y + d), w, 10, "#8d8373", "stone", 0.95, lod);
    face(ctx, faceX(x + w, y), d, 10, "#8d8373", "stone", 0.74, lod);
  }
  if (open > 0.01) {
    fp(ctx, [iso(x, y + d, wallH), iso(x + w, y + d, wallH), iso(x + w - 0.14, y + d - 0.14, wallH), iso(x, y + d - 0.14, wallH)], shade(style.wall, 1.18), "rgba(0,0,0,.35)");
    fp(ctx, [iso(x + w, y, wallH), iso(x + w, y + d, wallH), iso(x + w - 0.14, y + d - 0.14, wallH), iso(x + w - 0.14, y, wallH)], shade(style.wall, 1.05), "rgba(0,0,0,.35)");
  }

  const decoAlpha = Math.max(0, Math.min(1, (1 - open) * 1.6 - 0.3));
  if (decoAlpha > 0 && !lod) {
    ctx.save();
    ctx.globalAlpha = decoAlpha;
    parts.decorate();
    ctx.restore();
  }

  if (open < 0.98) {
    ctx.save();
    ctx.globalAlpha = 1 - open;
    ctx.translate(0, -open * ROOF_LIFT);
    parts.crown();
    ctx.restore();
  }
}

/** An open house takes a click only on its low walls, so what shows behind its cut-away top can be clicked. */
export const OPEN_STUB = 28;
const HOVER_REACH = 12;

/**
 * `reach` is the closed silhouette at any openness: an outline that shrank with the roof would drop
 * the pointer as the roof opened, close it again, and flicker on every move.
 */
export function buildingHit(workshop: Workshop, f: Footprint, open: number): BuildingHit {
  const closed = f.H + f.rh;
  return { workshop, outline: boxOutline(f, open > 0.5 ? OPEN_STUB : closed), reach: boxOutline(f, closed + HOVER_REACH) };
}

function boxOutline(f: Footprint, top: number): Pt[] {
  const { x, y, w, d } = f;
  return [iso(x, y, top), iso(x + w, y, top), iso(x + w, y, 0), iso(x + w, y + d, 0), iso(x, y + d, 0), iso(x, y + d, top)];
}

function hull(points: Pt[]): Pt[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (pts: Pt[]) => {
    const out: Pt[] = [];
    for (const p of pts) {
      while (out.length >= 2 && cross(out[out.length - 2]!, out[out.length - 1]!, p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

/** In world pixels; past half open the roof has faded too far to hide what stands behind it. */
export function silhouetteOf(f: Footprint, style: Style, open: number): Pt[][] {
  const { x, y, w, d, H, rh } = f;
  const wallH = lerp(H, STUB, open);
  const corners: [number, number][] = [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];
  const walls = hull(corners.flatMap(([cx, cy]) => [iso(cx, cy, 0), iso(cx, cy, wallH)]));
  if (open >= 0.5) return [walls];
  const o = 0.28;
  const lift = open * ROOF_LIFT;
  const top = H + rh + lift;
  const [eaves, ridge]: [[number, number][], [number, number][]] =
    style.roof === "gableX"
      ? [[[x - o, y - o], [x + w, y - o], [x + w, y + d + o], [x - o, y + d + o]], [[x - o, y + d / 2], [x + w, y + d / 2]]]
      : style.roof === "gableY"
        ? [[[x - o, y - o], [x - o, y + d], [x + w + o, y - o], [x + w + o, y + d]], [[x + w / 2, y - o], [x + w / 2, y + d]]]
        : [[[x - o, y - o], [x + w + o, y - o], [x + w + o, y + d + o], [x - o, y + d + o]], [[x + w / 2, y + d / 2]]];
  return [walls, hull([...eaves.map(([ex, ey]) => iso(ex, ey, H - 4 + lift)), ...ridge.map(([rx, ry]) => iso(rx, ry, top))])];
}

export const buildingDepth = (workshop: Workshop) => {
  const f = footprintOf(workshop);
  return f.x + f.y + Math.min(f.w, f.d);
};

export function drawBuilding(ctx: Ctx, workshop: Workshop, look: BuildingLook) {
  const f = footprintOf(workshop);
  const style = styleFor(workshop);
  const color = colorOf(workshop);
  const { x, y, w, d } = f;
  drawShell(ctx, f, style, look, {
    interior: () => interior(ctx, f, style, look.inside, look.lod),
    decorate: () => decorate(ctx, f, style, color, look, workshop.tier),
    crown: () => {
      roof(ctx, f, style, roofColor(color), look.lod, look.fine);
      if (style.kind !== "hall") chimney(ctx, f, x + w * 0.78, y + d * 0.3, look.lod);
      if (style.kind !== "hall" && workshop.tier === "hall") chimney(ctx, f, x + w * 0.2, y + d * 0.3, look.lod);
      if (style.kind === "mill" && !look.lod) sails(ctx, f);
    },
  });
}

/** A lit window's glow on the ground it hangs over, drawn additively after the night tint. */
export function windowGlows(workshop: Workshop): Pt[] {
  const f = footprintOf(workshop);
  return [iso(f.x + 0.7, f.y + f.d, f.H * 0.57), iso(f.x + f.w - 0.68, f.y + f.d, f.H * 0.57)];
}

/** Every style keeps its door in the middle of the front wall. */
export function doorGlow(workshop: Workshop): Pt {
  const f = footprintOf(workshop);
  return iso(f.x + f.w / 2, f.y + f.d + 0.4);
}
