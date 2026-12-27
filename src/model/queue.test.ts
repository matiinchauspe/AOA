import { describe, expect, test } from "bun:test";
import type { Board, BoardSession } from "./board";
import type { OpenPull } from "./pulls";
import { buildQueue, FORGOTTEN_MS, questionIn, type PullSource, type SessionItem } from "./queue";
import type { Say, Talk } from "./talk";

const NOW = Date.parse("2026-12-27T12:00:00.000Z");
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

const session = (id: string, more: Partial<BoardSession> = {}): BoardSession => ({ id, project: "aldea", lastEventTs: ago(1), ...more });
const ended = (id: string, minutes: number, more: Partial<BoardSession> = {}) => session(id, { turnWait: { since: ago(minutes) }, ...more });
const prompted = (id: string, minutes: number, more: Partial<BoardSession> = {}) => session(id, { nativeWait: { since: ago(minutes) }, ...more });
const board = (...sessions: BoardSession[]): Board => ({ sessions, policy: { stallMinutes: 30, contextThresholdTokens: 1 } });

const said = (...says: [Say["who"], string][]): Talk => ({ ok: true, says: says.map(([who, text], pos) => ({ pos, who, text })) });
const pr = (number: number, minutes: number, more: Partial<OpenPull> = {}): OpenPull => ({
  number,
  title: `PR ${number}`,
  url: `u${number}`,
  draft: false,
  checks: "pass",
  running: false,
  fragua: "none",
  labels: [],
  body: "",
  remarks: [],
  openedAt: NOW - minutes * 60_000,
  ...more,
});
const from = (pull: OpenPull, more: Partial<PullSource> = {}): PullSource => ({ project: "aldea", hasFragua: false, pull, ...more });
const closing = (text: string) => said(["you", "do it"], ["agent", text]);

function queue(b: Board, talks: Record<string, Talk> = {}, later: string[] = [], pulls: PullSource[] = []) {
  const { items, waiting } = buildQueue({ board: b, talks: new Map(Object.entries(talks)), pulls, windows: [], later, sent: new Map(), now: NOW });
  return { items, waiting, front: items.slice(0, waiting).map((i) => i.id), forgotten: items.filter((i) => i.forgotten).map((i) => i.id) };
}
const pulled = (...pulls: PullSource[]) => queue(board(), {}, [], pulls);

describe("what enters the queue", () => {
  test("a session whose turn ended, or with a prompt up, waits; a working one does not", () => {
    const { front, waiting, items } = queue(board(session("busy"), ended("done", 5), prompted("prompt", 3)));
    expect(front.toSorted()).toEqual(["done", "prompt"]);
    expect(waiting).toBe(2);
    expect(items.find((i) => i.id === "busy")).toMatchObject({ state: "working", asks: false });
  });

  test("an ended session is no item at all", () => {
    expect(queue(board(ended("gone", 5, { endedAt: ago(1) }))).items).toEqual([]);
  });

  test("silence past Tenaza's threshold reads as stalled, and does not wait on the human", () => {
    const { items, waiting } = queue(board(session("quiet", { lastEventTs: ago(31) }), session("fresh", { lastEventTs: ago(29) })));
    expect(items.map((i) => i.state)).toEqual(["stalled", "working"]);
    expect(waiting).toBe(0);
  });

  test("an unreadable talk keeps its item in the queue, and says so", () => {
    const { items, waiting } = queue(board(ended("a", 5)), { a: { ok: false, reason: "unreadable" } });
    expect(waiting).toBe(1);
    expect(items[0]).toMatchObject({ state: "waiting", talk: { ok: false, reason: "unreadable" } });
  });
});

describe("a pull request", () => {
  const mine = (minutes: number) => ({ by: "mati", mine: true, text: "ok", at: NOW - minutes * 60_000 });
  const theirs = (minutes: number) => ({ ...mine(minutes), by: "ana", mine: false });

  test("enters when it is no draft and none of its checks runs, whatever they said", () => {
    const { front, items } = pulled(from(pr(1, 9)), from(pr(2, 8, { checks: "none" })), from(pr(3, 7, { checks: "fail" })));
    expect(front).toEqual(["pull:aldea#1", "pull:aldea#2", "pull:aldea#3"]);
    expect(items[0]).toMatchObject({ kind: "pull", state: "waiting", asks: false, since: ago(9) });
    expect(pulled(from(pr(4, 9, { draft: true })), from(pr(5, 9, { checks: "pending", running: true })), from(pr(6, 9, { checks: "fail", running: true }))).items).toEqual([]);
  });

  test("his own comment takes it out, and only what someone else does brings it back", () => {
    expect(pulled(from(pr(1, 90, { remarks: [theirs(60), mine(30)] }))).items).toEqual([]);
    expect(pulled(from(pr(1, 90, { remarks: [mine(60), theirs(30)] })))).toMatchObject({ waiting: 1, items: [{ since: ago(30) }] });
  });

  test("so does what he did from the village, before GitHub's list shows it", () => {
    expect(pulled(from(pr(1, 90), { actedAt: NOW })).items).toEqual([]);
    expect(pulled(from(pr(1, 90, { checkedAt: NOW - 1 }), { actedAt: NOW - 2 })).waiting).toBe(1);
  });

  test("sorts with the agents: after what asks, by age, and left for later until it moves", () => {
    const agents = board(ended("done", 5), prompted("prompt", 1));
    const pulls = [from(pr(1, 9)), from(pr(2, 3))];
    expect(queue(agents, {}, [], pulls).front).toEqual(["prompt", "pull:aldea#1", "done", "pull:aldea#2"]);
    const later = [`pull:aldea#1@${ago(9)}`];
    expect(queue(agents, {}, later, pulls).front).toEqual(["prompt", "done", "pull:aldea#2", "pull:aldea#1"]);
    expect(queue(agents, {}, later, [from(pr(1, 9, { remarks: [theirs(4)] })), from(pr(2, 3))]).front).toEqual(["prompt", "done", "pull:aldea#1", "pull:aldea#2"]);
  });

  test("shown by two workshops of one repo, waits once", () => {
    expect(pulled(from(pr(1, 9)), from(pr(1, 9), { project: "aldea-copy" })).front).toEqual(["pull:aldea#1"]);
  });
});

describe("what is forgotten", () => {
  const LIMIT = FORGOTTEN_MS / 60_000;
  const MOMENT = 1 / 60_000;

  test("is anything quiet for three days, to the millisecond, and it is outside the number", () => {
    expect(LIMIT).toBe(3 * 24 * 60);
    const agents = board(ended("old", LIMIT), ended("fresh", LIMIT - MOMENT));
    expect(queue(agents, {}, [], [from(pr(1, LIMIT)), from(pr(2, LIMIT - MOMENT))])).toMatchObject({
      waiting: 2,
      front: ["fresh", "pull:aldea#2"],
      forgotten: ["old", "pull:aldea#1"],
    });
  });

  test("comes back when it moves: a new wait, a subagent's wait, someone else's word", () => {
    expect(queue(board(ended("a", 1))).forgotten).toEqual([]);
    expect(queue(board(ended("a", LIMIT + 60), ended("helper", 5, { parentId: "a" })))).toMatchObject({ front: ["a"], forgotten: [] });
    const old = pr(1, LIMIT + 60);
    expect(pulled(from(old)).forgotten).toEqual(["pull:aldea#1"]);
    expect(pulled(from({ ...old, remarks: [{ by: "ana", mine: false, text: "ping", at: NOW }] }))).toMatchObject({ waiting: 1, forgotten: [] });
  });

  test("is not brought back by his own comment", () => {
    const old = pr(1, LIMIT + 60, { remarks: [{ by: "mati", mine: true, text: "?", at: NOW }], updatedAt: NOW });
    expect(pulled(from(old)).waiting).toBe(0);
  });

  test("never is a wait nobody dated, nor an agent that is not waiting", () => {
    expect(queue(board(session("a", { turnWait: { since: "" } }), session("quiet", { lastEventTs: ago(LIMIT * 2) }))).forgotten).toEqual([]);
  });
});

describe("what he answered", () => {
  const answered = (b: Board, ...sent: string[]) => buildQueue({ board: b, talks: new Map(), pulls: [], windows: [], later: [], sent: new Map(sent.map((key) => [key, NOW])), now: NOW });

  test("leaves the queue while the board still shows the same wait, and says it was answered", () => {
    const { items, waiting } = answered(board(ended("a", 5), ended("b", 3)), `a@${ago(5)}`);
    expect(waiting).toBe(1);
    expect(items.map((i) => i.id)).toEqual(["b", "a"]);
    expect(items[1]).toMatchObject({ sentAt: NOW, asks: false });
    expect(items[1]).not.toHaveProperty("why");
  });

  test("comes back when the agent stops again", () => {
    expect(answered(board(ended("a", 1)), `a@${ago(5)}`).waiting).toBe(1);
    expect(answered(board(prompted("a", 1, { turnWait: { since: ago(5) } })), `a@${ago(5)}`).waiting).toBe(1);
  });
});

describe("the order", () => {
  test("what asks something goes first, then the rest, each oldest first", () => {
    const b = board(ended("done-new", 5), ended("done-old", 50), ended("asks-new", 2), prompted("prompt-old", 9));
    const talks = { "asks-new": closing("Shall I merge it?"), "done-old": closing("Merged.") };
    expect(queue(b, talks).front).toEqual(["prompt-old", "asks-new", "done-old", "done-new"]);
  });

  test("an item left for later goes last, in the order they were left, and still counts", () => {
    const b = board(prompted("a", 9), ended("b", 5), ended("c", 3));
    const keys = Object.fromEntries(queue(b).items.map((i) => [i.id, i.key]));
    expect(queue(b, {}, [keys.a!])).toMatchObject({ front: ["b", "c", "a"], waiting: 3 });
    expect(queue(b, {}, [keys.c!, keys.a!]).front).toEqual(["b", "c", "a"]);
  });

  test("a session left for later that moves on and waits again is back in its place", () => {
    const { key } = queue(board(prompted("a", 9), ended("b", 5))).items[0]!;
    expect(queue(board(prompted("a", 1), ended("b", 5)), {}, [key]).front).toEqual(["a", "b"]);
  });

  test("a wait with no readable start goes after the dated ones", () => {
    expect(queue(board(ended("odd", 1, { turnWait: { since: "soon" } }), ended("a", 1))).front).toEqual(["a", "odd"]);
  });
});

describe("a subagent's wait", () => {
  test("shows under its parent, which waits through it", () => {
    const { items, waiting } = queue(board(session("parent"), prompted("child", 4, { parentId: "parent" })));
    expect(waiting).toBe(1);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: "parent", state: "waiting", why: "prompt", since: ago(4), helpers: ["child"], waitingHelper: "child" });
  });

  test("reaches the top session however deep it is", () => {
    const b = board(session("top"), session("mid", { parentId: "top" }), prompted("deep", 4, { parentId: "mid" }));
    expect(queue(b).items.map((i) => [i.id, (i as SessionItem).waitingHelper])).toEqual([["top", "deep"]]);
  });

  test("whose parent is gone shows as its own item", () => {
    expect(queue(board(prompted("child", 4, { parentId: "nobody" }))).front).toEqual(["child"]);
  });
});

describe("what an item tells", () => {
  test("the question, what the human last asked for, and the closing message", () => {
    const talk = said(["you", "first"], ["agent", "ok"], ["you", "ship it"], ["agent", "All green.\n\nShall I merge?"]);
    const [item] = queue(board(ended("a", 5)), { a: talk }).items;
    expect(item).toMatchObject({ why: "question", asks: true });
    expect((item as SessionItem).talk).toEqual({
      ok: true,
      question: "Shall I merge?",
      request: { pos: 2, who: "you", text: "ship it" },
      closing: { pos: 3, who: "agent", text: "All green.\n\nShall I merge?" },
    });
  });

  test("an agent that has not answered the last request has no closing message", () => {
    const [item] = queue(board(session("a")), { a: said(["agent", "Shall I?"], ["you", "yes"]) }).items;
    expect((item as SessionItem).talk).toEqual({ ok: true, request: { pos: 1, who: "you", text: "yes" } });
    expect(item!.asks).toBe(false);
  });
});

describe("questionIn", () => {
  test("is the line that closes the message, without its list mark", () => {
    expect(questionIn("Done.\n\n1. **Shall I push?**")).toBe("**Shall I push?**");
  });

  test("still counts with its options listed under it", () => {
    expect(questionIn("Which one?\n\n- the first\n- the second")).toBe("Which one?");
  });

  test("one asked and then answered in passing is not a closing question", () => {
    expect(questionIn("Why did it fail? The port was taken.\nFixed.")).toBeUndefined();
    expect(questionIn("Why did it fail?\nThe port was taken.")).toBeUndefined();
  });
});
