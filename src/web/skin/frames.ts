import { LOD_ZOOM } from "./scene";
import { PULSE_MS } from "./scenelist";
import type { Step } from "./sky";

const DROP_STEPS = 5;

export interface Liveliness {
  reduced: boolean;
  moving: boolean;
  walks: number;
  beats: number;
  sinceAlert: number | undefined;
  /** Since the pointer last moved over the map, the human gave any input, or an agent walked or changed state. */
  sinceStir: number;
  /** Lanterns lit: fireflies drift all night. */
  lit: boolean;
  weathered: boolean;
  /** The owner line's dashes march. */
  owned: number;
  zoom: number;
  /** Focus is in the terminal panel or a field. */
  typing: boolean;
  /** A worker at its site, a sleeper and a waiter all move in place; asked last, since it reads every apprentice. */
  restless: () => boolean;
}

/** Clouds and birds still drift smoothly at this rate, for about half the idle main-thread cost of the full one. */
export const AMBIENT_FPS = 30;

/** A steady frame stream delays each typed key's echo; a faster heartbeat lengthens the slowest. */
export const TYPING_FPS = 1;

export const UNATTENDED_MS = 30_000;

/** One pulse of the new alert's ring at the full rate, so the eye catches it arriving. */
export const ALERT_MS = PULSE_MS;

/** `asleep` is the map nobody is looking at: decoration freezes where it stands. */
export type Pace = "every" | "ambient" | "typing" | "rest" | "asleep";

export function paceOf(v: Liveliness): Pace {
  // A roof eases and the island grows under reduced motion too, and must finish.
  if (v.moving) return "every";
  if (v.reduced) return "rest";
  const alerting = v.sinceAlert !== undefined && v.sinceAlert < ALERT_MS;
  const pace: Pace =
    v.walks > 0 || v.beats > 0 || alerting
      ? "every"
      : v.sinceStir >= UNATTENDED_MS
        ? "asleep"
        : // Clouds, birds, critters and smoke drift whenever the near view draws them, so only the far view can rest.
          v.lit || v.weathered || v.owned > 0 || v.zoom >= LOD_ZOOM || v.restless()
          ? "ambient"
          : "rest";
  return v.typing && (pace === "every" || pace === "ambient") ? "typing" : pace;
}

/** `lowered` keeps a resting map on a slow beat: with no frame at all, no step it lost could come back. */
export function gapOf(pace: Pace, lowered = false): number | undefined {
  if (pace === "asleep" || (pace === "rest" && !lowered)) return undefined;
  if (pace === "every") return 0;
  return 1000 / (pace === "ambient" ? AMBIENT_FPS : TYPING_FPS);
}

export interface Quality {
  step: 0 | Step;
  dpr: number;
}

/** `level` counts the five drop steps, then each quarter of DPR given up. */
export interface Meter {
  level: number;
  /** Frames still to ignore: the page is still loading. */
  warm: number;
  /** The screen's own gap between frames, as far as it is known. */
  refresh: number;
  /** Every frame of the last window missed, so the screen may be slower than believed. */
  doubt: boolean;
  doubted: number;
  frames: number;
  slow: number;
  /** Slow frames whose own script fit in a refresh: the GPU held them. */
  drawn: number;
  total: number;
  /** Frames in a row that the pace's timer asked for, not a gesture or a walk. */
  paced: number;
  /** When the last slow window ended, or the last step came back. */
  since: number;
  patience: number;
  /** When the camera last moved, until that gesture counts as over. */
  gesture: number | undefined;
  /** The last change gave a step back, too lately to know that it fits. */
  restored: boolean;
}

/**
 * `at` is the vsync the frame was drawn at, `ms` runs from there to the next one, and `busy` to the end of its script.
 * `due` is how long the pace leaves before the next frame drawn, 0 when that is the very next vsync.
 */
export interface Measured {
  at: number;
  ms: number;
  busy: number;
  due: number;
  /** The camera moved since the frame before. */
  moved: boolean;
}

export const WINDOW_FRAMES = 60;
export const WARM_UP_FRAMES = 2 * WINDOW_FRAMES;
/** More than one frame in ten missing its vsync is under the bar; vsync jitter and a stray GC stay well below it. */
const SLOW_SHARE = 0.1;
const HOPELESS_SHARE = 0.9;
const PATIENCE_MS = 2_000;
/** Twice the patience after each step given back too soon, so a step that does not fit is not retried every few seconds. */
const MAX_PATIENCE_MS = 16_000;
/** Between paced frames there is time to spare, so trying a step again costs nobody a frame. */
const MAX_PACED_PATIENCE_MS = 4_000;
/** A step that has stayed back this long fits, and clears what earlier failures cost. */
const PROVEN_MS = 8_000;
/** After this many paced frames the gesture is over, and the slow frames it left must not take a step at rest. */
const SETTLED_FRAMES = 6;
/** Longer than the pause between two notches of a slow wheel. */
const GESTURE_OVER_MS = 300;
/** Learning the refresh stops the map for a few frames, and a load it cannot carry looks just like a slower screen. */
const DOUBT_EVERY_MS = 30_000;
const DPR_STEP = 0.25;

const EMPTY = { frames: 0, slow: 0, drawn: 0, total: 0 };
export const FULL: Meter = { level: 0, warm: WARM_UP_FRAMES, refresh: Infinity, doubt: false, doubted: -Infinity, ...EMPTY, paced: 0, since: 0, patience: PATIENCE_MS, gesture: undefined, restored: false };

export function levelsOf(dpr: number): number {
  return DROP_STEPS + (dpr > 1 ? Math.ceil((dpr - 1) / DPR_STEP) : 0);
}

export function qualityOf(level: number, dpr: number): Quality {
  const step = Math.min(level, DROP_STEPS) as Quality["step"];
  return { step, dpr: level <= DROP_STEPS ? dpr : Math.max(1, dpr - DPR_STEP * (level - DROP_STEPS)) };
}

/** Averaged over neighbours, since a frame that lands late on the clock makes the next gap look short. */
export function refreshOf(gaps: readonly number[]): number {
  const run = Math.min(3, gaps.length);
  let best = Infinity;
  for (let i = 0; run > 0 && i + run <= gaps.length; i++) best = Math.min(best, gaps.slice(i, i + run).reduce((sum, gap) => sum + gap, 0) / run);
  return best;
}

/** `gaps` are of frames that drew nothing, so only the screen can have held them. */
export function relearned(meter: Meter, gaps: readonly number[]): Meter {
  const refresh = refreshOf(gaps);
  return { ...meter, doubt: false, refresh: refresh < Infinity ? refresh : meter.refresh };
}

export function metered(meter: Meter, frame: Measured, dpr: number): Meter {
  if (meter.warm > 0) return { ...meter, warm: meter.warm - 1 };
  const paced = frame.due > 0 ? meter.paced + 1 : 0;
  const over = !frame.moved && meter.gesture !== undefined && frame.at - meter.gesture >= GESTURE_OVER_MS;
  const window = over || paced === SETTLED_FRAMES ? EMPTY : meter;
  const frames = window.frames + 1;
  // Half a refresh of slack: a frame on time can land a little late on the clock, a missed one lands a whole refresh late.
  const missed = frame.ms > Math.max(meter.refresh, frame.due) + meter.refresh / 2;
  const slow = window.slow + (missed ? 1 : 0);
  const drawn = window.drawn + (missed && frame.busy <= meter.refresh ? 1 : 0);
  const total = window.total + frame.ms;
  const next: Meter = { ...meter, frames, slow, drawn, total, paced };
  if (frame.moved) next.gesture = frame.at;
  // What failed under the gesture says little about the still map.
  if (over) Object.assign(next, { gesture: undefined, patience: Math.min(meter.patience, MAX_PACED_PATIENCE_MS) });
  if (frames === WINDOW_FRAMES) {
    const top = levelsOf(dpr);
    const level = Math.min(meter.level, top);
    const doubt = slow / frames >= HOPELESS_SHARE && frame.at - meter.doubted >= DOUBT_EVERY_MS;
    // No screen shows frames faster than its refresh, so a quicker window means the believed one is too long.
    Object.assign(next, EMPTY, { level, refresh: Math.min(meter.refresh, total / frames), doubt, doubted: doubt ? frame.at : meter.doubted });
    if (slow / frames > SLOW_SHARE) {
      // Fewer pixels only spare the GPU, so a frame held up by its script never pays for itself in resolution.
      const under = (level < DROP_STEPS ? slow : drawn) / frames > SLOW_SHARE && level < top;
      const patience = meter.restored ? Math.min(MAX_PATIENCE_MS, next.patience * 2) : next.patience;
      return under ? { ...next, level: level + 1, since: frame.at, patience, restored: false } : { ...next, since: frame.at };
    }
  } else if (slow / frames > SLOW_SHARE) return next;
  const smooth = frame.at - meter.since;
  const spare = frame.due > 0;
  if (meter.restored && smooth >= (spare ? MAX_PACED_PATIENCE_MS : PROVEN_MS)) Object.assign(next, { patience: PATIENCE_MS, restored: false });
  if (next.level === 0 || smooth < (spare ? Math.min(next.patience, MAX_PACED_PATIENCE_MS) : next.patience)) return next;
  return { ...next, ...EMPTY, level: next.level - 1, since: frame.at, restored: true };
}
