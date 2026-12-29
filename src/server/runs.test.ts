import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BoardSession } from "../model/board";
import type { EndedRun } from "../model/memory";
import { parseSheet } from "../model/sheet";
import type { TicketList } from "../model/tickets";
import { buildVillage } from "../model/village";
import { createWorkshopService, type Snapshot } from "./workshop";
import { placesIn } from "./fixtures";
import { createRuns } from "./runs";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const PARKED = "**2026-12-27** — parked\n\nQuestion: one oven or two?\nRecommendation: one.\n";
const ticket = (log = PARKED, status = "open") => `# 01 — Oven\n\n**Status:** ${status}\n\n## Log\n\n${log}`;

function setup(sheetText = '[bakery]\nartifacts = "pan"\n') {
  const root = mkdtempSync(join(tmpdir(), "aldea-runs-"));
  roots.push(root);
  const pathOf = (path: string) => join(root, ".yun/artifacts", path);
  const put = (path: string, text: string) => {
    mkdirSync(join(pathOf(path), ".."), { recursive: true });
    writeFileSync(pathOf(path), text);
  };
  const parsed = parseSheet(sheetText);
  if (!parsed.ok) throw new Error(parsed.error.message);
  const { sheet } = parsed;
  const from = (sessions: BoardSession[] = []): Snapshot => {
    const board = { sessions };
    return { board, sheet, village: buildVillage(board, { sheet, slots: {}, commits: {}, outside: new Set() }) };
  };
  const { runs } = createWorkshopService({ places: placesIn(root) });
  const ids = (ended: EndedRun[] = [], sessions: BoardSession[] = []) => runs.list(from(sessions), ended).map((run) => `${run.folder}:${run.ticket}`);
  return { runs, sheet, from, ids, put, pathOf, read: (path: string) => readFileSync(pathOf(path), "utf8") };
}
const over = (id: string, project = "bakery"): EndedRun => ({ project, ticket: id, at: 5 });

describe("the runs that need him", () => {
  test("are the parked of every folder, of any project, with a session or without", () => {
    const { put, runs, from } = setup();
    put("pan/v1/01-oven.md", ticket());
    put("pan/v1/decisions/01-shape.md", ticket());
    put("pan/v1/02-door.md", ticket("**2026-12-27** — started\n"));
    put("pan/v1/03-roof.md", ticket(PARKED, "resolved"));
    put("mill/v1/01-wheel.md", ticket());
    const found = runs.list(from(), []).map(({ project, folder, ticket }) => [project, folder, ticket]);
    expect(found.toSorted()).toEqual([["bakery", "pan", "v1/01"], ["bakery", "pan", "v1/D01"], ["mill", "mill", "v1/01"]]);
    expect(runs.list(from(), [])[0]).toMatchObject({ title: "Oven", log: { parked: { question: "one oven or two?" } } });
  });

  test("and those that ended with their ticket open, unless a live session holds it", () => {
    const { put, ids } = setup();
    put("pan/v1/02-door.md", ticket(""));
    const holder: BoardSession = { id: "s", project: "/code/bakery", ticket: "v1/02" };
    expect(ids()).toEqual([]);
    expect(ids([over("v1/02")])).toEqual(["pan:v1/02"]);
    expect(ids([over("v1/02")], [holder])).toEqual([]);
    expect(ids([over("v1/02")], [{ ...holder, endedAt: "2026-12-27T10:00:00Z" }])).toEqual(["pan:v1/02"]);
    expect(ids([over("v1/02")], [{ ...holder, project: "mill" }])).toEqual(["pan:v1/02"]);
  });

  test("a changed file is read again", () => {
    const { put, ids } = setup();
    put("pan/v1/01-oven.md", ticket());
    expect(ids()).toEqual(["pan:v1/01"]);
    put("pan/v1/01-oven.md", ticket(PARKED, "resolved"));
    expect(ids([over("v1/01")])).toEqual([]);
  });

  test("a folder that cannot be read does not hide the others", () => {
    const { put, pathOf, ids } = setup();
    put("mill/v1/01-wheel.md", ticket());
    mkdirSync(pathOf("pan/v1/01-oven.md"), { recursive: true });
    expect(ids()).toEqual(["mill:v1/01"]);
  });
});

describe("a tracker's ticket", () => {
  const listed = (more: Partial<TicketList> = {}): TicketList => ({ items: [{ id: "PAN-1", title: "Oven", status: "Todo", source: "linear", url: "u" }], unavailable: [], ...more });
  const tracked = (list?: TicketList) => {
    const { sheet, from } = setup();
    const runs = createRuns({ folderOf: (_, project) => project, listOf: () => list });
    return { open: runs.isOpen(sheet, "bakery", "PAN-1"), found: runs.list(from(), [over("PAN-1")]) };
  };

  test("is open while listed, closed once every source answers without it, and unknown otherwise", () => {
    expect(tracked(listed())).toMatchObject({ open: true, found: [{ title: "Oven", url: "u", endedAt: 5 }] });
    expect(tracked(listed({ items: [] }))).toEqual({ open: false, found: [] });
    expect(tracked(listed({ items: [], unavailable: [{ source: "linear", reason: "down" }] }))).toMatchObject({ open: undefined, found: [{ title: "" }] });
    expect(tracked()).toMatchObject({ open: undefined });
  });
});

describe("whether a file's ticket is open", () => {
  test("reads its status, takes a missing file for closed, and does not guess without the project's folder", () => {
    const { put, runs, sheet } = setup();
    put("pan/v1/01-oven.md", ticket());
    put("pan/v1/02-door.md", ticket("", "resolved"));
    const open = (id: string, project = "bakery") => runs.isOpen(sheet, project, id);
    expect([open("v1/01"), open("v1/02"), open("v1/03"), open("gone/01"), open("v1/01", "mill")]).toEqual([true, false, false, false, undefined]);
  });
});

describe("answering a parked run", () => {
  const FILE = "pan/v1/01-oven.md";
  function asked(text = ticket()) {
    const all = setup();
    all.put(FILE, text);
    const stamp = all.runs.list(all.from(), [])[0]?.log?.stamp ?? "";
    return { ...all, stamp, answer: (more: { folder?: string; id?: string; stamp?: string; text?: string } = {}) => all.runs.answer(more.folder ?? "pan", more.id ?? "v1/01", more.stamp ?? stamp, more.text ?? "Two.") };
  }

  test("adds an entry at the end, leaves every other byte alone, and takes the run out", () => {
    const text = ticket(`${PARKED}\r\n  trailing spaces  \t\nno newline at the end`);
    const { answer, read, ids } = asked(text);
    expect(answer()).toEqual({ ok: true });
    expect(read(FILE).slice(0, text.length)).toBe(text);
    expect(read(FILE).slice(text.length)).toMatch(/^\n\n\*\*\d{4}-\d{2}-\d{2}\*\* — answered\n\nTwo\.\n$/);
    expect(ids()).toEqual([]);
  });

  test("refuses a log that changed since he read it, and writes nothing", () => {
    const { put, answer, read } = asked();
    const moved = ticket(`${PARKED}\nOne more thing.\n`);
    put(FILE, moved);
    expect(answer()).toEqual({ ok: false, status: 409, error: "changed" });
    expect(read(FILE)).toBe(moved);
  });

  test("a change above the log does not stop it, nor does a new file time", () => {
    const { put, pathOf, answer } = asked();
    put(FILE, ticket().replace("Oven", "Bigger oven"));
    utimesSync(pathOf(FILE), 1, 1);
    expect(answer()).toEqual({ ok: true });
  });

  test("answers once", () => {
    const { answer, read } = asked();
    answer();
    const once = read(FILE);
    expect(answer()).toMatchObject({ ok: false, status: 409 });
    expect(read(FILE)).toBe(once);
  });

  test("refuses a closed ticket", () => {
    const { put, answer } = asked();
    put(FILE, ticket(PARKED, "resolved"));
    expect(answer()).toMatchObject({ ok: false, status: 409 });
  });

  test("refuses when the entry would not be read back as an answer", () => {
    const text = ticket(`${PARKED}\n\`\`\`\nnever closed\n`);
    const { answer, read } = asked(text);
    expect(answer()).toMatchObject({ ok: false, status: 409 });
    expect(read(FILE)).toBe(text);
  });

  test("reaches no file outside the artifacts folder", () => {
    const { answer, put } = asked();
    put("../outside/v1/01-oven.md", ticket());
    for (const more of [{ folder: "../outside" }, { folder: ".." }, { folder: "" }, { id: "../01" }, { id: "../../outside/v1/01" }, { id: "v1/09" }])
      expect(answer(more)).toMatchObject({ ok: false, status: 404 });
  });
});
