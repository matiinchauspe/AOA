import { describe, expect, test } from "bun:test";
import { plumeOf, smokePuffs } from "./smoke";
import { GUST_MEAN } from "./wind";

const radii = (now: number, seed: number) => smokePuffs([0, 0], now, seed, "column", false).map((p) => p.r);

describe("smoke puffs", () => {
  test("a chimney west of the centre at the frozen time of reduced motion plans no negative puff", () => {
    const planned = radii(0, -6.3);
    expect(planned.length).toBeGreaterThan(0);
    for (const r of planned) expect(r).toBeGreaterThanOrEqual(0);
  });

  test("the same seed a whole number of cycles apart plans the same plume", () => {
    const west = radii(0, -6.3);
    radii(0, 0.7).forEach((r, i) => expect(west[i]).toBeCloseTo(r, 6));
  });
});

describe("a chimney's plume follows how many agents work inside", () => {
  test("none smokes nothing, one a thread, several a column", () => {
    expect([0, 1, 2, 3, 9].map(plumeOf)).toEqual(["none", "thread", "column", "column", "column"]);
  });

  test("a column is wider, taller and denser than a thread", () => {
    const thread = smokePuffs([0, 0], 1000, 0.3, "thread", false);
    const column = smokePuffs([0, 0], 1000, 0.3, "column", false);
    expect(column.length).toBeGreaterThan(thread.length);
    const widest = (puffs: typeof thread) => Math.max(...puffs.map((p) => p.r));
    const highest = (puffs: typeof thread) => Math.max(...puffs.map((p) => -p.y));
    expect(widest(column)).toBeGreaterThan(widest(thread));
    expect(highest(column)).toBeGreaterThan(highest(thread));
  });
});

describe("a plume drifts on the wind", () => {
  const plan = (gust: (seconds: number) => number) => smokePuffs([0, 0], 4000, 0.3, "column", false, gust);

  test("without wind it plans the same as the mean gust", () => {
    expect(smokePuffs([0, 0], 4000, 0.3, "column", false)).toEqual(plan(() => GUST_MEAN));
  });

  test("a gust pushes the plume east, more the higher the smoke, and never moves the mouth", () => {
    const calm = plan(() => 0);
    const gusty = plan(() => 1);
    calm.forEach((p, i) => expect(gusty[i]!.x).toBeGreaterThanOrEqual(p.x));
    const shift = calm.map((p, i) => ({ k: p.k, by: gusty[i]!.x - p.x })).sort((x, y) => x.k - y.k);
    expect(shift.at(-1)!.by).toBeGreaterThan(shift[0]!.by);
    expect(Math.max(...calm.map((p, i) => gusty[i]!.y - p.y))).toBe(0);
  });

  test("the smoke that left earlier took the gust of that earlier moment", () => {
    const asked: number[] = [];
    smokePuffs([0, 0], 10000, 0.3, "thread", false, (seconds) => (asked.push(seconds), 0));
    expect(Math.min(...asked)).toBeLessThan(10);
    expect(Math.max(...asked)).toBeLessThanOrEqual(10);
  });

  test("a frozen clock plans the same plume every time", () => {
    expect(smokePuffs([5, 9], 0, 0.3, "thread", false, () => 0.5)).toEqual(smokePuffs([5, 9], 0, 0.3, "thread", false, () => 0.5));
  });
});

describe("a plume's shape", () => {
  const span = (puffs: ReturnType<typeof smokePuffs>) => Math.max(...puffs.map((p) => p.x + p.r)) - Math.min(...puffs.map((p) => p.x - p.r));

  test("a thread is thin: no puff is wider than half of a column's widest", () => {
    for (const now of [0, 1500, 4000, 9000]) {
      const thread = smokePuffs([0, 0], now, 0.3, "thread", false);
      const column = smokePuffs([0, 0], now, 0.3, "column", false);
      expect(Math.max(...thread.map((p) => p.r))).toBeLessThan(Math.max(...column.map((p) => p.r)) / 2);
      expect(span(thread)).toBeLessThan(span(column));
    }
  });

  test("puffs differ in turn and squash, so no two billows are the same disc", () => {
    const puffs = smokePuffs([0, 0], 3000, 0.3, "column", false);
    expect(new Set(puffs.map((p) => p.rot.toFixed(3))).size).toBe(puffs.length);
    expect(new Set(puffs.map((p) => p.squash.toFixed(3))).size).toBeGreaterThan(puffs.length / 2);
  });

  test("a puff is born clear, thickens, then thins out to nothing as it rises", () => {
    const puffs = smokePuffs([0, 0], 2500, 0.3, "column", false).sort((a, b) => a.k - b.k);
    const peak = Math.max(...puffs.map((p) => p.alpha));
    expect(puffs[0]!.alpha).toBeLessThan(peak);
    expect(puffs.at(-1)!.alpha).toBeLessThan(peak);
    for (const p of puffs) expect(p.alpha).toBeGreaterThanOrEqual(0);
  });
});
