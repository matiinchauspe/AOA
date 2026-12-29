import { existsSync, mkdirSync, readFileSync, renameSync, watch, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Board } from "../model/board";
import { NO_PROJECT } from "../model/home";
import { endedRuns, parseMemory, seenRuns, seenSessions, seenWorkshops, tripsBetween, viewOf, withTrips, type Memory } from "../model/memory";
import { placed } from "../model/places";
import { parseSheet, type Sheet, type SheetError } from "../model/sheet";
import { assignSlots, buildVillage, rememberGathering, ticketsHeld, waitingSpawns, type SlotBook, type Sources, type Spawn, type Village } from "../model/village";
import type { CommitCounter } from "./github";
import { placeFacts, type Places } from "./places";
import type { Snapshot } from "./workshop";

export type VillageMessage =
  | { status: "up"; village: Village; sheetError?: SheetError }
  | { status: "down" };

/** Without a bound, a claude that failed before labelling would hold its session in the Square for good. */
const SPAWN_TTL_MS = 10 * 60_000;

const OLD_SHEET = "talleres.toml";

export interface WorldOptions {
  /** `ALDEA_HOME`: sheet, plots and memory. Without it nothing is remembered. */
  home?: string;
  places?: Places;
  commitCount?: CommitCounter;
  /** A count grows slowly, and each costs a GraphQL call per repo. */
  commitTtlMs?: number;
  /**
   * The repo the workshop's issues and PRs read, so the buildings are sized by the same one.
   * Throws on a failure rather than answering undefined.
   */
  resolveRepo?(snapshot: Snapshot, project: string): Promise<string | undefined>;
  ticketOpen?(sheet: Sheet, project: string, ticket: string): boolean | undefined;
  pollMs?: number;
  now?: () => number;
  onChange(message: VillageMessage): void;
}

function readText(file: string): string | undefined {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
}

/** A path project that is not a git root is a session outside any repo; a label is taken as a project. */
function outsideRepo(project: string): boolean {
  if (project === NO_PROJECT) return true;
  return project.startsWith("/") && !existsSync(join(project, ".git"));
}

/** The file is rewritten at most this often: every tool call of every session moves a last-activity stamp. */
const MEMORY_SAVE_MS = 5_000;

function readSlots(file: string): SlotBook {
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as Record<string, { zone?: unknown; index?: unknown }>;
    const book: SlotBook = {};
    for (const [project, slot] of Object.entries(raw)) {
      // A plots.json from before the scatter says "ring"; its indexes simply read onto the scatter.
      if ((slot.zone === "forge" || slot.zone === "scatter" || slot.zone === "ring") && Number.isInteger(slot.index)) {
        book[project] = { zone: slot.zone === "forge" ? "forge" : "scatter", index: slot.index as number };
      }
    }
    return book;
  } catch {
    return {};
  }
}

export function createWorld(options: WorldOptions) {
  const { home, places = {}, commitCount, resolveRepo, ticketOpen, onChange } = options;
  const slotsFile = home === undefined ? undefined : join(home, "plots.json");
  let slots: SlotBook = slotsFile === undefined ? {} : readSlots(slotsFile);
  const memoryFile = home === undefined ? undefined : join(home, "memory.json");
  let memory: Memory = parseMemory(memoryFile === undefined ? undefined : readText(memoryFile));
  let unsaved = false;
  let saving: ReturnType<typeof setTimeout> | undefined;
  const commits: Record<string, number> = {};
  let repos: Record<string, string> = {};
  let reported: Board | undefined;
  let sheet: Sheet = new Map();
  let onlyListed = false;
  let sheetError: SheetError | undefined;
  const now = options.now ?? Date.now;
  let spawns: { spawn: Spawn; at: number }[] = [];
  let gathering: Pick<Sources, "activities" | "spots" | "trades"> = {};
  let latest: Snapshot | undefined;

  function saveMemory() {
    clearTimeout(saving);
    saving = undefined;
    if (!unsaved || memoryFile === undefined || home === undefined) return;
    unsaved = false;
    try {
      mkdirSync(home, { recursive: true });
      // Renamed into place, so a crash mid-write never leaves half a file to start fresh from.
      writeFileSync(`${memoryFile}.tmp`, JSON.stringify(memory));
      renameSync(`${memoryFile}.tmp`, memoryFile);
    } catch {
      // The village still shows what it remembers; only the next run loses it.
    }
  }

  function remember(village: Village, sessions: Board["sessions"], outside: ReadonlySet<string>, wasHere: Village | undefined) {
    const at = now();
    const before = memory;
    memory = withTrips(memory, tripsBetween(wasHere?.apprentices, village.apprentices), at);
    const keyOf = (s: Board["sessions"][number]) => (outside.has(s.project) ? undefined : s.project);
    memory = seenSessions(memory, sessions, keyOf);
    if (ticketOpen) memory = seenRuns(memory, sessions, keyOf, (project, ticket) => ticketOpen(sheet, project, ticket));
    memory = seenWorkshops(memory, village.workshops.map((w) => w.project), at);
    if (memory !== before) {
      unsaved = true;
      saving ??= setTimeout(saveMemory, MEMORY_SAVE_MS);
      saving.unref?.();
    }
    village.memory = viewOf(memory, village.workshops.map((w) => w.project), at);
  }

  function loadSheet() {
    if (home === undefined) return;
    let text: string;
    try {
      text = readFileSync(join(home, "workshops.toml"), "utf8");
    } catch (error) {
      sheet = new Map();
      onlyListed = false;
      const missing = (error as NodeJS.ErrnoException).code === "ENOENT";
      if (missing && existsSync(join(home, OLD_SHEET))) sheetError = { message: `${OLD_SHEET} is now workshops.toml: rename the file in ${home}` };
      else sheetError = missing ? undefined : { message: `could not read workshops.toml: ${(error as Error).message}` };
      return;
    }
    const parsed = parseSheet(text);
    // A broken sheet falls back to generic houses so the reported error is never hidden behind an out-of-date layout.
    sheet = parsed.ok ? parsed.sheet : new Map();
    onlyListed = parsed.ok && parsed.onlyListed === true;
    sheetError = parsed.ok ? undefined : parsed.error;
  }

  function rebuild() {
    if (reported === undefined) return;
    loadSheet();
    const board = placed(reported, placeFacts(places, sheet));
    const outside = new Set(board.sessions.map((s) => s.project).filter(outsideRepo));
    const live = board.sessions.filter((session) => session.endedAt === undefined);
    // An answered spawn stays until it expires: dropping it would let a duplicate for the same ticket claim its session.
    spawns = spawns.filter(({ at }) => now() - at < SPAWN_TTL_MS);
    const sources: Sources = { sheet, onlyListed, slots, commits, repos, outside, spawns: spawns.map(({ spawn }) => spawn), ...gathering };
    const village = buildVillage(board, sources);
    gathering = rememberGathering(village);
    if (memoryFile !== undefined) remember(village, board.sessions, outside, latest?.village);
    const wanted = village.workshops.map((w) => ({ project: w.project, forge: sheet.get(w.project)?.forge ?? false }));
    const next = assignSlots(slots, wanted);
    if (Object.keys(next).length !== Object.keys(slots).length) {
      slots = next;
      if (slotsFile !== undefined && home !== undefined) {
        try {
          mkdirSync(home, { recursive: true });
          writeFileSync(slotsFile, JSON.stringify(slots, null, 2));
        } catch {
          // Plots still hold for this run; only the next run's reload loses them.
        }
      }
    }
    latest = { village, board, sheet, onlyListed };
    onChange({ status: "up", village, ...(sheetError ? { sheetError } : {}) });
  }

  const freshSpawns = () => spawns.filter(({ at }) => now() - at < SPAWN_TTL_MS).map(({ spawn }) => spawn);

  const commitTtl = options.commitTtlMs ?? 15 * 60_000;
  const countedAt: Record<string, number> = {};

  async function refreshCommits() {
    if (!commitCount) return;
    const current = latest;
    let changed = false;
    // Skipped while Tenaza is down: an empty answer would turn every Hall back into a Cabin.
    if (current && resolveRepo) {
      const resolved: Record<string, string> = {};
      await Promise.all(
        current.village.workshops.map(async ({ project }) => {
          let repo: string | undefined;
          try {
            repo = await resolveRepo(current, project);
          } catch {
            repo = repos[project];
          }
          if (repo !== undefined) resolved[project] = repo;
        }),
      );
      const key = (record: Record<string, string>) => JSON.stringify(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)));
      changed = key(resolved) !== key(repos);
      repos = resolved;
    }
    const wanted = [...new Set([...Object.values(repos), ...[...sheet.values()].flatMap((entry) => (entry.repo ? [entry.repo] : []))])];
    const due = wanted.filter((repo) => countedAt[repo] === undefined || now() - countedAt[repo] >= commitTtl);
    await Promise.all(
      due.map(async (repo) => {
        const count = await commitCount(repo);
        // A failed call keeps the last known count, so a gh hiccup never shrinks a Hall, and is retried on the next poll.
        if (count === undefined) return;
        countedAt[repo] = now();
        if (commits[repo] !== count) {
          commits[repo] = count;
          changed = true;
        }
      }),
    );
    if (changed) rebuild();
  }

  let recounting: Promise<void> | undefined;
  let followUp: Promise<void> | undefined;
  /**
   * One recount at a time, so a slow gh never stacks them; one asked for meanwhile runs once after it,
   * since what prompted it (a `workshops.toml` edit) may postdate what the running one read.
   */
  function recount(): Promise<void> {
    if (recounting === undefined) {
      recounting = refreshCommits().finally(() => (recounting = undefined));
      return recounting;
    }
    followUp ??= recounting
      .catch(() => {})
      .then(() => {
        followUp = undefined;
        return recount();
      });
    return followUp;
  }

  const poll = setInterval(() => {
    rebuild();
    void recount();
  }, options.pollMs ?? 60_000);

  let watcher: ReturnType<typeof watch> | undefined;
  if (home !== undefined) {
    try {
      watcher = watch(home, (_event, file) => {
        if (file === "workshops.toml") {
          rebuild();
          void recount();
        }
      });
    } catch {
      // No directory yet: the poll still picks the sheet up once it exists.
    }
  }

  return {
    setBoard(next: Board) {
      const first = reported === undefined;
      reported = next;
      rebuild();
      if (first) void recount();
    },
    liveIds: () => (reported?.sessions ?? []).filter((s) => s.endedAt === undefined).map((s) => s.id),
    ticketsHeld: () =>
      ticketsHeld(
        (reported?.sessions ?? []).filter((s) => s.endedAt === undefined),
        freshSpawns(),
      ),
    waitingSpawns: () => waitingSpawns((reported?.sessions ?? []).filter((s) => s.endedAt === undefined), freshSpawns()),
    addSpawn(spawn: Spawn) {
      spawns.push({ spawn, at: now() });
      rebuild();
    },
    /** Without this the poll republishes a village from a board Tenaza has stopped serving. */
    setDown() {
      reported = undefined;
      latest = undefined;
    },
    recount,
    endedRuns: () => endedRuns(memory),
    /** Undefined while Tenaza is down, so the workshop route answers 503. */
    snapshot: () => latest,
    stop() {
      clearInterval(poll);
      watcher?.close();
      saveMemory();
    },
  };
}
