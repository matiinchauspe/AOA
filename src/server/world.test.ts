import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "bun:test";
import type { Board } from "../model/board";
import { grew, tiersOf } from "../web/skin/levelup";
import { createWorld, type VillageMessage, type WorldOptions } from "./world";

const stops: (() => void)[] = [];
afterEach(() => {
  while (stops.length) stops.pop()!();
});

const board: Board = {
  sessions: [
    { id: "a", project: "alpha", lastEventTs: "2026-12-14T10:00:00.000Z" },
    { id: "b", project: "beta", lastEventTs: "2026-12-14T10:00:00.000Z" },
  ],
};

async function world(resolve: WorldOptions["resolveRepo"], options: Partial<WorldOptions> = {}) {
  const asked: string[] = [];
  const messages: VillageMessage[] = [];
  let clock = 0;
  const created = createWorld({
    pollMs: 1_000_000_000,
    now: () => clock,
    commitCount: async (repo) => (asked.push(repo), 1500),
    resolveRepo: resolve,
    onChange: (message) => messages.push(message),
    ...options,
  });
  stops.push(created.stop);
  created.setBoard(board);
  await created.recount();
  asked.length = 0;
  messages.length = 0;
  const tier = (project: string) => created.snapshot()?.village.workshops.find((w) => w.project === project)?.tier;
  return { world: created, asked, messages, tier, advance: (ms: number) => void (clock += ms) };
}

describe("the commit counts", () => {
  test("are not fetched again within their ttl, and are once it has passed", async () => {
    const { world: w, asked, advance } = await world(async (_snapshot, project) => `me/${project}`, { commitTtlMs: 600_000 });
    await w.recount();
    advance(599_999);
    await w.recount();
    expect(asked).toEqual([]);
    advance(1);
    await w.recount();
    expect(asked.sort()).toEqual(["me/alpha", "me/beta"]);
  });

  test("a repo that joins the set is fetched at once, and the ones already counted are not", async () => {
    let beta = "me/beta";
    const { world: w, asked } = await world(async (_snapshot, project) => (project === "beta" ? beta : `me/${project}`));
    beta = "me/gamma";
    await w.recount();
    expect(asked).toEqual(["me/gamma"]);
  });

  test("a recount asked for while one runs runs once more after it", async () => {
    const gates: (() => void)[] = [];
    let held = false;
    let resolves = 0;
    const { world: w } = await world(async (_snapshot, project) => {
      resolves++;
      if (held) await new Promise<void>((open) => gates.push(open));
      return `me/${project}`;
    });
    resolves = 0;
    held = true;
    const first = w.recount();
    const second = w.recount();
    const third = w.recount();
    held = false;
    for (const open of gates) open();
    await Promise.all([first, second, third]);
    expect(resolves).toBe(4);
  });

  test("a poll that resolves the same repos in another order does not rebuild", async () => {
    let flip = false;
    const { world: w, messages } = await world(async (_snapshot, project) => {
      await Bun.sleep((project === "alpha") === flip ? 1 : 15);
      return `me/${project}`;
    });
    flip = true;
    await w.recount();
    expect(messages).toEqual([]);
  });
});

describe("a workshop's resolved repo", () => {
  test("a resolve that throws keeps the previous repo, and only a clean none removes it", async () => {
    let answer: () => Promise<string | undefined> = async () => "me/alpha";
    const { world: w, tier } = await world((_snapshot, project) => (project === "alpha" ? answer() : Promise.resolve(undefined)));
    expect(tier("alpha")).toBe("hall");
    answer = async () => {
      throw new Error("git: index.lock exists");
    };
    await w.recount();
    expect(tier("alpha")).toBe("hall");
    answer = async () => undefined;
    await w.recount();
    expect(tier("alpha")).toBe("cabin");
  });

  test("a Tenaza outage keeps every repo, so reconnecting changes no building", async () => {
    const { world: w, asked, advance } = await world(async (_snapshot, project) => `me/${project}`, { commitTtlMs: 1000 });
    const before = w.snapshot()!.village.workshops;
    w.setDown();
    advance(1000);
    await w.recount();
    expect(asked.sort()).toEqual(["me/alpha", "me/beta"]);
    w.setBoard(board);
    const after = w.snapshot()!.village.workshops;
    expect(tiersOf(after)).toEqual(tiersOf(before));
    expect(grew(tiersOf(before), after)).toEqual([]);
  });
});

describe("the village's memory", () => {
  const homes: string[] = [];
  afterEach(() => {
    while (homes.length) rmSync(homes.pop()!, { recursive: true, force: true });
  });
  const home = () => {
    const dir = mkdtempSync(join(tmpdir(), "aldea-memory-"));
    homes.push(dir);
    return dir;
  };
  const at = (project: string, extra: object = {}) => ({ id: "a", project, lastEventTs: "2026-12-14T10:00:00.000Z", ...extra });
  const memoryOf = (w: { snapshot(): { village: { memory?: { wear: Record<string, number>; lastActive: Record<string, number>; receding?: Record<string, { from: number; at: number }> } } } | undefined }) => w.snapshot()!.village.memory!;

  function walkMany(created: ReturnType<typeof createWorld>, project: string, trips: number) {
    created.setBoard({ sessions: [at(project)] });
    for (let i = 0; i < trips; i++) {
      created.setBoard({ sessions: [at(project, { id: `x${i}` })] });
      created.setBoard({ sessions: [at(project, { id: `y${i}` })] });
    }
  }

  const make = (dir: string | undefined) => {
    const created = createWorld({ home: dir, pollMs: 1_000_000_000, now: () => 1_800_000_000_000, resolveRepo: async () => undefined, onChange: () => {} });
    stops.push(created.stop);
    return created;
  };

  test("survives a restart: wear still shows and the last activity is kept", () => {
    const dir = home();
    const first = make(dir);
    walkMany(first, "alpha", 40);
    const before = memoryOf(first);
    expect(before.wear.alpha).toBeGreaterThan(0.5);
    first.stop();

    const second = make(dir);
    second.setBoard({ sessions: [at("alpha", { id: "back" })] });
    const after = memoryOf(second);
    expect(after.wear.alpha).toBe(before.wear.alpha);
    expect(after.lastActive.alpha).toBe(Date.parse("2026-12-14T10:00:00.000Z"));
  });

  test("keeps a run that ended with its ticket open, across a restart, until the ticket closes", () => {
    const dir = home();
    const ended = { sessions: [at("alpha", { ticket: "f/01", endedAt: "2026-12-15T09:00:00.000Z" })] };
    let open = true;
    const makeAsking = () => {
      const created = createWorld({ home: dir, pollMs: 1_000_000_000, ticketOpen: (_sheet, project, ticket) => open && project === "alpha" && ticket === "f/01", onChange: () => {} });
      stops.push(created.stop);
      return created;
    };
    const first = makeAsking();
    first.setBoard(ended);
    first.stop();
    const second = makeAsking();
    second.setBoard({ sessions: [] });
    expect(second.endedRuns()).toEqual([{ project: "alpha", ticket: "f/01", at: Date.parse("2026-12-15T09:00:00.000Z") }]);
    open = false;
    second.setBoard({ sessions: [] });
    expect(second.endedRuns()).toEqual([]);
  });

  test("keeps the last activity of an ended session once the board has forgotten it", () => {
    const dir = home();
    const first = make(dir);
    first.setBoard({ sessions: [at("alpha", { endedAt: "2026-12-15T09:00:00.000Z" })] });
    first.stop();
    expect(JSON.parse(readFileSync(join(dir, "memory.json"), "utf8")).active.alpha).toBe(Date.parse("2026-12-15T09:00:00.000Z"));
    const second = make(dir);
    second.setBoard({ sessions: [at("beta", { id: "b" }), at("alpha", { id: "c", lastEventTs: "2026-12-10T00:00:00.000Z" })] });
    expect(memoryOf(second).lastActive.alpha).toBe(Date.parse("2026-12-15T09:00:00.000Z"));
  });

  describe("the idle clock", () => {
    const NOW = 1_800_000_000_000;
    const WEEK = 7 * 86_400_000;

    test("starts the day a workshop is first seen, and a restart keeps it", () => {
      const dir = home();
      const first = make(dir);
      first.setBoard({ sessions: [at("alpha", { lastEventTs: undefined })] });
      expect(memoryOf(first).lastActive.alpha).toBe(NOW);
      first.stop();
      const second = make(dir);
      second.setBoard({ sessions: [at("alpha", { lastEventTs: undefined })] });
      expect(memoryOf(second).lastActive.alpha).toBe(NOW);
    });

    test("activity back at a workshop idle for 3 weeks leaves its cover to recede from, and the restart keeps that too", () => {
      const dir = home();
      writeFileSync(join(dir, "memory.json"), JSON.stringify({ paths: {}, active: { alpha: NOW - 3 * WEEK } }));
      const first = make(dir);
      first.setBoard({ sessions: [at("alpha", { lastEventTs: new Date(NOW).toISOString() })] });
      expect(memoryOf(first).receding?.alpha).toEqual({ from: 0.5, at: NOW });
      first.stop();
      const second = make(dir);
      second.setBoard({ sessions: [at("alpha", { lastEventTs: new Date(NOW).toISOString() })] });
      expect(memoryOf(second).receding?.alpha).toEqual({ from: 0.5, at: NOW });
    });
  });

  test("a corrupt file starts fresh and the village still builds", () => {
    for (const text of ["garbage {{", '{"paths":{"alpha":{"use":3', "[1]", '{"paths":{"alpha":{"use":"lots","at":0}},"active":{"alpha":"never"}}']) {
      const dir = home();
      writeFileSync(join(dir, "memory.json"), text);
      const created = make(dir);
      created.setBoard({ sessions: [at("alpha")] });
      const snapshot = created.snapshot()!;
      expect(snapshot.village.workshops.map((w) => w.project)).toEqual(["alpha"]);
      expect(snapshot.village.memory!.wear).toEqual({});
    }
  });

  test("a missing file starts fresh, and a world without a home remembers nothing", () => {
    const created = make(home());
    created.setBoard({ sessions: [at("alpha")] });
    expect(memoryOf(created).wear).toEqual({});
    const homeless = make(undefined);
    homeless.setBoard({ sessions: [at("alpha")] });
    expect(homeless.snapshot()!.village.memory).toBeUndefined();
  });
});

describe("the workshop sheet", () => {
  test("left under its older name is reported, not taken for no sheet at all", () => {
    const home = mkdtempSync(join(tmpdir(), "aldea-world-"));
    const messages: VillageMessage[] = [];
    const created = createWorld({ home, pollMs: 1_000_000_000, onChange: (message) => messages.push(message) });
    stops.push(() => {
      created.stop();
      rmSync(home, { recursive: true, force: true });
    });
    created.setBoard(board);
    expect(messages.at(-1)).not.toHaveProperty("sheetError");
    writeFileSync(join(home, "talleres.toml"), "[alpha]\n");
    created.setBoard(board);
    expect(messages.at(-1)).toMatchObject({ sheetError: { message: expect.stringContaining("workshops.toml") } });
  });
});
