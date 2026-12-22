import { describe, expect, test } from "bun:test";
import { parseBoard } from "../../model/board";
import { buildVillage, NO_SOURCES } from "../../model/village";
import { TH, TW, type Pt } from "./iso";
import { KERB_OUT, planOf } from "./roadplan";
import { onPaving, squareFlags } from "./squarepaving";
import { surfaceOps } from "./surface";
import type { Draw2D } from "./draw2d";
import { drawWornPaths, wornPaths } from "./wear";

const projects = Array.from({ length: 24 }, (_, i) => `proj-${String(i).padStart(2, "0")}`);
const bare = buildVillage(parseBoard({ sessions: projects.map((project, i) => ({ id: `s${i}`, project })) })!, NO_SOURCES);
const village = { ...bare, memory: { wear: Object.fromEntries(projects.map((p) => [p, 1])) } } as typeof bare;

const tile = ([sx, sy]: Pt) => ({ x: sx / TW + sy / TH, y: sy / TH - sx / TW });
const points = wornPaths(village)
  .filter((path) => path.kind === "lane")
  .flatMap(({ halo = [], bare = [], ruts = [], lips = [] }) => [...halo, ...bare, ...ruts, ...lips].flat())
  .map(tile);

describe("path wear", () => {
  test("lays no earth over the avenue's slabs or kerb", () => {
    const { avenue } = planOf(village);
    const off = points.map((p) => Math.min(...avenue.pts.map((q) => Math.hypot(p.x - q.x, p.y - q.y))));
    expect(points.length).toBeGreaterThan(0);
    expect(Math.min(...off)).toBeGreaterThan(KERB_OUT - 0.04);
  });

  test("paints every layer in a whole colour", () => {
    const fills: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, { get: (held, key) => (key in held ? held[key as string] : () => {}), set: (_, key, value) => (key === "fillStyle" && fills.push(String(value)), true) });
    drawWornPaths(ctx as unknown as Draw2D, wornPaths(village), false);
    expect(fills.length).toBeGreaterThan(0);
    expect(fills.filter((fill) => !/^rgba\(\d+,\d+,\d+,0?\.\d+\)$|^rgba\(\d+,\d+,\d+,1\)$|^#[0-9a-f]{6}$|^rgb\(\d+,\d+,\d+\)$/.test(fill))).toEqual([]);
  });

  test("paints the ground's stones and verge grass again over the earth", () => {
    const ground = surfaceOps(village, false).map((op) => JSON.stringify(op));
    const last = wornPaths(village).at(-1)!;
    expect(last.kind).toBe("stones");
    expect(last.stones!.length).toBeGreaterThan(0);
    // The verge grass is a part of the ground's: the strip down a lane's middle stays buried.
    const whole = last.stones!.filter((op) => !["#4f7f34", "#699a3f", "#8bb858"].includes((op as { fill: string }).fill));
    expect(whole.filter((op) => !ground.includes(JSON.stringify(op)))).toEqual([]);
  });

  test("paints the Square's flags again over the earth", () => {
    const flags = squareFlags({ lod: false, yard: false }).filter((op) => !(op as { fill: string }).fill.startsWith("rgba("));
    const again = wornPaths(village).at(-1)!.stones!.map((op) => JSON.stringify(op));
    expect(flags.filter((op) => !again.includes(JSON.stringify(op)))).toEqual([]);
  });

  test("hands a new village the same paths until the wear changes", () => {
    const held = wornPaths(village);
    expect(wornPaths({ ...village })).toBe(held);
    const eased = { ...village, memory: { ...village.memory!, wear: { ...village.memory!.wear, [projects[0]!]: 0 } } };
    expect(wornPaths({ ...eased, memory: { ...eased.memory, wear: {} } })).toEqual([]);
    expect(wornPaths(eased)).not.toBe(held);
  });

  test("lays no earth over the Square's paving", () => {
    expect(points.filter((p) => onPaving(p, 0.25)).length).toBe(0);
  });
});
