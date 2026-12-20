import { describe, expect, test } from "bun:test";
import { dustPuffs } from "./dust";
import type { Track } from "./walks";

const track: Track = { path: [{ x: 0, y: 0 }, { x: 10, y: 0 }], start: 1000, duration: 4000 };

describe("dustPuffs", () => {
  test("a walker kicks up a few puffs that rise, widen and fade as they age", () => {
    const puffs = dustPuffs(track, 2500);
    expect(puffs.length).toBeGreaterThan(1);
    expect(puffs.length).toBeLessThanOrEqual(5);
    for (let i = 1; i < puffs.length; i++) {
      expect(puffs[i]!.rise).toBeGreaterThan(puffs[i - 1]!.rise);
      expect(puffs[i]!.r).toBeGreaterThan(puffs[i - 1]!.r);
      expect(puffs[i]!.alpha).toBeLessThan(puffs[i - 1]!.alpha);
    }
  });

  test("puffs stay where the heel was, behind a walker who has moved on", () => {
    const puffs = dustPuffs(track, 2500);
    expect(puffs[0]!.at[0]).toBeGreaterThan(puffs[1]!.at[0]);
  });

  test("nothing before the first step and nothing once the dwarf stands paused", () => {
    expect(dustPuffs(track, 1000)).toHaveLength(1);
    expect(dustPuffs(track, 900)).toHaveLength(0);
    const paused: Track = { ...track, pause: { at: 5, ms: 3000 } };
    expect(dustPuffs(paused, 3000)).toHaveLength(0);
  });

  test("the same time gives the same puffs", () => {
    expect(dustPuffs(track, 3210)).toEqual(dustPuffs(track, 3210));
  });

  test("a gust blows the puffs downwind and leaves them where they rose without one", () => {
    const calm = dustPuffs(track, 2500);
    const blown = dustPuffs(track, 2500, 1);
    expect(dustPuffs(track, 2500, 0)).toEqual(calm);
    blown.forEach((puff, i) => {
      expect(puff.at[0]).toBeGreaterThan(calm[i]!.at[0]);
      expect(puff.at[1]).toBe(calm[i]!.at[1]);
    });
  });
});
