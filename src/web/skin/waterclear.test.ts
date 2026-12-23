import { describe, expect, test } from "bun:test";
import type { Sheet } from "../../model/sheet";
import { marketsFor } from "../../model/pockets";
import { buildVillage, type Village } from "../../model/village";
import { ambientPlan, critterAt } from "./ambient";
import { withCamps } from "./camps";
import { crossingsOf, riverOf } from "./crossings";
import { iso } from "./iso";
import { entrance, footprintOf, gateOf, islandRadius } from "./layout";
import { marketProps } from "./market";
import { forgeProps, yardProps, type Foot } from "./props";
import { groundFeatures, postsOf, signpostsOf } from "./roads";
import { fireflySites, keepOffOf, piersOf } from "./sites";
import { crownCovers, sceneryOf, treesOf } from "./terrain";

function city(n: number, commits: number): Village {
  const sheet: Sheet = new Map();
  const counts: Record<string, number> = {};
  for (let i = 0; i < n; i++) {
    const name = `proj-${String(i).padStart(2, "0")}`;
    sheet.set(name, { forge: false, repo: `o/${name}` });
    counts[`o/${name}`] = commits;
  }
  for (const tool of ["yunque", "tenaza"]) sheet.set(tool, { forge: true });
  const sessions = [...sheet.keys()].map((project, i) => ({ id: `s${i}`, project }));
  return buildVillage({ sessions }, { sheet, slots: {}, commits: counts, outside: new Set() });
}

const villages = [3, 6, 15, 25, 40, 60, 90].flatMap((n) => [0, 300, 5000].map((commits) => city(n, commits)));
const SPAN = { field: 1.4, boulder: 0.4, bush: 0.4, stump: 0.3 };

function standing(village: Village): { name: string; foot: Foot }[] {
  const at = (name: string, pad: number) => (p: { x: number; y: number }) => ({ name, foot: { x0: p.x - pad, y0: p.y - pad, x1: p.x + pad, y1: p.y + pad } });
  const keep = withCamps(keepOffOf(village), village);
  const houses = village.workshops.filter((w) => !w.inForge);
  const props = [...houses.flatMap((w) => yardProps(w, keep).map((p) => ({ name: `${w.project}'s yard`, foot: p.foot }))), ...forgeProps(keep).map((p) => ({ name: "forge yard", foot: p.foot })), ...marketProps(marketsFor(village.world), 0, () => true).map((p) => ({ name: "market", foot: p.foot }))];
  return [
    ...postsOf(village).map(at("lamppost", 0.1)),
    ...signpostsOf(village).map(at("signpost", 0.1)),
    ...gateOf(village).lamps.map(at("gate lamp", 0.1)),
    at("entrance", 0.1)(entrance(village)),
    ...treesOf(village).map(at("tree", 0.2)),
    ...sceneryOf(village).map((s) => at(s.kind, SPAN[s.kind])(s)),
    ...props.flatMap(({ name, foot }) => (foot ? [{ name, foot }] : [])),
  ];
}

describe("the water", () => {
  test("nothing stands in it, at any world size", () => {
    for (const village of villages) {
      const { gap } = riverOf(village);
      const wet = standing(village).filter(({ foot: { x0, y0, x1, y1 } }) => {
        if (gap({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 }) > Math.hypot(x1 - x0, y1 - y0)) return false;
        for (let u = 0; u <= 1; u += 0.125) for (let v = 0; v <= 1; v += 0.125) if (gap({ x: x0 + (x1 - x0) * u, y: y0 + (y1 - y0) * v }) <= 0) return true;
        return false;
      });
      expect(wet.map(({ name, foot }) => `world ${village.world}: ${name} at ${foot.x0.toFixed(1)},${foot.y0.toFixed(1)}`)).toEqual([]);
    }
  });

  test("no animal lives by it so close that its walks end in it", () => {
    for (const village of villages) {
      const { gap } = riverOf(village);
      const plan = ambientPlan({
        gap,
        radius: islandRadius(village),
        roads: groundFeatures(village).roads,
        yards: village.workshops.filter((w) => !w.inForge).map((w) => ({ ...footprintOf(w), hall: w.tier === "hall", grown: w.tier !== "cabin", key: w.plot.x * 1.7 + w.plot.y })),
        burrows: sceneryOf(village).filter((s) => s.kind === "bush").map((s) => [s.x, s.y] as const).map(([x, y]) => [x, y]),
        piers: piersOf(village),
        ...fireflySites(village),
      });
      for (const c of plan.critters) for (let t = 0; t < 600; t += 1) expect(gap(critterAt(c, t))).toBeGreaterThan(0);
    }
  });

  test("no tree hides the middle of the river or a ford", () => {
    for (const village of villages) {
      const R = islandRadius(village);
      const { line, gap } = riverOf(village);
      const shown = [...line.filter((p) => Math.max(Math.abs(p.x), Math.abs(p.y)) < R), ...crossingsOf(village).flatMap((c) => (c.kind === "ford" ? [c.a, c.b] : []))].map((p) => iso(p.x, p.y));
      const trees = treesOf(village).filter((t) => gap(t) < 5);
      const hidden = shown.filter((p) => trees.some((t) => crownCovers(t, p)));
      expect(hidden.length / shown.length).toBeLessThan(0.03);
    }
  });
});
