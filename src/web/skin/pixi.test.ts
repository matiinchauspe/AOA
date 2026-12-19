import { describe, expect, test } from "bun:test";
import { Color } from "pixi.js";
import { clearOf } from "./pixi";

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
