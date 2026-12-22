import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { parseBoard } from "../../model/board";
import { buildVillage, NO_SOURCES, type Village } from "../../model/village";
import { OVEN, SELLER_AT, STALL, squareSpot } from "./layout";
import { roadsOf } from "./roads";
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
    expect([1, 10, 20, 40].map((n) => fingerprint(village(n)))).toEqual(["9e5e25c4b32d", "832d251f398b", "68b964e8a3f1", "b69ecd7c0616"]);
  });

  test("no lane, and no walk into the Square, crosses the stall, its seller or the oven", () => {
    const boxes = [
      { x0: STALL.x, y0: STALL.y, x1: STALL.x + STALL.w, y1: STALL.y + STALL.d },
      { x0: OVEN.x, y0: OVEN.y, x1: OVEN.x + OVEN.w, y1: OVEN.y + OVEN.d },
      { x0: SELLER_AT.x - 0.25, y0: SELLER_AT.y - 0.25, x1: SELLER_AT.x + 0.25, y1: SELLER_AT.y + 0.25 },
    ];
    const crossed: string[] = [];
    const check = (path: readonly { x: number; y: number }[], what: string) => {
      for (let i = 1; i < path.length; i++) {
        const [a, b] = [path[i - 1]!, path[i]!];
        const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.1));
        for (let k = 0; k <= steps; k++) {
          const at = { x: a.x + ((b.x - a.x) * k) / steps, y: a.y + ((b.y - a.y) * k) / steps };
          if (boxes.some((r) => at.x > r.x0 && at.x < r.x1 && at.y > r.y0 && at.y < r.y1)) return void crossed.push(`${what} at ${at.x.toFixed(2)},${at.y.toFixed(2)}`);
        }
      }
    };
    for (const n of [1, 5, 10, 18, 20, 30, 40, 60]) {
      const roads = roadsOf(village(n));
      for (const path of [roads.avenue, ...roads.lanes, ...roads.footpaths]) check(path, `road of ${n}`);
      for (const lane of roads.lanes) {
        for (let spot = 0; spot < 18; spot++) check(skirtFountain(roads.route(lane[0]!, squareSpot(spot)), { x: 0, y: 0 }), `walk of ${n}`);
      }
    }
    expect(crossed).toEqual([]);
  });
});
