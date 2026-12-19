import { describe, expect, test } from "bun:test";
import { smokePuffs } from "./smoke";

const radii = (now: number, seed: number) => smokePuffs([0, 0], now, seed, 8, false).map((p) => p.r);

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
