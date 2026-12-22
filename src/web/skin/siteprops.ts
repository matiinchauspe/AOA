import { boulder, rockMass } from "./crag";
import { noise } from "./colors";
import { iso, type Pt } from "./iso";
import { keptProps } from "./keptprops";
import { lanternAt, mouthOf } from "./minemouth";
import type { Prop } from "./props";
import { isGold } from "./rockgeo";
import { shoreAt, type Block, type Lake, type Quarry, type Site } from "./sites";
import type { LightSource } from "./sky";
import type { Draw2D } from "./draw2d";
import { landContour } from "./waterform";
import { paintBeast } from "./wildpaint";
import { beastAt, stilled } from "./wildlife";

type Ctx = Draw2D;

const foot = (b: Block) => ({ x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.d });
const depthOf = (b: Block) => b.x + b.w / 2 + b.y + b.d / 2;
const shadowOf = (b: Block) => ({ kind: "blob" as const, x: b.x + b.w / 2, y: b.y + b.d / 2, reach: b.h / 40, half: Math.max(b.w, b.d) * 18 });

/** `still` freezes each animal at its time-0 spot, never mid-stride. */
export function gameProps(sites: Iterable<Site>, seen: (p: Pt) => boolean, t: number, still: boolean): Prop[] {
  const props: Prop[] = [];
  for (const site of sites) {
    if (site.kind !== "hunting" || !seen(iso(site.at.x, site.at.y))) continue;
    for (const beast of site.game) {
      const now = still ? stilled(beastAt(beast, 0)) : beastAt(beast, t);
      props.push({ depth: now.x + now.y, draw: (ctx) => paintBeast(ctx, beast.sp, iso(now.x, now.y), now.heading, now.pose) });
    }
  }
  return props;
}

/** The mine and chunks are one drawing; every block still casts its own shadow and covers its own ground. */
function rockProps(q: Quarry): Prop[] {
  const mass = rockMass(q);
  const rock = [q.mine, ...q.chunks];
  const depths = rock.map(depthOf);
  const depth = (Math.min(...depths) + Math.max(...depths)) / 2;
  return [
    ...rock.map((b, i): Prop => ({ depth, draw: i ? () => {} : (ctx) => mass.draw(ctx), cast: shadowOf(b), foot: foot(b) })),
    ...q.boulders.map((b): Prop => {
      const sheet = boulder(b, isGold(q));
      return { depth: depthOf(b), draw: (ctx) => sheet.draw(ctx), cast: shadowOf(b), foot: foot(b) };
    }),
  ];
}

export function siteProps(sites: Iterable<Site>, seen: (p: Pt) => boolean): Prop[] {
  const props: Prop[] = [];
  for (const site of sites) {
    if (site.kind !== "quarry" || !seen(iso(site.at.x, site.at.y))) continue;
    // A site's blocks follow from where it stands and how wide it is, so those name its drawing.
    props.push(...keptProps(site, `rock|${site.pocket.id}|${site.at.x},${site.at.y}|${site.r}`, () => rockProps(site)));
  }
  return props;
}

/** The lantern, the dark of the tunnel and the light it spills on the ground. */
export function mineLights(q: Quarry): LightSource[] {
  const mouth = mouthOf(q.mine);
  const lamp = lanternAt(q.mine);
  const mid = (mouth.u0 + mouth.u1) / 2;
  return [
    { kind: "mine", at: lamp, radius: 36, alpha: 0.5 },
    { kind: "mine", at: lamp, radius: 4.5, alpha: 0.6, rgb: "255,225,160", soft: true, haze: false },
    { kind: "mine", at: iso(mid, mouth.y - 0.1, mouth.tall * 0.4), radius: 20, alpha: 0.35, rgb: "255,160,80", haze: false },
    { kind: "mine", at: iso(mid + 0.1, mouth.y + 0.4), radius: 44, alpha: 0.26, rgb: "255,170,90", squash: 0.45, haze: false },
  ];
}

/** Clips to everything but the land patches, so ripples and foam never cross an island or a peninsula. */
function clipOutOfLand(ctx: Ctx, lake: Lake, cx: number, cy: number, wide: number) {
  if (!lake.land.length) return;
  ctx.beginPath();
  ctx.rect(cx - wide, cy - wide, wide * 2, wide * 2);
  for (const l of lake.land) landContour(l, 0.05).forEach((p, i) => (i ? ctx.lineTo(...iso(p.x, p.y)) : ctx.moveTo(...iso(p.x, p.y))));
  ctx.clip("evenodd");
}

const RIPPLES = 7;
const WAVE_POINTS = 9;

/** Waves, ripples and the foam line move every frame, so they are drawn live over the baked water. */
export function drawLakeLife(ctx: Ctx, sites: Iterable<Site>, t: number, night: number, seen: (p: Pt) => boolean) {
  const dim = 1 - night * 0.5;
  for (const lake of sites) {
    if (lake.kind !== "lake") continue;
    const [cx, cy] = iso(lake.at.x, lake.at.y);
    if (!seen([cx, cy])) continue;
    const n = lake.big ? 60 : 28;
    const edge: Pt[] = Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2;
      const r = shoreAt(lake, a) - 0.05;
      return iso(lake.at.x + Math.cos(a) * r, lake.at.y + Math.sin(a) * r);
    });
    const R0 = lake.r * 32 * 0.72 * 2;
    ctx.save();
    ctx.beginPath();
    edge.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    ctx.closePath();
    ctx.clip();
    clipOutOfLand(ctx, lake, cx, cy, R0 * 4);
    const sky = ctx.createLinearGradient(cx - R0, cy - R0 * 0.5, cx + R0 * 0.3, cy + R0 * 0.4);
    sky.addColorStop(0, `rgba(215,235,250,${0.26 * (1 - night) + 0.06})`);
    sky.addColorStop(1, "rgba(215,235,250,0)");
    ctx.fillStyle = sky;
    ctx.fillRect(cx - R0, cy - R0, R0 * 2, R0 * 2);
    ctx.lineWidth = 1.2;
    for (let i = 0; i < (lake.big ? 9 : 3); i++) {
      const ox = Math.sin(t * 0.35 + i * 1.7 + lake.at.x) * R0 * 0.75;
      const oy = Math.cos(t * 0.27 + i * 2.3 + lake.at.y) * R0 * 0.35;
      const half = lake.big ? 10 : 6;
      ctx.strokeStyle = `rgba(255,255,255,${((0.14 + 0.2 * (0.5 + 0.5 * Math.sin(t * 1.2 + i * 2.1))) * dim).toFixed(3)})`;
      ctx.beginPath();
      for (let k = 0; k < WAVE_POINTS; k++) {
        const u = k / (WAVE_POINTS - 1);
        const x = cx + ox + (u * 2 - 1) * half;
        const y = cy + oy + Math.sin(u * Math.PI * 2 + t * 1.6 + i) * 1.3;
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    const seed = lake.at.x * 3.7 + lake.at.y * 5.3;
    ctx.lineWidth = 1;
    for (let i = 0; i < RIPPLES; i++) {
      const period = 3.4 + i * 0.45;
      const cycle = Math.floor(t / period + i * 0.37);
      const age = (t / period + i * 0.37) % 1;
      const ox = (noise(seed + i * 7.1 + cycle * 1.9) - 0.5) * R0 * 1.1;
      const oy = (noise(seed + i * 3.3 + cycle * 2.7) - 0.5) * R0 * 0.55;
      const r = 2.5 + age * (lake.big ? 15 : 9);
      ctx.strokeStyle = `rgba(235,248,255,${((1 - age) * 0.55 * dim).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(cx + ox, cy + oy, r, r * 0.5, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
    ctx.save();
    clipOutOfLand(ctx, lake, cx, cy, R0 * 4);
    ctx.strokeStyle = `rgba(250,252,255,${((0.32 + 0.22 * Math.sin(t * 1.3 + lake.at.x)) * dim).toFixed(3)})`;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    edge.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }
}
