import { describe, expect, test } from "bun:test";
import type { Draw2D } from "./draw2d";
import { iso } from "./iso";
import { beastAt, type Beast, type PoseKind, type Species } from "./wildlife";
import { paintBeast } from "./wildpaint";

function numbersOf(paint: (ctx: Draw2D) => void): number[] {
  const numbers: number[] = [];
  const ctx = new Proxy({}, {
    get: () => (...args: unknown[]) => void numbers.push(...args.flat(3).filter((a) => typeof a === "number")),
    set: () => true,
  });
  paint(ctx as unknown as Draw2D);
  return numbers;
}

describe("game to the north and west, whose seeds are negative", () => {
  for (const sp of ["stag", "doe", "fawn", "boar", "hare"] as const satisfies readonly Species[]) {
    test(`a ${sp} is drawn whole in every pose it takes`, () => {
      const taken = new Set<PoseKind>();
      const grazes = new Set<number>();
      const broken = new Set<string>();
      for (const seed of [-1, -37.4, -260, -1013.7]) {
        const beast: Beast = { sp, hx: -20, hy: -14, reach: 2, seed };
        for (let t = 0; t < 120; t += 0.25) {
          const { x, y, heading, pose } = beastAt(beast, t);
          taken.add(pose.kind);
          if (pose.kind === "graze") grazes.add(pose.step);
          const numbers = numbersOf((ctx) => paintBeast(ctx, sp, iso(x, y), heading, pose));
          expect(numbers.length).toBeGreaterThan(0);
          if (!numbers.every(Number.isFinite)) broken.add(`${pose.kind} ${pose.step}`);
        }
      }
      expect([...broken]).toEqual([]);
      expect([...taken].sort()).toEqual(["alert", "graze", "stand", "walk"]);
      expect([...grazes].sort()).toEqual([0, 1, 2, 3]);
    });
  }
});
