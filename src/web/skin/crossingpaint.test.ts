import { describe, expect, test } from "bun:test";
import type { Sheet } from "../../model/sheet";
import { buildVillage, type Village } from "../../model/village";
import { crossingOps } from "./crossingpaint";
import { crossingsOf, onCrossing, riverOf } from "./crossings";
import { TH, TW, type Pt } from "./iso";
import { drawWornPaths, wornPaths } from "./wear";
import type { Draw2D } from "./draw2d";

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

describe("the river's bridges", () => {
  test("their shadow falls on the water alone, never on the road at a landing", () => {
    for (const village of [6, 15, 25, 40, 60].map(city)) {
      const bridges = crossingsOf(village).filter((c) => c.kind === "bridge");
      const shadows = crossingOps(village, false)
        .flatMap((op) => (op.op === "poly" && op.fill.startsWith("rgba(15,35,55") ? op.polys : []))
        .flatMap((poly) => poly.map(tileOf))
        .filter((p) => onCrossing(bridges, p, 0.4));
      expect(shadows.length).toBeGreaterThan(0);
      for (const p of shadows) expect(riverOf(village).gap(p)).toBeLessThan(0.06);
    }
  });

  test("a worn path is painted under their planks, near and far", () => {
    const bare = [15, 25, 40, 60].map(city).find((v) => crossingsOf(v).filter((c) => c.kind === "bridge").length > 1)!;
    const village: Village = { ...bare, memory: { wear: Object.fromEntries(bare.workshops.map((w) => [w.project, 1])) } } as Village;
    for (const lod of [false, true]) {
      const planks = crossingOps(village, lod).flatMap((op) => (op.op === "poly" && op.fill.startsWith("#8a6440") ? [op.polys.length] : []));
      const fills: string[] = [];
      const ctx = new Proxy({ fill: () => {} } as Record<string, unknown>, {
        get: (own, key: string) => (key in own ? own[key] : () => {}),
        set: (own, key: string, value) => {
          if (key === "fillStyle") fills.push(String(value));
          own[key] = value;
          return true;
        },
      });
      drawWornPaths(ctx as unknown as Draw2D, wornPaths(village), lod);
      expect(planks.length).toBeGreaterThan(0);
      const lastEarth = fills.findLastIndex((f) => f.startsWith("rgba(163,130,80") || f.startsWith("rgba(219,193,139"));
      expect(lastEarth).toBeGreaterThan(-1);
      expect(fills.lastIndexOf("#8a6440")).toBeGreaterThan(lastEarth);
    }
  });
});
