import { describe, expect, test } from "bun:test";
import type { Workshop } from "../../model/village";
import { drawBuilding, FINE_ZOOM, type BuildingLook } from "./buildings";
import type { Draw2D } from "./draw2d";
import { drawForge } from "./forge";
import { stillKeyOf } from "./scenepaint";
import { LOD_ZOOM } from "./scenelist";

const shop = (kind: string, tier: Workshop["tier"]): Workshop => ({ project: kind, name: kind, plot: { x: 6, y: 6 }, inForge: false, tier, building: kind });

function recorded() {
  const colors = new Set<string>();
  let ops = 0;
  const target: Record<string, unknown> = {};
  const ctx = new Proxy(target, {
    get(t, key) {
      if (key === "fill" || key === "stroke") {
        return () => {
          ops++;
          colors.add(String(t[key === "fill" ? "fillStyle" : "strokeStyle"]));
        };
      }
      if (key === "createLinearGradient" || key === "createRadialGradient") return () => ({ addColorStop() {} });
      return key in t ? t[key as string] : () => {};
    },
    set(t, key, value) {
      t[key as string] = value;
      return true;
    },
  }) as unknown as Draw2D;
  return { ctx, colors, ops: () => ops };
}

const look = (zoom: number): BuildingLook => ({ open: 0, lit: true, lod: zoom < LOD_ZOOM, fine: zoom >= FINE_ZOOM, highlight: "none" });
const FIT = 0.36;
const CLOSE = 3;

const paint = (workshop: Workshop, zoom: number) => {
  const out = recorded();
  drawBuilding(out.ctx, workshop, look(zoom));
  return out;
};
const startsWith = (colors: Set<string>, prefix: string) => [...colors].some((c) => c.startsWith(prefix));

/** Shingle tiles are the only fills in this light tint on a roof; wall blocks and plank courses have their own. */
const TILE_LIGHT = "rgba(255,235,210,0.";
const BLOCK_LIGHT = "rgba(255,245,220,0.";
const PLANK_LIGHT = "rgba(255,248,230,.2)";

describe("the zoom the building detail waits for", () => {
  test("sits well above the zoom a village is first shown at, and the lod flag below it", () => {
    expect(FINE_ZOOM).toBeGreaterThan(FIT * 2);
    expect(FINE_ZOOM).toBeGreaterThan(LOD_ZOOM);
  });
});

describe("a building's close-up detail", () => {
  test("shingle tiles are absent at fit zoom and present past the threshold", () => {
    const hall = shop("house", "hall");
    expect(startsWith(paint(hall, FIT).colors, TILE_LIGHT)).toBe(false);
    expect(startsWith(paint(hall, CLOSE).colors, TILE_LIGHT)).toBe(true);
  });

  test("stone and plank courses on the walls are absent at fit zoom and present past the threshold", () => {
    const stone = shop("tower", "house");
    expect(startsWith(paint(stone, FIT).colors, BLOCK_LIGHT)).toBe(false);
    expect(startsWith(paint(stone, CLOSE).colors, BLOCK_LIGHT)).toBe(true);
    const plank = shop("mill", "house");
    expect(paint(plank, FIT).colors.has(PLANK_LIGHT)).toBe(false);
    expect(paint(plank, CLOSE).colors.has(PLANK_LIGHT)).toBe(true);
  });

  test("a building at fit zoom costs fewer paths than the same one close up", () => {
    const house = shop("house", "hall");
    expect(paint(house, FIT).ops()).toBeLessThan(paint(house, CLOSE).ops());
  });

  test("frames, quoins, ridge cap, door and chimney bricks stay drawn at fit zoom and close up", () => {
    for (const zoom of [FIT, CLOSE]) {
      const { colors } = paint(shop("house", "house"), zoom);
      expect(colors.has("#e6d9bd")).toBe(true);
      expect(colors.has("#cfc2a4")).toBe(true);
      expect(colors.has("#d8cbb0")).toBe(true);
      expect(colors.has("rgba(40,20,12,.3)")).toBe(true);
      expect(colors.has("#5a3a22")).toBe(true);
    }
  });

  test("the porch and the hall's second chimney stay drawn at fit zoom", () => {
    const porchFloor = "#8a6440";
    for (const zoom of [FIT, CLOSE]) expect(paint(shop("house", "house"), zoom).colors.has(porchFloor)).toBe(true);
    const paths = (tier: Workshop["tier"]) => paint(shop("mill", tier), FIT).ops();
    expect(paths("hall")).toBeGreaterThan(paths("cabin"));
  });

  test("the far lod still drops the detail, and nothing past it is drawn", () => {
    const hall = shop("house", "hall");
    const out = recorded();
    drawBuilding(out.ctx, hall, { open: 0, lit: true, lod: true, fine: false, highlight: "none" });
    expect(out.ops()).toBeLessThan(paint(hall, FIT).ops());
  });
});

describe("the Forge's close-up detail", () => {
  const forge = (zoom: number) => {
    const out = recorded();
    drawForge(out.ctx, [], { open: 0, lit: true, lod: zoom < LOD_ZOOM, fine: zoom >= FINE_ZOOM, working: new Set(), staffed: new Set(), seconds: 0 });
    return out;
  };
  test("shows its shingle tiles only past the threshold", () => {
    expect(startsWith(forge(FIT).colors, TILE_LIGHT)).toBe(false);
    expect(startsWith(forge(CLOSE).colors, TILE_LIGHT)).toBe(true);
  });
});

describe("the key a still building is kept under", () => {
  const item = (workshop: Workshop, over: Partial<BuildingLook> = {}, scaffold?: { f: never; age: number }) =>
    ({ kind: "building", space: "world", workshop, look: { ...look(FIT), open: 0, ...over }, scaffold }) as unknown as Parameters<typeof stillKeyOf>[0];
  const cabin = shop("house", "cabin");

  test("is the same for the same workshop and look, and differs for each thing the painter reads", () => {
    const key = stillKeyOf(item(cabin));
    expect(key).toBeDefined();
    expect(stillKeyOf(item({ ...cabin }))).toBe(key!);
    expect(stillKeyOf(item({ ...cabin, tier: "hall" }))).not.toBe(key!);
    expect(stillKeyOf(item({ ...cabin, color: "#123456" }))).not.toBe(key!);
    expect(stillKeyOf(item(cabin, { fine: true }))).not.toBe(key!);
    expect(stillKeyOf(item(cabin, { lod: true }))).not.toBe(key!);
    expect(stillKeyOf(item(cabin, { lit: false }))).not.toBe(key!);
    expect(stillKeyOf(item(cabin, { highlight: "hover" }))).not.toBe(key!);
  });

  test("is absent while the building opens or has a scaffold", () => {
    expect(stillKeyOf(item(cabin, { open: 0.4 }))).toBeUndefined();
    expect(stillKeyOf(item(cabin, {}, { f: {} as never, age: 1 }))).toBeUndefined();
  });

  test("is absent for the Forge, whose crew and fire change what it paints", () => {
    expect(stillKeyOf({ kind: "forge", space: "world" } as unknown as Parameters<typeof stillKeyOf>[0])).toBeUndefined();
  });
});
