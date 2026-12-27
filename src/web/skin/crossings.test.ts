import { describe, expect, test } from "bun:test";
import { seeded } from "../../model/scatter";
import type { Sheet } from "../../model/sheet";
import { buildVillage, type Village } from "../../model/village";
import { crossingsOf, dryWay, onCrossing, riverOf, sideOf, wetRuns } from "./crossings";
import { iso } from "./iso";
import { roadsOf, type Spot } from "./roads";
import { sitesOf, type Block } from "./sites";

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

describe("crossings", () => {
  test("every road that meets the river crosses it on a bridge", () => {
    for (const village of villages) {
      const river = riverOf(village);
      const bridges = crossingsOf(village).filter((c) => c.kind === "bridge");
      const { avenue, lanes } = roadsOf(village);
      for (const road of [avenue, ...lanes]) {
        for (const run of wetRuns(river, road)) for (const p of run) expect(onCrossing(bridges, p)).toBe(true);
      }
    }
  });

  test("every village can cross, and each crossing lands dry on both banks", () => {
    for (const village of villages) {
      const river = riverOf(village);
      const crossings = crossingsOf(village);
      expect(crossings.length).toBeGreaterThan(0);
      for (const c of crossings) {
        expect(river.gap(c.a)).toBeGreaterThan(0);
        expect(river.gap(c.b)).toBeGreaterThan(0);
        if (c.same) continue;
        expect(sideOf(river.line, c.a)).toBe(-1);
        expect(sideOf(river.line, c.b)).toBe(1);
      }
    }
  });

  test("a walk between two dry spots only meets water on a crossing", () => {
    for (const village of villages) {
      const river = riverOf(village);
      const crossings = crossingsOf(village);
      const rnd = seeded(village.world * 97 + 5);
      const inland = river.line.filter((p) => Math.abs(p.y) < 40);
      const dry = (): Spot => {
        for (;;) {
          const by = inland[Math.floor(rnd() * inland.length)]!;
          const p = { x: by.x + (rnd() - 0.5) * 16, y: by.y + (rnd() - 0.5) * 16 };
          if (river.gap(p) > 0.3) return p;
        }
      };
      for (let k = 0; k < 60; k++) {
        const [a, b] = [dry(), dry()];
        const way = [a, ...dryWay(river, crossings, a, b), b];
        for (let i = 1; i < way.length; i++) {
          const [p, q] = [way[i - 1]!, way[i]!];
          for (let t = 0; t <= 1; t += 0.1) {
            const at = { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
            if (river.gap(at) < 0 && !onCrossing(crossings, at, 0.1)) throw new Error(`world ${village.world}: wet at ${JSON.stringify(at)} from ${JSON.stringify(a)} to ${JSON.stringify(b)}`);
          }
        }
      }
    }
  });

  test("no ford lies behind the rocks of a quarry or a mine", () => {
    const covers = ({ x, y, w, d, h }: Block, [px, py]: readonly [number, number]) => {
      const [left, right] = [iso(x, y + d)[0], iso(x + w, y)[0]];
      return px > left && px < right && py > iso(x, y)[1] - h && py < iso(x + w, y + d)[1];
    };
    for (const village of villages) {
      const rocks = [...sitesOf(village).values()].flatMap((s) => (s.kind === "quarry" ? [s.mine, ...s.chunks] : []));
      for (const { kind, a, b } of crossingsOf(village)) {
        if (kind !== "ford") continue;
        for (let t = 0; t <= 1; t += 0.1) {
          const at = iso(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
          if (rocks.some((rock) => covers(rock, at))) throw new Error(`world ${village.world}: ford at ${JSON.stringify(a)} is behind rocks`);
        }
      }
    }
  });
});
