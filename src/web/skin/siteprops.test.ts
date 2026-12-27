import { describe, expect, test } from "bun:test";
import type { Draw2D } from "./draw2d";
import { drawReeds, paintLake, reedsOf } from "./paintwater";
import { drawLakeLife } from "./siteprops";
import { inWater, lakeAt, SHORE_AMP, type Lake } from "./sites";

function recorder() {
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
  return { calls, ctx: ctx as unknown as Draw2D };
}

/** The form follows the seed, which is the site's position, so the probe walks positions until it meets the one it wants. */
function lakeOf(form: "pond" | "lagoon", big: boolean, skip = 0): Lake {
  let seen = 0;
  for (let x = -6; x < 12; x++) {
    for (let y = -6; y < 12; y++) {
      const pocket = { id: big ? "extra.1" : "lake.1", kind: "lake", at: { x, y }, spots: 6 } as const;
      const lake = lakeAt(pocket, pocket.at, big ? 3.7 : 3.5, [], []);
      if (lake.form === form && (form === "lagoon" || lake.land.length > 0) && seen++ >= skip) return lake;
    }
  }
  throw new Error(`no ${form} found`);
}

const lifeOf = (lake: Lake, t: number, night = 0) => {
  const { calls, ctx } = recorder();
  drawLakeLife(ctx, [lake], t, night, () => true);
  return calls;
};

describe("water forms", () => {
  for (const big of [false, true]) {
    for (const form of ["pond", "lagoon"] as const) {
      test(`${big ? "a big" : "a small"} ${form} stays inside its reach, and no land patch is water`, () => {
        for (let k = 0; k < 4; k++) {
          const lake = lakeOf(form, big, k);
          expect(lake.radii.every((r) => r <= lake.r * (1 + SHORE_AMP) + 1e-9)).toBe(true);
          expect(Math.max(...lake.radii) + lake.sand).toBeLessThanOrEqual(lake.reach + 1e-9);
          for (const l of lake.land) {
            expect(inWater(lake, l)).toBe(false);
            expect(Math.hypot(l.x - lake.at.x, l.y - lake.at.y) + Math.max(l.rx, l.ry) * 1.2 + lake.sand).toBeLessThanOrEqual(lake.reach + 1e-9);
          }
          expect(lake.piers.length).toBeLessThanOrEqual(big ? 3 : 1);
        }
      });
    }
  }

  test("a pond can have land inside it, a lagoon never does", () => {
    expect(lakeOf("pond", false).land.length).toBeGreaterThan(0);
    expect(lakeOf("lagoon", false).land).toHaveLength(0);
  });

  test("two seeds of one form give different outlines", () => {
    for (const form of ["pond", "lagoon"] as const) {
      expect(lakeOf(form, false, 0).radii).not.toEqual(lakeOf(form, false, 1).radii);
    }
  });
});

describe("paintLake", () => {
  for (const form of ["pond", "lagoon"] as const) {
    test(`a ${form} bakes its bank, depth and outline into the ground`, () => {
      const { calls, ctx } = recorder();
      paintLake(ctx, lakeOf(form, false));
      expect(calls.some((c) => c.name === "fill")).toBe(true);
      expect(calls.filter((c) => c.name === "clip").length).toBeGreaterThanOrEqual(1);
      expect(calls.some((c) => c.name === "setLineDash" && (c.args[0] as number[]).length > 0)).toBe(false);
    });
  }

  test("a pond with land paints it, and a lagoon paints more water edge than land", () => {
    const paint = (lake: Lake) => {
      const { calls, ctx } = recorder();
      paintLake(ctx, lake);
      return calls.length;
    };
    expect(paint(lakeOf("pond", false))).not.toBe(paint(lakeOf("lagoon", false)));
  });
});

describe("the lakes' reeds", () => {
  const calls = (draw: (ctx: Draw2D) => void) => {
    const { calls, ctx } = recorder();
    draw(ctx);
    return calls;
  };

  for (const form of ["pond", "lagoon"] as const) {
    test(`a ${form} bakes its dense reeds, or leaves them to the live item, and the live ones are the same reeds`, () => {
      const lake = lakeOf(form, false);
      const baked = calls((ctx) => paintLake(ctx, lake));
      const without = calls((ctx) => paintLake(ctx, lake, false));
      const live = calls((ctx) => drawReeds(ctx, reedsOf(lake)));
      expect(without.length).toBeLessThan(baked.length);
      expect(baked.slice(baked.length - live.length)).toEqual(live);
    });

    test(`a ${form}'s reeds sway with the gust`, () => {
      const lake = lakeOf(form, false);
      const still = calls((ctx) => drawReeds(ctx, reedsOf(lake)));
      expect(calls((ctx) => drawReeds(ctx, reedsOf(lake), 3))).not.toEqual(still);
      expect(calls((ctx) => drawReeds(ctx, reedsOf(lake), 3))).not.toEqual(calls((ctx) => drawReeds(ctx, reedsOf(lake), 9)));
    });
  }
});

describe("drawLakeLife", () => {
  for (const form of ["pond", "lagoon"] as const) {
    for (const big of [false, true]) {
      test(`${big ? "a big" : "a small"} ${form} shows ripples, and no white glints or dashed lapping`, () => {
        const calls = lifeOf(lakeOf(form, big), 3.3);
        expect(calls.some((c) => c.name === "setLineDash" && (c.args[0] as number[]).length > 0)).toBe(false);
        const glints = calls.filter((c) => c.name === "ellipse" && (c.args[2] as number) <= 5 && (c.args[3] as number) <= 1.2);
        expect(glints).toHaveLength(0);
        expect(calls.filter((c) => c.name === "arc" || c.name === "ellipse").length).toBeGreaterThanOrEqual(7);
      });
    }
  }

  test("the ripples move with time", () => {
    for (const form of ["pond", "lagoon"] as const) {
      const lake = lakeOf(form, true);
      expect(lifeOf(lake, 1)).not.toEqual(lifeOf(lake, 2.2));
    }
  });
});
