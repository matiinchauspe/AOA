import { ellipse, fp } from "./buildings";
import { mixHex, noise, shade } from "./colors";
import type { Draw2D } from "./draw2d";
import { iso, type Pt } from "./iso";
import type { Post } from "./layout";

const LINE = "rgba(24,14,8,.75)";
const IRON = "#4a4441";
const IRON_DARK = "#2a2523";
const TIMBER = "#8a5c36";
const STONE = "#a89c87";
const TILE = "#8c4a34";
const PETALS = ["#e8607a", "#f3c14b", "#f4ead6", "#b77be0"];

/** One lantern: `u` pixels right of the post's foot, `v` pixels up to the underside of its glass, `s` its scale. */
export interface Head {
  u: number;
  v: number;
  s: number;
}

/** Pixels from the foot of the post: `u` to the right, `v` up. */
type At = (u: number, v: number) => Pt;

const roll = ({ x, y }: Post, k: number) => noise(x * 3.17 + y * 7.31 + k * 11.3);

/** The Square's lanterns all hang right: on the left, the Forge's lean-to hides the west one. */
const sideOf = (post: Post) => (post.kind === undefined && roll(post, 2) < 0.5 ? -1 : 1);

export function headsOf(post: Post): Head[] {
  if (post.kind === "gate") return [{ u: -17, v: 34, s: 1.25 }, { u: 17, v: 34, s: 1.25 }];
  if (post.kind === "square") return [{ u: sideOf(post) * 16, v: 33, s: 1.3 }];
  return [{ u: sideOf(post) * 14, v: 26, s: 1.18 }];
}

/** Seen from its front corner; `r0` and `r1` are the half widths at bottom and top. */
function block(ctx: Draw2D, p: At, v0: number, r0: number, v1: number, r1: number, color: string) {
  const [f0, f1] = [v0 - r0 / 2, v1 - r1 / 2];
  fp(ctx, [p(-r0, v0), p(0, f0), p(0, f1), p(-r1, v1)], shade(color, 1.04), LINE, 0.8);
  fp(ctx, [p(0, f0), p(r0, v0), p(r1, v1), p(0, f1)], shade(color, 0.66), LINE, 0.8);
  if (r1 > 0.5) fp(ctx, [p(-r1, v1), p(0, f1), p(r1, v1), p(0, v1 + r1 / 2)], shade(color, 1.24), LINE, 0.6);
}

/** The same with six sides, so a wide pane faces the viewer. */
function hexBlock(ctx: Draw2D, p: At, u: number, v0: number, r0: number, v1: number, r1: number) {
  const [c0, c1, f0, f1] = [r0 * 0.52, r1 * 0.52, v0 - r0 * 0.42, v1 - r1 * 0.42];
  fp(ctx, [p(u - r0, v0), p(u - c0, f0), p(u - c1, f1), p(u - r1, v1)], shade(IRON, 1.5), LINE, 0.7);
  fp(ctx, [p(u - c0, f0), p(u + c0, f0), p(u + c1, f1), p(u - c1, f1)], IRON, LINE, 0.7);
  fp(ctx, [p(u + c0, f0), p(u + r0, v0), p(u + r1, v1), p(u + c1, f1)], shade(IRON, 0.6), LINE, 0.7);
}

function line(ctx: Draw2D, pts: Pt[], color: string, width: number) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function candle(ctx: Draw2D, p: At, u: number, base: number, h: number, s: number, lit: boolean) {
  fp(ctx, [p(u - 1.2 * s, base), p(u + 1.2 * s, base), p(u + 1.2 * s, base + h * 0.34), p(u - 1.2 * s, base + h * 0.34)], lit ? "#ffd256" : "#fbf3dc", "rgba(90,70,40,.45)", 0.4);
  const [fx, fy] = p(u, base + h * 0.54);
  ellipse(ctx, fx, fy, 1.5 * s, 2.5 * s, lit ? "#ffe25a" : "#ee9a35");
  if (!lit) ellipse(ctx, fx, fy + 0.7 * s, 0.7 * s, 1.2 * s, "#fbe08c");
}

/** Six-sided glass round a candle. Lit panes carry no blue: the night tint greys a pale one once the glow drops. */
function glazing(ctx: Draw2D, p: At, { u, v, s }: Head, lit: boolean) {
  const r = 5 * s;
  const h = 10 * s;
  const [c, f, t] = [r * 0.52, v - r * 0.42, v + h];
  const g = t - r * 0.42;
  const left: Pt[] = [p(u - r, v), p(u - c, f), p(u - c, g), p(u - r, t)];
  const front: Pt[] = [p(u - c, f), p(u + c, f), p(u + c, g), p(u - c, g)];
  const right: Pt[] = [p(u + c, f), p(u + r, v), p(u + r, t), p(u + c, g)];
  fp(ctx, left, lit ? "#ffbe2e" : "#dce8de");
  fp(ctx, front, lit ? "#ffac10" : "#b9cdc6");
  fp(ctx, right, lit ? "#e68a00" : "#8aa19e");
  candle(ctx, p, u, f + 0.4, h, s, lit);
  if (!lit) line(ctx, [p(u - c * 0.75, f + h * 0.5), p(u - c * 0.1, f + h * 0.86)], "rgba(255,255,255,.8)", 0.8 * s);
  for (const pane of [left, right, front]) fp(ctx, pane, null, IRON_DARK, 1.05 * s);
}

/** A capped iron lantern hung from the arm at height `arm`. */
function lantern(ctx: Draw2D, p: At, head: Head, arm: number, lit: boolean) {
  const { u, v, s } = head;
  const t = v + 10 * s;
  line(ctx, [p(u, arm), p(u, t + 6 * s)], IRON_DARK, 1.1);
  const [x, y] = p(u, t + 7 * s);
  ctx.beginPath();
  ctx.ellipse(x, y, 1.5 * s, 1.7 * s, 0, 0, Math.PI * 2);
  ctx.strokeStyle = IRON_DARK;
  ctx.lineWidth = 0.9;
  ctx.stroke();
  hexBlock(ctx, p, u, v - 1.8 * s, 5.6 * s, v, 5.6 * s);
  glazing(ctx, p, head, lit);
  hexBlock(ctx, p, u, t, 7 * s, t + 5.4 * s, 1.4 * s);
}

function basket(ctx: Draw2D, p: At, post: Post, u: number, arm: number) {
  const v = arm - 13;
  for (const du of [-4.6, 4.6]) line(ctx, [p(u, arm), p(u + du, v)], "#4a3524", 0.7);
  fp(ctx, [p(u - 5, v), p(u + 5, v), p(u + 2.6, v - 5), p(u - 2.6, v - 5)], "#8d6238", LINE, 0.8);
  fp(ctx, [p(u + 0.6, v), p(u + 5, v), p(u + 2.6, v - 5), p(u + 0.4, v - 5)], "rgba(40,20,8,.3)");
  for (const [du, dv, r] of [[-4, 0, 3], [4, 0, 3], [0, 1.6, 3.8]] as const) {
    const [x, y] = p(u + du, v + dv);
    ellipse(ctx, x, y, r + 0.4, r * 0.85 + 0.4, "#2b5226");
    ellipse(ctx, x - 0.6, y - 0.6, r * 0.75, r * 0.6, "#4f8a3b");
  }
  for (let k = 0; k < 7; k++) {
    const [x, y] = p(u - 5.6 + k * 1.85, v + 0.4 + roll(post, 20 + k) * 3.6);
    ellipse(ctx, x, y, 1.15, 1.15, PETALS[Math.floor(roll(post, 5) * 2 + (k % 2) * 2) % PETALS.length]!);
  }
}

/** An arm with its brace, in the thickness of a squared beam. */
function bracket(ctx: Draw2D, p: At, side: number, reach: number, arm: number) {
  const brace: Pt[] = [p(side * 1.5, arm - 13), p(side * reach * 0.62, arm - 0.5)];
  line(ctx, brace, "#3a2413", 3.4);
  line(ctx, brace, side < 0 ? TIMBER : shade(TIMBER, 0.78), 2);
  const end = side * (reach + 3);
  fp(ctx, [p(0, arm + 1.9), p(end, arm + 1.9), p(end, arm - 0.4), p(end - side * 1.6, arm - 1.9), p(0, arm - 1.9)], shade(TIMBER, 0.86), LINE, 0.9);
  fp(ctx, [p(0, arm + 1.6), p(end - side * 0.4, arm + 1.6), p(end - side * 0.4, arm + 0.6), p(0, arm + 0.6)], shade(TIMBER, 1.25));
}

function contactShadow(ctx: Draw2D, p: At, r: number) {
  const [x, y] = p(r * 0.25, 0);
  for (let k = 0; k < 6; k++) ellipse(ctx, x, y, r * (1.75 - k * 0.14), r * (0.84 - k * 0.067), "rgba(20,24,8,.085)");
}

/** A stepped stone plinth under a grand post, three loose stones round any other. */
function footing(ctx: Draw2D, p: At, grand: boolean) {
  if (grand) {
    block(ctx, p, 0, 8, 4, 7.4, STONE);
    block(ctx, p, 4, 6, 8, 5.4, STONE);
    return;
  }
  for (const [u, v, r] of [[-4, 0.6, 2.8], [4.2, 0.4, 2.5], [0, -1.8, 3.1]] as const) {
    const [x, y] = p(u, v + 0.6);
    ellipse(ctx, x, y, r + 0.5, r * 0.7 + 0.5, "#4d443a");
    ellipse(ctx, x - 0.3, y - 0.4, r, r * 0.6, u > 1 ? "#8d8373" : "#b5aa95");
  }
}

/** A timber post with its lantern hanging from a braced arm; the Square's and the gate's are taller, under a tiled roof. */
export function drawLampPost(ctx: Draw2D, post: Post, lit: boolean): void {
  const [x, y] = iso(post.x, post.y);
  const p: At = (u, v) => [x + u, y - v];
  const grand = post.kind !== undefined;
  const heads = headsOf(post);
  const side = sideOf(post);
  const reach = Math.abs(heads[0]!.u);
  const arm = grand ? 57 : 48;
  const r = grand ? 3.6 : 2.9;
  const wood = mixHex(TIMBER, roll(post, 3) < 0.5 ? "#6f4628" : "#9a6b42", 0.35);
  const darkened = (color: string) => mixHex(color, "#2a1a10", 0.25);
  const flowers = post.kind === "square" || (!grand && roll(post, 4) < 0.45);

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  contactShadow(ctx, p, grand ? 9.5 : 7);
  footing(ctx, p, grand);
  block(ctx, p, grand ? 7 : 0.5, r, arm + 5, r, wood);
  for (const v of grand ? [16, 19, 40] : [12, 15]) block(ctx, p, v, r + 0.8, v + 1.5, r + 0.8, darkened(wood));
  for (const s of heads.length > 1 ? [-1, 1] : [side]) bracket(ctx, p, s, reach, arm);
  const basketReach = grand ? 13 : 10;
  if (flowers) bracket(ctx, p, -side, basketReach, grand ? arm : arm - 4);
  block(ctx, p, arm - 2.4, r + 0.9, arm + 2.4, r + 0.9, wood);
  if (grand) {
    block(ctx, p, arm + 5, 10, arm + 6.4, 10, darkened(TILE));
    block(ctx, p, arm + 6.4, 9.4, arm + 15, 0, TILE);
    line(ctx, [p(-6, arm + 7.4), p(0, arm + 4.6), p(6, arm + 7.4)], "rgba(30,12,6,.4)", 0.7);
  } else block(ctx, p, arm + 5, r + 1, arm + 9, 0, wood);
  if (flowers) basket(ctx, p, post, -side * basketReach, grand ? arm - 1 : arm - 5);
  for (const head of heads) lantern(ctx, p, head, arm - 1.5, lit);
  ctx.restore();
}
