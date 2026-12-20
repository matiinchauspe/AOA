import { noise } from "./colors";

export type Form = "pond" | "lagoon";

export interface Spot {
  x: number;
  y: number;
}

/** A patch of ground inside the water's outline: an island, or a peninsula whose far end sits on the bank. */
export interface Land extends Spot {
  rx: number;
  ry: number;
  turn: number;
  lump: number;
  /** The bearing from the site's centre to a peninsula's root, undefined for an island. */
  neck?: number;
}

export interface Water {
  form: Form;
  radii: readonly number[];
  land: readonly Land[];
}

const STEPS = 144;
const LUMP = 0.12;
/** Past this the land patches would crowd out the water. */
const MIN_LAND_WATER = 1.4;

const TAU = Math.PI * 2;
const norm = (a: number) => ((a % TAU) + TAU) % TAU;
const gap = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

export function radiusAt(radii: readonly number[], angle: number): number {
  const f = (norm(angle) / TAU) * radii.length;
  const i = Math.floor(f);
  const k = f - i;
  return radii[i % radii.length]! * (1 - k) + radii[(i + 1) % radii.length]! * k;
}

export function inLand(l: Land, p: Spot, grow = 0): boolean {
  const dx = p.x - l.x;
  const dy = p.y - l.y;
  const c = Math.cos(l.turn);
  const s = Math.sin(l.turn);
  const u = (dx * c + dy * s) / Math.max(0.03, l.rx + grow);
  const v = (-dx * s + dy * c) / Math.max(0.03, l.ry + grow);
  return Math.hypot(u, v) < 1 + LUMP * Math.sin(3 * Math.atan2(v, u) + l.lump);
}

export function landContour(l: Land, grow: number, n = 40): Spot[] {
  const c = Math.cos(l.turn);
  const s = Math.sin(l.turn);
  return Array.from({ length: n }, (_, i) => {
    const t = (i / n) * TAU;
    const m = 1 + LUMP * Math.sin(3 * t + l.lump);
    const u = Math.max(0.03, l.rx + grow) * m * Math.cos(t);
    const v = Math.max(0.03, l.ry + grow) * m * Math.sin(t);
    return { x: l.x + u * c - v * s, y: l.y + u * s + v * c };
  });
}

/** Every outline stays within `maxR` of `at`, so the site's reach never changes. */
export function waterOf(seed: number, at: Spot, maxR: number, big: boolean, amp: number, margin: number): Water {
  const form: Form = noise(seed * 0.37 + 5) < 0.5 ? "pond" : "lagoon";
  const raw = (a: number) => (form === "pond" ? pondShape(seed, a) : lagoonShape(seed, a, amp));
  const shape = Array.from({ length: STEPS }, (_, i) => raw((i / STEPS) * TAU));
  const top = Math.max(...shape);
  const radii = shape.map((v) => (maxR * v) / top);
  const land = form === "pond" && maxR >= MIN_LAND_WATER ? landOf(seed, at, radii, big, maxR + margin) : [];
  return { form, radii, land };
}

function pondShape(seed: number, a: number): number {
  const lobe = noise(seed * 3.7) * Math.PI;
  const ph = noise(seed * 1.9) * TAU;
  return 1 + 0.28 * Math.cos(2 * (a - lobe)) + 0.07 * Math.sin(3 * a + ph) + 0.04 * Math.sin(5 * a + ph * 2);
}

/** Today's lake outline plus a cove, so it stays the closest of the two forms to the old look. */
function lagoonShape(seed: number, a: number, amp: number): number {
  const wave = 0.6 * Math.sin(2 * a + noise(seed) * TAU) + 0.4 * Math.sin(3 * a + noise(seed + 1) * TAU);
  const cove = noise(seed * 4.4) * TAU;
  return 1 + amp * wave + 0.08 * Math.exp(-((gap(a, cove) / 0.4) ** 2));
}

/** Far from the camera and clear of the piers' axes, which run along x and y. */
const NECKS = [(3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4];

function landOf(seed: number, at: Spot, radii: readonly number[], big: boolean, limit: number): Land[] {
  const lobe = noise(seed * 3.7) * Math.PI;
  const waists = [lobe + Math.PI / 2, lobe - Math.PI / 2];
  const peninsula = noise(seed * 5.1) < 0.5;
  const start = Math.floor(noise(seed * 2.3) * NECKS.length);
  for (let k = 0; k < NECKS.length; k++) {
    const neck = NECKS[(start + k) % NECKS.length]! + (noise(seed * 6.7 + k) - 0.5) * 0.4;
    // A tongue of land at the waist between two lobes makes the outline read as a heart.
    if (waists.some((w) => gap(neck, w) < 0.5)) continue;
    const made = peninsula ? peninsulaAt(at, radii, neck, seed, limit) : islandAt(at, radii, neck, seed, big, limit);
    if (made) return [made];
  }
  return [];
}

/** A rounded tongue tilted off the radial, long enough to read as land and not as a bite out of the outline. */
function peninsulaAt(at: Spot, radii: readonly number[], neck: number, seed: number, limit: number): Land | undefined {
  const e = radiusAt(radii, neck);
  const depth = Math.min(1.8, e * 0.6);
  const rx = depth / 2 + 0.1;
  const ry = Math.min(0.62, 0.3 + 0.1 * e);
  const tilt = (noise(seed * 7.9) < 0.5 ? -1 : 1) * (0.25 + noise(seed * 8.3) * 0.2);
  const turn = neck + Math.PI + tilt;
  const centre = e - depth + rx;
  const land: Land = { x: at.x + Math.cos(neck) * centre, y: at.y + Math.sin(neck) * centre, rx, ry, turn, lump: noise(seed * 9.1) * TAU, neck };
  const out = Math.max(...landContour(land, 0.2).map((p) => Math.hypot(p.x - at.x, p.y - at.y)));
  if (out > limit - 0.03) {
    const pull = out - (limit - 0.03);
    land.x -= Math.cos(neck) * pull;
    land.y -= Math.sin(neck) * pull;
  }
  return land;
}

function islandAt(at: Spot, radii: readonly number[], bearing: number, seed: number, big: boolean, limit: number): Land | undefined {
  const edge = radiusAt(radii, bearing);
  const rx = Math.min(0.62, 0.15 + 0.12 * edge) * (big ? 1.15 : 1);
  const ry = rx * 0.8;
  // The deep water keeps a ring of at least 0.5 round the island, rim and shallows included.
  const centre = Math.min(edge * 0.5, edge - rx * 1.12 - 0.5);
  if (centre < rx) return undefined;
  const land: Land = { x: at.x + Math.cos(bearing) * centre, y: at.y + Math.sin(bearing) * centre, rx, ry, turn: noise(seed * 10.3) * Math.PI, lump: noise(seed * 9.1) * TAU };
  return Math.hypot(land.x - at.x, land.y - at.y) + rx * 1.3 < limit ? land : undefined;
}
