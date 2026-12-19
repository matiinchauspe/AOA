import { describe, expect, test } from "bun:test";
import { Color } from "pixi.js";
import { clearOf, readsBack } from "./pixi";
import type { SceneItem } from "./scenelist";

describe("clearOf", () => {
  test("under a night the clear is the night colour multiplied by the tint, as Canvas's multiply leaves it", () => {
    const [r, g, b, a] = clearOf(true, new Color("#808080"));
    expect([r! * 255, g! * 255, b! * 255].map((v) => Math.round(v))).toEqual([7, 10, 6]);
    expect(a).toBe(1);
  });

  test("an untinted night clears to the night colour", () => {
    expect(clearOf(true, new Color(0xffffff)).map((v) => Math.round(v * 255))).toEqual([0x0e, 0x13, 0x0c, 255]);
  });

  test("without a night the frame clears transparent", () => {
    expect(clearOf(false, new Color("#808080"))).toEqual([0, 0, 0, 0]);
  });
});

describe("readsBack", () => {
  const clouds = (hue?: number) => ({ kind: "clouds", slot: "screen", bodies: { puffs: [], lit: [255, 255, 255], cover: 0.5, hue }, role: "decoration", step: 3 }) as unknown as SceneItem;
  const tint = { kind: "tint", slot: "screen", color: "#808080", role: "information" } as unknown as SceneItem;

  test("clouds taking a hue need what is under them", () => {
    expect(readsBack([tint, clouds(0.4)])).toBe(true);
  });

  test("clouds without a hue, or no clouds, keep the frame one pass", () => {
    expect(readsBack([tint, clouds()])).toBe(false);
    expect(readsBack([tint])).toBe(false);
  });
});
