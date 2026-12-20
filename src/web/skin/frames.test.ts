import { describe, expect, test } from "bun:test";
import { ALERT_MS, AMBIENT_FPS, FULL, gapOf, levelsOf, metered, paceOf, qualityOf, TYPING_FPS, UNATTENDED_MS, WARM_UP_FRAMES, WINDOW_FRAMES, type Liveliness, type Meter } from "./frames";

const idleDay: Liveliness = {
  reduced: false,
  moving: false,
  walks: 0,
  beats: 0,
  sinceAlert: undefined,
  sinceStir: 0,
  lit: false,
  weathered: false,
  owned: 0,
  zoom: 1,
  typing: false,
  restless: () => false,
};

const smallMotion: Partial<Liveliness>[] = [{ restless: () => true }, { lit: true }, { weathered: true }, { owned: 1 }, {}];
const realEvents: Partial<Liveliness>[] = [{ walks: 1 }, { beats: 1 }, { moving: true }, { sinceAlert: 0 }];

describe("small, repeating motion draws at the ambient pace", () => {
  test("a waiting agent bobbing, fireflies, an owner line or clouds and birds alone ask at the ambient pace", () => {
    for (const over of smallMotion) expect(paceOf({ ...idleDay, ...over })).toBe("ambient");
  });

  test("a bobbing agent or a lit night asks even from the far view, where clouds and birds are not drawn", () => {
    for (const over of [{ restless: () => true }, { lit: true }, { weathered: true }]) expect(paceOf({ ...idleDay, ...over, zoom: 0.2 })).toBe("ambient");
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

const REFRESH = 1000 / 120;
const ON_TIME = { ms: REFRESH, busy: REFRESH / 2 };
const GPU_SLOW = { ms: REFRESH * 2, busy: REFRESH / 2 };
const JS_SLOW = { ms: REFRESH * 2, busy: REFRESH * 1.8 };

const READY: Meter = { ...FULL, warm: 0 };

function windowOf(meter: Meter, slow: number, dpr = 2, missed = GPU_SLOW): Meter {
  let m = meter;
  for (let i = 0; i < WINDOW_FRAMES; i++) m = metered(m, i < slow ? missed : ON_TIME, REFRESH, dpr);
  return m;
}

const slowWindow = (m: Meter, dpr = 2) => windowOf(m, WINDOW_FRAMES / 2, dpr);
const jsWindow = (m: Meter, dpr = 2) => windowOf(m, WINDOW_FRAMES / 2, dpr, JS_SLOW);
const calmWindow = (m: Meter, dpr = 2) => windowOf(m, 0, dpr);

function calmUntilRestored(meter: Meter): { meter: Meter; windows: number } {
  let m = meter;
  for (let windows = 1; windows < 1000; windows++) {
    m = calmWindow(m);
    if (m.level < meter.level) return { meter: m, windows };
  }
  throw new Error("never restored");
}

describe("the step controller", () => {
  test("starts with every decoration on, at the device's own resolution", () => {
    expect(qualityOf(FULL.level, 2)).toEqual({ step: 0, dpr: 2 });
  });

  test("a window of slow frames takes the next drop step, one at a time", () => {
    let m = READY;
    for (const step of [1, 2, 3, 4, 5] as const) {
      m = slowWindow(m);
      expect(qualityOf(m.level, 2)).toEqual({ step, dpr: 2 });
    }
  });

  test("a frame on time, or a rare missed one, takes no step", () => {
    expect(calmWindow(READY).level).toBe(0);
    expect(windowOf(READY, 3).level).toBe(0);
  });

  test("nothing changes before a whole window is measured", () => {
    let m = READY;
    for (let i = 0; i < WINDOW_FRAMES - 1; i++) m = metered(m, GPU_SLOW, REFRESH, 2);
    expect(m.level).toBe(0);
  });

  test("headroom gives back the last step taken", () => {
    const deep = slowWindow(slowWindow(READY));
    const { meter } = calmUntilRestored(deep);
    expect(meter.level).toBe(1);
    expect(calmUntilRestored(meter).meter.level).toBe(0);
  });

  test("a step given back that brings the slow frames back waits longer before it is tried again", () => {
    const deep = slowWindow(slowWindow(READY));
    const first = calmUntilRestored(deep);
    const again = calmUntilRestored(slowWindow(first.meter));
    expect(again.windows).toBeGreaterThan(first.windows);
  });

  test("the internal resolution drops only after all five steps are off", () => {
    let m = READY;
    for (let i = 0; i < 5; i++) {
      m = slowWindow(m);
      expect(qualityOf(m.level, 2).dpr).toBe(2);
    }
    m = slowWindow(m);
    expect(qualityOf(m.level, 2)).toEqual({ step: 5, dpr: 1.75 });
  });

  test("the resolution never goes below DPR 1", () => {
    let m = READY;
    for (let i = 0; i < 40; i++) m = slowWindow(m);
    expect(m.level).toBe(levelsOf(2));
    expect(qualityOf(m.level, 2)).toEqual({ step: 5, dpr: 1 });
    for (const dpr of [1, 1.5, 3]) expect(qualityOf(levelsOf(dpr), dpr).dpr).toBe(1);
    expect(levelsOf(1)).toBe(5);
  });

  test("a screen already below DPR 1 is never raised, and loses no resolution either", () => {
    expect(levelsOf(0.9)).toBe(5);
    expect(qualityOf(levelsOf(0.9), 0.9).dpr).toBe(0.9);
  });

  test("a level past what a lower-DPR screen offers settles at that screen's floor", () => {
    let m = READY;
    for (let i = 0; i < 40; i++) m = slowWindow(m, 2);
    expect(qualityOf(m.level, 1).dpr).toBe(1);
    expect(slowWindow(m, 1).level).toBe(levelsOf(1));
  });

  test("the frames right after the engine starts are ignored, however slow", () => {
    let m = FULL;
    for (let i = 0; i < WARM_UP_FRAMES; i++) m = metered(m, GPU_SLOW, REFRESH, 2);
    expect(m.level).toBe(0);
    expect(slowWindow(m).level).toBe(1);
  });

  test("slow frames whose own script overran a refresh still take the drop steps", () => {
    let m = READY;
    for (let i = 0; i < 5; i++) m = jsWindow(m);
    expect(qualityOf(m.level, 2)).toEqual({ step: 5, dpr: 2 });
  });

  test("past the drop steps, frames slowed by their script never lower the resolution", () => {
    let m = READY;
    for (let i = 0; i < 5; i++) m = slowWindow(m);
    for (let i = 0; i < 20; i++) m = jsWindow(m);
    expect(qualityOf(m.level, 2)).toEqual({ step: 5, dpr: 2 });
    expect(qualityOf(slowWindow(m).level, 2)).toEqual({ step: 5, dpr: 1.75 });
  });

  test("script-bound frames hold a lowered resolution rather than give it back", () => {
    let m = READY;
    for (let i = 0; i < 6; i++) m = slowWindow(m);
    for (let i = 0; i < 20; i++) m = jsWindow(m);
    expect(qualityOf(m.level, 2)).toEqual({ step: 5, dpr: 1.75 });
  });
});
