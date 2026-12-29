export const RAIL_DEFAULT = 392;
/** A talk is prose, which the panels' width breaks into too many lines. */
export const QUEUE_DEFAULT = 580;
export const RAIL_MIN = 320;
/** The map keeps at least this much, so a rail dragged wide never hides the village. */
const MAP_MIN = 360;

export const RAIL_STORAGE_KEY = "aldea.rail.width";
export const QUEUE_STORAGE_KEY = "aldea.queue.width";

export function railMax(whole: number): number {
  return Math.max(RAIL_MIN, whole - MAP_MIN);
}

export function clampRail(width: number, whole: number): number {
  return Math.round(Math.min(Math.max(width, RAIL_MIN), railMax(whole)));
}

export function loadRailWidth(storage: Pick<Storage, "getItem"> | undefined, key = RAIL_STORAGE_KEY): number | undefined {
  try {
    const width = Number(storage?.getItem(key));
    return Number.isFinite(width) && width > 0 ? width : undefined;
  } catch {
    return undefined;
  }
}

export function saveRailWidth(storage: Pick<Storage, "setItem"> | undefined, width: number, key = RAIL_STORAGE_KEY): void {
  try {
    storage?.setItem(key, String(width));
  } catch {
    // The width still applies for this page load without persistence.
  }
}
