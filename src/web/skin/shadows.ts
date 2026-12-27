import type { Sun } from "./daylight";
import { iso, type Pt } from "./iso";

export interface BoxCaster {
  kind: "box";
  x: number;
  y: number;
  w: number;
  d: number;
  /** Shadow length in tiles per unit of sun. */
  reach: number;
}

export interface BlobCaster {
  kind: "blob";
  x: number;
  y: number;
  reach: number;
  /** Half-width of the shadow, in pixels. */
  half: number;
}

export type Caster = BoxCaster | BlobCaster;

function cross(o: Pt, a: Pt, b: Pt) {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}

export function hull(points: readonly Pt[]): Pt[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const lower: Pt[] = [];
  const upper: Pt[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop();
    lower.push(p);
  }
  for (const p of sorted.reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** In iso pixels. */
export function boxShadow(box: BoxCaster, sun: Sun): Pt[] {
  const corners: Pt[] = [[box.x, box.y], [box.x + box.w, box.y], [box.x + box.w, box.y + box.d], [box.x, box.y + box.d]];
  const k = box.reach;
  const tips = corners.map(([x, y]): Pt => [x + sun.dx * k, y + sun.dy * k]);
  return hull([...corners, ...tips]).map(([x, y]) => iso(x, y));
}

export interface Blob {
  cx: number;
  cy: number;
  angle: number;
  rx: number;
  ry: number;
}

export function blobShadow(blob: BlobCaster, sun: Sun): Blob {
  const foot = iso(blob.x, blob.y);
  const tip = iso(blob.x + sun.dx * blob.reach, blob.y + sun.dy * blob.reach);
  return {
    cx: (foot[0] + tip[0]) / 2,
    cy: (foot[1] + tip[1]) / 2,
    angle: Math.atan2(tip[1] - foot[1], tip[0] - foot[0]),
    rx: Math.hypot(tip[0] - foot[0], tip[1] - foot[1]) / 2 + blob.half,
    ry: blob.half,
  };
}

const BLOB_SIDES = 18;

/** In iso pixels. */
export function shadowShapes(casters: readonly Caster[], sun: Sun): Pt[][] {
  return casters.map((caster) => {
    if (caster.kind === "box") return boxShadow(caster, sun);
    const { cx, cy, angle, rx, ry } = blobShadow(caster, sun);
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    return Array.from({ length: BLOB_SIDES }, (_, i): Pt => {
      const t = (i / BLOB_SIDES) * Math.PI * 2;
      const [x, y] = [Math.cos(t) * rx, Math.sin(t) * ry];
      return [cx + x * c - y * s, cy + x * s + y * c];
    });
  });
}
