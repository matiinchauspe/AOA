import { describe, expect, test } from "bun:test";
import { agentsOf, messagesIn, postsOf, projectRows } from "./channels";
import type { Home } from "./home";
import type { PullItem, QueueItem, RunItem, SessionItem } from "./queue";

const at = (hour: number) => new Date(Date.UTC(2026, 11, 27, hour)).toISOString();
const item = (id: string, more: Partial<SessionItem> = {}): SessionItem => ({ kind: "session", id, project: "x", state: "waiting", asks: false, runs: "here", helpers: [], ...more });
const pull = (id: string, more: Partial<PullItem> = {}): PullItem => ({
  kind: "pull",
  id,
  project: "x",
  state: "waiting",
  asks: false,
  hasFragua: false,
  pull: { number: 7, title: "Seven", url: "u", draft: false, checks: "pass", fragua: "none", labels: [], running: false, body: "", remarks: [] },
  ...more,
});
const run = (more: Partial<RunItem> = {}): RunItem => ({ kind: "run", id: "run", project: "x", state: "waiting", asks: false, ticket: "aldea/01", title: "One", ...more });

const ITEMS: QueueItem[] = [
  item("asks", { asks: true, opened: at(6) }),
  item("done", { opened: at(5) }),
  item("old", { forgotten: true, opened: at(1) }),
  item("busy", { state: "working", opened: at(3) }),
  item("told", { state: "working", opened: at(4), wrote: true }),
  item("quiet", { state: "stalled", opened: at(2) }),
];
const HOMES: Record<string, Home> = { asks: { project: "aldea" }, done: { project: "forja" }, old: { project: "aldea" }, busy: { project: "aldea", deduced: true }, told: { project: "forja" }, quiet: {} };
const ids = (items: readonly QueueItem[]) => items.map(({ id }) => id);

describe("what a channel holds", () => {
  test("a project's holds everything of that project, oldest first, the forgotten ones included", () => {
    expect(ids(postsOf(ITEMS, HOMES, "aldea"))).toEqual(["old", "busy", "asks"]);
    expect(ids(postsOf([pull("pull:x#7", { opened: at(2) }), ...ITEMS], { ...HOMES, "pull:x#7": { project: "aldea" } }, "aldea"))).toEqual(["old", "pull:x#7", "busy", "asks"]);
    expect(postsOf(ITEMS, HOMES, "yunque")).toEqual([]);
  });

  test("a post keeps its place when its thread moves on, whatever the queue's order", () => {
    const moved = [item("done", { opened: at(5), since: at(9), state: "working" }), item("told", { opened: at(4), since: at(8), asks: true })];
    expect(ids(postsOf(moved, HOMES, "forja"))).toEqual(["told", "done"]);
    expect(ids(postsOf(moved.toReversed(), HOMES, "forja"))).toEqual(["told", "done"]);
  });

  test("with no time to go by, the order still holds from one read to the next", () => {
    const bare = [item("b"), item("a"), item("c", { opened: at(1) })];
    const homes = { a: { project: "x" }, b: { project: "x" }, c: { project: "x" } };
    expect(ids(postsOf(bare, homes, "x"))).toEqual(["c", "a", "b"]);
    expect(ids(postsOf(bare.toReversed(), homes, "x"))).toEqual(["c", "a", "b"]);
  });

  test("general holds whoever waits, the threads he wrote in, and those of no project", () => {
    expect(ids(postsOf(ITEMS, HOMES))).toEqual(["quiet", "told", "done", "asks"]);
  });
});

describe("the list", () => {
  test("every synced project is there, the ones with more waiting first and the ones with nothing open last", () => {
    expect(projectRows(ITEMS, HOMES, ["yunque", "horno", "forja", "aldea"])).toEqual([
      { project: "aldea", waiting: 1, threads: 3 },
      { project: "forja", waiting: 1, threads: 2 },
      { project: "horno", waiting: 0, threads: 0 },
      { project: "yunque", waiting: 0, threads: 0 },
    ]);
    const more = [...ITEMS, item("more")];
    expect(projectRows(more, { ...HOMES, more: { project: "forja" } }, ["aldea", "forja"]).map(({ project }) => project)).toEqual(["forja", "aldea"]);
  });

  test("a project that works goes before one with nothing open", () => {
    expect(projectRows([item("t", { state: "working" })], { t: { project: "telar" } }, ["aldea"]).map(({ project }) => project)).toEqual(["telar", "aldea"]);
  });

  test("every live agent is there, the ones that wait first, and nothing that is not an agent", () => {
    expect(ids(agentsOf([item("a"), pull("p"), item("b", { state: "working" })]))).toEqual(["a", "b"]);
  });
});

describe("how many messages a thread has", () => {
  test("a session's are what was said, and none when its talk cannot be read", () => {
    expect(messagesIn(item("a", { talk: { ok: true, count: 4 } }))).toEqual({ count: 4 });
    expect(messagesIn(item("a", { talk: { ok: true, count: 90, partial: true } }))).toEqual({ count: 90, partial: true });
    expect(messagesIn(item("a", { talk: { ok: false, reason: "missing" } }))).toBeUndefined();
    expect(messagesIn(item("a"))).toBeUndefined();
  });

  test("a pull request's and a run's are the ones their thread shows", () => {
    const remark = { by: "ana", mine: false, text: "Looks good", at: 1 };
    expect(messagesIn(pull("p"))).toEqual({ count: 1 });
    expect(messagesIn(pull("p", { pull: { ...pull("p").pull, remarks: [remark, { ...remark, mine: true }] } }))).toEqual({ count: 2 });
    expect(messagesIn(run())).toEqual({ count: 0 });
    expect(messagesIn(run({ last: { day: "2026-12-27", text: "Built" } }))).toEqual({ count: 1 });
    expect(messagesIn(run({ parked: { day: "2026-12-27", question: "Which?", recommendation: "This" } }))).toEqual({ count: 2 });
  });
});
