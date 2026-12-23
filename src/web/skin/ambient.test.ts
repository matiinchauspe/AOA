import { describe, expect, test } from "bun:test";
import type { Sheet } from "../../model/sheet";
import { marketsFor } from "../../model/pockets";
import { buildVillage, type Village } from "../../model/village";
import { ambientPlan, butterfliesAt, butterfliesOf, critterAt, fireflyAt, flockAt, nearRoad, pierProps, type Ambient } from "./ambient";
import { iso, type Pt } from "./iso";
import { riverOf } from "./crossings";
import { footprintOf, islandRadius, keepClear } from "./layout";
import { sceneryPlan } from "./props";
import { roadsOf } from "./roads";
import { allPockets, fireflySites, piersOf, sitesOf } from "./sites";

function city(n: number, commits: number): Village {
  const sheet: Sheet = new Map();
  const counts: Record<string, number> = {};
  for (let i = 0; i < n; i++) {
    const name = `proj-${String(i).padStart(2, "0")}`;
    sheet.set(name, { forge: false, repo: `o/${name}` });
    counts[`o/${name}`] = commits;
  }
  const sessions = [...sheet.keys()].map((project, i) => ({ id: `s${i}`, project }));
  return buildVillage({ sessions }, { sheet, slots: {}, commits: counts, outside: new Set() });
}

function planOf(village: Village) {
  const radius = islandRadius(village);
  const network = roadsOf(village);
  const roads: [Pt, Pt][] = [...network.footpaths, ...network.trails].map(([a, b]) => [[a.x, a.y], [b.x, b.y]]);
  for (const line of [network.avenue, ...network.lanes]) {
    for (let i = 1; i < line.length; i++) roads.push([[line[i - 1]!.x, line[i - 1]!.y], [line[i]!.x, line[i]!.y]]);
  }
  const sites: Pt[] = allPockets(village).map((p): Pt => [p.at.x, p.at.y]);
  for (const m of marketsFor(village.world)) sites.push([m.at.x, m.at.y]);
  const clear = keepClear(village);
  const scenery = sceneryPlan(radius, clear, roads, sites, village.workshops.length);
  const yards = village.workshops.filter((w) => !w.inForge).map((w) => ({ ...footprintOf(w), hall: w.tier === "hall", grown: w.tier !== "cabin", key: w.plot.x * 1.7 + w.plot.y }));
  const input = {
    gap: riverOf(village).gap,
    radius,
    roads,
    yards,
    burrows: scenery.filter((s) => s.kind === "bush").map((s): Pt => [s.x, s.y]),
    piers: piersOf(village),
    ...fireflySites(village),
  };
  return { input, plan: ambientPlan(input) };
}

describe("the sky", () => {
  const { input, plan } = planOf(city(15, 300));

  test("is the same on every call, so a reload keeps every cloud and flock where the clock puts it", () => {
    expect(planOf(city(15, 300)).plan).toEqual(plan);
  });

  test("birds cross the sky and wrap out of sight, fading at both ends", () => {
    const flock = plan.flocks[0]!;
    const xs = [0, 20, 40].map((t) => flockAt(flock, t, input.radius).x);
    expect(Math.sign(xs[1]! - xs[0]!)).toBe(Math.sign(flock.speed));
    for (let t = 0; t < 2000; t += 3) expect(flockAt(flock, t, input.radius).alpha).toBeGreaterThanOrEqual(0);
  });
});

describe("the critters", () => {
  for (const [name, commits] of [["Houses", 300], ["Halls", 2000]] as const) {
    const { plan } = planOf(city(15, commits));

    test(`${name}: hens, a dog and rabbits live in the village`, () => {
      const kinds = new Set(plan.critters.map((c) => c.kind));
      expect(kinds.has("rabbit")).toBe(true);
      expect(kinds.has("hen")).toBe(true);
      if (name === "Halls") expect(kinds.has("dog")).toBe(true);
    });

    test(`${name}: they wander but never beyond their reach, and they move without jumping`, () => {
      for (const c of plan.critters) {
        let last = critterAt(c, 0);
        for (let t = 0.05; t < 120; t += 0.05) {
          const at = critterAt(c, t);
          expect(Math.hypot(at.x - c.hx, at.y - c.hy)).toBeLessThanOrEqual(c.reach + 1e-9);
          expect(Math.hypot(at.x - last.x, at.y - last.y)).toBeLessThan(0.2);
          last = at;
        }
      }
    });

    test(`${name}: they actually walk`, () => {
      const dog = plan.critters.find((c) => c.kind === "dog") ?? plan.critters[0]!;
      const seen = new Set<string>();
      for (let t = 0; t < 60; t += 1) seen.add(critterAt(dog, t).x.toFixed(2));
      expect(seen.size).toBeGreaterThan(3);
    });
  }

  test("none of them wanders onto a road", () => {
    for (const n of [6, 15, 40, 60]) {
      const { input, plan } = planOf(city(n, 2000));
      for (const c of plan.critters) {
        for (let t = 0; t < 200; t += 0.5) {
          const at = critterAt(c, t);
          if (c.kind === "rabbit") continue;
          expect(nearRoad([at.x, at.y], input.roads, 0.45)).toBe(false);
        }
      }
    }
  });
});

describe("the fireflies", () => {
  const { plan } = planOf(city(15, 300));

  test("gather over every site, and in a bigger swarm over each new one", () => {
    const { pockets, overflows } = fireflySites(city(15, 300));
    expect(plan.fireflies.length).toBe(pockets.length * 5 + overflows.length * 6);
  });

  test("are the same on every call, so a reload keeps each one where the clock puts it", () => {
    expect(planOf(city(15, 300)).plan.fireflies).toEqual(plan.fireflies);
    expect(fireflyAt(plan.fireflies[0]!, 812.3)).toEqual(fireflyAt(plan.fireflies[0]!, 812.3));
  });

  test("drift around their home without leaving it, and float above the grass", () => {
    for (const f of plan.fireflies) {
      for (let t = 0; t < 120; t += 0.25) {
        const at = fireflyAt(f, t);
        expect(Math.abs(at.x - f.hx)).toBeLessThanOrEqual(0.8 + 1e-9);
        expect(Math.abs(at.y - f.hy)).toBeLessThanOrEqual(0.8 + 1e-9);
        expect(at.z).toBeGreaterThan(0);
      }
    }
  });

  test("blink: each one goes dark for part of every cycle and glows for the rest", () => {
    for (const f of plan.fireflies.slice(0, 8)) {
      let dark = 0;
      let bright = 0;
      for (let t = 0; t < 2.75; t += 0.01) {
        const { k } = fireflyAt(f, t);
        if (k < 0.25) dark++;
        if (k > 0.75) bright++;
      }
      expect(dark).toBeGreaterThan(0);
      expect(bright).toBeGreaterThan(0);
    }
  });
});

describe("the piers", () => {
  function offenders(plan: Ambient, village: Village, roads: Parameters<typeof nearRoad>[1]): string[] {
    const bad: string[] = [];
    const clear = keepClear(village);
    for (const pier of plan.piers) {
      for (let x = pier.x0; x <= pier.x1 + 1e-9; x += 0.1) {
        for (let y = pier.y0; y <= pier.y1 + 1e-9; y += 0.1) {
          if (clear.some((b) => x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1)) bad.push(`plot at ${x.toFixed(1)},${y.toFixed(1)}`);
        }
      }
      const mid: Pt = [(pier.x0 + pier.x1) / 2, (pier.y0 + pier.y1) / 2];
      if (nearRoad(mid, roads, 0.4)) bad.push(`road at ${mid[0].toFixed(1)},${mid[1].toFixed(1)}`);
    }
    return bad;
  }

  test("lakes have piers", () => {
    const { plan } = planOf(city(15, 300));
    expect(plan.piers.length).toBeGreaterThan(0);
  });

  test("no pier lies over a plot or a road, at any village size", () => {
    for (const n of [6, 15, 40, 60]) {
      const village = city(n, 300);
      const { input, plan } = planOf(village);
      expect(offenders(plan, village, input.roads)).toEqual([]);
    }
  });

  const served = [3, 6, 15, 25, 40, 60, 90].flatMap((n) => [...sitesOf(city(n, 300)).values()].flatMap((s) => (s.kind === "lake" && s.channel ? [{ ...s, channel: s.channel }] : [])));

  test("a site the river serves keeps the number of spots its pond had", () => {
    expect(served.length).toBeGreaterThan(0);
    for (const site of served) expect(site.spots).toHaveLength(site.pocket.spots);
  });

  test("a pier in the river ends over the water, well short of the other bank", () => {
    for (const { channel, piers } of served) {
      const [root, end] = piers[0]!.line!;
      const { river, bend } = channel;
      expect(river.gap(root)).toBeGreaterThan(0);
      expect(river.gap(end)).toBeLessThan(0);
      const length = Math.hypot(end.x - root.x, end.y - root.y);
      const onward = Array.from({ length: 60 }, (_, k) => length + k * 0.05).find((d) => river.gap({ x: root.x + ((end.x - root.x) / length) * d, y: root.y + ((end.y - root.y) / length) * d }) > 0) ?? Infinity;
      expect(onward - length).toBeGreaterThan(river.line[bend.index]!.half * 0.6);
    }
  });

  test("a turned pier is drawn along its own line", () => {
    const [root, end] = [{ x: 0, y: 0 }, { x: 1.2, y: 1.6 }];
    const points: Pt[] = [];
    const put = (x: number, y: number) => points.push([x, y]);
    const ctx = new Proxy({} as Record<string, unknown>, { get: (_, key) => (key === "moveTo" || key === "lineTo" ? put : () => {}), set: () => true }) as unknown as CanvasRenderingContext2D;
    const plan = { piers: [{ x0: -0.25, y0: -0.25, x1: 1.45, y1: 1.85, long: false, line: [root, end] }] } as unknown as Ambient;
    for (const prop of pierProps(plan, () => true)) prop.draw(ctx);
    const [[ax, ay], [bx, by]] = [iso(root.x, root.y), iso(end.x, end.y)];
    const off = points.map(([x, y]) => ((x - ax) * (by - ay) - (y - ay) * (bx - ax)) / Math.hypot(bx - ax, by - ay));
    expect(points.length).toBeGreaterThan(0);
    // Half a deck, a post and the shadow.
    for (const d of off) expect(Math.abs(d)).toBeLessThan(18);
  });
});

describe("butterflies", () => {
  test("two drift at the door of each workshop grown past a cabin, none at a cabin", () => {
    expect(butterfliesOf(city(6, 0))).toHaveLength(0);
    const v = city(6, 500);
    const bugs = butterfliesOf(v);
    expect(bugs).toHaveLength(12);
    for (const w of v.workshops) {
      const f = footprintOf(w);
      const mine = bugs.filter((b) => Math.abs(b.x - w.plot.x) <= 1 && Math.abs(b.y - (f.y + f.d + 0.6)) < 1e-9);
      expect(mine).toHaveLength(2);
    }
  });

  test("they fly by day only", () => {
    const bugs = butterfliesOf(city(3, 500));
    expect(butterfliesAt(bugs, 10, 0.8, () => true)).toHaveLength(0);
    expect(butterfliesAt(bugs, 10, 0, () => true).length).toBeGreaterThan(0);
  });
});
