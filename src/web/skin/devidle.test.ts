import { describe, expect, test } from "bun:test";
import type { Village } from "../../model/village";
import { coverOf, RECEDES_MS } from "../../model/weeds";
import { parseIdle, withIdle } from "./devidle";

const NOW = 1_800_000_000_000;
const village = { workshops: [{ project: "alpha" }, { project: "beta" }, { project: "gamma" }], memory: { wear: { alpha: 0.4 }, lastActive: { alpha: NOW - 1000 } } } as unknown as Village;
const coverAt = (v: Village, project: string, now = NOW) => coverOf(now, v.memory?.lastActive[project], v.memory?.receding?.[project]);

describe("the idle dev override", () => {
  test("reads project:weeks pairs, and * for every workshop", () => {
    expect(parseIdle("?idle=alpha:3,beta:0.5")).toEqual({ idle: { alpha: 3, beta: 0.5 }, recede: {} });
    expect(parseIdle("?idle=*:4&recede=alpha:1")).toEqual({ idle: { "*": 4 }, recede: { alpha: 1 } });
  });

  test("ignores what does not parse, and an absent override is no override", () => {
    expect(parseIdle("")).toBeUndefined();
    expect(parseIdle("?idle=alpha:lots,:3,beta,gamma:-2")).toBeUndefined();
  });

  test("sets a workshop's idle weeks, the rest of the village left as it was", () => {
    const set = withIdle(village, parseIdle("?idle=alpha:3,beta:4")!, NOW);
    expect(coverAt(set, "alpha")).toBe(0.5);
    expect(coverAt(set, "beta")).toBe(1);
    expect(coverAt(set, "gamma")).toBe(0);
    expect(set.memory!.wear).toEqual({ alpha: 0.4 });
  });

  test("a named workshop beats *", () => {
    const set = withIdle(village, parseIdle("?idle=*:4,alpha:0")!, NOW);
    expect([coverAt(set, "alpha"), coverAt(set, "beta"), coverAt(set, "gamma")]).toEqual([0, 1, 1]);
  });

  test("shows a workshop whose activity came back that many days ago, weeds receding from full", () => {
    const set = withIdle(village, parseIdle("?recede=alpha:1")!, NOW);
    expect(coverAt(set, "alpha")).toBeCloseTo(1 - 86_400_000 / RECEDES_MS, 10);
    expect(coverAt(set, "alpha", NOW + RECEDES_MS)).toBe(0);
  });

  test("leaves a village with no override untouched", () => {
    expect(withIdle(village, undefined, NOW)).toBe(village);
  });
});
