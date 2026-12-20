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

export function gapOf(pace: Pace): number | undefined {
  if (pace === "rest" || pace === "asleep") return undefined;
  if (pace === "every") return 0;
  return 1000 / (pace === "typing" ? TYPING_FPS : AMBIENT_FPS);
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
  frames: number;
  slow: number;
  /** Slow frames whose own script fit in a refresh: the GPU held them. */
  drawn: number;
  calm: number;
  patience: number;
  /** The last change gave a step back: slow frames right after it mean that step does not fit. */
  restored: boolean;
}

/** `ms` runs from the vsync a frame was drawn at to the next one; `busy` from that vsync to the end of its script. */
export interface Measured {
  ms: number;
  busy: number;
}

export const WINDOW_FRAMES = 60;
export const WARM_UP_FRAMES = 2 * WINDOW_FRAMES;
/** More than one frame in ten missing its vsync is under the bar; vsync jitter and a stray GC stay well below it. */
const SLOW_SHARE = 0.1;
const CALM_SHARE = 0.02;
const PATIENCE = 4;
/** Twice the patience after each step given back too soon, so a step that does not fit is not retried every few seconds. */
const MAX_PATIENCE = 64;
const DPR_STEP = 0.25;

export const FULL: Meter = { level: 0, warm: WARM_UP_FRAMES, frames: 0, slow: 0, drawn: 0, calm: 0, patience: PATIENCE, restored: false };

export function levelsOf(dpr: number): number {
  return DROP_STEPS + (dpr > 1 ? Math.ceil((dpr - 1) / DPR_STEP) : 0);
}

export function qualityOf(level: number, dpr: number): Quality {
  const step = Math.min(level, DROP_STEPS) as Quality["step"];
  return { step, dpr: level <= DROP_STEPS ? dpr : Math.max(1, dpr - DPR_STEP * (level - DROP_STEPS)) };
}

export function metered(meter: Meter, frame: Measured, refreshMs: number, dpr: number): Meter {
  if (meter.warm > 0) return { ...meter, warm: meter.warm - 1 };
  const frames = meter.frames + 1;
  // Half a refresh of slack: a frame on time can land a little late on the clock, a missed one lands a whole refresh late.
  const missed = frame.ms > refreshMs * 1.5;
  const slow = meter.slow + (missed ? 1 : 0);
  const drawn = meter.drawn + (missed && frame.busy <= refreshMs ? 1 : 0);
  if (frames < WINDOW_FRAMES) return { ...meter, frames, slow, drawn };
  const top = levelsOf(dpr);
  const level = Math.min(meter.level, top);
  const next = { ...meter, frames: 0, slow: 0, drawn: 0, level };
  // Fewer pixels only spare the GPU, so a frame held up by its script never pays for itself in resolution.
  const under = (level < DROP_STEPS ? slow : drawn) / frames > SLOW_SHARE;
  if (under) {
    if (level === top) return { ...next, calm: 0 };
    const patience = meter.restored ? Math.min(MAX_PATIENCE, meter.patience * 2) : meter.patience;
    return { ...next, level: level + 1, calm: 0, patience, restored: false };
  }
  if (slow / frames > CALM_SHARE) return { ...next, calm: 0 };
  const calm = meter.calm + 1;
  if (calm >= meter.patience && level > 0) return { ...next, level: level - 1, calm: 0, restored: true };
  return { ...next, calm, restored: false };
}
