import { describe, expect, test } from "bun:test";
import { board } from "../../model/fixtures";
import { MARKET_SPOTS, marketSpot, marketsFor } from "../../model/pockets";
import { buildVillage } from "../../model/village";
import { campsOf, dropOf } from "./camps";
import { skyAt } from "./daylight";
import type { Draw2D } from "./draw2d";
import { marketProps } from "./market";
import type { Measure } from "./plates";
import type { Foot, Prop } from "./props";
import { sceneList, type Labels } from "./scenelist";
import { workCampProps } from "./workcamps";

const village = { ...buildVillage(board), world: 3 };
const markets = marketsFor(village.world);
const camps = [...campsOf(village).values()];
const labels: Labels = { tiers: { cabin: "", house: "", hall: "" }, square: "", forge: "", outskirts: "", market: "", grove: "", quarry: "", gold: "", lake: "", hunting: "", road: "", subtitle: "", counts: "" };
const measure = { font: "", measureText: (text: string) => ({ width: text.length * 6 }) } as Measure;
const NOON = Date.parse("2026-12-14T12:00:00Z");

/** Every market, camp, field and gate prop of one frame that shows the whole village. */
function listed(now: number, still = false) {
  const view = { size: { width: 40000, height: 40000 }, camera: { x: 0, y: 0, zoom: 1 }, light: skyAt(12), labels };
  return sceneList(village, { open: new Map(), now, still }, view, measure).items.flatMap((item) =>
    item.kind === "prop" && /^(market|work|field|gate)\|/.test(item.prop.still ?? "") ? [{ prop: item.prop, role: item.role }] : [],
  );
}

function painted(prop: Prop): string {
  const calls: string[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (held, key) => (key in held ? held[key as string] : (...args: unknown[]) => (calls.push(`${String(key)} ${args.join()}`), { addColorStop() {} })),
    set: (held, key, value) => (calls.push(`${String(key)} ${value}`), (held[key as string] = value), true),
  });
  prop.draw(ctx as unknown as Draw2D);
  return calls.join(";");
}

const covers = (f: Foot, p: { x: number; y: number }) => p.x >= f.x0 && p.x <= f.x1 && p.y >= f.y0 && p.y <= f.y1;

describe("the outdoor props", () => {
  const keys = (frame: ReturnType<typeof listed>) => frame.map(({ prop }) => prop.still!);

  test("every market, camp, field and gate has its own still keys", () => {
    const all = keys(listed(NOON));
    expect(markets.length).toBeGreaterThan(1);
    expect(camps.length).toBeGreaterThan(1);
    for (const m of markets) expect(all.filter((k) => k.startsWith(`market|${m.id}|`)).length).toBeGreaterThan(0);
    for (const c of camps) expect(all.filter((k) => k.startsWith(`work|${c.id}|`)).length).toBeGreaterThan(0);
    expect(new Set(all.filter((k) => k.startsWith("field|")).map((k) => k.split("|")[1])).size).toBeGreaterThan(1);
    expect(all.filter((k) => k.startsWith("gate|")).length).toBeGreaterThan(0);
    expect(new Set(all).size).toBe(all.length);
  });

  test("none of them is ever dropped", () => {
    for (const { role } of listed(NOON)) expect(role).toBe("information");
  });

  test("a later frame asks for no new drawing but the seller's", () => {
    const first = listed(NOON);
    const held = new Map(first.map(({ prop }) => [prop.still!, painted(prop)]));
    const later = listed(NOON + 1234);
    const fresh = keys(later).filter((k) => !held.has(k));
    expect(fresh.length).toBe(markets.length);
    for (const k of fresh) expect(k).toContain("|seller|");
    for (const { prop } of later) if (held.has(prop.still!)) expect(painted(prop), prop.still).toBe(held.get(prop.still!)!);
  });

  test("under reduced motion the seller holds too", () => {
    expect(keys(listed(NOON + 1234, true))).toEqual(keys(listed(NOON, true)));
  });

  test("leave every hand-over spot and camp drop open", () => {
    const feet = (props: Prop[]) => props.flatMap((p) => (p.foot ? [p.foot] : []));
    for (const m of markets) {
      const own = feet(marketProps([m], 0, () => true));
      for (let n = 0; n < MARKET_SPOTS; n++) expect(own.filter((f) => covers(f, marketSpot(m, n)))).toEqual([]);
    }
    for (const camp of camps) {
      const own = feet(workCampProps([camp], () => true));
      for (let n = 0; n < 5; n++) expect(own.filter((f) => covers(f, dropOf(camp, n)))).toEqual([]);
    }
  });
});
