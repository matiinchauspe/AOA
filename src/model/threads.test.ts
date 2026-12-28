import { describe, expect, test } from "bun:test";
import type { Home } from "./home";
import type { QueueItem, SessionItem } from "./queue";
import { projectRows, threadGroups } from "./threads";

const item = (id: string, more: Partial<SessionItem> = {}): SessionItem => ({ kind: "session", id, key: id, project: "x", state: "waiting", asks: false, runs: "here", helpers: [], ...more });
const at = (hour: number) => new Date(Date.UTC(2026, 11, 27, hour)).toISOString();

const ITEMS: QueueItem[] = [
  item("asks", { asks: true }),
  item("done"),
  item("old", { forgotten: true }),
  item("busy", { state: "working", since: at(3) }),
  item("quiet", { state: "stalled", since: at(5) }),
];
const HOMES: Record<string, Home> = { asks: { project: "aldea" }, done: { project: "forja" }, old: { project: "aldea" }, busy: { project: "aldea", deduced: true }, quiet: {} };

describe("the list", () => {
  const ids = (chosen?: Home) => threadGroups(ITEMS, HOMES, chosen).map(({ state, threads, forgotten }) => [state, threads.map((i) => i.id), forgotten.map((i) => i.id)]);

  test("groups by state: what needs him in the queue's order, then what runs, the last to move first", () => {
    expect(ids()).toEqual([
      ["needs", ["asks", "done"], ["old"]],
      ["running", ["quiet", "busy"], []],
    ]);
  });

  test("choosing a project keeps its own threads, and leaves out an empty group", () => {
    expect(ids({ project: "forja" })).toEqual([["needs", ["done"], []]]);
    expect(ids({ project: "yunque" })).toEqual([]);
  });

  test("the threads of no project can be chosen too", () => {
    expect(ids({})).toEqual([["running", ["quiet"], []]]);
  });
});

describe("the projects", () => {
  test("every synced one is there, the busiest first, with how many of its threads need him", () => {
    expect(projectRows(ITEMS, HOMES, ["aldea", "forja", "yunque"])).toEqual([
      { project: "aldea", needs: 1, threads: 3 },
      { project: "forja", needs: 1, threads: 1 },
      { project: "yunque", needs: 0, threads: 0 },
      { needs: 0, threads: 1 },
    ]);
  });

  test("a project that is not synced is there while it has a thread, and no project only when a thread has none", () => {
    expect(projectRows([item("t")], { t: { project: "telar" } }, ["aldea"])).toEqual([
      { project: "telar", needs: 1, threads: 1 },
      { project: "aldea", needs: 0, threads: 0 },
    ]);
  });
});
