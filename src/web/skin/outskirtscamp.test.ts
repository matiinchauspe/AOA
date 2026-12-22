import { describe, expect, test } from "bun:test";
import { inPolygon, iso } from "./iso";
import { outskirtsSpot } from "./layout";
import { campLights, campOutline, campProps, fireAt } from "./outskirtscamp";
import { pick } from "./pick";

const AT = { x: 3, y: 30 };
const props = () => campProps(AT, 0);
const tent = () => props()[0]!.foot!;

describe("the camp's click area", () => {
  test("holds the tent from its hem to its ridge, and a click there opens the Outskirts", () => {
    const outline = campOutline(AT);
    const { x0, y0, x1, y1 } = tent();
    const middle = iso((x0 + x1) / 2, (y0 + y1) / 2, 30);
    expect(inPolygon(outline, ...middle)).toBe(true);
    for (const x of [x0, x1]) expect(inPolygon(outline, ...iso(x + (x === x0 ? 0.05 : -0.05), (y0 + y1) / 2, 62))).toBe(true);
    for (const [x, y] of [[x1 - 0.05, y0 + 0.05], [x1 - 0.05, y1 - 0.05], [x0 + 0.05, y1 - 0.05]] as const) expect(inPolygon(outline, ...iso(x, y))).toBe(true);
    expect(pick(...middle, { camp: outline })).toEqual({ kind: "outskirts" });
  });

  test("leaves the fire outside", () => {
    const f = fireAt(AT);
    expect(inPolygon(campOutline(AT), ...iso(f.x, f.y))).toBe(false);
  });
});

describe("the camp keeps clear of the agents", () => {
  for (const crew of [1, 4, 8]) {
    test(`${crew} of them stand on no prop`, () => {
      const feet = props().flatMap((prop) => (prop.foot ? [prop.foot] : []));
      const stood = Array.from({ length: crew }, (_, i) => outskirtsSpot(AT, i)).filter(({ x, y }) => feet.some((f) => x > f.x0 - 0.2 && x < f.x1 + 0.2 && y > f.y0 - 0.2 && y < f.y1 + 0.2));
      expect(stood).toEqual([]);
    });
  }
});

describe("what a still frame repaints of the camp", () => {
  test("nothing under reduced motion, only the flames otherwise", () => {
    expect(props().filter((prop) => !prop.still)).toEqual([]);
    expect(campProps(AT, 1200).filter((prop) => !prop.still)).toHaveLength(1);
    expect(campProps(AT, 1200).filter((prop) => prop.still).map((prop) => prop.still)).toEqual(campProps(AT, 9000).filter((prop) => prop.still).map((prop) => prop.still));
  });
});

describe("the camp's lights", () => {
  test("breathe with the clock and rest at 0, which is what reduced motion passes", () => {
    const radii = (now: number) => campLights(AT, now).map((light) => light.radius);
    expect(radii(1200)).not.toEqual(radii(0));
    expect(radii(0)).toEqual([150, 62, 21 * 1.05, 13 * 1.05, 38, 9]);
  });
});
