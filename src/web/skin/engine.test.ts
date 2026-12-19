import { describe, expect, test } from "bun:test";
import { engineOf, layerOf } from "./engine";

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
  });

  test("no layer, or an unknown one, paints the whole village", () => {
    expect(layerOf("")).toBeUndefined();
    expect(layerOf("?layer=sky")).toBeUndefined();
    expect(layerOf("?layer=toString")).toBeUndefined();
  });
});
