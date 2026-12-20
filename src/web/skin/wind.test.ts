import { describe, expect, test } from "bun:test";
import { leanAt } from "./wind";

describe("leanAt", () => {
  test("a tree sways: its lean changes over time and stays within a couple of degrees", () => {
    const leans = Array.from({ length: 200 }, (_, i) => leanAt(3, -2, i * 0.1));
    expect(new Set(leans).size).toBeGreaterThan(5);
    for (const lean of leans) expect(Math.abs(lean)).toBeLessThan(0.06);
  });

  test("neighbours do not sway in step", () => {
    expect(leanAt(0, 0, 4)).not.toBe(leanAt(7, 3, 4));
  });

  test("a lean is rounded to a step, so an unchanged tree compares equal", () => {
    expect(leanAt(1, 1, 2.0001) * 320).toBeCloseTo(Math.round(leanAt(1, 1, 2.0001) * 320), 9);
  });
});
