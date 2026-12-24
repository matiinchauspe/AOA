import { describe, expect, test } from "bun:test";
import { buildVillage } from "../../model/village";
import { lanternsLit, skyAt } from "./daylight";
import { ALERT_MS, AMBIENT_FPS, FULL, gapOf, levelsOf, metered, paceOf, qualityOf, refreshOf, relearned, TYPING_FPS, UNATTENDED_MS, WARM_UP_FRAMES, WINDOW_FRAMES, type Liveliness, type Meter } from "./frames";
import type { Measure } from "./plates";
import { sceneList, type Labels } from "./scenelist";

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
  test("a waiting agent bobbing, a lit night, an owner line or clouds and birds alone ask at the ambient pace", () => {
    for (const over of smallMotion) expect(paceOf({ ...idleDay, ...over })).toBe("ambient");
  });

  test("a bobbing agent, a lit night or weather asks even from the far view", () => {
    for (const over of [{ restless: () => true }, { lit: true }, { weathered: true }]) expect(paceOf({ ...idleDay, ...over, zoom: 0.2 })).toBe("ambient");
  });

  test("by night an empty village seen from the far view still has its clouds and fountain moving, so it keeps the ambient pace", () => {
    const empty = buildVillage({ sessions: [] }, { sheet: new Map(), slots: {}, commits: {}, outside: new Set() });
    const light = skyAt(0);
    const zoom = 0.2;
    const measure = { font: "", measureText: () => ({ width: 6 }) } as unknown as Measure;
    const movingAt = (now: number) => {
      const { items } = sceneList(empty, { open: new Map(), now }, { size: { width: 1440, height: 900 }, camera: { x: 0, y: 0, zoom }, light, labels: {} as Labels }, measure);
      return {
        clouds: items.find((item) => item.kind === "clouds"),
        fountain: items.flatMap((item) => (item.kind === "prop" && item.prop.still?.startsWith("square|water") ? [item.prop.still] : [])),
      };
    };
    const [before, after] = [movingAt(1_000_000), movingAt(1_001_000)];
    expect(before.clouds).toBeDefined();
    expect(after.clouds).not.toEqual(before.clouds);
    expect(before.fountain.length).toBeGreaterThan(0);
    expect(after.fountain).not.toEqual(before.fountain);
    expect(paceOf({ ...idleDay, lit: lanternsLit(light), zoom })).toBe("ambient");
  });

  test("zoomed out to the far view by day, with no agent moving, the village rests", () => {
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

const READY: Meter = { ...FULL, warm: 0, refresh: REFRESH };

class Run {
  at = 0;
  constructor(
    public meter: Meter,
    readonly dpr = 2,
  ) {}
  frame(took: { ms: number; busy: number }, due = 0, moved = false) {
    this.meter = metered(this.meter, { at: this.at, due, moved, ...took }, this.dpr);
    this.at += Math.max(took.ms, due);
  }
  until(level: number, within: number, { due = 0, took = (_: number): { ms: number; busy: number } => ON_TIME } = {}): number {
    const from = this.at;
    for (let i = 0; this.at - from < within; i++) {
      this.frame(took(i), due);
      if (this.meter.level <= level) return this.at - from;
    }
    return Infinity;
  }
  rest(ms: number, due = 0) {
    this.until(-1, ms, { due });
  }
  gesture(frames = 3 * WINDOW_FRAMES) {
    for (let i = 0; i < frames; i++) this.frame(GPU_SLOW, 0, true);
  }
}
const AMBIENT = 1000 / AMBIENT_FPS;

let clock = 0;

function windowOf(meter: Meter, slow: number, dpr = 2, missed = GPU_SLOW): Meter {
  const run = new Run(meter, dpr);
  run.at = clock;
  for (let i = 0; i < WINDOW_FRAMES; i++) run.frame(i < slow ? missed : ON_TIME);
  clock = run.at;
  return run.meter;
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
    for (let i = 0; i < WINDOW_FRAMES - 1; i++) m = metered(m, { at: i * GPU_SLOW.ms, due: 0, moved: false, ...GPU_SLOW }, 2);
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
    let m: Meter = { ...FULL, refresh: REFRESH };
    for (let i = 0; i < WARM_UP_FRAMES; i++) m = metered(m, { at: i * GPU_SLOW.ms, due: 0, moved: false, ...GPU_SLOW }, 2);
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

describe("every step taken comes back once the map runs smoothly", () => {
  const taken = (level = 3): Run => new Run({ ...READY, level });

  test("a few seconds after the slow frames end, at any pace and from the deepest step", () => {
    for (const due of [0, AMBIENT, 1000 / TYPING_FPS]) expect(taken().until(0, 60_000, { due })).toBeLessThan(10_000);
    expect(taken(levelsOf(2)).until(0, 60_000, { due: AMBIENT })).toBeLessThan(25_000);
  });

  test("though a steady one frame in twenty misses its vsync", () => {
    const took = (i: number) => (i % 20 === 7 ? GPU_SLOW : ON_TIME);
    expect(taken().until(0, 60_000, { took })).toBeLessThan(10_000);
  });

  test("at the ambient pace, where a frame that misses one vsync is still on time for the next one drawn", () => {
    expect(taken().until(0, 60_000, { due: AMBIENT, took: () => GPU_SLOW })).toBeLessThan(10_000);
    const late = new Run(READY);
    for (let i = 0; i < 3 * WINDOW_FRAMES; i++) late.frame({ ms: AMBIENT * 1.5, busy: 4 }, AMBIENT);
    expect(late.meter.level).toBeGreaterThan(0);
  });

  test("however many gestures came before, each cutting short a step just given back", () => {
    for (const due of [0, AMBIENT]) {
      const run = new Run(READY);
      for (let k = 0; k < 30; k++) {
        run.gesture();
        run.rest(2_500, due);
      }
      run.gesture();
      expect(run.until(1, 600_000, { due })).toBeLessThan(due ? 25_000 : 45_000);
    }
  });

  test("sooner once the gesture that failed them is over, even while a walking agent keeps the full rate", () => {
    const run = new Run({ ...READY, level: 2, patience: 16_000 });
    run.gesture(WINDOW_FRAMES);
    expect(run.meter.level).toBe(3);
    expect(run.until(1, 60_000)).toBeLessThan(10_000);
  });

  test("a gesture that ends mid window takes no step once the map is at rest", () => {
    const run = new Run(READY);
    run.gesture(WINDOW_FRAMES / 2);
    run.rest(20_000, AMBIENT);
    expect(run.meter.level).toBe(0);
    run.gesture(WINDOW_FRAMES + WINDOW_FRAMES / 2);
    const { level } = run.meter;
    for (let i = 0; i < 90; i++) {
      run.frame(ON_TIME, AMBIENT);
      expect(run.meter.level).toBeLessThanOrEqual(level);
    }
    const walked = new Run(READY);
    walked.gesture(WINDOW_FRAMES / 4);
    for (let i = 0; i < 2 * WINDOW_FRAMES; i++) {
      walked.frame(ON_TIME);
      expect(walked.meter.level).toBe(0);
    }
  });

  test("a stray short gap does not make every later frame look slow", () => {
    const run = new Run(READY);
    run.frame({ ms: REFRESH * 1.4, busy: 4 });
    run.frame({ ms: REFRESH * 0.6, busy: 4 });
    run.rest(60_000);
    expect(run.meter.level).toBe(0);
    expect(run.meter.refresh).toBeCloseTo(REFRESH, 0);
  });

  test("on a slower screen, once a few bare frames have shown its refresh", () => {
    const slower = { ms: 1000 / 60, busy: 4 };
    const run = taken(0);
    for (let i = 0; i < WINDOW_FRAMES && !run.meter.doubt; i++) run.frame(slower);
    expect(run.meter.doubt).toBe(true);
    run.meter = relearned(run.meter, [30, slower.ms, slower.ms, slower.ms]);
    expect(run.meter.doubt).toBe(false);
    expect(run.until(0, 60_000, { took: () => slower })).toBeLessThan(10_000);
    run.until(-1, 20_000, { took: () => slower });
    expect(run.meter.level).toBe(0);
  });

  const stops = (run: Run, ms: number, took: { ms: number; busy: number }, refresh: number) => {
    let count = 0;
    for (const end = run.at + ms; run.at < end; ) {
      run.frame(took, 0, true);
      if (!run.meter.doubt) continue;
      count++;
      run.meter = relearned(run.meter, [refresh, refresh, refresh, refresh]);
    }
    return count;
  };

  test("a long heavy load does not stop the map again and again to learn a refresh it knows", () => {
    for (const took of [GPU_SLOW, JS_SLOW, { ms: 25, busy: 22 }]) expect(stops(taken(0), 25_000, took, REFRESH)).toBe(1);
  });

  test("a slower screen is still learnt when the refresh was checked just before", () => {
    const run = taken(0);
    stops(run, 1_000, GPU_SLOW, REFRESH);
    stops(run, 60_000, { ms: 1000 / 60, busy: 4 }, 1000 / 60);
    expect(run.meter.refresh).toBeCloseTo(1000 / 60, 1);
    expect(run.meter.level).toBe(0);
  });

  test("on a faster screen the bar follows it up", () => {
    const run = new Run({ ...READY, refresh: 1000 / 60 });
    run.rest(2_000);
    run.gesture();
    expect(run.meter.level).toBeGreaterThan(0);
  });

  test("a load the map cannot carry is not retried every few seconds", () => {
    const run = taken(1);
    let last = 1;
    let tries = 0;
    for (const end = 120_000; run.at < end; ) {
      run.frame(run.meter.level === 0 ? GPU_SLOW : ON_TIME);
      if (run.meter.level < last) tries++;
      last = run.meter.level;
    }
    expect(tries).toBeGreaterThan(0);
    expect(tries).toBeLessThan(12);
  });

  test("a frame rate too low to fill a window before the wait is over gives nothing back", () => {
    const run = taken(3);
    expect(run.until(2, 60_000, { took: () => ({ ms: 80, busy: 70 }) })).toBe(Infinity);
  });

  test("a map at rest that lost a step keeps a slow beat until it is whole", () => {
    expect(gapOf("rest", true)).toBe(1000 / TYPING_FPS);
    expect(gapOf("rest", false)).toBeUndefined();
    expect(gapOf("asleep", true)).toBeUndefined();
    expect(gapOf("ambient", true)).toBe(AMBIENT);
  });
});

describe("the refresh the screen really has", () => {
  test("a frame that lands late or early on the clock does not move it", () => {
    expect(refreshOf([8.3, 11.4, 5.2, 8.4])).toBeCloseTo(8.33, 0);
  });
  test("frames held up by a busy page or a loaded GPU do not hide it", () => {
    expect(refreshOf([52, 16.7, 8.3, 8.4, 8.3, 30])).toBeCloseTo(8.33, 0);
  });
});
