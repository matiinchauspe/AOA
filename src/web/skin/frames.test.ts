import { describe, expect, test } from "bun:test";
import { ALERT_MS, AMBIENT_FPS, gapOf, paceOf, TYPING_FPS, UNATTENDED_MS, type Liveliness } from "./frames";

const idleDay: Liveliness = {
  reduced: false,
  moving: false,
  walks: 0,
  beats: 0,
  sinceAlert: undefined,
  sinceStir: 0,
  lit: false,
  owned: 0,
  zoom: 1,
  typing: false,
  restless: () => false,
};

const smallMotion: Partial<Liveliness>[] = [{ restless: () => true }, { lit: true }, { owned: 1 }, {}];
const realEvents: Partial<Liveliness>[] = [{ walks: 1 }, { beats: 1 }, { moving: true }, { sinceAlert: 0 }];

describe("small, repeating motion draws at the ambient pace", () => {
  test("a waiting agent bobbing, fireflies, an owner line or clouds and birds alone ask at the ambient pace", () => {
    for (const over of smallMotion) expect(paceOf({ ...idleDay, ...over })).toBe("ambient");
  });

  test("a bobbing agent or a lit night asks even from the far view, where clouds and birds are not drawn", () => {
    for (const over of [{ restless: () => true }, { lit: true }]) expect(paceOf({ ...idleDay, ...over, zoom: 0.2 })).toBe("ambient");
  });

  test("zoomed out to the far view with nothing moving, the village rests", () => {
    expect(paceOf({ ...idleDay, zoom: 0.2 })).toBe("rest");
  });

  test("reduced motion never asks for decoration or agents, only for a roof or the island to finish moving", () => {
    for (const over of [...smallMotion, { walks: 1 }, { beats: 1 }, { sinceAlert: 0 }]) expect(paceOf({ ...idleDay, ...over, reduced: true })).toBe("rest");
    expect(paceOf({ ...idleDay, moving: true, reduced: true })).toBe("every");
  });
});

describe("real events draw at the full rate", () => {
  test("a walking agent, a level-up, the camera panning or flying and a new alert each ask for every frame", () => {
    for (const over of realEvents) expect(paceOf({ ...idleDay, ...over, restless: () => true })).toBe("every");
  });

  test("an alert keeps the full rate for one pulse of its ring, then small motion takes back over", () => {
    expect(paceOf({ ...idleDay, sinceAlert: ALERT_MS - 1 })).toBe("every");
    expect(paceOf({ ...idleDay, sinceAlert: ALERT_MS })).toBe("ambient");
  });
});

describe("nobody looking for a while puts the map to sleep", () => {
  test("30 s with no pointer over the map and no input freezes even a bobbing agent and a lit night", () => {
    expect(UNATTENDED_MS).toBe(30_000);
    expect(paceOf({ ...idleDay, restless: () => true, lit: true, sinceStir: UNATTENDED_MS - 1 })).toBe("ambient");
    for (const over of smallMotion) expect(paceOf({ ...idleDay, ...over, sinceStir: UNATTENDED_MS })).toBe("asleep");
  });

  test("a waking event restarts the 30 s, so the map wakes at once", () => {
    expect(paceOf({ ...idleDay, restless: () => true, sinceStir: 0 })).toBe("ambient");
  });

  test("a walk, a level-up, the camera moving or a new alert draws at the full rate even unattended", () => {
    for (const over of realEvents) expect(paceOf({ ...idleDay, ...over, sinceStir: UNATTENDED_MS * 2 })).toBe("every");
  });

  test("asleep, the map asks for no frame", () => {
    expect(gapOf("asleep")).toBeUndefined();
  });
});

describe("while the human types, the village steps aside for the keys", () => {
  test("a village that would draw every frame or at the ambient pace draws at the typing pace", () => {
    for (const over of [{ walks: 1 }, { sinceAlert: 0 }, ...smallMotion]) {
      expect(paceOf({ ...idleDay, ...over, typing: true })).toBe("typing");
    }
  });

  test("a flying or dragged camera still gets every frame", () => {
    expect(paceOf({ ...idleDay, moving: true, typing: true })).toBe("every");
  });

  test("a village at rest or asleep stays so, and reduced motion still wins", () => {
    expect(paceOf({ ...idleDay, zoom: 0.2, typing: true })).toBe("rest");
    expect(paceOf({ ...idleDay, typing: true, sinceStir: UNATTENDED_MS })).toBe("asleep");
    expect(paceOf({ ...idleDay, reduced: true, walks: 1, typing: true })).toBe("rest");
  });

  test("the typing pace still draws at least once a second, and slower than the ambient pace", () => {
    expect(TYPING_FPS).toBe(1);
    expect(TYPING_FPS).toBeLessThan(AMBIENT_FPS);
  });
});

describe("the gap the loop leaves before its next frame", () => {
  test("every frame leaves none, the throttled paces leave their own, and rest asks for no frame", () => {
    expect(AMBIENT_FPS).toBe(30);
    expect(gapOf("every")).toBe(0);
    expect(gapOf("ambient")).toBe(1000 / AMBIENT_FPS);
    expect(gapOf("typing")).toBe(1000 / TYPING_FPS);
    expect(gapOf("rest")).toBeUndefined();
  });
});
