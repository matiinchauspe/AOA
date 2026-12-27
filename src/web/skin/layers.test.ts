import { describe, expect, test } from "bun:test";
import { LAYERS, onLayer } from "./layers";

describe("onLayer", () => {
  const items = [{ kind: "sky" }, { kind: "ground" }, { kind: "building" }, { kind: "marks" }];

  test("keeps only the kinds the layer names, in paint order", () => {
    expect(items.filter((item) => onLayer(item, "ground"))).toEqual([{ kind: "ground" }]);
  });
});

describe("LAYERS", () => {
  const kinds = (layer: keyof typeof LAYERS) => [...LAYERS[layer]];

  test("the village is every kind the three village layers hold, each in one of them", () => {
    const parts = [...kinds("buildings"), ...kinds("props"), ...kinds("agents")];
    expect(new Set(parts).size).toBe(parts.length);
    expect(kinds("village").sort()).toEqual(parts.sort());
  });

  test("screen-space items and the ground belong to no village layer", () => {
    for (const kind of ["ground", "marks", "board", "rising", "shadows", "lake-life", "wind"]) expect(kinds("village")).not.toContain(kind);
  });

  test("labels hold the six screen-space kinds, none of them a village kind", () => {
    expect(kinds("labels")).toEqual(["marks", "workshop-plate", "plaque", "tag", "cluster", "caption"]);
    for (const kind of kinds("labels")) expect(kinds("village")).not.toContain(kind);
  });
});
