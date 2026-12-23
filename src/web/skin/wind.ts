/** Pixi keeps a tree's last drawing while its lean rounds to the same step, so a calm tree costs nothing. */
const STEP = 1 / 320;

export const GUST_MEAN = 0.65;

/**
 * How hard the wind blows at `along` (a tile's x + y). Everything the wind moves reads this one
 * number, so a gust that bends a tree is the same one that pushes the smoke and snaps the flags; its phase
 * runs with `along`, so it crosses the map as a front rather than hitting every tree at once.
 */
export function gustAt(seconds: number, along: number): number {
  const g = GUST_MEAN + 0.35 * Math.sin(seconds * 0.37 - along * 0.05) + 0.2 * Math.sin(seconds * 1.1 + 2 - along * 0.12);
  return Math.min(1.2, Math.max(0.1, g));
}

/** Radians per unit of gust. */
export const SWAY = { oak: 0.04, pine: 0.022, bush: 0.03, reed: 0.06 } as const;

/** Radians about the foot. */
export function leanAt(x: number, y: number, seconds: number, amp: number = SWAY.oak): number {
  const along = x + y;
  const gust = gustAt(seconds, along);
  const flutter = Math.sin(seconds * 1.5 + along * 0.35);
  return Math.round((amp * gust * (flutter + 0.8)) / STEP) * STEP;
}

/** Below this zoom a tree or a streak on the river is a few pixels wide, so its movement would be noise, not motion. */
export const WIND_ZOOM = 0.6;
