import { overlap, type Box } from "./declutter";
import type { Draw2D } from "./draw2d";
import type { Pt } from "./iso";
import { gustAt } from "./wind";

type Ctx = Draw2D;

export const MARK_DARK = "#2b2520";
export const MARK_CREAM = "#fff8ea";

/** Below this zoom a mark stops shrinking with the world, so a far camp's banner still reads. */
const MARK_MIN_ZOOM = 1.2;

export const markScale = (zoom: number) => Math.max(zoom, MARK_MIN_ZOOM);

function cloth(ctx: Ctx, color: string, scale: number, path: () => void) {
  path();
  ctx.lineJoin = "round";
  // The cream halo goes down first and the fill covers its inner half, so the colour keeps its full area:
  // a dark colour stands out from the ground by the halo, a light one by the thin dark edge.
  ctx.strokeStyle = MARK_CREAM;
  ctx.lineWidth = 3.6 * scale;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = MARK_DARK;
  ctx.lineWidth = 1 * scale;
  ctx.stroke();
}

/** A flag without one hangs still. */
export interface Wave {
  phase: number;
  gust: number;
}

const RIPPLE_STEPS = 8;
/** How far the ripple lags per segment of cloth, so the crest travels from the pole to the free edge. */
const RIPPLE_LAG = 0.8;
/** Pixels, at a gust of 1, that the free edge rises and falls. */
const RIPPLE_AMP = 3;

/** Pixels the cloth is lifted at `u`, 0 at the pole to 1 at the free edge: the pole holds it, the edge swings most. */
const ripple = (wave: Wave, u: number, scale: number) => Math.sin(wave.phase - u * RIPPLE_STEPS * RIPPLE_LAG) * RIPPLE_AMP * wave.gust * u * scale;

function flagCloth(ctx: Ctx, x: number, y: number, scale: number) {
  ctx.beginPath();
  ctx.moveTo(x, y - 34 * scale);
  ctx.quadraticCurveTo(x + 11 * scale, y - 36 * scale, x + 23 * scale, y - 31 * scale);
  ctx.lineTo(x + 23 * scale, y - 20 * scale);
  ctx.quadraticCurveTo(x + 11 * scale, y - 25 * scale, x, y - 22 * scale);
  ctx.closePath();
}

/** A calm gust droops the free edge further, as a hanging flag does. */
function flagClothBlown(ctx: Ctx, x: number, y: number, scale: number, wave: Wave) {
  const droop = (1 - Math.min(1, wave.gust)) * 4;
  const edge = (u: number, top: number, bottom: number) => {
    const swell = -1.8 * Math.sin(Math.PI * u);
    return [x + u * 23 * scale, y + (top + (bottom - top) * u + swell + u * droop) * scale + ripple(wave, u, scale)] as const;
  };
  ctx.beginPath();
  for (let k = 0; k <= RIPPLE_STEPS; k++) {
    const [px, py] = edge(k / RIPPLE_STEPS, -34, -31);
    if (k === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  for (let k = RIPPLE_STEPS; k >= 0; k--) {
    const [px, py] = edge(k / RIPPLE_STEPS, -22, -20);
    ctx.lineTo(px, py);
  }
  ctx.closePath();
}

export function drawFlag(ctx: Ctx, at: Pt, color: string, scale: number, wave?: Wave) {
  const [x, y] = at;
  ctx.save();
  ctx.lineCap = "round";
  ctx.strokeStyle = MARK_DARK;
  ctx.lineWidth = 2.4 * scale;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - 34 * scale);
  ctx.stroke();
  cloth(ctx, color, scale, () => (wave ? flagClothBlown(ctx, x, y, scale, wave) : flagCloth(ctx, x, y, scale)));
  ctx.restore();
}

/** Smaller than a workshop's flag, so a building still reads as the larger. */
export function drawBanner(ctx: Ctx, at: Pt, color: string, scale: number, wave?: Wave) {
  const [x, y] = at;
  ctx.save();
  ctx.lineCap = "round";
  ctx.strokeStyle = MARK_DARK;
  ctx.lineWidth = 2 * scale;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - 20 * scale);
  ctx.stroke();
  cloth(ctx, color, scale, () => {
    ctx.beginPath();
    ctx.moveTo(x, y - 20 * scale);
    if (!wave) {
      ctx.lineTo(x + 14 * scale, y - 16 * scale);
      ctx.lineTo(x, y - 11 * scale);
    } else {
      for (let k = 1; k <= 4; k++) ctx.lineTo(x + (k / 4) * 14 * scale, y + (-20 + (k / 4) * 4) * scale + ripple(wave, k / 4, scale));
      for (let k = 3; k >= 0; k--) ctx.lineTo(x + (k / 4) * 14 * scale, y + (-11 - (k / 4) * 5) * scale + ripple(wave, k / 4, scale));
    }
    ctx.closePath();
  });
  ctx.restore();
}

export interface Mark {
  kind: "flag" | "banner";
  /** Screen pixels, at the foot of the pole. */
  at: Pt;
  color: string;
  depth: number;
  alpha: number;
  wave?: Wave;
}

/** Rounded so a flag that has not visibly moved compares equal and `PixiDraw` keeps its drawing. */
const PHASE_STEP = 0.1;
const GUST_STEP = 1 / 16;

/** `depth` is the building's x + y, the same `along` the trees read the gust at. */
export function waveAt(seconds: number, depth: number): Wave {
  return {
    phase: Math.round((seconds * 5 + depth * 0.9) / PHASE_STEP) * PHASE_STEP,
    gust: Math.round(gustAt(seconds, depth) / GUST_STEP) * GUST_STEP,
  };
}

/** `shapes` are in screen pixels. */
export interface Occluder {
  depth: number;
  shapes: Pt[][];
}

/** Padded 2: the 3.6 halo stroke reaches 1.8 past the cloth and the pole. */
function markBox({ kind, at: [x, y] }: Mark, scale: number): Box {
  const [w, h] = kind === "flag" ? [23, 36] : [14, 20];
  return { left: x - 2 * scale, top: y - (h + 2) * scale, width: (w + 4) * scale, height: (h + 4) * scale };
}

function boundsOf(shape: readonly Pt[]): Box {
  const xs = shape.map((p) => p[0]);
  const ys = shape.map((p) => p[1]);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
}

export function hidersOf(mark: Mark, scale: number, occluders: readonly Occluder[]): Pt[][] {
  const box = markBox(mark, scale);
  return occluders.flatMap((o) => (o.depth > mark.depth ? o.shapes.filter((shape) => overlap(box, boundsOf(shape))) : []));
}

/**
 * Marks go on after the night tint so their colours hold at any hour, which puts them above the whole
 * world: each is cut out wherever a building or agent nearer the viewer stands, as depth order would have.
 */
export function drawMarks(ctx: Ctx, marks: readonly Mark[], occluders: readonly Occluder[], scale: number) {
  for (const mark of [...marks].sort((a, b) => a.depth - b.depth)) {
    ctx.save();
    for (const shape of hidersOf(mark, scale, occluders)) {
      ctx.beginPath();
      ctx.rect(-1e5, -1e5, 2e5, 2e5);
      shape.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.closePath();
      ctx.clip("evenodd");
    }
    ctx.globalAlpha = mark.alpha;
    (mark.kind === "flag" ? drawFlag : drawBanner)(ctx, mark.at, mark.color, scale, mark.wave);
    ctx.restore();
  }
}
