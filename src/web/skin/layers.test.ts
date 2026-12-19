import { describe, expect, test } from "bun:test";
import { onLayer } from "./layers";

describe("onLayer", () => {
  const items = [{ kind: "sky" }, { kind: "ground" }, { kind: "building" }, { kind: "marks" }];

  test("keeps only the kinds the layer names, in paint order", () => {
    expect(items.filter((item) => onLayer(item, "ground"))).toEqual([{ kind: "ground" }]);
  });
});
