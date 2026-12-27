import { describe, expect, test } from "bun:test";
import type { Draw2D } from "./draw2d";
import { footprintOf, STYLES, type Style } from "./layout";
import { drawWeeds, patchesOf } from "./weeds";
import { BARN_DOOR, ROOF_LIFT } from "./buildings";
import type { Workshop } from "../../model/village";

const shop: Workshop = { project: "alpha", name: "alpha", plot: { x: 6, y: 6 }, inForge: false, tier: "house" };
const footprint = footprintOf(shop);

function painted() {
  const lifts: number[] = [];
  let lift = 0;
  let fills = 0;
  let strokes = 0;
  const ctx = new Proxy({} as Record<string, unknown>, {
    get(target, key) {
      if (key === "translate") return (_x: number, y: number) => void (lift += y);
      if (key === "save" || key === "restore") return () => void (key === "restore" && (lift = 0));
      if (key === "fill") return () => void (fills++, lifts.push(lift));
      if (key === "stroke") return () => void strokes++;
      return key in target ? target[key as string] :() => {};
    },
    set(target, key, value) {
      target[key as string] = value;
      return true;
    },
  });
  return { ctx: ctx as unknown as Draw2D, count: () => fills + strokes, lifts };
}

const paint = (style: Style, cover: number, open = 0, lod = false) => {
  const out = painted();
  drawWeeds(out.ctx, patchesOf(footprint, style, 7), cover, open, lod);
  return out;
};

describe("a workshop's weeds", () => {
  test("hold the same patches for the same workshop, so they grow in place", () => {
    expect(patchesOf(footprint, STYLES.house, 7)).toEqual(patchesOf(footprint, STYLES.house, 7));
    expect(patchesOf(footprint, STYLES.house, 7)).not.toEqual(patchesOf(footprint, STYLES.house, 8));
  });

  test("grow twelve vines and roof moss on every roof style", () => {
    for (const style of Object.values(STYLES)) {
      const patches = patchesOf(footprint, style, 7);
      expect(patches.filter((p) => p.kind === "vine")).toHaveLength(12);
      expect(patches.filter((p) => p.kind === "roof").length).toBeGreaterThan(0);
    }
  });

  test("draw the roof moss of every roof style, lifted with the roof", () => {
    for (const roof of ["gableX", "gableY", "pyramid"] as const) {
      const style = Object.values(STYLES).find((s) => s.roof === roof)!;
      const moss = patchesOf(footprint, style, 7).filter((p) => p.kind === "roof");
      const out = painted();
      drawWeeds(out.ctx, moss, 1, 0.5, false);
      expect(out.count()).toBeGreaterThan(0);
      expect(out.lifts.every((lift) => lift === -0.5 * ROOF_LIFT)).toBe(true);
    }
  });

  test("keep clear of the door in the middle of the front wall", () => {
    const doorX = (footprint.x + footprint.w / 2 - (footprint.y + footprint.d)) * 32;
    for (const p of patchesOf(footprint, STYLES.house, 7)) {
      if (p.kind !== "vine") continue;
      expect(Math.abs(p.at[0] - doorX)).toBeGreaterThan(0.6 * 32 - 1);
    }
  });

  test("keep their leaves off a barn's doors, which are wider than a house door", () => {
    for (const tier of ["cabin", "house", "hall"] as const) {
      const f = footprintOf({ ...shop, tier });
      for (let seed = 0; seed < 40; seed++) {
        for (const p of patchesOf(f, STYLES.barn, seed)) {
          if (p.kind !== "vine") continue;
          const u = p.at[0] / 32 + f.y + f.d - f.x;
          expect(Math.abs(u - f.w / 2)).toBeGreaterThanOrEqual((f.w * BARN_DOOR) / 2 + 0.27);
        }
      }
    }
  });

  test("paint nothing at no cover, and never fewer as the cover grows", () => {
    const counts = [0, 0.1, 0.25, 0.5, 0.75, 1].map((cover) => paint(STYLES.house, cover).count());
    expect(counts[0]).toBe(0);
    expect(counts[1]!).toBeGreaterThan(0);
    expect(counts[3]!).toBeGreaterThan(counts[1]!);
    for (let i = 1; i < counts.length; i++) expect(counts[i]!).toBeGreaterThanOrEqual(counts[i - 1]!);
  });

  test("in the far view are fewer, larger blots and no vines", () => {
    expect(paint(STYLES.house, 1, 0, true).count()).toBeLessThan(paint(STYLES.house, 1).count());
  });

  test("lift with the roof when the workshop opens, and vanish with the walls once it is open", () => {
    const shut = paint(STYLES.house, 1);
    expect(shut.lifts.every((lift) => lift === 0)).toBe(true);
    const half = paint(STYLES.house, 1, 0.5);
    expect(half.lifts.some((lift) => lift === -0.5 * ROOF_LIFT)).toBe(true);
    const open = paint(STYLES.house, 1, 1);
    expect(open.count()).toBeGreaterThan(0);
    expect(open.count()).toBeLessThan(shut.count());
  });
});
