import { describe, expect, test } from "bun:test";
import { GUST_MEAN, gustAt, leanAt, SWAY } from "./wind";

const seconds = Array.from({ length: 1200 }, (_, i) => i * 0.1);

describe("gustAt", () => {
  test("is a strength between 0.1 and 1.2 that rises and falls over time", () => {
    const gusts = seconds.map((t) => gustAt(t, 4));
    expect(Math.min(...gusts)).toBeGreaterThanOrEqual(0.1);
    expect(Math.max(...gusts)).toBeLessThanOrEqual(1.2);
    expect(Math.max(...gusts) - Math.min(...gusts)).toBeGreaterThan(0.5);
  });

  test("averages the calm value a still scene is drawn with", () => {
    const mean = seconds.reduce((sum, t) => sum + gustAt(t, 4), 0) / seconds.length;
    expect(mean).toBeCloseTo(GUST_MEAN, 1);
  });

  test("reaches places at different moments, so a gust crosses the map", () => {
    expect(gustAt(10, 0)).not.toBe(gustAt(10, 30));
  });
});

describe("leanAt", () => {
  test("a tree sways: its lean changes over time and stays within about five degrees", () => {
    const leans = seconds.map((t) => leanAt(3, -2, t));
    expect(new Set(leans).size).toBeGreaterThan(5);
    for (const lean of leans) expect(Math.abs(lean)).toBeLessThan(0.09);
  });

  test("the flutter alone swings the crown by well over its old 0.0135 rad, near the prototype's", () => {
    const leans = seconds.map((t) => leanAt(3, -2, t));
    expect(Math.max(...leans) - Math.min(...leans)).toBeGreaterThan(0.05);
  });

  test("neighbours do not sway in step", () => {
    expect(leanAt(0, 0, 4)).not.toBe(leanAt(7, 3, 9));
  });

  test("a stiffer kind leans less than a looser one at the same moment", () => {
    for (const t of [3, 11, 25]) expect(Math.abs(leanAt(1, 2, t, SWAY.pine))).toBeLessThanOrEqual(Math.abs(leanAt(1, 2, t, SWAY.oak)));
  });

  test("a lean is rounded to a step, so an unchanged tree compares equal", () => {
    expect(leanAt(1, 1, 2.0001) * 320).toBeCloseTo(Math.round(leanAt(1, 1, 2.0001) * 320), 9);
  });
});
