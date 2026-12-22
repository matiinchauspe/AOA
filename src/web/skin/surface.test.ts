import { describe, expect, test } from "bun:test";
import { iso } from "./iso";
import { pave } from "./surface";

describe("pave", () => {
  const stones = (runs: number[][]) => runs.flatMap((run) => Array.from({ length: run.length / 2 }, (_, i): [number, number] => [run[i * 2]!, run[i * 2 + 1]!]));

  test("lays one stone per cell", () => {
    expect(stones(pave(0, 0, 5, 5)).length).toBe(20 * 20);
  });

  test("keeps every stone inside the rectangle it paves", () => {
    const corners = [iso(-2.5, -2.5), iso(2.5, -2.5), iso(2.5, 2.5), iso(-2.5, 2.5)];
    const xs = corners.map((c) => c[0]);
    const ys = corners.map((c) => c[1]);
    for (const [x, y] of stones(pave(-2.5, -2.5, 5, 5))) {
      expect(x).toBeGreaterThanOrEqual(Math.min(...xs));
      expect(x).toBeLessThanOrEqual(Math.max(...xs));
      expect(y).toBeGreaterThanOrEqual(Math.min(...ys));
      expect(y).toBeLessThanOrEqual(Math.max(...ys));
    }
  });

  test("is the same on every build", () => {
    expect(pave(-2.5, -2.5, 5, 5)).toEqual(pave(-2.5, -2.5, 5, 5));
  });
});
