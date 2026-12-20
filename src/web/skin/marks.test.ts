import { describe, expect, test } from "bun:test";
import { contrast } from "./contrast";
import { hslHex, workshopColor } from "./colors";
import type { Pt } from "./iso";
import type { Draw2D } from "./draw2d";
import { drawBanner, drawFlag, hidersOf, MARK_CREAM, MARK_DARK, markScale, waveAt, type Mark, type Occluder, type Wave } from "./marks";

describe("marks", () => {
  test("keep the world's size up close and stop shrinking when zoomed out", () => {
    expect(markScale(2)).toBe(2);
    expect(markScale(0.4)).toBe(markScale(0.12));
    expect(markScale(0.4)).toBeGreaterThan(0.4);
  });

  test("any fill, a derived or a configured one, stands out from one of the two ring inks by 3:1", () => {
    const names = Array.from({ length: 60 }, (_, i) => workshopColor(`project-${i}`));
    const lights = Array.from({ length: 12 }, (_, i) => hslHex(i * 30, 70, 85));
    for (const fill of [...names, ...lights, "#808080", "#ffffff", "#000000", "#3366cc"]) {
      expect(Math.max(contrast(fill, MARK_DARK), contrast(fill, MARK_CREAM))).toBeGreaterThanOrEqual(3);
    }
  });

  test("the two ring inks stand out from each other", () => {
    expect(contrast(MARK_DARK, MARK_CREAM)).toBeGreaterThanOrEqual(7);
  });
});

describe("what stands in front of a mark", () => {
  const square = (x: number, y: number, r: number): Pt[] => [[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]];
  const flag: Mark = { kind: "flag", at: [100, 100], color: "#336699", depth: 5, alpha: 1 };

  test("a building or agent nearer the viewer, across the flag, hides it", () => {
    const front: Occluder = { depth: 6, shapes: [square(110, 85, 20)] };
    expect(hidersOf(flag, 1, [front])).toEqual(front.shapes);
  });

  test("one behind the flag, or its own building at the same depth, hides nothing", () => {
    expect(hidersOf(flag, 1, [{ depth: 4, shapes: [square(110, 85, 20)] }, { depth: 5, shapes: [square(110, 85, 20)] }])).toEqual([]);
  });

  test("one in front but clear of the flag on screen hides nothing", () => {
    expect(hidersOf(flag, 1, [{ depth: 9, shapes: [square(400, 400, 20)] }])).toEqual([]);
  });

  test("the flag's reach grows with its scale", () => {
    const right = { depth: 6, shapes: [square(150, 85, 5)] };
    expect(hidersOf(flag, 1, [right])).toEqual([]);
    expect(hidersOf(flag, 2.4, [right])).toEqual(right.shapes);
  });
});

describe("a blown mark", () => {
  /** The points each path of the mark visits, in the order drawn. */
  function pathsOf(draw: (ctx: Draw2D) => void): Pt[][] {
    const paths: Pt[][] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (target, key) => {
        if (key === "beginPath") return () => void paths.push([]);
        if (key === "moveTo" || key === "lineTo") return (x: number, y: number) => void paths.at(-1)!.push([x, y]);
        if (key === "quadraticCurveTo") return (_cx: number, _cy: number, x: number, y: number) => void paths.at(-1)!.push([x, y]);
        return key in target ? target[key as string] : () => {};
      },
      set: (target, key, value) => {
        target[key as string] = value;
        return true;
      },
    });
    draw(ctx as unknown as Draw2D);
    return paths;
  }
  const cloth = (draw: (ctx: Draw2D) => void) => pathsOf(draw)[1]!;
  const flagAt = (wave?: Wave) => cloth((ctx) => drawFlag(ctx, [100, 100], "#336699", 1, wave));
  const bannerAt = (wave?: Wave) => cloth((ctx) => drawBanner(ctx, [100, 100], "#336699", 1, wave));
  const gusty: Wave = { phase: 1, gust: 1 };

  test("a flag keeps its pole and the cloth's hoist where they were, whatever the wind does", () => {
    const rest = flagAt();
    for (const wave of [gusty, { phase: 2.7, gust: 1.2 }, { phase: 0, gust: 0.1 }]) {
      const blown = flagAt(wave);
      expect(blown[0]).toEqual(rest[0]!);
      expect(blown.at(-1)).toEqual(rest.at(-1)!);
    }
  });

  test("a flag's cloth ripples: its crest sits further along the cloth as the phase advances", () => {
    const crest = (phase: number) => {
      const cloth = flagAt({ phase, gust: 1 }).slice(1, 9);
      return cloth.reduce((best, p, i) => (p[1] < cloth[best]![1] ? i : best), 0);
    };
    const crests = Array.from({ length: 12 }, (_, i) => crest(i * 0.5));
    expect(new Set(crests).size).toBeGreaterThan(2);
  });

  test("a harder gust throws the free edge further than a calm one", () => {
    const reach = (gust: number) => {
      const heights = Array.from({ length: 40 }, (_, i) => flagAt({ phase: i * 0.3, gust }).at(8)![1]);
      return Math.max(...heights) - Math.min(...heights);
    };
    expect(reach(1.2)).toBeGreaterThan(reach(0.4) * 2);
  });

  test("a banner keeps its hoist and ripples at its tip", () => {
    const rest = bannerAt();
    const blown = bannerAt(gusty);
    expect(blown[0]).toEqual(rest[0]!);
    expect(blown.at(-1)![1]).toBeCloseTo(rest.at(-1)![1], 6);
    expect(Math.abs(blown.at(4)![1] - rest.at(1)![1])).toBeGreaterThan(0.5);
  });

  test("a mark drawn without a wave is the calm cloth it always was", () => {
    expect(flagAt()).toHaveLength(4);
    expect(bannerAt()).toHaveLength(3);
  });

  test("the ripple at one moment is the same wherever it is asked, and differs between buildings", () => {
    expect(waveAt(3, 5)).toEqual(waveAt(3, 5));
    expect(waveAt(3, 5)).not.toEqual(waveAt(3, 11));
  });
});
