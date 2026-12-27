import { describe, expect, test } from "bun:test";
import { coverOf, overgrowth, RECEDES_MS, WEEK_MS } from "./weeds";

describe("how overgrown a workshop is by the time it sat idle", () => {
  test("none until 2 weeks, full at 4, and in between a steady climb", () => {
    expect(overgrowth(0)).toBe(0);
    expect(overgrowth(1.9 * WEEK_MS)).toBe(0);
    expect(overgrowth(2 * WEEK_MS)).toBe(0);
    expect(overgrowth(3 * WEEK_MS)).toBe(0.5);
    expect(overgrowth(4 * WEEK_MS)).toBe(1);
    expect(overgrowth(9 * WEEK_MS)).toBe(1);
  });

  test("a clock that went back never overgrows", () => {
    expect(overgrowth(-WEEK_MS)).toBe(0);
  });
});

describe("a workshop's cover at a given moment", () => {
  const NOW = 1_800_000_000_000;
  const idle = (weeks: number) => NOW - weeks * WEEK_MS;

  test("a workshop with no record is clear: nothing is guessed about what was not seen", () => {
    expect(coverOf(NOW, undefined, undefined)).toBe(0);
  });

  test("follows the last activity: clear at 2 weeks, half at 3, full at 4", () => {
    expect([0, 2, 3, 4, 6].map((weeks) => coverOf(NOW, idle(weeks), undefined))).toEqual([0, 0, 0.5, 1, 1]);
  });

  test("recedes over days once activity returns, from the cover it had", () => {
    const receding = { from: 1, at: NOW - RECEDES_MS / 3 };
    const [none, third, whole] = [0, 1 / 3, 1].map((k) => coverOf(NOW + k * RECEDES_MS, NOW, { from: 1, at: NOW }));
    expect(none).toBe(1);
    expect(third).toBeCloseTo(2 / 3, 10);
    expect(whole).toBe(0);
    expect(coverOf(NOW, NOW - RECEDES_MS / 3, receding)).toBeCloseTo(2 / 3, 10);
  });

  test("recedes only as far as it grew: a lighter cover starts lower and still ends clear", () => {
    expect(coverOf(NOW, NOW, { from: 0.4, at: NOW })).toBeCloseTo(0.4, 10);
    expect(coverOf(NOW + RECEDES_MS, NOW, { from: 0.4, at: NOW })).toBe(0);
  });

  test("whichever is higher shows, so a workshop idle again does not hide behind an old recession", () => {
    expect(coverOf(NOW, idle(4), { from: 0.2, at: NOW - 100 * RECEDES_MS })).toBe(1);
  });
});
