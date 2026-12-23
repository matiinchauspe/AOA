import { BARN_DOOR, lp, ROOF_LIFT } from "./buildings";
import { noise } from "./colors";
import type { Draw2D } from "./draw2d";
import { iso, type Pt } from "./iso";
import type { Footprint, Style } from "./layout";

export type PatchKind = "tuft" | "wall" | "roof" | "vine";

export interface Patch {
  kind: PatchKind;
  at: Pt;
  /** 0..1, how overgrown the workshop must be before this patch starts to show. */
  th: number;
  size: number;
  /** Shifts a vine's sway, so neighbours do not wave in step. */
  tilt: number;
}

const TUFTS = 26;
const WALL = 20;
const ROOF = 14;
const VINES = 12;
const EAVE = 0.28;
/** Half the width of the front wall, and of the ground before it, left free for the door, in tiles. */
const DOOR_CLEAR = 0.7;
/** A patch takes this much of the cover to grow from nothing to full size. */
const GROW = 0.25;
/** How far a vine's leaves reach sideways from its root, in tiles. */
const LEAF_REACH = 0.28;

const clamp = (n: number) => Math.min(1, Math.max(0, n));

function roofPoint(f: Footprint, style: Style, u: number, t: number): Pt {
  const { x, y, w, d, H, rh } = f;
  const top = H + rh;
  if (style.roof === "gableX") {
    const px = x - EAVE + (w + EAVE) * u;
    return lp(iso(px, y + d + EAVE, H - 4), iso(px, y + d / 2, top), t);
  }
  if (style.roof === "gableY") {
    const py = y - EAVE + (d + EAVE) * u;
    return lp(iso(x + w + EAVE, py, H - 4), iso(x + w / 2, py, top), t);
  }
  const apex = iso(x + w / 2, y + d / 2, top);
  const eave = (a: number, b: number) => iso(a, b, H - 4);
  const [from, to] = u < 0.6 ? [eave(x - EAVE, y + d + EAVE), eave(x + w + EAVE, y + d + EAVE)] : [eave(x + w + EAVE, y + d + EAVE), eave(x + w + EAVE, y - EAVE)];
  const along = u < 0.6 ? u / 0.6 : (u - 0.6) / 0.4;
  return lp(lp(from, to, 0.12 + along * 0.76), apex, t * 0.85);
}

/** The same patches for the same footprint and seed, so a workshop's weeds grow in place instead of reshuffling. */
export function patchesOf(f: Footprint, style: Style, seed: number): Patch[] {
  const { x, y, w, d, H } = f;
  const rnd = (k: number) => noise(seed * 131 + k * 7.31);
  const clear = style.kind === "barn" ? Math.max(DOOR_CLEAR, (w * BARN_DOOR) / 2 + LEAF_REACH) : DOOR_CLEAR;
  const front = (u: number) => Math.abs(u - w / 2) > clear;
  const out: Patch[] = [];
  for (let k = 0; k < TUFTS; k++) {
    const a = rnd(k) * (w + d);
    const off = 0.06 + rnd(k + 1) * 0.28;
    if (a < w && !front(a)) continue;
    out.push({ kind: "tuft", at: a < w ? iso(x + a, y + d + off) : iso(x + w + off, y + d - (a - w)), th: rnd(k + 9), size: 0.7 + rnd(k + 4) * 0.8, tilt: rnd(k + 5) });
  }
  for (let k = 0; k < WALL; k++) {
    const a = rnd(k + 100) * (w + d);
    if (a < w && !front(a)) continue;
    const z = 1 + rnd(k + 102) * Math.min(14, H * 0.3);
    out.push({ kind: "wall", at: a < w ? iso(x + a, y + d, z) : iso(x + w, y + a - w, z), th: rnd(k + 109), size: 0.7 + rnd(k + 104) * 0.8, tilt: 0 });
  }
  for (let k = 0; k < ROOF; k++) {
    const at = roofPoint(f, style, 0.08 + rnd(k + 200) * 0.84, 0.08 + rnd(k + 203) * 0.8);
    out.push({ kind: "roof", at, th: rnd(k + 209), size: 0.7 + rnd(k + 204) * 0.8, tilt: 0 });
  }
  for (let k = 0; k < VINES; k++) {
    // The door band is skipped by remapping, not by dropping, so every workshop keeps all its vines.
    const free = w - 0.3 - 2 * clear;
    const r = rnd(k + 300) * free;
    const u = 0.15 + r + (r > w / 2 - clear - 0.15 ? 2 * clear : 0);
    out.push({ kind: "vine", at: iso(x + u, y + d, 0), th: rnd(k + 309), size: 0.7 + rnd(k + 304) * 0.8, tilt: rnd(k + 305) });
  }
  return out;
}

const growth = (cover: number, th: number) => clamp((cover - th * 0.75) / GROW);

function blob(ctx: Draw2D, x: number, y: number, rx: number, ry: number, fill: string) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
}

function drawTuft(ctx: Draw2D, { at: [x, y], th, size }: Patch, g: number, cover: number) {
  const scale = g * size;
  for (let b = 0; b < 5; b++) {
    const lean = (b - 2) * 0.45 + (noise(th * 99 + b) - 0.5) * 0.4;
    const len = (5 + noise(b + th * 17) * 10) * scale * (0.55 + cover * 0.7);
    const bx = x + (b - 2) * 1.2;
    ctx.beginPath();
    ctx.moveTo(bx, y);
    ctx.lineTo(bx + Math.sin(lean) * len, y - Math.cos(lean) * len);
    ctx.strokeStyle = b % 2 ? "#5a8636" : cover > 0.8 && b === 3 ? "#a9a15a" : "#86b558";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  if (cover > 0.7 && th > 0.6) blob(ctx, x + 2, y - 6 * scale, 1.6, 1.6, "#ffd84a");
}

/** Every vine of a workshop shares its two colours, so the stems go in one stroke and the leaves in one fill. */
function drawVines(ctx: Draw2D, vines: readonly Patch[], cover: number) {
  const stem = (v: Patch) => ({ len: 12 + 34 * growth(cover, v.th) * cover, sway: (k: number) => Math.sin(k * 1.3 + v.tilt * 9) * 3.2 });
  ctx.beginPath();
  for (const v of vines) {
    const [x, y] = v.at;
    const { len, sway } = stem(v);
    ctx.moveTo(x, y);
    for (let k = 1; k <= 8; k++) ctx.lineTo(x + sway(k), y - (len * k) / 8);
  }
  ctx.strokeStyle = "#3f7a2f";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.beginPath();
  for (const v of vines) {
    const [x, y] = v.at;
    const { len, sway } = stem(v);
    const s = growth(cover, v.th) * v.size;
    for (let k = 2; k <= 8; k += 2) {
      ctx.moveTo(x + sway(k) + 2 + 2.4 * s, y - (len * k) / 8);
      ctx.ellipse(x + sway(k) + 2, y - (len * k) / 8, 2.4 * s, 1.5 * s, 0, 0, Math.PI * 2);
    }
  }
  ctx.fillStyle = "#5a9842";
  ctx.fill();
}

/** Far out a tuft's blades are lost, so the cover is told by fewer, larger blots of green. */
const FAR = 1.7;

/**
 * `open` is how far the roof has lifted: roof growth lifts with it and wall cover fades as the walls sink.
 * Tufts stand on the ground and stay.
 */
export function drawWeeds(ctx: Draw2D, patches: readonly Patch[], cover: number, open: number, lod: boolean) {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const wallAlpha = clamp((1 - open) * 1.6 - 0.3);
  const shown = patches.filter((p) => growth(cover, p.th) > 0 && !(lod && p.kind === "vine"));
  const draw = (kinds: readonly PatchKind[], alpha: number) => {
    if (alpha <= 0) return;
    ctx.globalAlpha = alpha;
    for (const p of shown) {
      if (!kinds.includes(p.kind)) continue;
      const g = growth(cover, p.th);
      const [x, y] = p.at;
      const s = g * p.size * (lod ? FAR : 1);
      if (p.kind === "tuft") {
        if (lod) blob(ctx, x, y - 2 * s, 5 * s, 2.6 * s, "rgba(94,140,60,.85)");
        else drawTuft(ctx, p, g, cover);
      } else if (p.kind === "wall") {
        blob(ctx, x, y, 5.5 * s, 3 * s, "rgba(74,128,52,.62)");
        blob(ctx, x + 1.5 * s, y - s, 3 * s, 1.8 * s, "rgba(120,170,76,.7)");
      } else if (p.kind === "roof") {
        blob(ctx, x, y, 9 * s, 3.8 * s, "rgba(70,124,52,.7)");
        blob(ctx, x - 2 * s, y - s, 5 * s, 2 * s, "rgba(124,176,78,.75)");
        blob(ctx, x + 4 * s, y + s, 3 * s, 1.4 * s, "rgba(54,100,42,.8)");
      }
    }
    const vines = kinds.includes("vine") ? shown.filter((p) => p.kind === "vine") : [];
    if (vines.length > 0) drawVines(ctx, vines, cover);
  };
  draw(["tuft"], 1);
  draw(["wall", "vine"], wallAlpha);
  ctx.save();
  ctx.translate(0, -open * ROOF_LIFT);
  draw(["roof"], 1 - open);
  ctx.restore();
  ctx.globalAlpha = 1;
}
