export const WEEK_MS = 7 * 86_400_000;
export const RECEDES_MS = 3 * 86_400_000;

const BEGIN_WEEKS = 2;
const FULL_WEEKS = 4;

export interface Receding {
  from: number;
  at: number;
}

export function overgrowth(idleMs: number): number {
  const weeks = idleMs / WEEK_MS;
  return Math.min(1, Math.max(0, (weeks - BEGIN_WEEKS) / (FULL_WEEKS - BEGIN_WEEKS)));
}

/** 0..1. */
export function coverOf(now: number, lastActive: number | undefined, receding: Receding | undefined): number {
  const grown = lastActive === undefined ? 0 : overgrowth(now - lastActive);
  const left = receding === undefined ? 0 : receding.from * Math.max(0, 1 - Math.max(0, now - receding.at) / RECEDES_MS);
  return Math.max(grown, left);
}
