import { describe, expect, test } from "bun:test";
import { engineOf, isLabel, isNative, isStanding, layerOf, NATIVE } from "./engine";
import { LAYERS } from "./layers";
import type { SceneItem } from "./scenelist";

describe("engineOf", () => {
  test("Canvas unless the page asks for Pixi", () => {
    expect(engineOf("")).toBe("canvas");
    expect(engineOf("?time=14:00")).toBe("canvas");
    expect(engineOf("?engine=pixi")).toBe("pixi");
    expect(engineOf("?time=22:00&engine=pixi")).toBe("pixi");
  });

  test("an unknown engine falls back to Canvas", () => {
    expect(engineOf("?engine=webgpu")).toBe("canvas");
    expect(engineOf("?engine=")).toBe("canvas");
  });
});

describe("layerOf", () => {
  test("names a known layer", () => {
    expect(layerOf("?layer=ground")).toBe("ground");
    expect(layerOf("?engine=pixi&layer=ground&time=14:00")).toBe("ground");
    expect(layerOf("?layer=sky&time=22:00")).toBe("sky");
  });

  test("no layer, or an unknown one, paints the whole village", () => {
    expect(layerOf("")).toBeUndefined();
    expect(layerOf("?layer=weather")).toBeUndefined();
    expect(layerOf("?layer=toString")).toBeUndefined();
  });
});

describe("isStanding", () => {
  const item = (fields: object) => fields as SceneItem;

  test("a world item of a village kind stands on the ground", () => {
    for (const kind of ["building", "smoke", "forge", "lean-to", "prop", "lantern", "signpost", "gate", "owner-yard", "apprentice"]) {
      expect(isStanding(item({ kind, space: "world" }))).toBe(true);
    }
  });

  test("the ground, the shadows and the screen's items do not", () => {
    for (const kind of ["ground", "shadows", "lake-life", "marks", "board", "rising"]) expect(isStanding(item({ kind }))).toBe(false);
  });

  test("a sky-slot item is not standing even when its kind is a village one", () => {
    expect(isStanding(item({ kind: "prop", slot: "air" }))).toBe(false);
  });
});

describe("isLabel", () => {
  const item = (fields: object) => fields as SceneItem;

  test("a world item of a label kind is painted on the screen", () => {
    for (const kind of ["marks", "workshop-plate", "plaque", "tag", "cluster", "caption"]) {
      expect(isLabel(item({ kind, space: "screen" }))).toBe(true);
    }
  });

  test("a screen arrow, the village and the ground are not labels", () => {
    for (const kind of ["arrow", "building", "apprentice", "ground", "board"]) expect(isLabel(item({ kind }))).toBe(false);
  });

  test("a sky-slot item is not a label even when its kind is one", () => {
    expect(isLabel(item({ kind: "tag", slot: "air" }))).toBe(false);
  });
});

describe("isNative", () => {
  const item = (fields: object) => fields as SceneItem;

  test("the ground and the full-screen light passes are the engine's own; vector items are drawn", () => {
    for (const kind of NATIVE) expect(isNative(item({ kind }))).toBe(true);
    for (const kind of ["night", "flock", "firefly", "building", "shadows", "tag", "board"]) expect(isNative(item({ kind }))).toBe(false);
  });

  test("every native kind but the ground sits on the sky layer, so parity isolates it", () => {
    for (const kind of NATIVE.filter((kind) => kind !== "ground")) expect(LAYERS.sky as readonly string[]).toContain(kind);
  });
});
