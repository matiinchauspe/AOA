import type { Pt } from "./iso";
import { noise } from "./colors";

export type Species = "stag" | "doe" | "fawn" | "boar" | "hare";
export type PoseKind = "stand" | "walk" | "graze" | "alert";

/** `step` is a small integer, so a still animal with the same pose draws the same commands frame to frame and Pixi keeps its drawing. */
export interface Pose {
  kind: PoseKind;
  step: number;
}

/** 0 = +x (screen down-right), 1 = +y (down-left), 2 = -x (up-left), 3 = -y (up-right). */
export type Heading = 0 | 1 | 2 | 3;
export const WALK_STEPS = 8;
export const HOP_STEPS = 4;
export const GRAZE_BOB = [0, 1, 0, 2];
export type L = [number, number];

const DEG = Math.PI / 180;
const WORLD: L[] = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const screen = ([x, y]: L): L => [x - y, (x + y) * 0.5];
const unit = ([x, y]: L): L => {
  const n = Math.hypot(x, y);
  return [x / n, y / n];
};

export interface Frame {
  /** (forward, up, toward the camera) in animal units to screen. */
  P: (u: number, h: number, d?: number) => Pt;
  F: L;
  /** Heading up the screen: the head is the far end of the body. */
  away: boolean;
}

export function frameOf(foot: Pt, heading: Heading, k: number): Frame {
  const w = WORLD[heading]!;
  const F = unit(screen(w));
  const a = screen([-w[1], w[0]]);
  const N = unit(a[1] > 0 ? a : [-a[0], -a[1]]);
  return { F, away: F[1] < 0, P: (u, h, d = 0) => [foot[0] + (u * F[0] + d * N[0]) * k, foot[1] + (u * F[1] + d * N[1] - h) * k] };
}

export interface Quad {
  /** Animal units to pixels. */
  k: number;
  /** Above `mid` the outline is the far side of the back and below it the near flank, so the body shows its width from above. */
  body: L[];
  mid: number;
  bodyW: number;
  front: { at: L; l1: number; l2: number; foot: number };
  hind: { at: L; l1: number; l2: number; foot: number };
  width: number;
  stride: number;
  lift: number;
  neckTop: L;
  neckBot: L;
  head: Record<PoseKind, { p: L; a: number }>;
  tail: L;
  shoulder: L;
  hip: L;
  /** Tiles covered per stride, so the walk phase follows the ground covered and the feet never skate. */
  strideTiles: number;
}

const up = (pts: L[], dh: number): L[] => pts.map(([u, h]) => [u, h + dh]);

const STAG: Quad = {
  k: 0.85,
  body: [[9.2, 13.4], [7.8, 15.6], [4.6, 17.2], [0, 16.3], [-5, 16.5], [-8.7, 15.8], [-10.3, 13.8], [-9.9, 11], [-7.2, 9.4], [-3.5, 9.4], [1, 8.9], [4.6, 8.8], [7.8, 10.4]],
  mid: 13,
  bodyW: 1.7,
  front: { at: [5.4, 11.8], l1: 5.4, l2: 6.9, foot: 5.6 },
  hind: { at: [-6.6, 12.2], l1: 6.2, l2: 7.1, foot: -6.9 },
  width: 1.7,
  stride: 6.4,
  lift: 2.2,
  neckTop: [6.2, 16.6],
  neckBot: [9.4, 11.6],
  head: {
    stand: { p: [11.4, 22], a: -38 * DEG },
    walk: { p: [12.4, 19.6], a: -46 * DEG },
    graze: { p: [10.8, 6.4], a: -100 * DEG },
    alert: { p: [10.4, 24], a: -20 * DEG },
  },
  tail: [-10, 14.4],
  shoulder: [4.6, 13.4],
  hip: [-6.2, 13.6],
  strideTiles: 0.18,
};

const DOE: Quad = { ...STAG, k: 0.78, neckTop: [6.6, 16.2], neckBot: [9, 12.2] };

const FAWN_LIFT = 1.6;
const FAWN: Quad = {
  ...STAG,
  k: 0.52,
  body: up(STAG.body, FAWN_LIFT),
  mid: 13 + FAWN_LIFT,
  front: { ...STAG.front, at: [5.4, 11.8 + FAWN_LIFT], l1: 6.2, l2: 7.6 },
  hind: { ...STAG.hind, at: [-6.6, 12.2 + FAWN_LIFT], l1: 6.9, l2: 7.8 },
  neckTop: [6.4, 16.6 + FAWN_LIFT],
  neckBot: [9.2, 12 + FAWN_LIFT],
  head: {
    stand: { p: [11, 22.8], a: -36 * DEG },
    walk: { p: [12, 21], a: -44 * DEG },
    graze: { p: [10.8, 6.6], a: -100 * DEG },
    alert: { p: [10.2, 25], a: -18 * DEG },
  },
  tail: [-10, 14.4 + FAWN_LIFT],
  shoulder: [4.6, 13.4 + FAWN_LIFT],
  hip: [-6.2, 13.6 + FAWN_LIFT],
  strideTiles: 0.12,
};

const BOAR: Quad = {
  k: 0.85,
  body: [[7.8, 9], [6.8, 12.3], [3.5, 13.6], [-1.5, 12.2], [-6, 11.1], [-8.6, 9.6], [-9.2, 7.5], [-8.4, 5.4], [-5, 4.4], [0, 4.1], [4, 4.4], [7, 5.6]],
  mid: 8.6,
  bodyW: 2.5,
  front: { at: [4.6, 6], l1: 3.1, l2: 3.4, foot: 4.6 },
  hind: { at: [-6.2, 6.4], l1: 3.4, l2: 3.6, foot: -6.4 },
  width: 2,
  stride: 3.4,
  lift: 1.3,
  neckTop: [5.6, 12.9],
  neckBot: [7.4, 5.8],
  head: {
    stand: { p: [7.4, 10.6], a: -26 * DEG },
    walk: { p: [7.6, 10.2], a: -30 * DEG },
    graze: { p: [7.6, 8.8], a: -58 * DEG },
    alert: { p: [7.4, 11.6], a: -10 * DEG },
  },
  tail: [-9, 9.4],
  shoulder: [4, 9.4],
  hip: [-6, 8.6],
  strideTiles: 0.095,
};

export const QUADS: Record<Exclude<Species, "hare">, Quad> = { stag: STAG, doe: DOE, fawn: FAWN, boar: BOAR };

/** Antlers follow the head's dip only this far: fully tilted with a grazing head they pointed along the ground. */
export const ANTLER_FOLLOW = 0.4;

function ik(a: L, f: L, l1: number, l2: number, bend: 1 | -1): L {
  const dx = f[0] - a[0];
  const dy = f[1] - a[1];
  const dist = Math.min(Math.hypot(dx, dy), l1 + l2 - 0.01);
  const A = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist))));
  const ang = Math.atan2(dy, dx) + bend * A;
  return [a[0] + l1 * Math.cos(ang), a[1] + l1 * Math.sin(ang)];
}

export interface Leg {
  front: boolean;
  near: boolean;
  hip: Pt;
  knee: Pt;
  foot: Pt;
}

export interface QuadRig {
  sp: Exclude<Species, "hare">;
  q: Quad;
  f: Frame;
  pose: Pose;
  /** Body-attached point: follows the walk bob and the grazing dip. */
  B: (u: number, h: number, d?: number) => Pt;
  /** Head-attached point: `a` along the head toward the muzzle, `b` across it, scaled by `s`. */
  H: (a: number, b: number, d?: number, s?: number) => Pt;
  /** The head's tilt from standing, in radians. */
  tilt: number;
  /** A point rotated about the poll by the head tilt, scaled by `follow`. */
  R: (u: number, h: number, d?: number, follow?: number) => Pt;
  legs: Leg[];
  body: Pt[];
}

function footAt(base: number, p: number, stride: number, lift: number): L {
  if (p < 0.6) return [base + stride * (0.5 - p / 0.6), 0];
  const q = (p - 0.6) / 0.4;
  return [base + stride * (-0.5 + q), lift * Math.sin(Math.PI * q)];
}

export function quadRig(sp: Exclude<Species, "hare">, foot: Pt, heading: Heading, pose: Pose): QuadRig {
  const q = QUADS[sp];
  const f = frameOf(foot, heading, q.k);
  const walk = pose.kind === "walk";
  const graze = pose.kind === "graze";
  const p = walk ? (pose.step % WALK_STEPS) / WALK_STEPS : 0;
  const lift = walk ? 0.35 * Math.cos(4 * Math.PI * p) : 0;
  const dip = (u: number) => (graze ? (-1.3 * Math.max(0, u + 2)) / 11 : 0) + (pose.kind === "alert" ? Math.max(0, u) * 0.06 : 0);
  const B = (u: number, h: number, d = 0) => f.P(u, h + lift + dip(u), d);
  const base = q.head[pose.kind];
  const bob = walk ? 0.5 * Math.sin(4 * Math.PI * p + 1) : graze ? GRAZE_BOB[pose.step % 4]! * 0.55 : 0;
  const head = { p: [base.p[0], base.p[1] + bob + lift] as L, a: base.a };
  const tilt = base.a - q.head.stand.a;
  const ax: L = [Math.cos(head.a), Math.sin(head.a)];
  const pr: L = [-ax[1], ax[0]];
  const H = (a: number, b: number, d = 0, s = 1) => f.P(head.p[0] + (a * ax[0] + b * pr[0]) * s, head.p[1] + (a * ax[1] + b * pr[1]) * s, d);
  const R = (u: number, h: number, d = 0, follow = 1) => {
    const c = Math.cos(tilt * follow);
    const s = Math.sin(tilt * follow);
    return f.P(head.p[0] + u * c - h * s, head.p[1] + u * s + h * c, d);
  };
  const plan = [
    { front: false, near: false, ph: 0, stand: 0.5, graze: 0.4 },
    { front: true, near: false, ph: 0.5, stand: -0.4, graze: -1.0 },
    { front: false, near: true, ph: 0.5, stand: -0.3, graze: -0.3 },
    { front: true, near: true, ph: 0, stand: 0.6, graze: 1.6 },
  ];
  const legs = plan.map((l): Leg => {
    const spec = l.front ? q.front : q.hind;
    const d = (l.near ? 1 : -1) * q.width;
    const ft: L = walk ? footAt(spec.foot, (p + l.ph) % 1, q.stride, q.lift) : [spec.foot + (graze ? l.graze : l.stand), 0];
    const at: L = [spec.at[0], spec.at[1] + lift + dip(spec.at[0])];
    const knee = ik(at, ft, spec.l1, spec.l2, l.front ? 1 : -1);
    return { front: l.front, near: l.near, hip: f.P(at[0], at[1], d), knee: f.P(knee[0], knee[1], d), foot: f.P(ft[0], ft[1], d) };
  });
  return { sp, q, f, pose, B, H, tilt, R, legs, body: q.body.map(([u, h]) => B(u, h, -Math.max(-1, Math.min(1, (h - q.mid) / 3)) * q.bodyW)) };
}

export interface HarePose {
  c: L;
  ru: number;
  rh: number;
  tilt: number;
  haunch: L;
  hr: number;
  hind: [L, L];
  front: [L, L];
  head: L;
  muzzle: number;
  ear: number;
  earLen: number;
}

const HARE: Record<string, HarePose> = {
  stand: { c: [0, 3.7], ru: 3.7, rh: 2.6, tilt: -12, haunch: [-2.1, 3.1], hr: 2.3, hind: [[-0.4, 0.4], [-3.9, 0.4]], front: [[2.2, 3], [2.6, 0]], head: [3.7, 4.9], muzzle: -18, ear: 128, earLen: 5 },
  alert: { c: [-0.4, 4.9], ru: 3.6, rh: 2.4, tilt: 52, haunch: [-1.9, 2.9], hr: 2.3, hind: [[-0.2, 0.4], [-3.6, 0.4]], front: [[1.3, 4.4], [1.6, 0]], head: [1.6, 8.9], muzzle: -8, ear: 96, earLen: 5.6 },
  graze: { c: [0.2, 3.5], ru: 3.7, rh: 2.6, tilt: -20, haunch: [-2.1, 3.2], hr: 2.3, hind: [[-0.4, 0.4], [-3.9, 0.4]], front: [[2.4, 2.4], [2.9, 0]], head: [3.9, 2.3], muzzle: -55, ear: 156, earLen: 4.8 },
  hop0: { c: [-0.2, 3.4], ru: 3.4, rh: 2.7, tilt: -16, haunch: [-1.8, 3.0], hr: 2.3, hind: [[0.8, 0.4], [-2.4, 0.4]], front: [[2.2, 2.4], [3.2, 0]], head: [3.6, 4.6], muzzle: -20, ear: 140, earLen: 5 },
  hop1: { c: [0.8, 4.7], ru: 3.9, rh: 2.4, tilt: 20, haunch: [-1.6, 3.6], hr: 2.2, hind: [[-3.2, 1.6], [-6.4, 0.3]], front: [[3.2, 4.4], [3.6, 2.6]], head: [4.6, 7.3], muzzle: -4, ear: 150, earLen: 5 },
  hop2: { c: [1.6, 5.8], ru: 4.4, rh: 2.2, tilt: 0, haunch: [-1.3, 5.4], hr: 2.1, hind: [[-3.8, 4.6], [-7, 3.8]], front: [[4.4, 4.8], [6.6, 3.6]], head: [5.9, 7.1], muzzle: -14, ear: 162, earLen: 5 },
  hop3: { c: [1.2, 4.1], ru: 4, rh: 2.4, tilt: -24, haunch: [-1.4, 4.6], hr: 2.2, hind: [[-1.6, 3], [-4.6, 2.2]], front: [[4, 2.6], [4.8, 0]], head: [5.1, 4.5], muzzle: -32, ear: 150, earLen: 5 },
};

export interface HareRig {
  f: Frame;
  pose: Pose;
  h: HarePose;
}

export function hareRig(foot: Pt, heading: Heading, pose: Pose): HareRig {
  const f = frameOf(foot, heading, 0.9);
  const h = { ...HARE[pose.kind === "walk" ? `hop${pose.step % HOP_STEPS}` : pose.kind]! };
  if (pose.kind === "graze") h.head = [h.head[0], h.head[1] + GRAZE_BOB[pose.step % 4]! * 0.4];
  return { f, pose, h };
}

/** A walker with a home and a reach; a follower walks its lead's path `lag` seconds behind, offset by (dx, dy). */
export interface Beast {
  sp: Species;
  hx: number;
  hy: number;
  reach: number;
  seed: number;
  follow?: { lead: Beast; lag: number; dx: number; dy: number };
}

const GAIT: Record<Species, { seg: number; speed: number }> = {
  stag: { seg: 11, speed: 0.22 },
  doe: { seg: 10, speed: 0.22 },
  fawn: { seg: 10, speed: 0.22 },
  boar: { seg: 12, speed: 0.15 },
  hare: { seg: 6.5, speed: 1.8 },
};

interface Track {
  x: number;
  y: number;
  heading: Heading;
  moving: boolean;
  travelled: number;
  still: number;
  left: number;
  n: number;
}

const headingOf = (dx: number, dy: number): Heading => (Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 0 : 2) : dy >= 0 ? 1 : 3);

/** Legs run along the axes, so the animal always walks one of the four headings it is drawn for. */
function track(b: Beast, t: number): Track {
  const { seg, speed } = GAIT[b.sp];
  const tt = t + noise(b.seed * 1.9) * seg;
  const n = Math.floor(tt / seg);
  const s = tt - n * seg;
  const target = (k: number): L => {
    const a = noise(b.seed * 7.7 + k * 1.31) * Math.PI * 2;
    const r = Math.sqrt(noise(b.seed * 3.3 + k * 2.17 + 5)) * b.reach;
    return [b.hx + Math.cos(a) * r, b.hy + Math.sin(a) * r];
  };
  const [x0, y0] = target(n - 1);
  const [x1, y1] = target(n);
  const dx = x1 - x0;
  const dy = y1 - y0;
  const xFirst = noise(b.seed + n * 3.1) < 0.5;
  const legs: [number, number][] = xFirst ? [[dx, 0], [0, dy]] : [[0, dy], [dx, 0]];
  const total = Math.abs(dx) + Math.abs(dy);
  const walkT = total / speed;
  const lastLeg = legs[1]![0] !== 0 || legs[1]![1] !== 0 ? legs[1]! : legs[0]!;
  if (s < walkT) {
    const d = s * speed;
    const l0 = Math.abs(legs[0]![0]) + Math.abs(legs[0]![1]);
    const on = d < l0 ? 0 : 1;
    const leg = legs[on]!;
    const along = on === 0 ? d : d - l0;
    const len = Math.abs(leg[0]) + Math.abs(leg[1]) || 1;
    const sx = on === 0 ? x0 : x0 + legs[0]![0];
    const sy = on === 0 ? y0 : y0 + legs[0]![1];
    return { x: sx + (leg[0] / len) * along, y: sy + (leg[1] / len) * along, heading: headingOf(leg[0], leg[1]), moving: true, travelled: d, still: 0, left: seg - s, n };
  }
  return { x: x1, y: y1, heading: headingOf(lastLeg[0], lastLeg[1]), moving: false, travelled: total, still: s - walkT, left: seg - s, n };
}

const STRIDE_TILES: Record<Species, number> = { stag: STAG.strideTiles, doe: STAG.strideTiles * 0.9, fawn: FAWN.strideTiles, boar: BOAR.strideTiles, hare: 0.55 };

export interface Seen {
  x: number;
  y: number;
  heading: Heading;
  pose: Pose;
}

/** Where a beast stands and how, a pure function of time and its seed. */
export function beastAt(b: Beast, t: number): Seen {
  const lead = b.follow ? b.follow.lead : b;
  const tr = track(lead, b.follow ? t - b.follow.lag : t);
  const x = tr.x + (b.follow?.dx ?? 0);
  const y = tr.y + (b.follow?.dy ?? 0);
  const at = (pose: Pose): Seen => ({ x, y, heading: tr.heading, pose });
  if (tr.moving) {
    const steps = b.sp === "hare" ? HOP_STEPS : WALK_STEPS;
    return at({ kind: "walk", step: Math.floor((tr.travelled / STRIDE_TILES[b.sp]) * steps) % steps });
  }
  const roll = noise(b.seed * 1.7 + tr.n * 0.77);
  if (tr.still < 1.1) return at({ kind: "stand", step: 0 });
  if (tr.left < 1.8 && roll < 0.45) return at({ kind: "alert", step: 0 });
  if (b.sp === "hare" && roll > 0.7) return at({ kind: "stand", step: 0 });
  return at({ kind: "graze", step: Math.floor(tr.still * 1.3 + b.seed) % 4 });
}

/** Reduced motion: the same place, never mid-stride. */
export const stilled = (s: Seen): Seen => (s.pose.kind === "walk" ? { ...s, pose: { kind: "stand", step: 0 } } : s);
