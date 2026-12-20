import { describe, expect, test } from "bun:test";
import type { BoardSession } from "./board";
import { emptyMemory, HALF_LIFE_MS, parseMemory, seenSessions, tripsBetween, useAt, viewOf, walked, wearOf, withTrips } from "./memory";
import type { Apprentice } from "./village";

const apprentice = (id: string, project: string, extra: Partial<Apprentice> = {}): Apprentice => ({
  id,
  project,
  place: "workshop",
  nameplate: id,
  facts: {} as Apprentice["facts"],
  ...extra,
});

describe("trips between two villages", () => {
  test("none without a village before, so a restart counts nothing", () => {
    expect(tripsBetween(undefined, [apprentice("a", "alpha")])).toEqual([]);
  });

  test("an apprentice that arrives or leaves a workshop walks its path", () => {
    expect(tripsBetween([], [apprentice("a", "alpha")])).toEqual(["alpha"]);
    expect(tripsBetween([apprentice("a", "alpha")], [])).toEqual(["alpha"]);
  });

  test("one that arrives in the outskirts or the square walks no workshop's path", () => {
    expect(tripsBetween([], [apprentice("a", "/x", { place: "outskirts" })])).toEqual([]);
  });

  test("a change of site or project walks, a quiet apprentice does not", () => {
    const at = (site: string) => apprentice("a", "alpha", { work: { site } as Apprentice["work"] });
    expect(tripsBetween([at("lake")], [at("lake")])).toEqual([]);
    expect(tripsBetween([at("lake")], [at("forest")])).toEqual(["alpha"]);
    expect(tripsBetween([apprentice("a", "alpha")], [apprentice("a", "beta")])).toEqual(["beta"]);
  });

  test("an apprentice that moves out of a workshop charges that workshop", () => {
    expect(tripsBetween([apprentice("a", "alpha")], [apprentice("a", "/x", { place: "outskirts" })])).toEqual(["alpha"]);
  });
});

describe("use and wear", () => {
  const T0 = 1_000_000;

  test("wear rises with every trip, and never reaches 1", () => {
    let memory = emptyMemory();
    let last = 0;
    for (let i = 0; i < 100; i++) {
      memory = withTrips(memory, ["alpha"], T0);
      const wear = wearOf(useAt(memory.paths.alpha, T0));
      expect(wear).toBeGreaterThan(last);
      expect(wear).toBeLessThan(1);
      last = wear;
    }
  });

  test("trips of one batch count together, each project on its own path", () => {
    const memory = withTrips(emptyMemory(), ["alpha", "alpha", "beta"], T0);
    expect(useAt(memory.paths.alpha, T0)).toBe(2);
    expect(useAt(memory.paths.beta, T0)).toBe(1);
  });

  test("use halves after the half-life and keeps falling without trips", () => {
    const memory = walked(emptyMemory(), "alpha", 8, T0);
    expect(useAt(memory.paths.alpha, T0 + HALF_LIFE_MS)).toBeCloseTo(4, 10);
    expect(useAt(memory.paths.alpha, T0 + 2 * HALF_LIFE_MS)).toBeCloseTo(2, 10);
    expect(wearOf(useAt(memory.paths.alpha, T0 + HALF_LIFE_MS))).toBeLessThan(wearOf(8));
  });

  test("a clock that went back never raises use", () => {
    const memory = walked(emptyMemory(), "alpha", 8, T0);
    expect(useAt(memory.paths.alpha, T0 - 1000)).toBe(8);
  });

  test("a new trip adds to what has decayed since the last", () => {
    const first = walked(emptyMemory(), "alpha", 8, T0);
    const second = walked(first, "alpha", 1, T0 + HALF_LIFE_MS);
    expect(useAt(second.paths.alpha, T0 + HALF_LIFE_MS)).toBeCloseTo(5, 10);
  });

  test("the view lists only worn paths, rounded, of the workshops that exist", () => {
    const memory = walked(withTrips(emptyMemory(), [...Array(60).fill("alpha"), "gone"], T0), "beta", 0.5, T0);
    const view = viewOf(memory, ["alpha", "beta"], T0);
    expect(Object.keys(view.wear)).toEqual(["alpha"]);
    expect(view.wear.alpha).toBe(Math.round(wearOf(60) * 100) / 100);
  });

  test("an unchanged memory is the same object", () => {
    const memory = emptyMemory();
    expect(withTrips(memory, [], T0)).toBe(memory);
  });
});

describe("last activity", () => {
  const key = (s: BoardSession) => (s.project.startsWith("/out") ? undefined : s.project);

  test("is the latest stamp any session of a workshop carries, ended ones included", () => {
    const memory = seenSessions(
      emptyMemory(),
      [
        { id: "a", project: "alpha", lastEventTs: "2026-12-10T10:00:00.000Z" },
        { id: "b", project: "alpha", endedAt: "2026-12-12T10:00:00.000Z", lastEventTs: "2026-12-11T10:00:00.000Z" },
        { id: "c", project: "beta", startedAt: "2026-12-01T00:00:00.000Z" },
      ],
      key,
    );
    expect(memory.active).toEqual({ alpha: Date.parse("2026-12-12T10:00:00.000Z"), beta: Date.parse("2026-12-01T00:00:00.000Z") });
  });

  test("outlives the session: an ended one whose workshop has no live agent is kept, and an older sighting never lowers it", () => {
    const ended = seenSessions(emptyMemory(), [{ id: "a", project: "alpha", endedAt: "2026-12-12T10:00:00.000Z" }], key);
    const later = seenSessions(ended, [], key);
    expect(later).toBe(ended);
    const older = seenSessions(ended, [{ id: "z", project: "alpha", lastEventTs: "2026-12-01T00:00:00.000Z" }], key);
    expect(older).toBe(ended);
    expect(viewOf(older, ["alpha"], 0).lastActive).toEqual({ alpha: Date.parse("2026-12-12T10:00:00.000Z") });
  });

  test("a session outside any workshop is not recorded, and a stamp that does not parse is ignored", () => {
    const memory = seenSessions(
      emptyMemory(),
      [
        { id: "a", project: "/out/x", lastEventTs: "2026-12-12T10:00:00.000Z" },
        { id: "b", project: "alpha", lastEventTs: "not a date" },
      ],
      key,
    );
    expect(memory.active).toEqual({});
  });
});

describe("a corrupt or missing file", () => {
  const fresh = emptyMemory();

  test("starts fresh", () => {
    expect(parseMemory(undefined)).toEqual(fresh);
    expect(parseMemory("")).toEqual(fresh);
    expect(parseMemory("not json at all {{")).toEqual(fresh);
    expect(parseMemory('{"paths":{"alpha":{"use":3,"at":')).toEqual(fresh);
    expect(parseMemory("[1,2,3]")).toEqual(fresh);
    expect(parseMemory("null")).toEqual(fresh);
    expect(parseMemory("42")).toEqual(fresh);
    expect(parseMemory('"text"')).toEqual(fresh);
  });

  test("keeps what still reads and drops wrongly typed entries", () => {
    const text = JSON.stringify({
      paths: { good: { use: 3, at: 10 }, str: { use: "3", at: 10 }, neg: { use: -1, at: 10 }, nul: null, nan: { use: null, at: 1 }, num: 5 },
      active: { good: 20, bad: "yesterday", nul: null },
    });
    expect(parseMemory(text)).toEqual({ paths: { good: { use: 3, at: 10 } }, active: { good: 20 } });
  });

  test("a paths or active of the wrong shape is ignored on its own", () => {
    expect(parseMemory('{"paths":[1],"active":{"a":4}}')).toEqual({ paths: {}, active: { a: 4 } });
    expect(parseMemory('{"paths":"x","active":7}')).toEqual(fresh);
  });
});
