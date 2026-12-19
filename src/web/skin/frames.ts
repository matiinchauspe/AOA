import { LOD_ZOOM } from "./scene";
import { PULSE_MS } from "./scenelist";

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
          v.lit || v.owned > 0 || v.zoom >= LOD_ZOOM || v.restless()
          ? "ambient"
          : "rest";
  return v.typing && (pace === "every" || pace === "ambient") ? "typing" : pace;
}

export function gapOf(pace: Pace): number | undefined {
  if (pace === "rest" || pace === "asleep") return undefined;
  if (pace === "every") return 0;
  return 1000 / (pace === "typing" ? TYPING_FPS : AMBIENT_FPS);
}
