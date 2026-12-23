import { describe, expect, test } from "bun:test";
import type { Sheet } from "../../model/sheet";
import { buildVillage, type Village } from "../../model/village";
import { onPier } from "./ambient";
import { crossingsOf, onCrossing, riverOf } from "./crossings";
import { islandRadius } from "./layout";
import { riverReedsOf } from "./paintriver";
import { BANK } from "./river";
import { piersOf } from "./sites";

function city(n: number): Village {
  const sheet: Sheet = new Map();
  const counts: Record<string, number> = {};
  for (let i = 0; i < n; i++) {
    const name = `proj-${String(i).padStart(2, "0")}`;
    sheet.set(name, { forge: false, repo: `o/${name}` });
    counts[`o/${name}`] = 300;
  }
  const sessions = [...sheet.keys()].map((project, i) => ({ id: `s${i}`, project }));
  return buildVillage({ sessions }, { sheet, slots: {}, commits: counts, outside: new Set() });
}

const villages = [3, 6, 15, 25, 40, 60, 90].map(city);

describe("the river's reeds", () => {
  test("they root along its banks, off every crossing and pier, and never past the island", () => {
    for (const village of villages) {
      const river = riverOf(village);
      const reeds = riverReedsOf(village).flatMap((s) => s.reeds);
      expect(reeds.length).toBeGreaterThan(40);
      for (const { p } of reeds) {
        expect(Math.abs(river.gap(p))).toBeLessThan(BANK);
        expect(Math.max(Math.abs(p.x), Math.abs(p.y))).toBeLessThan(islandRadius(village));
        expect(onCrossing(crossingsOf(village), p)).toBe(false);
        expect(piersOf(village).some((pier) => onPier(pier, p))).toBe(false);
      }
    }
  });

  test("a village hands out one plan, so a still reed bed keeps its drawing", () => {
    const village = city(9);
    expect(riverReedsOf(village)).toBe(riverReedsOf({ ...village }));
  });
});
