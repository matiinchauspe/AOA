import { describe, expect, test } from "bun:test";
import type { Board, BoardSession } from "./board";
import { buildQueue, questionIn } from "./queue";
import type { Say, Talk } from "./talk";

const NOW = Date.parse("2026-12-27T12:00:00.000Z");
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

const session = (id: string, more: Partial<BoardSession> = {}): BoardSession => ({ id, project: "aldea", lastEventTs: ago(1), ...more });
const ended = (id: string, minutes: number, more: Partial<BoardSession> = {}) => session(id, { turnWait: { since: ago(minutes) }, ...more });
const prompted = (id: string, minutes: number, more: Partial<BoardSession> = {}) => session(id, { nativeWait: { since: ago(minutes) }, ...more });
const board = (...sessions: BoardSession[]): Board => ({ sessions, policy: { stallMinutes: 30, contextThresholdTokens: 1 } });

const said = (...says: [Say["who"], string][]): Talk => ({ ok: true, says: says.map(([who, text], pos) => ({ pos, who, text })) });
const closing = (text: string) => said(["you", "do it"], ["agent", text]);

function queue(b: Board, talks: Record<string, Talk> = {}, later: string[] = []) {
  const { items, waiting } = buildQueue({ board: b, talks: new Map(Object.entries(talks)), windows: [], later, sent: new Map(), now: NOW });
  return { items, waiting, front: items.slice(0, waiting).map((i) => i.id) };
}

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

describe("what he answered", () => {
  const answered = (b: Board, ...sent: string[]) => buildQueue({ board: b, talks: new Map(), windows: [], later: [], sent: new Map(sent.map((key) => [key, NOW])), now: NOW });

  test("leaves the queue while the board still shows the same wait, and says it was answered", () => {
    const { items, waiting } = answered(board(ended("a", 5), ended("b", 3)), `a@${ago(5)}`);
    expect(waiting).toBe(1);
    expect(items.map((i) => i.id)).toEqual(["b", "a"]);
    expect(items[1]).toMatchObject({ sentAt: NOW, asks: false });
    expect(items[1]!.why).toBeUndefined();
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
    expect(queue(b).items.map((i) => [i.id, i.waitingHelper])).toEqual([["top", "deep"]]);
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
    expect(item!.talk).toEqual({
      ok: true,
      question: "Shall I merge?",
      request: { pos: 2, who: "you", text: "ship it" },
      closing: { pos: 3, who: "agent", text: "All green.\n\nShall I merge?" },
    });
  });

  test("an agent that has not answered the last request has no closing message", () => {
    const [item] = queue(board(session("a")), { a: said(["agent", "Shall I?"], ["you", "yes"]) }).items;
    expect(item!.talk).toEqual({ ok: true, request: { pos: 1, who: "you", text: "yes" } });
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
