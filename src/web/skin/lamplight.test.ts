import { describe, expect, test } from "bun:test";
import type { Sheet } from "../../model/sheet";
import { buildVillage, type Village } from "../../model/village";
import { skyAt } from "./daylight";
import { iso } from "./iso";
import { groundLightAt, lampGlows } from "./lamplight";
import { headsOf } from "./lamppost";
import { gateOf, lanterns, SQUARE_HALF } from "./layout";
import { postsOf } from "./roads";

function city(n: number): Village {
  const sheet: Sheet = new Map();
  const counts: Record<string, number> = {};
  for (let i = 0; i < n; i++) {
    const name = `proj-${String(i).padStart(2, "0")}`;
    sheet.set(name, { forge: false, repo: `o/${name}` });
    counts[`o/${name}`] = 40;
  }
  const sessions = [...sheet.keys()].map((project, i) => ({ id: `s${i}`, project }));
  return buildVillage({ sessions }, { sheet, slots: {}, commits: counts, outside: new Set() });
}

type Spot = { x: number; y: number };
const gap = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y);
const nearest = (posts: Spot[], a: Spot) => posts.filter((p) => p !== a).reduce((best, p) => (gap(a, p) < gap(a, best) ? p : best));

describe("lantern pools at night", () => {
  const night = skyAt(22.5).night;

  for (const n of [12, 60]) {
    const village = city(n);
    const posts = postsOf(village);
    const light = (at: Spot) => groundLightAt(posts, at, night);

    test(`at ${n} projects, the ground midway between two Square lanterns gets under a fifth of the light under either`, () => {
      const square = posts.filter((p) => Math.abs(p.x) < SQUARE_HALF + 1.5 && Math.abs(p.y) < SQUARE_HALF + 1.5);
      expect(square.length).toBe(4);
      for (const a of square) {
        for (const b of [...square.filter((p) => p !== a), nearest(posts, a)]) {
          const mid = light({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
          expect(mid).toBeLessThan(Math.min(light(a), light(b)) * 0.2);
        }
      }
    });

    test(`at ${n} projects, every yard lantern throws a visible pool that stops short of a glare`, () => {
      for (const w of village.workshops.filter((w) => !w.inForge)) {
        const under = light(nearest(posts, { x: w.plot.x, y: w.plot.y }));
        expect(under).toBeGreaterThan(0.1);
        expect(under).toBeLessThan(0.25);
      }
    });
  }
});

describe("a lamp post's light", () => {
  const village = city(12);
  const posts = lanterns(village);
  const yard = posts.find((p) => p.kind === undefined)!;
  const gate = posts.find((p) => p.kind === "gate")!;
  const cores = (post: typeof yard) => lampGlows(post, 1).filter((g) => g.soft);

  test("comes from inside each lantern's glass", () => {
    for (const post of [yard, gate]) {
      const [px, py] = iso(post.x, post.y);
      expect(cores(post).map((g) => g.at)).toEqual(headsOf(post).map((h) => [px + h.u, py - h.v - 5 * h.s]));
    }
  });

  test("is one lantern on a yard post and two on a gate post", () => {
    expect(cores(yard)).toHaveLength(1);
    expect(cores(gate)).toHaveLength(2);
    expect(gateOf(village).lamps.map(({ x, y }) => ({ x, y }))).toEqual(posts.filter((p) => p.kind === "gate").map(({ x, y }) => ({ x, y })));
  });

  test("falls on the ground as a flat pool that is softer than the core", () => {
    const [pool] = lampGlows(yard, 1).filter((g) => g.of === "pool");
    expect(pool!.squash).toBeLessThan(1);
    expect(pool!.alpha).toBeLessThan(cores(yard)[0]!.alpha / 2);
    expect(Math.abs(pool!.at[1] - iso(yard.x, yard.y)[1])).toBeLessThan(10);
  });

  test("keeps the square's four posts marked through the road filter", () => {
    expect(postsOf(village).filter((p) => p.kind === "square")).toHaveLength(4);
    expect(postsOf(village).filter((p) => p.kind === "gate")).toHaveLength(2);
  });
});
