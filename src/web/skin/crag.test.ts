import { describe, expect, test } from "bun:test";
import { parseBoard } from "../../model/board";
import { board } from "../../model/fixtures";
import { buildVillage, type Village } from "../../model/village";
import type { Sheet } from "../../model/sheet";
import { skyAt } from "./daylight";
import { floorOps } from "./floors";
import { PixiDraw } from "./pixidraw";
import type { Prop } from "./props";
import { sceneList, type Labels } from "./scenelist";
import { siteProps } from "./siteprops";
import { sitesOf, type Quarry } from "./sites";
import type { Measure } from "./plates";

const WORLD = { scale: 2, e: 10, f: 20 };
const measure = { font: "", measureText: (text: string) => ({ width: text.length * 6 }) } as Measure;
const labels: Labels = { tiers: { cabin: "Cabin", house: "House", hall: "Hall" }, square: "Square", forge: "Forge", market: "Market", outskirts: "Outskirts", subtitle: "", counts: "", grove: "Grove", quarry: "Quarry", gold: "Gold mine", lake: "Lake", hunting: "Hunting ground", road: "Road" };

function crowded(): Village {
  const sheet: Sheet = new Map();
  const commits: Record<string, number> = {};
  for (let i = 0; i < 60; i++) {
    sheet.set(`proj-${i}`, { forge: false, repo: `o/proj-${i}` });
    commits[`o/proj-${i}`] = 2000;
  }
  const sessions = [...sheet.keys()].map((project, i) => ({ id: `s${i}`, project }));
  return buildVillage(parseBoard({ sessions })!, { sheet, slots: {}, commits, outside: new Set() });
}

const villages = [buildVillage(board), crowded()];
const quarriesOf = (village: Village) => [...sitesOf(village).values()].filter((s): s is Quarry => s.kind === "quarry");

/** Everything of stone on the whole map: the sites' rock and the loose boulders. */
function stone(village: Village, step = 0, now = 0): Prop[] {
  const { items } = sceneList(village, { open: new Map(), now }, { size: { width: 40000, height: 40000 }, camera: { x: 0, y: 0, zoom: 1 }, light: skyAt(12), labels, step }, measure);
  return items.flatMap((item) => (item.kind === "prop" && /^(rock|boulder)\|/.test(item.prop.still ?? "") ? [item.prop] : []));
}

const blocks = (village: Village) => quarriesOf(village).map(({ mine, chunks, boulders, spots }) => ({ mine, chunks, boulders, spots }));

describe("the rock", () => {
  test("drawing it moves no block or spot, and each block still covers its own ground", () => {
    for (const village of villages) {
      const before = structuredClone(blocks(village));
      const props = siteProps(sitesOf(village).values(), () => true);
      floorOps(village, false);
      expect(blocks(village)).toEqual(before);
      const feet = quarriesOf(village).flatMap((q) => [q.mine, ...q.chunks, ...q.boulders]).map((b) => ({ x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.d }));
      expect(props.map((p) => p.foot)).toEqual(feet);
    }
  });

  test("is drawn at every quality step", () => {
    for (const village of villages) {
      const full = stone(village).map((p) => p.still);
      expect(full.some((key) => key!.startsWith("rock|"))).toBe(true);
      expect(full.some((key) => key!.startsWith("boulder|"))).toBe(true);
      for (const step of [1, 2, 3, 4, 5]) expect(stone(village, step).map((p) => p.still)).toEqual(full);
    }
  });

  test("no two rocks on the map share a still key", () => {
    for (const village of villages) {
      const keys = stone(village).map((p) => p.still);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });

  test("a still frame runs no painter that draws again", () => {
    const draw = new PixiDraw();
    const painted: string[] = [];
    const show = (props: Prop[]) => {
      draw.begin();
      draw.open(WORLD);
      for (const prop of props) draw.paint((ctx) => (painted.push(prop.still!), prop.draw(ctx)), prop.still);
      draw.end();
    };
    show(stone(villages[0]!));
    // A block that only lends its shadow to the mass records nothing, so PixiDraw has nothing to keep for it.
    const lenders = new Set(quarriesOf(villages[0]!).flatMap((q) => q.chunks.map((_, i) => `rock|${q.pocket.id}|${q.at.x},${q.at.y}|${q.r}|${i + 1}`)));
    painted.length = 0;
    show(stone(villages[0]!, 0, 60_000));
    show(stone(villages[0]!, 0, 120_000));
    expect(painted.filter((key) => !lenders.has(key))).toEqual([]);
  });

  test("a gold mine's floor and rock are not a plain quarry's", () => {
    const fills = (village: Village) => new Set(floorOps(village, false).flatMap((op) => ("fill" in op ? [op.fill] : [])));
    const village = villages[0]!;
    expect(quarriesOf(village).some((q) => q.pocket.kind === "gold")).toBe(true);
    expect(fills(village)).toContain("#bca56f");
  });
});
