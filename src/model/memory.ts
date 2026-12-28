import type { BoardSession } from "./board";
import type { Apprentice } from "./village";
import { overgrowth, RECEDES_MS, type Receding } from "./weeds";

/** What the village remembers between runs, since Tenaza's board shows an ended session for only 24 h. */
export interface Memory {
  /** Walks along a workshop's path, decayed to `at`. */
  paths: Record<string, { use: number; at: number }>;
  /** ms; the day first seen if never active. */
  active: Record<string, number>;
  /** The cover a workshop's weeds had when activity returned, so they clear over days instead of at once. */
  receding: Record<string, Receding>;
  /** When the last run of each still-open ticket ended, by project and then by ticket. */
  runs: Record<string, Record<string, number>>;
}

export interface EndedRun {
  project: string;
  ticket: string;
  at: number;
}

export interface VillageMemory {
  /** 0..1, holding only the paths worn enough to show. */
  wear: Record<string, number>;
  lastActive: Record<string, number>;
  /** Only the recessions still under way. */
  receding?: Record<string, Receding>;
}

const DAY_MS = 86_400_000;
/** A season untouched is grass again; a weekend away barely shows. */
export const HALF_LIFE_MS = 21 * DAY_MS;
/** This many walks wear a path to about two thirds: a busy day of agents going back and forth. */
export const WEAR_SCALE = 30;
/** Below this a path looks unworn, so it is not sent. */
const FAINT = 0.02;

export const emptyMemory = (): Memory => ({ paths: {}, active: {}, receding: {}, runs: {} });

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** A missing, truncated or hand-mangled file is a village with no memory: whatever of it still reads is kept. */
export function parseMemory(text: string | undefined): Memory {
  const memory = emptyMemory();
  let raw: unknown;
  try {
    raw = text === undefined ? undefined : JSON.parse(text);
  } catch {
    return memory;
  }
  if (typeof raw !== "object" || raw === null) return memory;
  const { paths, active, receding, runs } = raw as { paths?: unknown; active?: unknown; receding?: unknown; runs?: unknown };
  if (typeof paths === "object" && paths !== null) {
    for (const [project, entry] of Object.entries(paths)) {
      const { use, at } = (entry ?? {}) as { use?: unknown; at?: unknown };
      if (finite(use) && finite(at) && use >= 0) memory.paths[project] = { use, at };
    }
  }
  if (typeof active === "object" && active !== null) {
    for (const [project, at] of Object.entries(active)) if (finite(at)) memory.active[project] = at;
  }
  if (typeof receding === "object" && receding !== null) {
    for (const [project, entry] of Object.entries(receding)) {
      const { from, at } = (entry ?? {}) as { from?: unknown; at?: unknown };
      if (finite(from) && finite(at) && from > 0) memory.receding[project] = { from: Math.min(1, from), at };
    }
  }
  if (typeof runs === "object" && runs !== null) {
    for (const [project, tickets] of Object.entries(runs)) {
      const ends = Object.entries((tickets ?? {}) as Record<string, unknown>).filter((end): end is [string, number] => finite(end[1]));
      if (ends.length > 0) memory.runs[project] = Object.fromEntries(ends);
    }
  }
  return memory;
}

/** Computed from the stamp, so a restart loses nothing. */
export function useAt(entry: { use: number; at: number } | undefined, now: number): number {
  if (entry === undefined) return 0;
  return entry.use * 0.5 ** (Math.max(0, now - entry.at) / HALF_LIFE_MS);
}

export const wearOf = (use: number): number => 1 - Math.exp(-use / WEAR_SCALE);

export function walked(memory: Memory, project: string, trips: number, now: number): Memory {
  if (trips <= 0) return memory;
  return { ...memory, paths: { ...memory.paths, [project]: { use: useAt(memory.paths[project], now) + trips, at: now } } };
}

/** Counts a walk when the page walks the apprentice. With no prior village (start, Tenaza outage) none counts. */
export function tripsBetween(before: readonly Apprentice[] | undefined, after: readonly Apprentice[]): string[] {
  if (before === undefined) return [];
  const was = new Map(before.map((a) => [a.id, a] as const));
  const trips: string[] = [];
  const at = (a: Apprentice) => (a.place === "workshop" ? a.project : undefined);
  for (const a of after) {
    const prev = was.get(a.id);
    if (prev === undefined) {
      const home = at(a);
      if (home !== undefined) trips.push(home);
    } else if (prev.place !== a.place || prev.project !== a.project || prev.work?.site !== a.work?.site) {
      const home = at(a) ?? at(prev);
      if (home !== undefined) trips.push(home);
    }
  }
  const stays = new Set(after.map((a) => a.id));
  for (const a of before) {
    const home = at(a);
    if (!stays.has(a.id) && home !== undefined) trips.push(home);
  }
  return trips;
}

export function withTrips(memory: Memory, trips: readonly string[], now: number): Memory {
  const counts = new Map<string, number>();
  for (const project of trips) counts.set(project, (counts.get(project) ?? 0) + 1);
  let next = memory;
  for (const [project, n] of counts) next = walked(next, project, n, now);
  return next;
}

export function seenSessions(memory: Memory, sessions: readonly BoardSession[], keyOf: (session: BoardSession) => string | undefined): Memory {
  let active = memory.active;
  let receding = memory.receding;
  for (const session of sessions) {
    const key = keyOf(session);
    if (key === undefined) continue;
    for (const stamp of [session.lastEventTs, session.endedAt, session.startedAt]) {
      const at = stamp === undefined ? NaN : Date.parse(stamp);
      const was = active[key];
      if (!Number.isFinite(at) || (was !== undefined && at <= was)) continue;
      active = { ...active, [key]: at };
      // Cover is read off the idle stretch this activity ends, so only a workshop that had begun to grow weeds has any to clear.
      const from = was === undefined ? 0 : overgrowth(at - was);
      if (from > 0) receding = { ...receding, [key]: { from, at } };
    }
  }
  return active === memory.active ? memory : { ...memory, active, receding };
}

export const endedRuns = ({ runs }: Memory): EndedRun[] =>
  Object.entries(runs).flatMap(([project, tickets]) => Object.entries(tickets).map(([ticket, at]) => ({ project, ticket, at })));

/** `isOpen` answers undefined when it cannot tell, which keeps a run already remembered and adds none. */
export function seenRuns(
  memory: Memory,
  sessions: readonly BoardSession[],
  keyOf: (session: BoardSession) => string | undefined,
  isOpen: (project: string, ticket: string) => boolean | undefined,
): Memory {
  const asked = new Map<string, boolean | undefined>();
  const open = ({ project, ticket }: Pick<EndedRun, "project" | "ticket">) => {
    const key = JSON.stringify([project, ticket]);
    if (!asked.has(key)) asked.set(key, isOpen(project, ticket));
    return asked.get(key);
  };
  const before = endedRuns(memory);
  const kept = before.filter((run) => open(run) !== false);
  let changed = kept.length < before.length;
  const ends = new Map(kept.map((run) => [JSON.stringify([run.project, run.ticket]), run]));
  for (const session of sessions) {
    const project = keyOf(session);
    const at = Date.parse(session.endedAt ?? "");
    if (project === undefined || session.ticket === undefined || Number.isNaN(at)) continue;
    const run = { project, ticket: session.ticket, at };
    const key = JSON.stringify([project, run.ticket]);
    if ((ends.get(key)?.at ?? Number.NEGATIVE_INFINITY) >= at || open(run) !== true) continue;
    ends.set(key, run);
    changed = true;
  }
  if (!changed) return memory;
  const runs: Memory["runs"] = {};
  for (const { project, ticket, at } of ends.values()) runs[project] = { ...runs[project], [ticket]: at };
  return { ...memory, runs };
}

/** The idle clock of a workshop nobody has worked since aldea began to remember starts the day it is first seen. */
export function seenWorkshops(memory: Memory, projects: readonly string[], now: number): Memory {
  const fresh = projects.filter((project) => memory.active[project] === undefined);
  if (fresh.length === 0) return memory;
  return { ...memory, active: { ...memory.active, ...Object.fromEntries(fresh.map((project) => [project, now])) } };
}

/** Wear is rounded, since the page is sent a new village whenever this changes. */
export function viewOf(memory: Memory, projects: readonly string[], now: number): VillageMemory {
  const wear: Record<string, number> = {};
  const lastActive: Record<string, number> = {};
  const receding: Record<string, Receding> = {};
  for (const project of projects) {
    const w = wearOf(useAt(memory.paths[project], now));
    if (w >= FAINT) wear[project] = Math.round(w * 100) / 100;
    const at = memory.active[project];
    if (at !== undefined) lastActive[project] = at;
    const clearing = memory.receding[project];
    if (clearing !== undefined && now - clearing.at < RECEDES_MS) receding[project] = clearing;
  }
  return { wear, lastActive, receding };
}
