import { describe, expect, test } from "bun:test";
import { parseBoard } from "../../model/board";
import { buildVillage, NO_SOURCES, type Village } from "../../model/village";
import type { Pt } from "./iso";
import { islandRadius, keepClear } from "./layout";
import { sceneryPlan } from "./props";
import { groundFeatures } from "./roads";
import type { Draw2D } from "./draw2d";
import { forestPlan, treeBody, treeShade } from "./terrain";

const village = (n: number): Village =>
  buildVillage(parseBoard({ sessions: Array.from({ length: n }, (_, i) => ({ id: `s${i}`, project: `proj-${String(i).padStart(2, "0")}` })) })!, NO_SOURCES);

function gap(x: number, y: number, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / len));
  return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
}

describe("the forest", () => {
  for (const n of [12, 40]) {
    test(`grows thick on inland ground far from the village of ${n}, past an open meadow, with every field beside a road and no tree on one`, () => {
      const v = village(n);
      const R = islandRadius(v);
      const { roads, sites } = groundFeatures(v);
      const fields = sceneryPlan(R, keepClear(v), roads, sites, v.workshops.length).filter((s) => s.kind === "field");
      const trees = forestPlan(R, v, fields);
      const boxes = keepClear(v);
      const reach = (x: number, y: number) =>
        Math.min(
          ...roads.map(([a, b]) => gap(x, y, a, b)),
          ...sites.map((s) => Math.hypot(s[0] - x, s[1] - y)),
          ...boxes.map((b) => Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.y0 - y, 0, y - b.y1))),
          ...fields.map((f) => Math.hypot(f.x - x, f.y - y) - 1.6),
        );
      expect(fields).toHaveLength(Math.min(8, 2 + Math.floor(n / 3)));
      for (const f of fields) expect(Math.min(...roads.map(([a, b]) => gap(f.x, f.y, a, b)))).toBeLessThan(11);
      for (const f of fields) for (const t of trees) expect(Math.hypot(t.x - f.x, t.y - f.y)).toBeGreaterThan(2);
      const inland = (x: number, y: number) => Math.max(Math.abs(x), Math.abs(y)) < R - 5;
      let far = 0;
      for (let x = -R + 1.5; x < R - 1.5; x += 1) for (let y = -R + 1.5; y < R - 1.5; y += 1) if (inland(x, y) && reach(x, y) > 8) far++;
      const farTrees = trees.filter((t) => inland(t.x, t.y) && reach(t.x, t.y) > 8).length;
      expect(far).toBeGreaterThan(30);
      expect(farTrees / far).toBeGreaterThan(0.2);
      let meadow = 0;
      for (let x = -R + 1.5; x < R - 1.5; x += 1) for (let y = -R + 1.5; y < R - 1.5; y += 1) if (reach(x, y) < 5.5) meadow++;
      const meadowTrees = trees.filter((t) => reach(t.x, t.y) < 5.5).length;
      expect(meadowTrees / meadow).toBeLessThan(0.05);
    });
  }
});

describe("a tree's form", () => {
  const calls = (kind: number, x = 3, y = 2) => {
    const log: { op: string; fill?: string }[] = [];
    let fill = "";
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (_, key: string) => (key === "fillStyle" ? fill : () => void log.push({ op: key, fill })),
      set: (_, key, value) => {
        if (key === "fillStyle") fill = String(value);
        return true;
      },
    });
    const tree = { x, y, size: 1, kind };
    treeShade(ctx as unknown as Draw2D, tree);
    treeBody(ctx as unknown as Draw2D, tree);
    return log;
  };
  const filled = (log: { op: string }[], op: string) => log.filter((c) => c.op === op).length;

  test("an oak is a ground shadow and seven blobs, each shaded and lit", () => {
    expect(filled(calls(1), "ellipse")).toBe(1 + 7 * 3 + (calls(1).filter((c) => c.fill === "#f29bb5" && c.op === "ellipse").length));
  });

  test("a pine is four tiers, each with a shade facet", () => {
    const log = calls(0);
    expect(filled(log, "ellipse")).toBe(1);
    expect(log.filter((c) => c.op === "fill" && c.fill === "rgba(0,0,0,.14)")).toHaveLength(4);
  });

  test("every shape is filled with a colour, on either side of the origin", () => {
    for (const kind of [0, 1]) for (const [x, y] of [[-9, -4], [-3, 7], [6, -8], [5, 5]]) expect(calls(kind, x!, y!).every((c) => c.op !== "fill" || /^(#|rgba)/.test(c.fill ?? ""))).toBe(true);
  });

  test("blossoms come only to some oaks, and four at a time", () => {
    const blossoms = Array.from({ length: 40 }, (_, i) => calls(1, i * 1.7, i * 0.9).filter((c) => c.op === "fill" && c.fill === "#f29bb5").length);
    expect(new Set(blossoms)).toEqual(new Set([0, 4]));
  });
});
