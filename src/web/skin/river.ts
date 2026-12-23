import { extraSite, marketBox, marketsFor, pocketsFor, spotOf, type Pocket } from "../../model/pockets";
import { bandRadius, FORGE_BOX, outskirtsAt, PLOT_BOX, scatterPlots, seeded } from "../../model/scatter";
import { OUTSKIRTS_HALF, SQUARE_HALF } from "./layout";
import { pathOf } from "./paths";
import type { Spot } from "./waterform";

/** The wet halo and the reeds: what the river keeps between its water and anything that stands. */
export const BANK = 0.45;

export interface Reach extends Spot {
  /** Half the water's width here. */
  half: number;
  /** Tiles from the first reach, along the course. */
  along: number;
}

export interface Bend {
  site: string;
  /** The apex, in `line`. */
  index: number;
  /** Unit vector to the outer bank, which faces the village. */
  out: Spot;
}

export interface River {
  line: readonly Reach[];
  bends: readonly Bend[];
  /** Distance to the water's edge, negative in the water. */
  gap(p: Spot): number;
}

interface Disc extends Spot {
  r: number;
}
interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
/** A point smoothing leaves alone when it is part of a bend. */
interface Pin extends Spot {
  held?: boolean;
}
interface Course {
  points: Pin[];
  bends: { site: string; at: Spot; out: Spot }[];
}

const CELL = 0.5;
const MIN_HALF = 0.58;
const WANTED_HALF = 1.3;
const TIGHT = BANK + MIN_HALF;
const ROOMY = TIGHT + 1.4;
/** Island growth the course is already drawn for, so an extra site only uncovers more of it. */
const BEYOND_ISLAND = 45;
/** An island is never narrower than its ring sites plus this. */
const ISLAND_PAST = 12.5;
const EXTRAS = 8;
const EXTRA_ROOM = 3.7;
const STANDING_ROOM = { grove: 1.9, forest: 1.7, quarry: 2.9, lake: 2.9, gold: 2.9, hunting: 3.4 } as const;
const SPOT_ROOM = 0.35;
const GATE_ROOM = 4.4;
/** How much of a bend, either side of its apex, smoothing leaves alone. */
const BEND_HELD = 2.4;
/** Half the length of a bend and how far its ends fall back from the apex. */
const BEND_REACH = 3.4;
const BEND_DEPTH = 1.5;
/** How far a bend may turn off facing the village to keep its ends off a neighbour. */
const BEND_TILTS = [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9];
/** Above this many sites the course has room enough to take each bend as it first fits. */
const FEW_SITES = 7;
/** Between two served sites, so some lakes stay ponds. */
const SERVED_APART = 24;
const SERVED_WORTH = 45;
const CORNER = 200;
const CORNER_CELLS = 5;
const SERVED_LOOK = 5;
/** Either side of east that the course may wander before it would wrap behind the village. */
const WRAP = 2.1;
/** How far in from the last houses it may cut when the sites leave no way round them. */
const AMONG_HOUSES = 22;
/** Dear enough that it crosses a lane square on instead of running down it. */
const LANE_COST = 5;
const LANE_ROOM = 1;
const STEP = 0.25;
/** How far apart, in points, the smoothing looks: the long looks shape a reach, the short ones its grain. */
const STIFF_STRIDES = [8, 4, 2, 1];
const STIFF_PASSES = 40;

const cache = new Map<number, River>();

/**
 * Depends on the world's size alone. `extras` are the sites the island has opened; the course already clears every
 * one that can open, so they never move it.
 */
export function riverFor(world: number, _extras: readonly Pocket[] = []): River {
  const cached = cache.get(world);
  if (cached) return cached;
  const made = makeRiver(Math.max(1, world));
  cache.set(world, made);
  return made;
}

function standing(world: number): { discs: Disc[]; boxes: Box[]; lakes: Pocket[] } {
  const discs: Disc[] = [];
  const boxes: Box[] = [
    { x0: -SQUARE_HALF, y0: -SQUARE_HALF, x1: SQUARE_HALF, y1: SQUARE_HALF },
    FORGE_BOX,
    ...marketsFor(world).map((m) => marketBox(m)),
  ];
  const camp = outskirtsAt(world);
  boxes.push({ x0: camp.x - OUTSKIRTS_HALF, y0: camp.y - OUTSKIRTS_HALF, x1: camp.x + OUTSKIRTS_HALF, y1: camp.y + OUTSKIRTS_HALF });
  for (let band = 0; band < world; band++) {
    for (const p of scatterPlots(band)) boxes.push({ x0: p.x - PLOT_BOX.x, y0: p.y - PLOT_BOX.y, x1: p.x + PLOT_BOX.x, y1: p.y + PLOT_BOX.y });
  }
  const pockets = pocketsFor(world);
  for (const p of pockets) {
    if (p.kind === "lake") continue;
    discs.push({ ...p.at, r: STANDING_ROOM[p.kind] });
    for (let n = 0; n < p.spots; n++) discs.push({ ...spotOf(p, n), r: SPOT_ROOM });
  }
  for (const kind of ["forest", "quarry", "lake", "gold", "hunting"] as const) {
    for (let k = 0; k < EXTRAS; k++) discs.push({ ...extraSite(kind, k, world).at, r: EXTRA_ROOM });
  }
  const gate = bandRadius(world) + 10;
  for (let d = gate; d < gate + BEYOND_ISLAND; d += GATE_ROOM / 2) discs.push({ x: d, y: d, r: GATE_ROOM });
  return { discs, boxes, lakes: pockets.filter((p) => p.kind === "lake") };
}

const toBox = (b: Box, p: Spot) => Math.hypot(Math.max(b.x0 - p.x, 0, p.x - b.x1), Math.max(b.y0 - p.y, 0, p.y - b.y1));
const bearing = (p: Spot) => Math.atan2(p.y, p.x);

/** Distance to the nearest thing standing, looked up by coarse square and capped at `far`. */
function clearance(discs: readonly Disc[], boxes: readonly Box[], far: number) {
  const size = 4;
  const key = (i: number, j: number) => (i + 512) * 1024 + j + 512;
  const near = new Map<number, ((p: Spot) => number)[]>();
  const put = (b: Box, to: (p: Spot) => number) => {
    for (let i = Math.floor((b.x0 - far) / size); i <= Math.floor((b.x1 + far) / size); i++) {
      for (let j = Math.floor((b.y0 - far) / size); j <= Math.floor((b.y1 + far) / size); j++) {
        const k = key(i, j);
        const list = near.get(k);
        if (list) list.push(to);
        else near.set(k, [to]);
      }
    }
  };
  for (const d of discs) put({ x0: d.x - d.r, y0: d.y - d.r, x1: d.x + d.r, y1: d.y + d.r }, (p) => Math.hypot(p.x - d.x, p.y - d.y) - d.r);
  for (const b of boxes) put(b, (p) => toBox(b, p));
  return (p: Spot): number => {
    let best = far;
    for (const to of near.get(key(Math.floor(p.x / size), Math.floor(p.y / size))) ?? []) best = Math.min(best, to(p));
    return best;
  };
}

/** The reaches a bend holds, from upstream to downstream: its apex on the site, its ends away from the village. */
function bendAt(site: Pocket, tilt = 0): { out: Spot; points: Pin[] } {
  const facing = bearing(site.at) + Math.PI + tilt;
  const out = { x: Math.cos(facing), y: Math.sin(facing) };
  const down = { x: out.y, y: -out.x };
  const points: Pin[] = [];
  for (let t = -BEND_REACH; t <= BEND_REACH + 1e-6; t += STEP) {
    const back = BEND_DEPTH * (t / BEND_REACH) ** 2;
    points.push({ x: site.at.x + down.x * t - out.x * back, y: site.at.y + down.y * t - out.y * back, held: Math.abs(t) < BEND_HELD });
  }
  return { out, points };
}

/** The narrowest the island can be round this world's sites. */
const rimOf = (world: number) => Math.max(...pocketsFor(world).map((p) => Math.max(Math.abs(p.at.x), Math.abs(p.at.y)))) + 5;

function makeRiver(world: number): River {
  const { discs, boxes, lakes } = standing(world);
  const flip = <T extends Spot>(p: T): T => ({ ...p, x: -p.x });
  const west = () => {
    const course = courseOf(
      world,
      discs.map(flip),
      boxes.map((b) => ({ ...b, x0: -b.x1, x1: -b.x0 })),
      lakes.map((l) => ({ ...l, at: flip(l.at) })),
    );
    return course && { points: course.points.map(flip), bends: course.bends.map((b) => ({ ...b, at: flip(b.at), out: flip(b.out) })) };
  };
  // East first, since only there does it meet the avenue; the smallest village has no way round its sites there.
  const course = courseOf(world, discs, boxes, lakes) ?? west();
  if (!course) throw new Error(`no dry course for a river at world ${world}`);
  const served = new Set(course.bends.map((b) => b.site));
  const clear = clearance([...discs, ...lakes.filter((l) => !served.has(l.id)).map((l) => ({ ...l.at, r: STANDING_ROOM.lake }))], boxes, 5);
  const rim = rimOf(world) + BANK - 0.1;
  const line = widen(resample(relax(course.points, (p) => Math.min(clear(p), rim - Math.abs(p.x)))), clear, world, course.bends.map((b) => b.at));
  const bends = course.bends.map(({ site, at, out }) => {
    const away = line.map((p) => Math.hypot(p.x - at.x, p.y - at.y));
    return { site, out, index: away.indexOf(Math.min(...away)) };
  });
  return { line, bends, gap: gapOf(line) };
}

/** Every lane the outer bands could have, lived on or not, every half tile. */
function lanesNear(world: number): Spot[] {
  const out: Spot[] = [];
  const from = Math.max(0, bandRadius(world) - AMONG_HOUSES);
  for (let band = 0, slot = 0; band < world; band++) {
    for (const plot of scatterPlots(band)) {
      const { points } = pathOf(slot++);
      if (Math.hypot(plot.x, plot.y) < from) continue;
      for (let i = 1; i < points.length; i++) {
        const [a, b] = [points[i - 1]!, points[i]!];
        const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / CELL));
        for (let k = 0; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
      }
    }
  }
  return out;
}

/** Cheapest way from the north edge to the south one on the village's east side, by way of the lakes worth serving. */
function courseOf(world: number, discs: readonly Disc[], boxes: readonly Box[], lakes: readonly Pocket[]): Course | undefined {
  const outer = bandRadius(world);
  const far = outer + BEYOND_ISLAND;
  const rim = rimOf(world);
  const right = rim - MIN_HALF - 0.1;
  const clear = clearance(discs, boxes, ROOMY + 0.5);
  const rnd = seeded(world * 5659 + 41);
  const phase = [rnd() * 6.3, rnd() * 6.3, rnd() * 6.3] as const;
  const left = -Math.round(outer * 0.6);
  const nx = Math.ceil((right - left) / CELL) + 1;
  const ny = Math.ceil((2 * far) / CELL) + 1;
  const at = (c: number): Spot => ({ x: left + (c % nx) * CELL, y: -far + Math.floor(c / nx) * CELL });
  const cellOf = (p: Spot) => Math.round((p.y + far) / CELL) * nx + Math.round((p.x - left) / CELL);
  const lane = new Uint8Array(nx * ny);
  for (const p of lanesNear(world)) {
    for (let dx = -LANE_ROOM; dx <= LANE_ROOM; dx += CELL) {
      for (let dy = -LANE_ROOM; dy <= LANE_ROOM; dy += CELL) {
        const q = { x: p.x + dx, y: p.y + dy };
        if (q.x > left && q.x < right) lane[cellOf(q)] = 1;
      }
    }
  }
  const price = new Float32Array(nx * ny).fill(-1);
  const priceOf = (c: number): number => {
    if (price[c]! >= 0) return price[c]!;
    const p = at(c);
    const inside = Math.max(0, outer + 2 - Math.hypot(p.x, p.y));
    const room = inside > AMONG_HOUSES ? 0 : clear(p);
    // Hills the shortest way would otherwise run straight across, so open country gives meanders.
    const hills = Math.sin(p.x * 0.42 + phase[0]) + Math.sin(p.y * 0.38 + phase[1]) + Math.sin((p.x + p.y) * 0.27 + phase[2]);
    const cost = room < TIGHT ? Infinity : 1 + Math.max(0, ROOMY - room) * 1.2 + (hills + 3) * 0.8 + (inside > 0 ? 2.5 : 0) + (lane[c] ? LANE_COST : 0) + Math.max(0, p.x - rim + 3) * 2;
    return (price[c] = cost);
  };

  const onEast = lakes.filter((l) => Math.abs(bearing(l.at)) < WRAP - 0.3).sort((a, b) => bearing(a.at) - bearing(b.at));
  const stops = onEast.flatMap((site, rank) => {
    const own = clearance([...discs, ...lakes.filter((l) => l !== site).map((l) => ({ ...l.at, r: STANDING_ROOM.lake }))], boxes, 5);
    const bends = BEND_TILTS.map((tilt) => bendAt(site, tilt)).filter(({ points }) => points.every((p) => own(p) >= TIGHT));
    return bends.slice(0, onEast.length > FEW_SITES ? 2 : undefined).map((bend) => ({ site, rank, ...bend }));
  });

  // Which pond a cell is in, counted from 1; the search opens only the ponds it runs between.
  const pond = new Uint8Array(nx * ny);
  lakes.forEach((l, k) => {
    const r = STANDING_ROOM.lake + TIGHT;
    for (let y = l.at.y - r; y <= l.at.y + r; y += CELL) {
      for (let x = l.at.x - r; x <= l.at.x + r; x += CELL) {
        const c = cellOf({ x, y });
        if (x < left || x > right || Math.abs(y) > far) continue;
        const p = at(c);
        if (Math.hypot(p.x - l.at.x, p.y - l.at.y) < r) pond[c] = k + 1;
      }
    }
  });
  const turns = new Float32Array(nx * ny);
  for (let c = 0; c < turns.length; c++) turns[c] = bearing(at(c));
  const best = new Float64Array(nx * ny);
  const back = new Int32Array(nx * ny);
  const search = (from: readonly number[], lo: number, hi: number, ends: readonly Pocket[], goals: ReadonlySet<number>, first = false): Map<number, { cost: number; cells: number[] }> => {
    const found = new Map<number, { cost: number; cells: number[] }>();
    const open = new Uint8Array(lakes.length + 1);
    open[0] = 1;
    for (const l of ends) open[lakes.indexOf(l) + 1] = 1;
    best.fill(Infinity);
    back.fill(-1);
    // No step costs less than a bucket is wide, so a bucket never refills behind the one being emptied.
    const buckets: number[][] = [[...from]];
    for (const c of from) best[c] = 0;
    for (let k = 0; k < buckets.length; k++) {
      for (const c of buckets[k] ?? []) {
        const cost = best[c]!;
        if (Math.floor(cost / CELL) !== k) continue;
        if (goals.has(c) && !found.has(c)) {
          const cells = [c];
          for (let b = back[c]!; b >= 0; b = back[b]!) cells.push(b);
          found.set(c, { cost, cells: cells.reverse() });
          if (first || found.size === goals.size) return found;
        }
        const x = c % nx;
        const y = (c - x) / nx;
        for (let dy = -1; dy <= 1; dy++) {
          if (y + dy < 0 || y + dy >= ny) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if ((!dx && !dy) || x + dx < 0 || x + dx >= nx) continue;
            const n = c + dy * nx + dx;
            if (best[n]! <= cost || !open[pond[n]!] || turns[n]! < lo || turns[n]! > hi) continue;
            let step = priceOf(n);
            if (step === Infinity) {
              if (!goals.has(n)) continue;
              step = 1;
            }
            // Square on, so the avenue's bridge is short.
            const px = left + (x + dx) * CELL;
            if (px > 0 && Math.abs(px + far - (y + dy) * CELL) < 5) step *= dx === dy ? 6 : dx === -dy ? 1 : 2;
            const next = cost + step * CELL * (dx && dy ? Math.SQRT2 : 1);
            if (next >= best[n]!) continue;
            best[n] = next;
            back[n] = c;
            (buckets[Math.floor(next / CELL)] ??= []).push(n);
          }
        }
      }
    }
    return found;
  };

  const north = Array.from({ length: nx }, (_, i) => i).filter((c) => priceOf(c) < Infinity && at(c).x > 0);
  const south = new Set(Array.from({ length: nx }, (_, i) => (ny - 1) * nx + i).filter((c) => priceOf(c) < Infinity));
  /** What a sharp corner costs where a searched way joins a bend. */
  const corner = (a: Spot, b: Spot, c: Spot) => {
    const [u, v] = [{ x: b.x - a.x, y: b.y - a.y }, { x: c.x - b.x, y: c.y - b.y }];
    return CORNER * (1 - (u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || 1));
  };
  const cornerIn = (cells: readonly number[], points: readonly Spot[]) => corner(at(cells.at(-CORNER_CELLS) ?? cells[0]!), points[0]!, points[CORNER_CELLS]!);
  const cornerOut = (points: readonly Spot[], cells: readonly number[]) => corner(points.at(-CORNER_CELLS - 1)!, points.at(-1)!, at(cells[CORNER_CELLS] ?? cells.at(-1)!));
  type Stretch = { cost: number; points: Pin[]; sites: typeof stops };
  const upTo: (Stretch | undefined)[] = [];
  const cheaper = (a: Stretch | undefined, b: Stretch) => (!a || b.cost < a.cost ? b : a);
  const early = onEast.length > SERVED_LOOK ? Math.floor(onEast.length / 2) : onEast.length;
  const late = onEast.length - Math.max(early, 1);
  onEast.forEach((site, rank) => {
    const here = stops.flatMap((stop, j) => (stop.rank === rank ? [{ stop, j, entry: cellOf(stop.points[0]!) }] : []));
    if (here.length === 0) return;
    const entries = new Set(here.map((h) => h.entry));
    const turn = bearing(site.at);
    const reach = (from: readonly number[], lo: number, before: Stretch, ends: readonly Pocket[]) => {
      const ways = search(from, lo, turn, ends, entries);
      for (const { stop, j, entry } of here) {
        const way = ways.get(entry);
        if (!way) continue;
        const corners = (before.points.length > 0 ? cornerOut(before.points, way.cells) : 0) + cornerIn(way.cells, stop.points);
        upTo[j] = cheaper(upTo[j], { cost: before.cost + way.cost + corners - SERVED_WORTH, points: [...before.points, ...way.cells.slice(1, -1).map(at), ...stop.points], sites: [...before.sites, stop] });
      }
    };
    if (rank < early) reach(north, -WRAP, { cost: 0, points: [], sites: [] }, [site]);
    stops.forEach((last, i) => {
      const before = upTo[i];
      const from = bearing(last.site.at);
      if (before && rank > last.rank && rank - last.rank <= SERVED_LOOK && (turn - from) * Math.hypot(site.at.x, site.at.y) > SERVED_APART) reach([cellOf(last.points.at(-1)!)], from, before, [last.site, site]);
    });
  });
  let whole: Stretch | undefined;
  stops.forEach((stop, i) => {
    const before = upTo[i];
    if (!before || stop.rank < late) return;
    for (const way of search([cellOf(stop.points.at(-1)!)], bearing(stop.site.at), WRAP, [stop.site], south, true).values()) {
      whole = cheaper(whole, { cost: before.cost + way.cost + cornerOut(before.points, way.cells), points: [...before.points, ...way.cells.slice(1).map(at)], sites: before.sites });
    }
  });
  return whole && { points: whole.points, bends: whole.sites.map((s) => ({ site: s.site.id, at: s.site.at, out: s.out })) };
}

/**
 * Bends the searched way like a stiff rod, long reaches first, so it swings wide of what it turns round; what stands
 * pushes it back out.
 */
function relax(points: readonly Pin[], room: (p: Spot) => number): Spot[] {
  const line = points.map((p) => ({ ...p }));
  const last = line.length - 1;
  const at = (i: number) => line[Math.max(0, Math.min(last, i))]!;
  const pushed = (p: Spot, enough: number): Spot => {
    for (let k = 0; k < 4 && room(p) < enough; k++) {
      const [dx, dy] = [room({ x: p.x + 0.05, y: p.y }) - room({ x: p.x - 0.05, y: p.y }), room({ x: p.x, y: p.y + 0.05 }) - room({ x: p.x, y: p.y - 0.05 })];
      const d = Math.hypot(dx, dy);
      if (d < 1e-6) break;
      const by = enough - room(p) + 0.01;
      p = { x: p.x + (dx / d) * by, y: p.y + (dy / d) * by };
    }
    return p;
  };
  for (const stride of STIFF_STRIDES) {
    for (let k = 0; k < STIFF_PASSES; k++) {
      for (let j = 1; j < last; j++) {
        const i = k % 2 ? last - j : j;
        const b = line[i]!;
        if (b.held) continue;
        const [a2, a, c, c2] = [at(i - 2 * stride), at(i - stride), at(i + stride), at(i + 2 * stride)];
        const enough = Math.min(TIGHT, room(b));
        const p = pushed({ x: (4 * a.x + 4 * c.x - a2.x - c2.x) / 6, y: (4 * a.y + 4 * c.y - a2.y - c2.y) / 6 }, enough);
        if (room(p) >= enough) line[i] = p;
      }
    }
  }
  return line;
}

function resample(points: readonly Spot[]): Spot[] {
  const out: Spot[] = [points[0]!];
  let left = STEP;
  for (let i = 1; i < points.length; i++) {
    let a = points[i - 1]!;
    const b = points[i]!;
    for (let d = Math.hypot(b.x - a.x, b.y - a.y); d >= left; d = Math.hypot(b.x - a.x, b.y - a.y)) {
      a = { x: a.x + ((b.x - a.x) * left) / d, y: a.y + ((b.y - a.y) * left) / d };
      out.push(a);
      left = STEP;
    }
    left -= Math.hypot(b.x - a.x, b.y - a.y);
  }
  return out;
}

/** As wide as it likes in the open and at a bend, never wider than leaves every bank dry. */
function widen(points: readonly Spot[], clear: (p: Spot) => number, world: number, bends: readonly Spot[]): Reach[] {
  const phase = seeded(world * 733 + 7)() * 6.3;
  const rim = rimOf(world);
  const halves = points.map((p, i) => {
    const s = i * STEP;
    const wave = 0.32 * Math.sin(s * 0.31 + phase) + 0.2 * Math.sin(s * 0.13 + phase * 2);
    const pool = Math.max(0, ...bends.map((b) => 0.35 * Math.exp(-((Math.hypot(p.x - b.x, p.y - b.y) / 2.6) ** 2))));
    return Math.min(WANTED_HALF + wave + pool, clear(p) - BANK - 1e-6, rim - 0.05 - Math.abs(p.x));
  });
  const slope = 0.22 * STEP;
  for (let i = 1; i < halves.length; i++) halves[i] = Math.min(halves[i]!, halves[i - 1]! + slope);
  for (let i = halves.length - 2; i >= 0; i--) halves[i] = Math.min(halves[i]!, halves[i + 1]! + slope);
  return points.map((p, i) => ({ ...p, half: halves[i]!, along: i * STEP }));
}

const GAP_CELL = 4;

/** Exact within a few tiles of the water, which is as far as anyone asks; a floor beyond that. */
function gapOf(line: readonly Reach[]): (p: Spot) => number {
  const cells = new Map<number, Reach[]>();
  const key = (i: number, j: number) => (i + 512) * 1024 + j + 512;
  for (const r of line) {
    const k = key(Math.floor(r.x / GAP_CELL), Math.floor(r.y / GAP_CELL));
    const list = cells.get(k);
    if (list) list.push(r);
    else cells.set(k, [r]);
  }
  return (p) => {
    let best = 2 * GAP_CELL - 2;
    const [ci, cj] = [Math.floor(p.x / GAP_CELL), Math.floor(p.y / GAP_CELL)];
    for (let i = ci - 2; i <= ci + 2; i++) {
      for (let j = cj - 2; j <= cj + 2; j++) for (const r of cells.get(key(i, j)) ?? []) best = Math.min(best, Math.hypot(p.x - r.x, p.y - r.y) - r.half);
    }
    return best;
  };
}
