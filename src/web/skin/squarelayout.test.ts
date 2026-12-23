import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { parseBoard } from "../../model/board";
import { buildVillage, NO_SOURCES, type Village } from "../../model/village";
import type { Draw2D } from "./draw2d";
import { iso } from "./iso";
import { headsOf } from "./lamppost";
import { forgeStandingSpot, lanterns, OVEN, SELLER_AT, STALL, squareSpot } from "./layout";
import { BOARD_AT, KEPT_IN_SIGHT, plazaProps, ROPE_SAG, ROPES, squareGlows } from "./plaza";
import { roadsOf } from "./roads";
import { onPaving, squareOutline } from "./squarepaving";
import { noticeBoard, ropeLanterns } from "./squarethings";
import { surfaceOps } from "./surface";
import { drawWornPaths, wornPaths } from "./wear";
import { skirtFountain } from "./walks";

const village = (n: number): Village =>
  buildVillage(parseBoard({ sessions: Array.from({ length: n }, (_, i) => ({ id: `s${i}`, project: `proj-${String(i).padStart(2, "0")}` })) })!, NO_SOURCES);

const fingerprint = (v: Village) => {
  const { avenue, lanes, footpaths, grass } = roadsOf(v);
  const text = JSON.stringify({ avenue, lanes, footpaths, grass }, (_, value) => (typeof value === "number" ? value.toFixed(3) : value));
  return createHash("sha1").update(text).digest("hex").slice(0, 12);
};

describe("the Town Square layout", () => {
  test("the square's furniture can move without moving a single road", () => {
    expect([1, 10, 20, 40].map((n) => fingerprint(village(n)))).toEqual(["f1b9c8fcd9cd", "060cf1930c19", "8236c3a6c881", "7b84918b281e"]);
  });

  test("no lane crosses the stall, its seller or the oven, and no walk into the Square crosses the furniture", () => {
    const boxes = [
      { x0: STALL.x, y0: STALL.y, x1: STALL.x + STALL.w, y1: STALL.y + STALL.d },
      { x0: OVEN.x, y0: OVEN.y, x1: OVEN.x + OVEN.w, y1: OVEN.y + OVEN.d },
      { x0: SELLER_AT.x - 0.25, y0: SELLER_AT.y - 0.25, x1: SELLER_AT.x + 0.25, y1: SELLER_AT.y + 0.25 },
    ];
    // Poles and ropes are left out: the Forge's way to the rows leaves no other room for them.
    const furniture = plazaProps(0).flatMap((prop, i) => (i > 0 && prop.foot && prop.foot.x1 - prop.foot.x0 > 0.3 ? [prop.foot] : []));
    const crossed: string[] = [];
    const check = (path: readonly { x: number; y: number }[], solid: typeof boxes, what: string) => {
      for (let i = 1; i < path.length; i++) {
        const [a, b] = [path[i - 1]!, path[i]!];
        const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.05));
        for (let k = 0; k <= steps; k++) {
          const at = { x: a.x + ((b.x - a.x) * k) / steps, y: a.y + ((b.y - a.y) * k) / steps };
          if (solid.some((r) => at.x > r.x0 && at.x < r.x1 && at.y > r.y0 && at.y < r.y1)) return void crossed.push(`${what} at ${at.x.toFixed(2)},${at.y.toFixed(2)}`);
        }
      }
    };
    for (const n of [1, 5, 10, 18, 20, 30, 40, 60]) {
      const roads = roadsOf(village(n));
      for (const path of [roads.avenue, ...roads.lanes, ...roads.footpaths]) check(path, boxes, `road of ${n}`);
      const starts = [...roads.lanes.map((lane) => lane[0]!), ...[0, 1, 2].map((i) => forgeStandingSpot(i, 3, 0))];
      for (const start of starts) {
        for (let spot = 0; spot < 18; spot++) {
          for (const [from, to] of [[start, squareSpot(spot)], [squareSpot(spot), start]] as const) {
            check(skirtFountain(roads.route(from, to), { x: 0, y: 0 }), furniture, `walk of ${n}`);
          }
        }
      }
    }
    expect([...new Set(crossed)]).toEqual([]);
  });
});

describe("the Town Square paving", () => {
  test("lies over the roads and the Forge yard as far as its outline, which roads can read", () => {
    const v = village(10);
    const ops = surfaceOps(v, false);
    const stones = ops.flatMap((op) => (op.op === "poly" ? op.polys : []));
    expect(ops.at(-1)!.op).toBe("poly");
    expect(stones.length).toBeGreaterThan(200);
    const reach = squareOutline.map((p) => Math.hypot(p.x, p.y));
    expect(Math.min(...reach)).toBeGreaterThan(3.9);
    expect(Math.max(...reach)).toBeLessThan(4.6);
    for (const at of [{ x: 0, y: 0 }, STALL, SELLER_AT, { x: OVEN.x + OVEN.w, y: OVEN.y + OVEN.d }, squareSpot(17)]) expect(onPaving(at)).toBe(true);
    expect(surfaceOps(v, false)).toBe(ops);
  });
});

describe("wear around the Town Square", () => {
  test("no earth is bared over the stones: lanes stop at the edge, and the Forge's way shows as polished stone", () => {
    const v = village(20);
    const worn: Village = { ...v, memory: { wear: Object.fromEntries(v.workshops.map((w) => [w.project, 1])), lastActive: {} } };
    const lanes = wornPaths(worn).filter((path) => path.kind === "lane");
    expect(lanes.length).toBeGreaterThan(0);
    for (const { pts } of lanes) for (const [sx, sy] of pts) expect(onPaving({ x: (sx / 32 + sy / 16) / 2, y: (sy / 16 - sx / 32) / 2 })).toBe(false);
    const drawn: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, { get: (held, key) => (key in held ? held[key as string] : () => {}), set: (_, key, value) => (drawn.push(`${String(key)} ${value}`), true) });
    drawWornPaths(ctx as unknown as Draw2D, [{ kind: "footpath", pts: [iso(-4.4, 0), iso(0, 0)], wear: 1 }], false);
    const colours = drawn.filter((line) => line.startsWith("fillStyle") || line.startsWith("strokeStyle"));
    expect(colours.length).toBeGreaterThan(0);
    for (const sand of ["196,170,120", "222,200,150", "240,226,184"]) expect(colours.join()).not.toContain(sand);
  });
});

describe("the Town Square's furniture", () => {
  test("no rope, pennant or lantern hangs across the oven's mouth or the notice board", () => {
    const covered: string[] = [];
    for (const [i, [a, b]] of ROPES.entries()) {
      for (let k = 0; k <= 200; k++) {
        const t = k / 200;
        const [x, y] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + ROPE_SAG * 4 * t * (1 - t)];
        for (const [what, box] of Object.entries(KEPT_IN_SIGHT)) {
          // A lantern is about 6 px wide and reaches 12 below its rope; 14 adds slack.
          if (x > box.x0 - 3 && x < box.x1 + 3 && y + 14 > box.y0 && y - 1 < box.y1) covered.push(`rope ${i} over ${what}`);
        }
      }
    }
    expect([...new Set(covered)]).toEqual([]);
    expect(ROPES).toHaveLength(3);
  });

  test("the notice board, roof and all, hides no lamp post's lantern", () => {
    const xs: number[] = [];
    const ys: number[] = [];
    const point = (x: number, y: number) => (xs.push(x), ys.push(y));
    const ctx = new Proxy({ moveTo: point, lineTo: point } as Record<string, unknown>, { get: (held, key) => (key in held ? held[key as string] : () => {}), set: () => true });
    noticeBoard(ctx as unknown as Draw2D, BOARD_AT.x, BOARD_AT.y);
    const hidden = lanterns(village(10)).filter((post) => {
      const [x, y] = iso(post.x, post.y);
      return headsOf(post).some(({ u, v, s }) => x + u + 7 * s > Math.min(...xs) && x + u - 7 * s < Math.max(...xs) && y - v + 1.8 * s > Math.min(...ys) && y - v - 17 * s < Math.max(...ys));
    });
    expect(hidden).toEqual([]);
  });

  test("only water and bunting are ever dropped", () => {
    expect(plazaProps(0).filter((p) => p.drop !== undefined).map((p) => p.drop).sort()).toEqual([2, 2, 4, 4, 4]);
  });

  test("every prop keeps its drawing for as long as its key holds, so a still frame paints none", () => {
    const drawn = (now: number) =>
      plazaProps(now).map((prop) => {
        const calls: string[] = [];
        const ctx = new Proxy({} as Record<string, unknown>, { get: (held, key) => (key in held ? held[key as string] : (...args: unknown[]) => (calls.push(`${String(key)} ${args.join()}`), { addColorStop() {} })), set: (_, key, value) => (calls.push(`${String(key)} ${value}`), true) });
        prop.draw(ctx as unknown as Draw2D);
        return { still: prop.still, calls: calls.join(";") };
      });
    const first = drawn(0);
    expect(first.filter((p) => !p.still)).toEqual([]);
    expect(new Set(first.map((p) => p.still)).size).toBe(first.length);
    drawn(1234).forEach((later, i) => {
      if (later.still === first[i]!.still) expect(later.calls, later.still).toBe(first[i]!.calls);
    });
  });
});

describe("the Town Square by night", () => {
  test("every rope lantern is lit where it hangs, and the light goes with the night", () => {
    const lit = squareGlows(1);
    for (const [from, to] of ROPES) for (const [x, y] of ropeLanterns(from, to, ROPE_SAG)) expect(lit.some((g) => g.at[0] === x && g.at[1] === y)).toBe(true);
    expect(squareGlows(0).every((g) => g.alpha === 0)).toBe(true);
  });
});
