import { describe, expect, test } from "bun:test";
import { cloudsFor } from "./clouds";
import { skyAt } from "./daylight";
import { iso } from "./iso";
import { skyList, type LightSource, type SkyInput, type SkyItem } from "./sky";

const KINDS: LightSource["kind"][] = ["window", "door", "oven", "mine", "forge", "hearth", "station"];

function input(hour: number, over: Partial<SkyInput> = {}): SkyInput {
  return {
    light: skyAt(hour),
    size: { width: 1440, height: 900 },
    camera: { x: 0, y: 0, zoom: 1 },
    seconds: 40,
    radius: 20,
    lod: false,
    visible: () => true,
    ambient: {
      clouds: cloudsFor(20),
      flocks: [{ seed: 0, speed: 60, baseline: 0, size: 4 }],
      fireflies: Array.from({ length: 8 }, (_, i) => ({ hx: i * 0.3, hy: 0, phase: i })),
    },
    butterflies: [{ x: 0, y: 0, phase: 0, color: "#fff4c2" }],
    posts: [{ x: 1, y: 1 }],
    lights: KINDS.map((kind) => ({ kind, at: iso(0, 0, 10), radius: 30 })),
    desks: [{ at: iso(0, 0, 16), rgb: "120,200,255", k: 1 }],
    ...over,
  };
}

const HOURS = Array.from({ length: 48 }, (_, i) => i / 2);
const everyList = () => HOURS.flatMap((hour) => [false, true].map((lod) => skyList(input(hour, { lod }))));
const keyOf = (item: SkyItem) => (item.kind === "glow" ? `glow:${item.of}` : item.kind);

const STEPS: Record<string, number> = {
  firefly: 1,
  "glow:firefly": 1,
  flock: 1,
  butterfly: 1,
  clouds: 3,
  "cloud-shadows": 3,
  vignette: 3,
  "glow:oven": 4,
  "glow:mine": 4,
  "glow:forge": 4,
  "glow:hearth": 4,
  "glow:pool": 4,
  "glow:head": 4,
  "glow:square": 4,
  lamps: 4,
};

describe("the sky-and-light draw list", () => {
  test("every light that shows an agent's state or presence is information", () => {
    const telling = new Set(["station", "window", "door"]);
    let lights = 0;
    let desks = 0;
    for (const list of everyList()) {
      for (const item of list) {
        if (item.kind === "glow" && telling.has(item.of)) {
          lights++;
          expect(item.role).toBe("information");
        }
        if (item.kind === "desk") {
          desks++;
          expect(item.role).toBe("information");
        }
      }
    }
    expect(lights).toBeGreaterThan(0);
    expect(desks).toBeGreaterThan(0);
  });

  test("every decoration item carries the drop step the spec gives it", () => {
    const seen = new Set<string>();
    for (const list of everyList()) {
      for (const item of list) {
        if (item.role !== "decoration") continue;
        seen.add(keyOf(item));
        expect([keyOf(item), item.step as number]).toEqual([keyOf(item), STEPS[keyOf(item)]!]);
      }
    }
    expect([...seen].sort()).toEqual(Object.keys(STEPS).sort());
  });

  test("day, dusk and night are never decoration", () => {
    const seen = new Set<string>();
    for (const list of everyList()) {
      for (const item of list) {
        if (item.kind !== "night" && item.kind !== "tint" && item.kind !== "grade") continue;
        seen.add(item.kind === "grade" ? `grade:${item.of}` : item.kind);
        expect(item.role).toBe("information");
      }
    }
    expect([...seen].sort()).toEqual(["grade:day", "grade:night", "night", "tint"]);
  });

  test("birds are left out when zoomed out", () => {
    expect(skyList(input(12)).some((item) => item.kind === "flock")).toBe(true);
    expect(skyList(input(12, { lod: true })).some((item) => item.kind === "flock")).toBe(false);
  });
});

describe("weather in the sky list", () => {
  const spells = [{ kind: "rain", k: 1 }, { kind: "fog", k: 0.5 }] as const;

  test("rain and fog are decoration at drop step 1, at every hour and zoom", () => {
    for (const spell of spells) {
      for (const hour of HOURS) {
        for (const lod of [false, true]) {
          const found = skyList(input(hour, { lod, weather: spell })).filter((item) => item.kind === spell.kind);
          expect(found.map((item) => item.role === "decoration" && item.step)).toEqual([1]);
        }
      }
    }
  });

  test("with no weather, neither is listed", () => {
    expect(everyList().some((list) => list.some((item) => item.kind === "rain" || item.kind === "fog"))).toBe(false);
  });

  test("a spell never touches information: the rest of the list is the same", () => {
    for (const spell of spells) {
      const without = skyList(input(12));
      const withSpell = skyList(input(12, { weather: spell })).filter((item) => item.kind !== spell.kind);
      expect(withSpell).toEqual(without);
    }
  });
});
