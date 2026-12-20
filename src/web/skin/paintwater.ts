import { noise } from "./colors";
import type { Draw2D } from "./draw2d";
import { iso, type Pt } from "./iso";
import { shoreAt, type Lake } from "./sites";
import { leanAt, SWAY } from "./wind";
import { inLand, landContour, type Land, type Spot } from "./waterform";

const STONES = ["#8d877c", "#a49d90", "#77716a"];
const BANK = {
  pond: { sand: "#c6b183", wet: "#a08c63", edge: "#8a774f", speck: "rgba(150,130,90,.45)" },
  lagoon: { sand: "#8a7356", wet: "#6a563f", edge: "#54432f", speck: "rgba(70,55,35,.35)" },
};
const DEPTHS: [number, string][] = [[0, "#8cc6d2"], [0.14, "#63a9c8"], [0.36, "#3f86b3"], [0.68, "#2b6896"], [1.05, "#1f5582"], [1.5, "#1a4a73"]];
const REEDS = ["#4f7d33", "#628f3d", "#78a44c"];

const at = (p: Spot): Pt => iso(p.x, p.y);

function fillPoly(ctx: Draw2D, pts: readonly Spot[], fill: string) {
  ctx.beginPath();
  pts.forEach((p, i) => {
    const [x, y] = at(p);
    if (i) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  });
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function dot(ctx: Draw2D, [x, y]: Pt, rx: number, ry: number, fill: string) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
}

const outline = (lake: Lake, off: number, n: number): Spot[] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const r = Math.max(0.05, shoreAt(lake, a) + off);
    return { x: lake.at.x + Math.cos(a) * r, y: lake.at.y + Math.sin(a) * r };
  });

const onPier = (lake: Lake, p: Spot, pad: number) => lake.piers.some((q) => p.x > q.x0 - pad && p.x < q.x1 + pad && p.y > q.y0 - pad && p.y < q.y1 + pad);

function open(lake: Lake, p: Spot, inset: number): boolean {
  const a = Math.atan2(p.y - lake.at.y, p.x - lake.at.x);
  return Math.hypot(p.x - lake.at.x, p.y - lake.at.y) < shoreAt(lake, a) - inset && !lake.land.some((l) => inLand(l, p, inset)) && !onPier(lake, p, 0.45);
}

const bearingPoint = (lake: Lake, a: number, off: number): Spot => {
  const r = Math.max(0.05, shoreAt(lake, a) + off);
  return { x: lake.at.x + Math.cos(a) * r, y: lake.at.y + Math.sin(a) * r };
};

function paintBank(ctx: Draw2D, lake: Lake, seed: number, n: number) {
  const tone = BANK[lake.form];
  const lagoon = lake.form === "lagoon";
  fillPoly(ctx, outline(lake, lake.sand, n), tone.sand);
  for (let i = 0; i < (lake.big ? 120 : 60); i++) {
    const a = noise(seed + i * 1.7) * Math.PI * 2;
    const [x, y] = at(bearingPoint(lake, a, 0.08 + (lake.sand - 0.08) * noise(seed + i * 2.9)));
    dot(ctx, [x, y], 1.2 + noise(seed + i) * 1.6, 0.7 + noise(seed + i + 1), tone.speck);
  }
  fillPoly(ctx, outline(lake, lake.sand * 0.42, n), tone.wet);
  fillPoly(ctx, outline(lake, Math.min(0.07, lake.sand * 0.2), n), tone.edge);
  const stones = (lagoon ? 46 : 18) * (lake.big ? 1.5 : 1);
  for (let i = 0; i < stones; i++) {
    const p = bearingPoint(lake, noise(seed + i * 4.3) * Math.PI * 2, lake.sand * (0.05 + noise(seed + i * 6.1) * 0.75));
    if (onPier(lake, p, 0.1) || lake.land.some((l) => inLand(l, p, 0.2))) continue;
    const [x, y] = at(p);
    const s = (lagoon ? 2.6 : 2.1) * (0.6 + noise(seed + i * 1.3) * 0.8);
    dot(ctx, [x + 0.8, y + 0.7], s * 1.1, s * 0.5, "rgba(20,30,10,.25)");
    dot(ctx, [x, y], s, s * 0.62, STONES[i % 3]!);
    dot(ctx, [x - s * 0.3, y - s * 0.25], s * 0.42, s * 0.22, "rgba(255,255,255,.2)");
  }
}

function paintDepths(ctx: Draw2D, lake: Lake, n: number) {
  const k = Math.min(1, lake.r / 3);
  const [cx, cy] = at(lake.at);
  const wide = lake.reach * 64;
  for (const [depth, color] of DEPTHS) {
    const d = depth * k;
    ctx.save();
    ctx.beginPath();
    outline(lake, -d, n).forEach((p, i) => (i ? ctx.lineTo(...at(p)) : ctx.moveTo(...at(p))));
    ctx.closePath();
    ctx.clip();
    if (lake.land.length) {
      ctx.beginPath();
      ctx.rect(cx - wide, cy - wide, wide * 2, wide * 2);
      for (const l of lake.land) landContour(l, d).forEach((p, i) => (i ? ctx.lineTo(...at(p)) : ctx.moveTo(...at(p))));
      ctx.clip("evenodd");
    }
    ctx.fillStyle = color;
    ctx.fillRect(cx - wide, cy - wide, wide * 2, wide * 2);
    ctx.restore();
  }
}

function paintBottom(ctx: Draw2D, lake: Lake, seed: number) {
  for (let i = 0; i < (lake.big ? 120 : 70); i++) {
    const p = bearingPoint(lake, noise(seed * 5 + i * 1.33) * Math.PI * 2, -0.06 - 0.3 * noise(i * 2.7 + seed));
    if (!open(lake, p, 0.04)) continue;
    const [x, y] = at(p);
    const s = 1 + noise(i + seed * 3) * 2;
    dot(ctx, [x, y], s, s * 0.55, `rgba(${noise(i) < 0.5 ? "120,140,120" : "180,190,160"},.35)`);
  }
}

function paintLand(ctx: Draw2D, lake: Lake, land: Land, seed: number) {
  // The damp rim shows only where the land meets water, never on the dry bank behind it.
  ctx.save();
  ctx.beginPath();
  outline(lake, 0, 72).forEach((p, i) => (i ? ctx.lineTo(...at(p)) : ctx.moveTo(...at(p))));
  ctx.closePath();
  ctx.clip();
  fillPoly(ctx, landContour(land, 0.12), BANK.pond.edge);
  ctx.restore();
  fillPoly(ctx, landContour(land, 0), BANK.pond.sand);
  fillPoly(ctx, landContour(land, -0.16), "#6f9f45");
  for (let i = 0; i < 26; i++) {
    const t = noise(seed + i * 3.1) * Math.PI * 2;
    const m = Math.sqrt(noise(seed + i * 1.9)) * 0.8;
    const p = { x: land.x + Math.cos(t + land.turn) * land.rx * m, y: land.y + Math.sin(t + land.turn) * land.ry * m };
    if (!inLand(land, p, -0.2)) continue;
    const [x, y] = at(p);
    ctx.strokeStyle = ["#5a8636", "#86b558", "#6c9a42"][i % 3]!;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const dx of [-2, 0, 2]) {
      ctx.moveTo(x, y);
      ctx.lineTo(x + dx * 1.2, y - 4 - noise(i + dx) * 3);
    }
    ctx.stroke();
  }
}

function paintPads(ctx: Draw2D, lake: Lake, seed: number) {
  const want = lake.form === "lagoon" ? (lake.big ? 18 : 11) : lake.big ? 8 : 4;
  const out: Spot[] = [];
  for (let i = 0; out.length < want && i < 220; i++) {
    const raft = Math.floor(noise(i * 0.37 + seed) * 3);
    const a = (noise(seed * 2.3 + raft * 4.1) + (noise(i * 5.3 + seed) - 0.5) * 0.09) * Math.PI * 2;
    const p = bearingPoint(lake, a, -0.3 - noise(i * 1.7 + seed) * 0.55);
    if (!open(lake, p, 0.15) || out.some((o) => Math.hypot(o.x - p.x, o.y - p.y) < 0.28)) continue;
    out.push(p);
    const [x, y] = at(p);
    const rx = (0.12 + noise(i * 3.3 + seed) * 0.08) * 32;
    const start = noise(i + seed) * Math.PI * 2;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, rx * 0.5, 0, start + 0.45, start + Math.PI * 2 - 0.15);
    ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fillStyle = "#4f8f3a";
    ctx.fill();
    dot(ctx, [x + 1, y + 0.8], rx * 0.5, rx * 0.22, "rgba(30,60,25,.35)");
    if (noise(i * 7.1 + seed) < 0.4) {
      for (let f = 0; f < 5; f++) dot(ctx, [x + Math.cos(f * 1.26) * 1.8, y - 1.5 + Math.sin(f * 1.26) * 0.9], 1.5, 1.1, "#f6d1e0");
      dot(ctx, [x, y - 1.8], 0.9, 0.7, "#ffd84a");
    }
  }
}

type Reed = { p: Spot; h: number; cattail: boolean; tone: number };

const reedPlans = new WeakMap<Lake, Reed[]>();

function reedsOf(lake: Lake): Reed[] {
  const known = reedPlans.get(lake);
  if (known) return known;
  const seed = Math.round(lake.at.x * 31 + lake.at.y * 17);
  const lagoon = lake.form === "lagoon";
  const count = Math.round((lagoon ? 120 : 50) * (lake.big ? 1.4 : 1));
  const clumps = lagoon ? 6 : 3;
  const spread = lagoon ? 0.09 : 0.05;
  const reeds: Reed[] = [];
  for (let i = 0; reeds.length < count && i < count * 6; i++) {
    const c = Math.floor(noise(i * 0.71 + seed * 3) * clumps);
    const a = (noise(seed * 6.1 + c * 2.9) + (noise(i * 3.7 + seed) - 0.5) * spread * 2) * Math.PI * 2;
    const p = bearingPoint(lake, a, -0.05 + noise(i * 1.9 + seed) * 0.22);
    if (onPier(lake, p, 0.35) || lake.land.some((l) => inLand(l, p, 0.1))) continue;
    reeds.push({ p, h: 9 + noise(i * 2.3 + seed) * 8, cattail: noise(i * 4.1 + seed) < 0.35, tone: i % 3 });
  }
  for (const land of lake.land) {
    const ring = landContour(land, 0.04, 40);
    for (let i = 0; i < 8; i++) reeds.push({ p: ring[Math.floor(noise(i * 2.1 + seed * 5) * ring.length)]!, h: 8 + noise(i) * 6, cattail: i % 3 === 0, tone: i % 3 });
  }
  reeds.sort((a, b) => a.p.x + a.p.y - (b.p.x + b.p.y));
  reedPlans.set(lake, reeds);
  return reeds;
}

/** `seconds` blows the reeds; without it they stand straight, as in the bake. */
export function drawReeds(ctx: Draw2D, lake: Lake, seconds?: number) {
  ctx.lineCap = "round";
  ctx.lineWidth = 1.2;
  for (const r of reedsOf(lake)) {
    const [x, y] = at(r.p);
    const sway = seconds === undefined ? 0 : Math.sin(leanAt(r.p.x, r.p.y, seconds, SWAY.reed));
    const lean = r.tone - 1 + sway * r.h;
    ctx.strokeStyle = REEDS[r.tone]!;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + sway * r.h * 0.3, y - r.h * 0.5, x + lean, y - r.h);
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x - 2 + sway * r.h * 0.2, y - r.h * 0.4, x - 3.5 + sway * r.h * 0.6, y - r.h * 0.6);
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + 2 + sway * r.h * 0.2, y - r.h * 0.35, x + 3 + sway * r.h * 0.55, y - r.h * 0.55);
    ctx.stroke();
    if (r.cattail) dot(ctx, [x + lean, y - r.h + 3], 1.3, 2.3, "#7a5a2e");
  }
}

/** The outline, the bank, the depths and the land are baked into the ground; ripples and foam are drawn live over them. Reeds are left out when the wind item draws them. */
export function paintLake(ctx: Draw2D, lake: Lake, reeds = true) {
  const seed = Math.round(lake.at.x * 31 + lake.at.y * 17);
  const n = lake.big ? 96 : 72;
  const [cx, cy] = at(lake.at);
  ctx.save();
  // Reeds stand taller than the ellipse, so they are drawn after the clip.
  ctx.beginPath();
  ctx.ellipse(cx, cy, lake.reach * 32 * Math.SQRT2, lake.reach * 16 * Math.SQRT2, 0, 0, Math.PI * 2);
  ctx.clip();
  paintBank(ctx, lake, seed, n);
  paintDepths(ctx, lake, n);
  paintBottom(ctx, lake, seed);
  for (const land of lake.land) paintLand(ctx, lake, land, seed);
  paintPads(ctx, lake, seed);
  ctx.restore();
  if (reeds) drawReeds(ctx, lake);
}
