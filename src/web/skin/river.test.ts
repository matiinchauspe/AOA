import { describe, expect, test } from "bun:test";
import { extraSite, marketBox, marketsFor, pocketsFor, spotOf } from "../../model/pockets";
import { FORGE_BOX, outskirtsAt, PLOT_BOX, scatterPlots } from "../../model/scatter";
import { OUTSKIRTS_HALF, SQUARE_HALF } from "./layout";
import { BANK, riverFor, type River } from "./river";
import type { Spot } from "./waterform";

const WORLDS = [1, 2, 3, 4, 5, 6, 7, 8, 10, 12];
const EDGE_PAST_SITES = 5;

const islandOf = (world: number) => Math.ceil(Math.max(...pocketsFor(world).map((p) => Math.max(Math.abs(p.at.x), Math.abs(p.at.y))))) + EDGE_PAST_SITES;
const dryDisc = (river: River, at: Spot, r: number) => river.gap(at) >= r + BANK - 1e-6;
const dryBox = (river: River, b: { x0: number; y0: number; x1: number; y1: number }) => {
  for (let x = b.x0; x <= b.x1 + 1e-6; x += (b.x1 - b.x0) / 8) for (let y = b.y0; y <= b.y1 + 1e-6; y += (b.y1 - b.y0) / 8) if (river.gap({ x, y }) < BANK) return false;
  return true;
};

describe("the river's course", () => {
  test("it runs from one edge of the island to the opposite one, however far the island grows", () => {
    for (const world of WORLDS) {
      const { line } = riverFor(world);
      for (const R of [islandOf(world), islandOf(world) + 9, islandOf(world) + 20]) {
        const inside = line.filter((p) => Math.abs(p.y) <= R);
        expect(line[0]!.y).toBeLessThan(-R);
        expect(line.at(-1)!.y).toBeGreaterThan(R);
        expect(Math.max(...inside.map((p) => Math.abs(p.x) + p.half))).toBeLessThan(R);
      }
    }
  });

  test("it bends, its width varies, and it never runs into itself", () => {
    for (const world of WORLDS) {
      const { line } = riverFor(world);
      const halves = line.map((p) => p.half);
      expect(Math.min(...halves)).toBeGreaterThan(0.5);
      expect(Math.max(...halves) / Math.min(...halves)).toBeGreaterThan(1.4);
      const turns = line.slice(2).map((p, i) => Math.sign((line[i + 1]!.x - line[i]!.x) * (p.y - line[i + 1]!.y) - (line[i + 1]!.y - line[i]!.y) * (p.x - line[i + 1]!.x)));
      expect(turns.filter((t, i) => i > 0 && t !== turns[i - 1]).length).toBeGreaterThan(4);
      for (let i = 0; i < line.length; i += 4) {
        for (let j = i + 4; j < line.length; j += 4) {
          const [a, b] = [line[i]!, line[j]!];
          if (b.along - a.along > 4 * (a.half + b.half)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.half + b.half + 2 * BANK);
        }
      }
    }
  });

  test("it never turns a corner", () => {
    const heading = (a: Spot, b: Spot) => Math.atan2(b.y - a.y, b.x - a.x);
    for (const world of WORLDS) {
      const { line } = riverFor(world);
      for (let i = 8; i < line.length - 8; i++) {
        const turn = heading(line[i]!, line[i + 8]!) - heading(line[i - 8]!, line[i]!);
        expect(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)))).toBeLessThan(0.95);
      }
    }
  });

  test("it serves fishing sites, each from the outer bank of a bend", () => {
    for (const world of WORLDS) {
      const { line, bends } = riverFor(world);
      expect(bends.length).toBeGreaterThan(0);
      for (const bend of bends) {
        const site = pocketsFor(world).find((p) => p.id === bend.site)!;
        expect(site.kind).toBe("lake");
        const apex = line[bend.index]!;
        expect(Math.hypot(apex.x - site.at.x, apex.y - site.at.y)).toBeLessThan(1.5);
        for (const side of [-3, 3]) {
          const p = line.reduce((best, q) => (Math.abs(q.along - apex.along - side) < Math.abs(best.along - apex.along - side) ? q : best));
          expect((p.x - apex.x) * bend.out.x + (p.y - apex.y) * bend.out.y).toBeLessThan(-0.3);
        }
      }
    }
  });
});

describe("the layout guard keeps the river off everything that stands", () => {
  test("no house plot, taken or free, touches the water or its bank", () => {
    for (const world of WORLDS) {
      for (let band = 0; band < world; band++) {
        for (const p of scatterPlots(band)) expect(dryBox(riverFor(world), { x0: p.x - PLOT_BOX.x, y0: p.y - PLOT_BOX.y, x1: p.x + PLOT_BOX.x, y1: p.y + PLOT_BOX.y })).toBe(true);
      }
    }
  });

  test("no site, spot or Market touches it, bar the fishing sites it serves", () => {
    for (const world of WORLDS) {
      const river = riverFor(world);
      const served = new Set(river.bends.map((b) => b.site));
      for (const p of pocketsFor(world)) {
        if (served.has(p.id)) continue;
        if (p.kind !== "grove" && p.kind !== "forest" && !dryDisc(river, p.at, p.kind === "hunting" ? 3.4 : 2.9)) throw new Error(`world ${world}: the river runs through ${p.id}`);
        for (let n = 0; n < p.spots; n++) expect(river.gap(spotOf(p, n))).toBeGreaterThan(BANK);
      }
      for (const m of marketsFor(world)) expect(dryBox(river, marketBox(m))).toBe(true);
    }
  });

  test("it leaves the Square, the Forge and the Outskirts camp dry", () => {
    for (const world of WORLDS) {
      const river = riverFor(world);
      const camp = outskirtsAt(world);
      expect(dryBox(river, { x0: -SQUARE_HALF, y0: -SQUARE_HALF, x1: SQUARE_HALF, y1: SQUARE_HALF })).toBe(true);
      expect(dryBox(river, FORGE_BOX)).toBe(true);
      expect(dryBox(river, { x0: camp.x - OUTSKIRTS_HALF, y0: camp.y - OUTSKIRTS_HALF, x1: camp.x + OUTSKIRTS_HALF, y1: camp.y + OUTSKIRTS_HALF })).toBe(true);
    }
  });

  test("an extra site opens on dry ground, and opening one does not move the river", () => {
    for (const world of WORLDS) {
      const river = riverFor(world);
      const extras = (["forest", "quarry", "lake", "gold", "hunting"] as const).flatMap((kind) => [0, 1, 2, 3, 4, 5, 6, 7].map((k) => extraSite(kind, k, world)));
      for (const p of extras) expect(dryDisc(river, p.at, 3.7)).toBe(true);
      expect(riverFor(world, extras)).toBe(river);
    }
  });
});
