import { describe, expect, test } from "bun:test";
import type { Draw2D } from "./draw2d";
import { drawLakeLife } from "./siteprops";
import type { Lake } from "./sites";

function recorded(big: boolean, t: number, night = 0) {
  const calls: { name: string; args: unknown[] }[] = [];
  const gradient = { addColorStop() {} };
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (target, key) => {
      if (typeof key !== "string") return undefined;
      if (key.startsWith("create")) return () => gradient;
      return (...args: unknown[]) => void calls.push({ name: key, args });
    },
    set: () => true,
  });
  const lake = { kind: "lake", pocket: { id: big ? "extra.1" : "lake.1", at: { x: 2, y: -1 } }, at: { x: 2, y: -1 }, big, r: 3, sand: 0.5, reach: 4, spots: [], piers: [] } as unknown as Lake;
  drawLakeLife(ctx as unknown as Draw2D, [lake], t, night, () => true);
  return calls;
}

describe("drawLakeLife", () => {
  for (const big of [false, true]) {
    test(`${big ? "a big" : "a small"} lake shows waves and ripples, and no white glints or dashed lapping`, () => {
      const calls = recorded(big, 3.3);
      expect(calls.some((c) => c.name === "setLineDash" && (c.args[0] as number[]).length > 0)).toBe(false);
      const glints = calls.filter((c) => c.name === "ellipse" && (c.args[2] as number) <= 5 && (c.args[3] as number) <= 1.2);
      expect(glints).toHaveLength(0);
      expect(calls.filter((c) => c.name === "arc" || c.name === "ellipse").length).toBeGreaterThanOrEqual(7);
    });
  }

  test("the ripples move with time", () => {
    expect(recorded(true, 1)).not.toEqual(recorded(true, 2.2));
  });
});
