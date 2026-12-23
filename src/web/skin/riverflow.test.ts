import { describe, expect, test } from "bun:test";
import type { Sheet } from "../../model/sheet";
import { buildVillage, type Village } from "../../model/village";
import { crossingsOf, flowAt, nearestReach, onCrossing, riverOf } from "./crossings";
import { iso, TH, TW, type Pt } from "./iso";
import { islandRadius } from "./layout";
import { rippleAt, riverFlowOf, streakAt } from "./riverflow";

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

const tileOf = ([x, y]: Pt) => ({ x: y / TH + x / TW, y: y / TH - x / TW });
const CLOCK = 1_797_000_000;

describe("the river's current", () => {
  for (const n of [3, 15, 40]) {
    const village = city(n);
    const { line, gap } = riverOf(village);
    const R = islandRadius(village);

    test(`in a village of ${n}, every streak runs downstream, fast enough to see`, () => {
      let seen = 0;
      let travelled = 0;
      for (const flow of riverFlowOf(village)) {
        flow.streaks.forEach((streak) => {
          const [then, now] = [streakAt(flow, streak, CLOCK), streakAt(flow, streak, CLOCK + 0.1)];
          if (!then || !now || then.cycle !== now.cycle) return;
          const [a, b] = [tileOf(then.head), tileOf(now.head)];
          const current = flowAt(line, nearestReach(line, a));
          expect((b.x - a.x) * current.x + (b.y - a.y) * current.y).toBeGreaterThan(0);
          travelled += Math.hypot(now.head[0] - then.head[0], now.head[1] - then.head[1]);
          seen++;
        });
      }
      expect(seen).toBeGreaterThan(100);
      // A screen pixel per tile pixel at zoom 1: a second moves a streak about its own length.
      expect((travelled / seen) * 10).toBeGreaterThan(18);
    });

    test(`in a village of ${n}, it stays in the water, off the island's edge and off every deck and ford`, () => {
      const crossings = crossingsOf(village);
      const points = [0, 1.3, 2.9, 7.7].flatMap((s) =>
        riverFlowOf(village).flatMap((flow) => [
          ...flow.streaks.flatMap((streak) => streakAt(flow, streak, CLOCK + s)?.line ?? []),
          ...flow.ripples.flatMap((ripple) => rippleAt(flow, ripple, CLOCK + s)?.at ?? []).reduce<Pt[]>((all, v, i, flat) => (i % 2 ? [...all, [flat[i - 1]!, v]] : all), []),
        ]),
      );
      expect(points.length).toBeGreaterThan(300);
      for (const p of points.map(tileOf)) {
        expect(gap(p)).toBeLessThan(0);
        expect(Math.max(Math.abs(p.x), Math.abs(p.y))).toBeLessThan(R);
        expect(onCrossing(crossings, p)).toBe(false);
      }
    });
  }

  test("a stretch tells how far its water reaches, so no streak vanishes inside the view", () => {
    for (const flow of riverFlowOf(city(15))) {
      const near = ([x, y]: Pt) => flow.reach.some(([u, v]) => Math.hypot(x - u, y - v) < 100);
      for (const s of [0, 1, 2, 3]) for (const streak of flow.streaks) expect((streakAt(flow, streak, CLOCK + s)?.line ?? []).every(near)).toBe(true);
    }
  });

  test("the same instant draws the same water", () => {
    const village = city(15);
    expect(riverFlowOf(village)).toBe(riverFlowOf({ ...village }));
    const flow = riverFlowOf(village)[2]!;
    expect(streakAt(flow, flow.streaks[0]!, 12.5)).toEqual(streakAt(flow, flow.streaks[0]!, 12.5));
    expect(iso(0, 0)).toEqual([0, 0]);
  });
});
