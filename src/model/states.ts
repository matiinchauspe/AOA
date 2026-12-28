import { computeContextTrack, type ContextTrack } from "./contextbar";
import { sessionState, type SessionState } from "./sessionstate";
import type { Apprentice, Village } from "./village";

export function stateOf(apprentice: Apprentice, village: Pick<Village, "policy">, now: Date): SessionState {
  const stallMs = village.policy === undefined ? Number.POSITIVE_INFINITY : village.policy.stallMinutes * 60_000;
  return sessionState(apprentice.facts, now, stallMs);
}

export interface ContextBar {
  track: ContextTrack;
  label: string;
}

export const kilo = (tokens: number) => `${Math.round(tokens / 1000)}k`;

export function contextBarOf(apprentice: Apprentice, village: Pick<Village, "policy">): ContextBar | undefined {
  const { contextTokens } = apprentice;
  if (contextTokens === undefined || village.policy === undefined) return undefined;
  const threshold = village.policy.contextThresholdTokens;
  return { track: computeContextTrack(contextTokens, threshold), label: `${kilo(contextTokens)} / ${kilo(threshold)}` };
}
