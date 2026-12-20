/** Radians. About two degrees leans a crown's top by a pixel or two, which reads as a breeze, not a storm. */
const SWAY = 0.045;
/** Pixi keeps a tree's last drawing while its lean rounds to the same step, so a calm tree costs nothing. */
const STEP = 1 / 320;

/** How hard the wind blows over a tile at a moment, 0 to 1: trees lean with it and chimney smoke drifts on it. */
export const gustAt = (x: number, y: number, seconds: number): number => 0.5 + 0.5 * Math.sin(seconds * 0.4 - (x + y) * 0.09);

export function leanAt(x: number, y: number, seconds: number): number {
  const gust = gustAt(x, y, seconds);
  const flutter = Math.sin(seconds * 1.5 + (x + y) * 0.35);
  return Math.round((SWAY * (0.35 + 0.65 * gust + 0.3 * gust * flutter)) / STEP) * STEP;
}

/** Below this zoom a tree is a few pixels wide, so its sway would be noise, not motion. */
export const WIND_ZOOM = 0.6;
