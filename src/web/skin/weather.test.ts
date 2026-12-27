import { describe, expect, test } from "bun:test";
import { board } from "../../model/fixtures";
import { buildVillage } from "../../model/village";
import { skyAt } from "./daylight";
import { sceneList, type Labels } from "./scenelist";
import type { Measure } from "./plates";
import { banksAt, dropsAt, parseWeather, weatherAt, type Weather } from "./weather";

const MINUTE = 60_000;
const WEEK_START = Date.parse("2026-12-14T00:00:00Z");
const minutes = Array.from({ length: 7 * 24 * 60 }, (_, i) => WEEK_START + i * MINUTE);

describe("weather", () => {
  test("is rare across a simulated week: some spells, a few hours in all, both kinds", () => {
    const spells = minutes.map((ms) => weatherAt(ms));
    const wet = spells.filter((spell) => spell !== undefined).length;
    expect(wet / minutes.length).toBeGreaterThan(0.01);
    expect(wet / minutes.length).toBeLessThan(0.12);
    expect(new Set(spells.flatMap((spell) => (spell ? [spell.kind] : [])))).toEqual(new Set(["rain", "fog"]));
  });

  test("a spell sets in and lifts gradually, never switching on at full strength", () => {
    const ks = minutes.flatMap((ms) => weatherAt(ms)?.k ?? []);
    expect(Math.max(...ks)).toBe(1);
    expect(ks.some((k) => k > 0 && k < 1)).toBe(true);
  });

  test("depends on the clock alone: the village, its workshops and agents never reach it", () => {
    expect(weatherAt.length).toBe(2);
    const quiet = buildVillage({ ...board, sessions: [] });
    const busy = buildVillage(board);
    expect(quiet.workshops.length === busy.workshops.length && quiet.apprentices.length === busy.apprentices.length).toBe(false);
    const labels = { tiers: { cabin: "", house: "", hall: "" } } as unknown as Labels;
    const measure = { font: "", measureText: (text: string) => ({ width: text.length * 6 }) } as Measure;
    const items = (village: typeof quiet, weather: Weather) =>
      sceneList(village, { open: new Map(), now: WEEK_START }, { size: { width: 1440, height: 900 }, camera: { x: 0, y: 0, zoom: 1 }, light: skyAt(12), labels, weather: weatherAt(WEEK_START, weather) }, measure).items.filter((item) => item.kind === "rain" || item.kind === "fog");
    for (const weather of ["rain", "fog"] as const) {
      expect(items(quiet, weather).map((item) => item.kind)).toEqual([weather]);
      expect(items(busy, weather)).toEqual(items(quiet, weather));
    }
  });

  test("the dev override forces a spell at full strength at any hour", () => {
    expect(weatherAt(WEEK_START, "rain")).toEqual({ kind: "rain", k: 1 });
    expect(weatherAt(WEEK_START + 5 * 3600_000, "fog")).toEqual({ kind: "fog", k: 1 });
    expect(parseWeather("?weather=rain&time=14:00")).toBe("rain");
    expect(parseWeather("?weather=fog")).toBe("fog");
    expect(parseWeather("?weather=snow")).toBeUndefined();
    expect(parseWeather("")).toBeUndefined();
  });
});

describe("what a spell draws", () => {
  const size = { width: 1440, height: 900 };

  test("rain keeps a fixed crowd of drops inside the view's reach, fading with the spell", () => {
    const full = dropsAt(3, size, 1, 0);
    expect(dropsAt(3, size, 0.2, 0)).toHaveLength(full.length);
    expect(dropsAt(3, size, 0.2, 0)[0]!.alpha).toBeLessThan(full[0]!.alpha);
    expect(dropsAt(3, size, 1, 1)[0]!.alpha).toBeLessThan(full[0]!.alpha);
    for (const drop of full) expect(drop.y).toBeGreaterThanOrEqual(-30);
  });

  test("the drops move with the clock, and stand still at second zero", () => {
    expect(dropsAt(0, size, 1, 0)).toEqual(dropsAt(0, size, 1, 0));
    expect(dropsAt(1, size, 1, 0)).not.toEqual(dropsAt(0, size, 1, 0));
  });

  test("fog banks follow the camera, so panning carries them with the village", () => {
    const at = (x: number) => banksAt(0, { x, y: 0, zoom: 1 }, size, 8, 1, 0)[0]!.x;
    expect(at(100)).toBeCloseTo(at(0) - 100);
  });
});
