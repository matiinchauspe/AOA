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

describe("smoke follows the gust", () => {
  const drift = (gust?: number) => smokePuffs([0, 0], 1000, 0.3, "column", false, gust).map((p) => p.x);

  test("a harder gust lays the plume further downwind, a calmer one stands it nearer upright", () => {
    const calm = drift(0.1);
    const hard = drift(1.2);
    hard.forEach((x, i) => expect(x).toBeGreaterThanOrEqual(calm[i]!));
    expect(Math.max(...hard)).toBeGreaterThan(Math.max(...calm) + 5);
  });

  test("without a gust the plume drifts as it did before the wind, at the mean", () => {
    expect(drift()).toEqual(drift(GUST_MEAN));
  });
});
