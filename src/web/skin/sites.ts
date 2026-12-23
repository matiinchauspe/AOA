import { marketBox, marketsFor, sitesInUse, type Pocket } from "../../model/pockets";
import type { Work } from "../../model/gathering";
import { stateOf } from "../../model/states";
import type { Apprentice, Village, Workshop } from "../../model/village";
import { onPier, PIER_HALF, type Pier } from "./ambient";
import { bankAt, crossingsOf, dryWay, onCrossing, riverOf, sideOf, type Crossing } from "./crossings";
import { BANK, type Bend, type River } from "./river";
import type { Pt } from "./iso";
import { noise } from "./colors";
import { inLand, radiusAt, waterOf, type Form, type Land } from "./waterform";
import { footprintOf, FORGE_BODY, keepClear, scaffoldSpot, standingSpot } from "./layout";
import { type Keep } from "./props";
import { byLayout } from "./layoutKey";
import { roadsOf, signpostsOf, strokesOf, type Roads, type Spot } from "./roads";
import { HOLD, REST, STAND } from "./walks";
import { beastAt, stilled, type Beast, type Seen, type Species } from "./wildlife";

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The outskirts leave space round every site; an extra sits alone, so it may spread its long piers. */
const ROOM = { fixed: 2.9, extra: 3.2 };

export const allPockets = (village: Village): Pocket[] => sitesInUse(village.world, village.apprentices.flatMap((a) => (a.work ? [a.work.site] : [])));

/** Fireflies gather at every site; an extra site, further out and alone, draws a bigger swarm. */
export function fireflySites(village: Village): { pockets: Pt[]; overflows: Pt[] } {
  const all = allPockets(village);
  const pt = (p: Pocket): Pt => [p.at.x, p.at.y];
  return { pockets: all.filter((p) => !p.id.startsWith("extra.")).map(pt), overflows: all.filter((p) => p.id.startsWith("extra.")).map(pt) };
}

export function segmentGap(p: Spot, a: Spot, b: Spot): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

export interface WorkSpot {
  at: Spot;
  look: Spot;
}

/** `h` in pixels, like a building's wall. */
export interface Block {
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
}

interface SiteBase {
  pocket: Pocket;
  at: Spot;
  big: boolean;
  /** Nothing of the site reaches past this radius, so it is the disc everything else keeps off. */
  reach: number;
  spots: WorkSpot[];
}

export interface Lake extends SiteBase {
  kind: "lake";
  r: number;
  sand: number;
  piers: Pier[];
  form: Form;
  radii: readonly number[];
  land: readonly Land[];
  /** Set when the river serves this site, whose water is then the river's and not a pond of its own. */
  channel?: Channel;
}

export interface Channel {
  river: River;
  bend: Bend;
  crossings: readonly Crossing[];
}

export interface Quarry extends SiteBase {
  kind: "quarry";
  r: number;
  chunks: Block[];
  boulders: Block[];
  /** The opening is cut in its +y face, which faces the camera. */
  mine: Block;
}

/** A meadow: nothing on it stands in the way, so a walker crosses it straight. */
export interface Ground extends SiteBase {
  kind: "hunting";
  r: number;
  /** The clearing's edge as a fraction of `r` at evenly spaced angles; the longest is 1. */
  radii: readonly number[];
  game: Beast[];
}

export type Site = Lake | Quarry | Ground;

export const SHORE_AMP = 0.15;
const MIN_SITE = 0.15;
const LAKE = { target: 3, sand: 0.5 };
const QUARRY = 3.6;
const GROUND = 3.3;
/** A clearing is larger than the shared outskirts room, because it is a meadow and nothing grows on it. */
const GROUND_ROOM = { fixed: 3.4, extra: 3.7 };
const PIER_CLEARANCE = 0.7;
const PIER_MID_CLEARANCE = 0.4;
/** Camera-near first, so the pier a lake gets is the one in view. */
const PIER_AXES: readonly Spot[] = [{ x: 0, y: 1 }, { x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: -1 }];
/** Rock piles up on the side away from the camera, so it never hides the floor or the people at it. */
const FAR: Spot = { x: -Math.SQRT1_2, y: -Math.SQRT1_2 };
const ALONG: Spot = { x: Math.SQRT1_2, y: -Math.SQRT1_2 };

const seedOf = (p: Pocket) => Math.round(p.at.x * 31 + p.at.y * 17);

export const shoreAt = (lake: Lake, angle: number): number => radiusAt(lake.radii, angle);

export const inWater = (lake: Lake, p: Spot): boolean => (lake.channel ? lake.channel.river.gap(p) < 0 : inPond(lake, p));

const inPond = (lake: Lake, p: Spot) =>
  Math.hypot(p.x - lake.at.x, p.y - lake.at.y) < shoreAt(lake, Math.atan2(p.y - lake.at.y, p.x - lake.at.x)) && !lake.land.some((l) => inLand(l, p));
export const inBlock = (b: Block, p: Spot, pad = 0) => p.x > b.x - pad && p.x < b.x + b.w + pad && p.y > b.y - pad && p.y < b.y + b.d + pad;

export function lakeAt(pocket: Pocket, at: Spot, room: number, roads: readonly [Spot, Spot, number][], clear: readonly Box[]): Lake {
  const big = pocket.id.startsWith("extra.");
  const sand = Math.min(LAKE.sand, room * 0.25);
  const r = Math.max(MIN_SITE, Math.min(LAKE.target, (room - sand) / (1 + SHORE_AMP)));
  const water = waterOf(seedOf(pocket), at, r * (1 + SHORE_AMP), big, SHORE_AMP, sand);
  const lake: Lake = { kind: "lake", pocket, at, big, r, sand, reach: r * (1 + SHORE_AMP) + sand, spots: [], piers: [], ...water };
  const pierSpots: WorkSpot[] = [];
  const pierAngles: number[] = [];
  const necks = water.land.flatMap((l) => (l.neck === undefined ? [] : [l.neck]));
  for (const axis of PIER_AXES) {
    if (lake.piers.length >= (big ? 3 : 1)) break;
    const angle = Math.atan2(axis.y, axis.x);
    const outer = shoreAt(lake, angle) + sand * 0.8;
    const inner = big ? Math.max(0.4, outer - 3) : r * 0.3;
    const cells: Spot[] = [];
    for (let d = inner; d <= outer + 1e-6; d += 0.1) {
      for (const side of [-PIER_HALF, 0, PIER_HALF]) cells.push({ x: at.x + axis.x * d - axis.y * side, y: at.y + axis.y * d + axis.x * side });
    }
    const mid = { x: at.x + (axis.x * (inner + outer)) / 2, y: at.y + (axis.y * (inner + outer)) / 2 };
    const near = (p: Spot, pad: number) => roads.some(([a, b, half]) => segmentGap(p, a, b) < Math.max(pad, half));
    if (near(mid, PIER_MID_CLEARANCE) || cells.some((c) => !inWater(lake, c) && near(c, PIER_CLEARANCE))) continue;
    if (cells.some((c) => clear.some((b) => c.x > b.x0 && c.x < b.x1 && c.y > b.y0 && c.y < b.y1))) continue;
    if (cells.some((c) => water.land.some((l) => inLand(l, c, 0.15)))) continue;
    const a = { x: at.x + axis.x * inner, y: at.y + axis.y * inner };
    const b = { x: at.x + axis.x * outer, y: at.y + axis.y * outer };
    lake.piers.push({
      x0: Math.min(a.x, b.x) - Math.abs(axis.y) * PIER_HALF,
      x1: Math.max(a.x, b.x) + Math.abs(axis.y) * PIER_HALF,
      y0: Math.min(a.y, b.y) - Math.abs(axis.x) * PIER_HALF,
      y1: Math.max(a.y, b.y) + Math.abs(axis.x) * PIER_HALF,
      long: big,
    });
    pierAngles.push(angle);
    const side = { x: -axis.y, y: axis.x };
    const stops = big ? [0, 1, 2].map((k) => outer - 1.15 - k * Math.min(0.75, (outer - 1.15 - inner - 0.2) / 2)) : [inner + 0.15];
    stops.forEach((d, i) => {
      const s = i % 2 ? 1 : -1;
      const p = { x: at.x + axis.x * d, y: at.y + axis.y * d };
      pierSpots.push({ at: p, look: { x: p.x + side.x * 1.1 * s, y: p.y + side.y * 1.1 * s } });
    });
  }
  const shore: WorkSpot[] = [];
  for (const da of [0, 0.9, -0.9, 1.8, -1.8, Math.PI, 2.6, -2.6, 1.35, -1.35, 2.2, -2.2]) {
    if (shore.length + pierSpots.length >= Math.max(pocket.spots, big ? 13 : 6)) break;
    const angle = Math.PI / 4 + da;
    if (pierAngles.some((a) => Math.abs(Math.atan2(Math.sin(angle - a), Math.cos(angle - a))) < 0.45)) continue;
    if (necks.some((a) => Math.abs(Math.atan2(Math.sin(angle - a), Math.cos(angle - a))) < 0.6)) continue;
    const edge = shoreAt(lake, angle);
    const stand = edge + Math.min(0.4, sand * 0.75);
    const look = Math.max(0, edge - 0.8);
    shore.push({
      at: { x: at.x + Math.cos(angle) * stand, y: at.y + Math.sin(angle) * stand },
      look: { x: at.x + Math.cos(angle) * look, y: at.y + Math.sin(angle) * look },
    });
  }
  lake.spots = [...pierSpots, ...shore];
  return lake;
}

/** Straight at the viewer a pier foreshortens to a stub, so it turns at least this far aside. */
const PIER_ASIDE = 0.7;
const PIER_ROOT = 0.35;
/** In half-widths of the river: any further and the pier looks like a way across. */
const PIER_OUT = 0.95;
const BANK_STAND = 0.3;
const BANK_STANDS = [4, -4, 8, -8, 12, -12, 16, -16];

function pierDirection(out: Spot): Spot {
  const facing = Math.atan2(-out.y, -out.x);
  const off = Math.atan2(Math.sin(facing - Math.PI / 4), Math.cos(facing - Math.PI / 4));
  const angle = Math.abs(off) < PIER_ASIDE ? Math.PI / 4 + (off < 0 ? -PIER_ASIDE : PIER_ASIDE) : facing;
  return { x: Math.cos(angle), y: Math.sin(angle) };
}

function servedLake(pond: Lake, channel: Channel): Lake {
  const { river, bend } = channel;
  const { line } = river;
  const apex = line[bend.index]!;
  const side = sideOf(line, { x: apex.x + bend.out.x * 4, y: apex.y + bend.out.y * 4 });
  const root = bankAt(line, bend.index, side, PIER_ROOT);
  const dir = pierDirection(bend.out);
  const length = apex.half * PIER_OUT + PIER_ROOT;
  const end = { x: root.x + dir.x * length, y: root.y + dir.y * length };
  const pier: Pier = {
    x0: Math.min(root.x, end.x) - PIER_HALF,
    x1: Math.max(root.x, end.x) + PIER_HALF,
    y0: Math.min(root.y, end.y) - PIER_HALF,
    y1: Math.max(root.y, end.y) + PIER_HALF,
    long: false,
    line: [root, end],
  };
  const at = { x: end.x - dir.x * 0.2, y: end.y - dir.y * 0.2 };
  const spots: WorkSpot[] = [{ at, look: { x: at.x - dir.y * 1.1, y: at.y + dir.x * 1.1 } }];
  for (const k of BANK_STANDS) {
    if (spots.length >= pond.spots.length) break;
    const stand = bankAt(line, bend.index + k, side, BANK_STAND);
    if (onPier(pier, stand, 0.2) || river.gap(stand) < BANK_STAND / 2) continue;
    spots.push({ at: stand, look: bankAt(line, bend.index + k, side, -0.8) });
  }
  return { ...pond, channel, land: [], piers: [pier], spots };
}

function quarryAt(pocket: Pocket, at: Spot, room: number): Quarry {
  const big = pocket.id.startsWith("extra.");
  const r = Math.max(MIN_SITE, Math.min(QUARRY, room - 0.05));
  const seed = seedOf(pocket);
  const local = (a: number, b: number): Spot => ({ x: at.x + (FAR.x * a + ALONG.x * b) * r, y: at.y + (FAR.y * a + ALONG.y * b) * r });
  const block = (c: Spot, w: number, d: number, h: number): Block => ({ x: c.x - w / 2, y: c.y - d / 2, w, d, h });
  const scale = Math.min(1, r / 2.4);
  const mineSize = 1.25 * scale + 0.25;
  const mine = block(local(0.42, -0.42), mineSize, mineSize, 34 + 30 * scale);
  const count = big ? 6 : Math.max(2, Math.round(r * 1.8));
  const chunks: Block[] = [];
  for (let i = 0; i < count; i++) {
    const b = -0.05 + (0.62 * i) / Math.max(1, count - 1);
    const a = 0.5 + (noise(seed + i * 3) - 0.5) * 0.12;
    const w = (0.55 + noise(seed + i) * 0.3) * Math.max(0.55, scale);
    const d = w + noise(seed + i + 7) * 0.4 * scale;
    chunks.push(block(local(a, b), w, d, (26 + noise(seed + i * 2.3) * 34) * (0.6 + 0.4 * scale)));
  }
  chunks.sort((p, q) => p.x + p.y - (q.x + q.y));
  const boulders: Block[] = [];
  const nb = big ? 4 : 2;
  for (let i = 0; i < nb; i++) {
    const b = -0.45 + (0.9 * i) / (nb - 1);
    const size = 0.55 * Math.max(0.6, scale);
    boulders.push(block(local(-0.02, b), size, size * 0.85, 11));
  }
  for (const b of [mine, ...chunks, ...boulders]) fitInside(b, at, r * 0.97);
  const toward = (target: Block, gap: number): WorkSpot => {
    const c = { x: target.x + target.w / 2, y: target.y + target.d / 2 };
    const half = Math.max(target.w, target.d) / 2;
    return { at: { x: c.x - FAR.x * (half + gap), y: c.y - FAR.y * (half + gap) }, look: c };
  };
  const mouth: WorkSpot = { at: { x: mine.x + mine.w / 2, y: mine.y + mine.d + 0.35 }, look: { x: mine.x + mine.w / 2, y: mine.y + mine.d } };
  const rock = [mine, ...chunks, ...boulders];
  const clear = (w: WorkSpot) => !rock.some((b) => inBlock(b, w.at, 0.12));
  const spots = [...boulders.map((b) => toward(b, 0.3)), mouth, ...chunks.slice(1).map((c) => toward(c, 0.3))].filter(clear);
  for (let k = 0; spots.length < Math.max(pocket.spots, big ? 11 : 6) && k < 12; k++) {
    const angle = Math.PI / 4 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.55;
    const stand = { at: { x: at.x + Math.cos(angle) * r * 0.72, y: at.y + Math.sin(angle) * r * 0.72 }, look: local(0.5, 0.2) };
    if (clear(stand)) spots.push(stand);
  }
  const quarry: Quarry = { kind: "quarry", pocket, at, big, r, reach: r, chunks, boulders, mine, spots };
  quarry.spots = spots.filter((w) => doorTo(quarry, w.at, r + 0.1) !== undefined);
  return quarry;
}

const SHAPE_SAMPLES = 24;

function clearingRadii(seed: number): number[] {
  const raw = Array.from({ length: SHAPE_SAMPLES }, (_, i) => {
    const a = (i / SHAPE_SAMPLES) * Math.PI * 2;
    return 1 + 0.09 * Math.sin(2 * a + noise(seed + 1) * 6.28) + 0.07 * Math.sin(3 * a + noise(seed + 2) * 6.28) + 0.04 * Math.sin(5 * a + noise(seed + 3) * 6.28);
  });
  const top = Math.max(...raw);
  return raw.map((v) => v / top);
}

const GROUPS: readonly (readonly Species[])[] = [
  ["stag"], ["doe", "fawn"], ["boar"], ["doe"], ["hare"], ["stag", "doe"],
  ["boar", "boar"], ["fawn"], ["hare", "hare"], ["doe", "doe"], ["stag", "boar"], ["doe", "hare"],
];
/** Every pair of groups with a different set of animals, so a clearing's number picks a mix no other clearing has. */
const MIXES: readonly (readonly (readonly Species[])[])[] = (() => {
  const seen = new Set<string>();
  const out: (readonly Species[])[][] = [];
  for (let i = 0; i < GROUPS.length; i++) {
    for (let j = i + 1; j < GROUPS.length; j++) {
      const key = [...GROUPS[i]!, ...GROUPS[j]!].sort().join();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push([GROUPS[i]!, GROUPS[j]!]);
    }
  }
  return out;
})();
/** Coprime with the mix count, so no clearing repeats a mix before the list runs out. */
const MIX_STRIDE = [7, 11, 13, 5].find((p) => MIXES.length % p !== 0)!;

function mixOf(pocket: Pocket, big: boolean): (readonly Species[])[] {
  const n = Number(pocket.id.match(/(\d+)$/)?.[1] ?? 0);
  const pair = MIXES[(n * MIX_STRIDE + (big ? 31 : 0)) % MIXES.length]!;
  return big ? [...pair, GROUPS[(n * 3 + 1) % GROUPS.length]!, GROUPS[(n * 5 + 2) % GROUPS.length]!] : [...pair];
}

const FOLLOW = { lag: 1.5, dx: 0.35, dy: 0.25 };

function groundAt(pocket: Pocket, at: Spot, room: number): Ground {
  const big = pocket.id.startsWith("extra.");
  const r = Math.max(MIN_SITE, Math.min(GROUND, room - 0.05));
  const seed = seedOf(pocket);
  const radii = clearingRadii(seed);
  const edge = (angle: number) => radiusAt(radii, angle) * r;
  const clearance = (x: number, y: number) => Math.min(...Array.from({ length: 48 }, (_, i) => {
    const a = (i / 48) * Math.PI * 2;
    return Math.hypot(at.x + Math.cos(a) * edge(a) - x, at.y + Math.sin(a) * edge(a) - y);
  }));
  const groups = mixOf(pocket, big);
  const game: Beast[] = [];
  const base = noise(seed + 9) * Math.PI * 2;
  groups.forEach((group, g) => {
    const angle = base + (g / groups.length) * Math.PI * 2 + (noise(seed + g * 3.7) - 0.5) * 0.6;
    const share = g % 2 === 0 ? 0.62 + 0.15 * noise(seed + g * 5.3) : 0.28 + 0.2 * noise(seed + g * 5.3);
    const hx = at.x + Math.cos(angle) * edge(angle) * share;
    const hy = at.y + Math.sin(angle) * edge(angle) * share;
    const paired = group.length > 1;
    // The legs run along the axes, so the corner of the walk's box must stay inside the clearing.
    const reach = Math.max(0, Math.min(1.1, (clearance(hx, hy) * 0.92 - (paired ? 0.5 : 0)) / Math.SQRT2));
    const lead: Beast = { sp: group[0]!, hx, hy, reach, seed: seed + g * 11 + 1 };
    game.push(lead);
    if (paired) game.push({ sp: group[1]!, hx, hy, reach, seed: seed + g * 11 + 2, follow: { lead, ...FOLLOW } });
  });
  const count = Math.max(pocket.spots, big ? 10 : 6);
  // Camera side first, so the hunters in view are the ones a small ground puts to work.
  const spots = Array.from({ length: count }, (_, k): WorkSpot => {
    const angle = Math.PI / 4 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * ((Math.PI * 2) / count);
    const stand = { x: at.x + Math.cos(angle) * edge(angle) * 0.85, y: at.y + Math.sin(angle) * edge(angle) * 0.85 };
    return { at: stand, look: at };
  });
  return { kind: "hunting", pocket, at, big, r, reach: r, radii, game, spots };
}

export function nearestGame(ground: Ground, from: Spot, t: number, still: boolean): Seen | undefined {
  let best: Seen | undefined;
  let bestD = Infinity;
  for (const b of ground.game) {
    const seen = still ? stilled(beastAt(b, 0)) : beastAt(b, t);
    const d = Math.hypot(seen.x - from.x, seen.y - from.y);
    if (d < bestD) {
      best = seen;
      bestD = d;
    }
  }
  return best;
}

function fitInside(b: Block, at: Spot, r: number) {
  for (let i = 0; i < 20; i++) {
    const far = Math.max(...[[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.d], [b.x + b.w, b.y + b.d]].map(([x, y]) => Math.hypot(x! - at.x, y! - at.y)));
    if (far <= r) return;
    const cx = at.x + (b.x + b.w / 2 - at.x) * 0.9;
    const cy = at.y + (b.y + b.d / 2 - at.y) * 0.9;
    b.w *= 0.92;
    b.d *= 0.92;
    b.x = cx - b.w / 2;
    b.y = cy - b.d / 2;
  }
}

/** Past a site's own spots a crowd stands in widening rings on the near side, never in the water or the rock. */
export function spotAt(site: Site, n: number): WorkSpot {
  if (n < site.spots.length) return site.spots[n]!;
  if (site.kind === "lake" && site.channel) {
    const { river, bend } = site.channel;
    // The pier has room for one, so a crowd fills in behind the bank.
    const bank = site.spots.slice(1);
    const base = bank[(n - site.spots.length) % bank.length]!;
    const back = 0.3 * (Math.floor((n - site.spots.length) / bank.length) + 1);
    const at = { x: base.at.x + bend.out.x * back, y: base.at.y + bend.out.y * back };
    return { at: river.gap(at) < 0 ? base.at : at, look: base.look };
  }
  if (!site.big) {
    const base = site.spots[n % site.spots.length]!;
    const k = Math.floor(n / site.spots.length);
    return { at: { x: base.at.x + 0.3 * k, y: base.at.y + 0.3 * k }, look: base.look };
  }
  const extra = n - site.spots.length;
  const ring = Math.floor(extra / 9);
  const angle = Math.PI / 4 + ((extra % 9) - 4) * 0.35;
  const radius = site.reach + 0.6 + ring * 0.7;
  return { at: { x: site.at.x + Math.cos(angle) * radius, y: site.at.y + Math.sin(angle) * radius }, look: site.at };
}

export const sitesOf = byLayout((village): Map<string, Site> => {
  const sites = new Map<string, Site>();
  const roads = strokesOf(village).map(([a, b, pad]): [Spot, Spot, number] => [{ x: a[0], y: a[1] }, { x: b[0], y: b[1] }, pad]);
  const clear = keepClear(village);
  const river = riverOf(village);
  const crossings = crossingsOf(village);
  for (const pocket of allPockets(village)) {
    const extra = pocket.id.startsWith("extra.");
    const room = extra ? ROOM.extra : ROOM.fixed;
    if (pocket.kind === "lake") {
      const pond = lakeAt(pocket, pocket.at, room, roads, clear);
      const bend = river.bends.find((b) => b.site === pocket.id);
      sites.set(pocket.id, bend ? servedLake(pond, { river, bend, crossings }) : pond);
    }
    else if (pocket.kind === "quarry" || pocket.kind === "gold") sites.set(pocket.id, quarryAt(pocket, pocket.at, room));
    else if (pocket.kind === "hunting") sites.set(pocket.id, groundAt(pocket, pocket.at, extra ? GROUND_ROOM.extra : GROUND_ROOM.fixed));
  }
  return sites;
});

export const piersOf = (village: Village): Pier[] => [...sitesOf(village).values()].flatMap((s) => (s.kind === "lake" ? s.piers : []));

/** Where a trail from `a` toward `b` leaves its site's reach; undefined when it never does. */
export function trailStart(a: Spot, b: Spot, sites: Map<string, Site>): Spot | undefined {
  const site = [...sites.values()].find((s) => s.pocket.at.x === a.x && s.pocket.at.y === a.y);
  if (!site) return a;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const fx = a.x - site.at.x;
  const fy = a.y - site.at.y;
  const qa = dx * dx + dy * dy;
  const qb = 2 * (fx * dx + fy * dy);
  const qc = fx * fx + fy * fy - site.reach * site.reach;
  const disc = qb * qb - 4 * qa * qc;
  if (qa === 0 || disc < 0) return qc > 0 ? a : undefined;
  const t = (-qb + Math.sqrt(disc)) / (2 * qa);
  if (t <= 0) return a;
  if (t >= 1) return undefined;
  return { x: a.x + dx * t, y: a.y + dy * t };
}

const ARC_STEP = 0.4;

function blocks(site: Site, a: Spot, b: Spot): boolean {
  if (site.kind === "hunting") return false;
  const steps = Math.max(24, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.1));
  for (let k = 0; k <= steps; k++) {
    const p = { x: a.x + ((b.x - a.x) * k) / steps, y: a.y + ((b.y - a.y) * k) / steps };
    if (site.kind === "lake" ? inWater(site, p) && !site.piers.some((q) => onPier(q, p)) : [site.mine, ...site.chunks, ...site.boulders].some((r) => inBlock(r, p, 0.05))) return true;
  }
  return false;
}

/** The rim angle a straight line in to `p` can come from without touching water or rock, nearest its own bearing first. */
function doorTo(site: Site, p: Spot, rim: number): number | undefined {
  const own = Math.atan2(p.y - site.at.y, p.x - site.at.x);
  if (Math.hypot(p.x - site.at.x, p.y - site.at.y) >= rim) return own;
  for (let k = 0; k <= 10; k++) {
    for (const angle of k === 0 ? [own] : [own + k * 0.3, own - k * 0.3]) {
      const door = { x: site.at.x + Math.cos(angle) * rim, y: site.at.y + Math.sin(angle) * rim };
      if (!blocks(site, door, p)) return angle;
    }
  }
  return undefined;
}

function skirt(site: Site, a: Spot, b: Spot): Spot[] {
  const rim = site.reach + 0.1;
  const from = doorTo(site, a, rim) ?? Math.atan2(a.y - site.at.y, a.x - site.at.x);
  const to = doorTo(site, b, rim) ?? Math.atan2(b.y - site.at.y, b.x - site.at.x);
  const turn = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  const steps = Math.max(1, Math.ceil((Math.abs(turn) * rim) / ARC_STEP));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const angle = from + (turn * i) / steps;
    return { x: site.at.x + Math.cos(angle) * rim, y: site.at.y + Math.sin(angle) * rim };
  });
}

export function legBetween(site: Site, a: Spot, b: Spot): Spot[] {
  if (site.kind === "lake" && site.channel) return overWater(site.channel.river, site.channel.crossings, site.piers, [a, b]).slice(1, -1);
  return blocks(site, a, b) ? skirt(site, a, b) : [];
}

function overWater(river: River, crossings: readonly Crossing[], piers: readonly Pier[], walk: readonly Spot[]): Spot[] {
  const [from, to] = [walk[0]!, walk.at(-1)!];
  const dry = (p: Spot) => river.gap(p) >= 0;
  const root = (p: Spot) => (dry(p) ? undefined : piers.find((q) => q.line && onPier(q, p, 0.1))?.line?.[0]);
  const [off, on] = [root(from), root(to)];
  const inner = walk.slice(1, -1).filter(dry);
  const next = off ?? inner[0] ?? on ?? to;
  // A walker sent elsewhere while still on a deck leaves it by the end nearest their new way.
  const deck = dry(from) || off ? undefined : crossings.find((c) => onCrossing([c], from));
  const step = deck && [deck.a, deck.b].reduce((p, q) => (Math.hypot(q.x - next.x, q.y - next.y) < Math.hypot(p.x - next.x, p.y - next.y) ? q : p));
  const stops = [off ?? step, ...inner, on].filter((p) => p !== undefined);
  const out: Spot[] = [from];
  for (const p of [...stops, to]) {
    const last = out.at(-1)!;
    if (dry(last) && dry(p)) out.push(...dryWay(river, crossings, last, p));
    out.push(p);
  }
  return out;
}

/** A lake's or quarry's own node sits in water or rock, so it is dropped. */
export const routeOf = byLayout((village): Roads["route"] => {
  const sites = [...sitesOf(village).values()];
  const ponds = sites.filter((s) => s.kind !== "lake" || !s.channel);
  const piers = piersOf(village);
  const [river, crossings] = [riverOf(village), crossingsOf(village)];
  const road = roadsOf(village).route;
  const route: Roads["route"] = (from, to) => {
    const raw = road(from, to);
    // The river first: where a walk meets a site depends on the crossing it came by.
    const path = overWater(river, crossings, piers, raw.filter((p, i) => i === 0 || i === raw.length - 1 || !sites.some((s) => s.kind !== "hunting" && s.pocket.at.x === p.x && s.pocket.at.y === p.y)));
    const out: Spot[] = [path[0]!];
    for (let i = 1; i < path.length; i++) {
      const a = out[out.length - 1]!;
      const b = path[i]!;
      const site = ponds.find((s) => segmentGap(s.at, a, b) < s.reach && blocks(s, a, b));
      if (site) out.push(...skirt(site, a, b));
      out.push(b);
    }
    return overWater(river, crossings, piers, out);
  };
  return route;
});

export function workSpot(work: Work, workshop: Workshop | undefined, village: Village): { x: number; y: number } | undefined {
  const site = sitesOf(village).get(work.site);
  if (site) return spotAt(site, work.n).at;
  if (work.at) return work.at;
  return workshop ? scaffoldSpot(workshop, work.n) : undefined;
}

export interface Placed {
  at: Spot;
  key: string;
}

export interface Before {
  was?: Placed;
  here?: Spot;
  /** A function, so a village with no one stalled never looks for trees. */
  trees?: () => readonly Spot[];
  taken?: Spot[];
}

export const REST_REACH = 3;
/** On the camera's side of the trunk, so the canopy hangs over the sitter instead of hiding it. */
const UNDER = 0.3;

export const seatUnder = (tree: Spot): Spot => ({ x: tree.x + UNDER, y: tree.y + UNDER });

export function restAt(from: Spot, trees: readonly Spot[], taken: readonly Spot[] = []): Spot {
  let best: Spot | undefined;
  let reach = REST_REACH;
  for (const tree of trees) {
    const d = Math.hypot(tree.x - from.x, tree.y - from.y);
    if (d > reach) continue;
    const seat = seatUnder(tree);
    if (taken.some((t) => Math.hypot(t.x - seat.x, t.y - seat.y) < 0.5)) continue;
    best = seat;
    reach = d;
  }
  return best ?? from;
}

/** Waiting and stalled apprentices do not go to their work: its site may lie far out of the village. */
export function destinationOf(
  village: Village,
  apprentice: Apprentice,
  standing: { x: number; y: number },
  now: Date,
  workshops: ReadonlyMap<string, Workshop>,
  before: Before = {},
): Placed {
  const state = stateOf(apprentice, village, now);
  const work = apprentice.work;
  const spot = work && workSpot(work, workshops.get(apprentice.project), village);
  const { was, here } = before;
  if (state === "waiting") return was?.key === HOLD ? was : { at: here ?? spot ?? standing, key: HOLD };
  if (state === "stalled") {
    if (was?.key === REST) return was;
    const from = was?.key === HOLD ? was.at : (here ?? spot ?? standing);
    const at = restAt(from, before.trees?.() ?? [], before.taken);
    before.taken?.push(at);
    return { at, key: REST };
  }
  return state === "working" && spot ? { at: spot, key: `${work!.site}#${work!.n}` } : { at: standing, key: STAND };
}

const RIVER_STRIDE = 6;

/** Strokes plus every standing spot and site as a zero-length stroke, and each building body, for yard props to keep off. */
export function keepOffOf(village: Village): Keep {
  const { strokes: ground, bodies } = groundKeepOff(village);
  const strokes = [...ground];
  for (const site of sitesOf(village).values()) strokes.push([[site.at.x, site.at.y], [site.at.x, site.at.y], site.reach]);
  const { line } = riverOf(village);
  for (let i = 0; i < line.length - 1; i += RIVER_STRIDE) {
    const span = line.slice(i, i + RIVER_STRIDE + 1);
    const [a, b] = [span[0]!, span.at(-1)!];
    strokes.push([[a.x, a.y], [b.x, b.y], Math.max(...span.map((r) => r.half)) + BANK]);
  }
  return { strokes, bodies };
}

function groundKeepOff(village: Village): Keep {
  const strokes = strokesOf(village);
  const bodies = [];
  for (const w of village.workshops) {
    if (w.inForge) continue;
    const f = footprintOf(w);
    bodies.push({ x0: f.x, y0: f.y, x1: f.x + f.w, y1: f.y + f.d });
    for (let i = 0; i < 6; i++) {
      const s = standingSpot(w, i);
      strokes.push([[s.x, s.y], [s.x, s.y], 0.35]);
    }
  }
  for (const s of signpostsOf(village)) strokes.push([[s.x, s.y], [s.x, s.y], 0.35]);
  if (village.workshops.some((w) => w.inForge)) bodies.push({ x0: FORGE_BODY.x, y0: FORGE_BODY.y, x1: FORGE_BODY.x + FORGE_BODY.w, y1: FORGE_BODY.y + FORGE_BODY.d });
  for (const m of marketsFor(village.world)) bodies.push(marketBox(m));
  return { strokes, bodies };
}
