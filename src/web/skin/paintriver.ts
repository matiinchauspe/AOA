import type { Village } from "../../model/village";
import { onPier } from "./ambient";
import { noise } from "./colors";
import { bankAt, crossingsOf, flowAt, onCrossing, riverOf } from "./crossings";
import type { Draw2D } from "./draw2d";
import { iso } from "./iso";
import { islandRadius, SOIL_DEPTH } from "./layout";
import { byLayout } from "./layoutKey";
import { at, BANK as TONES, DEPTHS, dot, drawReeds, STONES, type Reed } from "./paintwater";
import { BANK, type Reach, type River } from "./river";
import { piersOf } from "./sites";
import type { Spot } from "./waterform";

const SAND = 0.42;
const TILE = { rx: 32 * Math.SQRT2, ry: 16 * Math.SQRT2 };
/** How far the deep water leans to the outer bank of a bend, as a share of its own depth. */
const LEAN = 0.7;
const LEAN_LOOK = 6;
/** Tiles of river that one clump of reeds stands for, and one drawing of them holds. */
const CLUMP_EVERY = 2.6;
const REED_STRETCH = 9;
const FACE_STEP = 0.05;

/** All the water at least `inset` from its bank; negative reaches out over the bank. */
function fillWithin(ctx: Draw2D, line: readonly Reach[], lean: readonly number[], inset: number, fill: string) {
  ctx.beginPath();
  let last: Spot[] | undefined;
  line.forEach((r, i) => {
    const radius = r.half - inset;
    if (radius <= 0.02) return void (last = undefined);
    const flow = flowAt(line, i);
    const off = inset > 0 ? lean[i]! * inset * LEAN : 0;
    const edge = (side: number): Spot => ({ x: r.x - flow.y * (off + side * radius), y: r.y + flow.x * (off + side * radius) });
    const [x, y] = iso(r.x - flow.y * off, r.y + flow.x * off);
    ctx.moveTo(x + radius * TILE.rx, y);
    ctx.ellipse(x, y, radius * TILE.rx, radius * TILE.ry, 0, 0, Math.PI * 2);
    // Wound the way the ellipse is, or the overlap would cancel out into a hole.
    const next = [edge(-1), edge(1)];
    if (last) [last[0]!, next[0]!, next[1]!, last[1]!].forEach((p, k) => (k ? ctx.lineTo(...at(p)) : ctx.moveTo(...at(p))));
    last = next;
  });
  ctx.fillStyle = fill;
  ctx.fill();
}

/** From -1 to 1: which bank is the outer one at each reach, and how hard the river turns there. */
function leansOf(line: readonly Reach[]): number[] {
  const turn = line.map((_, i) => {
    const [a, b] = [flowAt(line, Math.max(0, i - LEAN_LOOK)), flowAt(line, Math.min(line.length - 1, i + LEAN_LOOK))];
    return Math.max(-1, Math.min(1, -(a.x * b.y - a.y * b.x) * 1.6));
  });
  return turn.map((_, i) => {
    const near = turn.slice(Math.max(0, i - LEAN_LOOK), i + LEAN_LOOK + 1);
    return near.reduce((sum, t) => sum + t, 0) / near.length;
  });
}

function onTop(line: readonly Reach[], R: number): Reach[] {
  return line.filter((r) => Math.abs(r.x) < R + r.half + 1 && Math.abs(r.y) < R + r.half + 1);
}

function scatter(line: readonly Reach[], perTile: number, seed: number, draw: (i: number, side: -1 | 1, k: number) => void) {
  const tiles = line.at(-1)!.along - line[0]!.along;
  for (let k = 0; k < tiles * perTile; k++) draw(Math.floor(noise(seed + k * 1.73) * line.length), noise(seed + k * 2.91) < 0.5 ? -1 : 1, k);
}

/** The river leaves the island over its two near faces, which the camera sees. */
function paintFalls(ctx: Draw2D, river: River, R: number) {
  for (const along of [(u: number): Spot => ({ x: u, y: R }), (u: number): Spot => ({ x: R, y: u })]) {
    const strip = (inset: number, fill: string, deep = SOIL_DEPTH) => {
      ctx.beginPath();
      for (let u = -R; u < R; u += FACE_STEP) {
        if (river.gap(along(u)) > -inset) continue;
        const [[ax, ay], [bx, by]] = [at(along(u)), at(along(Math.min(R, u + FACE_STEP * 1.2)))];
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.lineTo(bx, by + deep);
        ctx.lineTo(ax, ay + deep);
      }
      ctx.fillStyle = fill;
      ctx.fill();
    };
    strip(-0.18, TONES.pond.wet);
    strip(-0.07, TONES.pond.edge);
    for (const [depth, color] of DEPTHS.slice(0, 4)) strip(depth, color);
    ctx.lineWidth = 1.2;
    for (let u = -R, k = 0; u < R; u += FACE_STEP * 3, k++) {
      if (river.gap(along(u)) > -0.08) continue;
      const [x, y] = at(along(u));
      const from = noise(k * 3.1) * SOIL_DEPTH * 0.5;
      ctx.strokeStyle = `rgba(235,248,255,${(0.25 + noise(k * 1.7) * 0.35).toFixed(2)})`;
      ctx.beginPath();
      ctx.moveTo(x, y + from);
      ctx.lineTo(x, y + from + SOIL_DEPTH * (0.2 + noise(k * 5.3) * 0.3));
      ctx.stroke();
    }
  }
}

/** Baked into the ground; the reeds are left out while the wind draws them live. */
export function paintRiver(ctx: Draw2D, village: Village, reeds: boolean) {
  const river = riverOf(village);
  const R = islandRadius(village);
  const line = onTop(river.line, R);
  if (line.length < 2) return;
  const lean = leansOf(line);
  const tone = TONES.pond;
  ctx.save();
  ctx.beginPath();
  for (const [i, [x, y]] of [iso(-R, -R), iso(R, -R), iso(R, R), iso(-R, R)].entries()) {
    if (i) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  }
  ctx.closePath();
  ctx.clip();
  fillWithin(ctx, line, lean, -SAND, tone.sand);
  scatter(line, 5, 11, (i, side, k) => {
    const [x, y] = at(bankAt(line, i, side, 0.08 + (SAND - 0.08) * noise(k * 2.9)));
    dot(ctx, [x, y], 1.2 + noise(k) * 1.6, 0.7 + noise(k + 1), tone.speck);
  });
  fillWithin(ctx, line, lean, -SAND * 0.42, tone.wet);
  fillWithin(ctx, line, lean, -0.07, tone.edge);
  for (const [depth, color] of DEPTHS) fillWithin(ctx, line, lean, depth, color);
  scatter(line, 7, 23, (i, side, k) => {
    const p = bankAt(line, i, side, -0.06 - 0.3 * noise(k * 2.7));
    if (river.gap(p) > -0.04) return;
    const s = 1 + noise(k + 3) * 2;
    dot(ctx, at(p), s, s * 0.55, `rgba(${noise(k) < 0.5 ? "120,140,120" : "180,190,160"},.35)`);
  });
  scatter(line, 1.3, 37, (i, side, k) => {
    const p = bankAt(line, i, side, SAND * (0.05 + noise(k * 6.1) * 0.75));
    if (river.gap(p) < 0) return;
    const [x, y] = at(p);
    const s = 2.1 * (0.6 + noise(k * 1.3) * 0.8);
    dot(ctx, [x + 0.8, y + 0.7], s * 1.1, s * 0.5, "rgba(20,30,10,.25)");
    dot(ctx, [x, y], s, s * 0.62, STONES[k % 3]!);
    dot(ctx, [x - s * 0.3, y - s * 0.25], s * 0.42, s * 0.22, "rgba(255,255,255,.2)");
  });
  ctx.restore();
  paintFalls(ctx, river, R);
  if (reeds) for (const stretch of riverReedsOf(village)) drawReeds(ctx, stretch.reeds);
}

export interface ReedStretch {
  at: Spot;
  reeds: Reed[];
}

/** In clumps along both banks, cut into stretches so only those in sight are drawn. */
export const riverReedsOf = byLayout((village): ReedStretch[] => {
  const river = riverOf(village);
  const R = islandRadius(village);
  const line = onTop(river.line, R);
  const crossings = crossingsOf(village);
  const piers = piersOf(village);
  const stretches = new Map<number, Reed[]>();
  const from = line[0]?.along ?? 0;
  const tiles = (line.at(-1)?.along ?? 0) - from;
  for (let c = 0; c < tiles / CLUMP_EVERY; c++) {
    const middle = noise(c * 3.7 + 5) * line.length;
    const side = noise(c * 5.9 + 2) < 0.5 ? -1 : 1;
    const count = 10 + Math.floor(noise(c * 2.3) * 12);
    for (let k = 0; k < count; k++) {
      const seed = c * 97 + k;
      const i = Math.floor(middle + (noise(seed * 1.7) - 0.5) * 5);
      if (i < 0 || i >= line.length) continue;
      const p = bankAt(line, i, side, -0.12 + noise(seed * 1.9) * 0.3);
      if (Math.max(Math.abs(p.x), Math.abs(p.y)) > R - 0.2 || Math.abs(river.gap(p)) > BANK / 2) continue;
      if (onCrossing(crossings, p, 0.35) || piers.some((pier) => onPier(pier, p, 0.35))) continue;
      const stretch = Math.floor((line[i]!.along - from) / REED_STRETCH);
      const reed = { p, h: 9 + noise(seed * 2.3) * 8, cattail: noise(seed * 4.1) < 0.35, tone: k % 3 };
      stretches.set(stretch, [...(stretches.get(stretch) ?? []), reed]);
    }
  }
  return [...stretches.values()].map((reeds) => {
    reeds.sort((a, b) => a.p.x + a.p.y - (b.p.x + b.p.y));
    return { at: reeds[reeds.length >> 1]!.p, reeds };
  });
});
