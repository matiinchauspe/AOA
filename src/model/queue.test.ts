import { describe, expect, test } from "bun:test";
import type { Board, BoardSession, Hold } from "./board";
import type { OpenPull } from "./pulls";
import { agentsWorking, buildQueue, FORGOTTEN_MS, movedOn, questionIn, type PromptAnswer, type PullSource, type RunSource, type ScreenRead, type Sent, type SessionItem } from "./queue";
import { readLog } from "./runs";
import type { Call, Say, Talk } from "./talk";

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

function queue(b: Board, talks: Record<string, Talk> = {}, pulls: PullSource[] = [], runs: RunSource[] = []) {
  const { items, waiting } = buildQueue({ board: b, talks: new Map(Object.entries(talks)), pulls, runs, windows: [], sent: new Map(), now: NOW });
  return { items, waiting, front: items.slice(0, waiting).map((i) => i.id), forgotten: items.filter((i) => i.forgotten).map((i) => i.id) };
}
const pulled = (...pulls: PullSource[]) => queue(board(), {}, pulls);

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

describe("a run", () => {
  const PARKED = "**2026-12-27** — parked\n\nQuestion: one oven or two?\nRecommendation: one.";
  const run = (ticket: string, entries: string, { minutes = 5, ...more }: Partial<RunSource> & { minutes?: number } = {}): RunSource => ({
    project: "aldea",
    ticket,
    title: `Ticket ${ticket}`,
    folder: "aldea",
    log: { ...readLog(`# T\n\n## Log\n\n${entries}\n`), stamp: `s-${entries.length}`, fileAt: NOW - minutes * 60_000 },
    ...more,
  });
  const ran = (...runs: RunSource[]) => queue(board(), {}, [], runs);

  test("that parked a question asks it, whether or not its session is known", () => {
    const { items, waiting } = ran(run("f/01", PARKED));
    expect(waiting).toBe(1);
    expect(items[0]).toMatchObject({ kind: "run", id: "run:aldea/f/01", asks: true, since: ago(5), parked: { question: "one oven or two?", recommendation: "one." } });
  });

  test("that ended waits without asking, so it comes after what asks", () => {
    const asks = run("f/01", PARKED, { minutes: 1 });
    const { front, items } = ran(run("f/02", "", { endedAt: NOW - 9 * 60_000 }), asks);
    expect(front).toEqual(["run:aldea/f/01", "run:aldea/f/02"]);
    expect(items[1]).toMatchObject({ asks: false, since: ago(9) });
  });

  test("is one item when it both parked and ended", () => {
    const { items } = ran(run("f/01", PARKED, { endedAt: NOW }));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ asks: true });
  });

  test("leaves once answered, though its ticket stays open", () => {
    const answered = `${PARKED}\n\n**2026-12-27** — answered\n\ntwo`;
    expect(ran(run("f/01", answered)).items).toEqual([]);
    expect(ran(run("f/01", answered, { endedAt: NOW })).items).toEqual([]);
    expect(ran(run("f/01", `${answered}\n\n**2026-12-27** — resumed`, { endedAt: NOW })).items).toHaveLength(1);
  });

  test("of a tracker has no folder and no log", () => {
    expect(ran({ project: "aldea", ticket: "ALD-1", title: "Oven", endedAt: NOW }).front).toEqual(["run:aldea/ALD-1"]);
  });

  test("is forgotten after 3 days, by its log's last entry or by when it ended", () => {
    const old = PARKED.replace("2026-12-27", "2026-12-20");
    const { waiting, forgotten } = ran(run("f/01", old), run("f/02", "", { endedAt: NOW - FORGOTTEN_MS }), run("f/03", "", { endedAt: NOW - FORGOTTEN_MS + 1 }));
    expect(waiting).toBe(1);
    expect(forgotten.toSorted()).toEqual(["run:aldea/f/01", "run:aldea/f/02"]);
  });
});

describe("a pull request", () => {
  const mine = (minutes: number) => ({ by: "mati", mine: true, text: "ok", at: NOW - minutes * 60_000 });
  const theirs = (minutes: number) => ({ ...mine(minutes), by: "ana", mine: false });

  test("enters when it is no draft and none of its checks runs, whatever they said", () => {
    const { front, items } = pulled(from(pr(1, 9)), from(pr(2, 8, { checks: "none" })), from(pr(3, 7, { checks: "fail" })));
    expect(front).toEqual(["pull:aldea#1", "pull:aldea#2", "pull:aldea#3"]);
    expect(items[0]).toMatchObject({ kind: "pull", state: "waiting", asks: false, since: ago(9) });
    expect(pulled(from(pr(4, 9, { draft: true })), from(pr(5, 9, { draft: true, checks: "pending", running: true }))).items).toEqual([]);
  });

  test("while its checks run it is listed as working, outside the number", () => {
    const { items, waiting } = pulled(from(pr(5, 9, { checks: "pending", running: true })), from(pr(6, 9, { checks: "fail", running: true })));
    expect(items.map(({ id, state }) => [id, state])).toEqual([["pull:aldea#5", "working"], ["pull:aldea#6", "working"]]);
    expect(waiting).toBe(0);
  });

  test("his own comment takes it out, and only what someone else does brings it back", () => {
    expect(pulled(from(pr(1, 90, { remarks: [theirs(60), mine(30)] }))).items).toEqual([]);
    expect(pulled(from(pr(1, 90, { remarks: [mine(60), theirs(30)] })))).toMatchObject({ waiting: 1, items: [{ since: ago(30) }] });
  });

  test("so does what he did from the village, before GitHub's list shows it", () => {
    expect(pulled(from(pr(1, 90), { actedAt: NOW })).items).toEqual([]);
    expect(pulled(from(pr(1, 90, { checkedAt: NOW - 1 }), { actedAt: NOW - 2 })).waiting).toBe(1);
  });

  test("sorts with the agents: after what asks, by age", () => {
    const agents = board(ended("done", 5), prompted("prompt", 1));
    const pulls = [from(pr(1, 9)), from(pr(2, 3))];
    expect(queue(agents, {}, pulls).front).toEqual(["prompt", "pull:aldea#1", "done", "pull:aldea#2"]);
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
    expect(queue(agents, {}, [from(pr(1, LIMIT)), from(pr(2, LIMIT - MOMENT))])).toMatchObject({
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
  const MOMENT = 1;
  const after = (ms: number, b: Board, sent: Record<string, Sent>, talks: Record<string, Talk> = {}) =>
    buildQueue({ board: b, talks: new Map(Object.entries(talks)), pulls: [], runs: [], windows: [], sent: new Map(Object.entries(sent)), now: NOW + ms });
  const states = ({ items }: ReturnType<typeof after>) => Object.fromEntries(items.map((i) => [i.id, (i as SessionItem).sent?.state]));

  describe("an agent that was waiting", () => {
    const answered = { a: { at: NOW, wait: ago(5) } };

    test("leaves the queue at once, though the board still shows the same wait", () => {
      const { items, waiting } = after(0, board(ended("a", 5), ended("b", 3)), answered);
      expect(waiting).toBe(1);
      expect(items.map((i) => i.id)).toEqual(["b", "a"]);
      expect(items[1]).toMatchObject({ state: "working", asks: false, sent: { at: NOW, state: "sent" } });
      expect(items[1]).not.toHaveProperty("why");
    });

    test("took it once the board shows it moved on", () => {
      const queue = after(2_000, board(session("a")), answered);
      expect(queue.waiting).toBe(0);
      expect(states(queue)).toEqual({ a: "taken" });
    });

    test("comes back first when nothing moved in 15 seconds, to the millisecond", () => {
      const b = board(ended("a", 5), prompted("prompt", 9));
      expect(states(after(15_000 - MOMENT, b, answered))).toMatchObject({ a: "sent" });
      const { items, waiting } = after(15_000, b, answered);
      expect(waiting).toBe(2);
      expect(items.map((i) => i.id)).toEqual(["a", "prompt"]);
      expect(items[0]).toMatchObject({ state: "waiting", why: "done", sent: { state: "returned" } });
    });

    test("comes back to the queue and its number, though its wait was a forgotten one", () => {
      const days = 5 * 24 * 60;
      const { items, waiting } = after(15_000, board(ended("a", days)), { a: { at: NOW, wait: ago(days) } });
      expect(waiting).toBe(1);
      expect(items[0]).not.toHaveProperty("forgotten");
    });

    test("took it even when the sign came late", () => {
      expect(states(after(60_000, board(session("a")), answered))).toEqual({ a: "taken" });
    });

    test("waits again when it stops again, or when a prompt comes up beside the wait he answered", () => {
      const again = after(2_000, board(ended("a", 1)), answered);
      expect(again.waiting).toBe(1);
      expect(states(again)).toEqual({ a: "taken" });
      const beside = after(2_000, board(prompted("a", 1, { turnWait: { since: ago(5) } })), answered);
      expect(beside.items[0]).toMatchObject({ state: "waiting", why: "prompt", sent: { state: "sent" } });
    });
  });

  describe("Claude Code's reminder that it is idle", () => {
    const reminded = board(session("a", { turnWait: { since: new Date(NOW + 62_000).toISOString(), idle: true } }));
    const wrote = { at: NOW, wait: ago(5) };

    test("is no sign that it took his message", () => {
      expect(after(80_000, reminded, { a: wrote })).toMatchObject({ waiting: 1, items: [{ since: ago(5), sent: { state: "returned" } }] });
    });

    test("comes after a turn too, when the board moved on in between or it is too late to be of the old wait", () => {
      expect(states(after(80_000, reminded, { a: { ...wrote, gone: true } }))).toEqual({ a: "taken" });
      const late = board(session("a", { turnWait: { since: new Date(NOW + 5 * 60_000).toISOString(), idle: true } }));
      expect(states(after(6 * 60_000, late, { a: wrote }))).toEqual({ a: "taken" });
    });

    test("the board moved on when his wait left it, and not when the reminder took its place", () => {
      expect(movedOn(wrote, "a", board(session("a")))).toBe(true);
      expect(movedOn(wrote, "a", board(ended("a", 1)))).toBe(true);
      expect(movedOn(wrote, "a", board(ended("a", 5)))).toBe(false);
      expect(movedOn(wrote, "a", board(session("a"), ended("kid", 5, { parentId: "a" })))).toBe(false);
      expect(movedOn(wrote, "a", reminded)).toBe(false);
      expect(movedOn(wrote, "a", board())).toBe(false);
    });
  });

  describe("a message that starts with /", () => {
    const typed = { at: NOW, wait: ago(5), command: true as const };

    test("and starts no turn was typed, and leaves the agent waiting as it was", () => {
      const b = board(ended("a", 5), prompted("prompt", 9));
      expect(states(after(14_999, b, { a: typed }))).toMatchObject({ a: "sent" });
      const { items, waiting } = after(15_000, b, { a: typed });
      expect(waiting).toBe(2);
      expect(items.map((i) => i.id)).toEqual(["prompt", "a"]);
      expect(items[1]).toMatchObject({ state: "waiting", why: "done", since: ago(5), sent: { state: "typed" } });
    });

    test("and starts a turn reads as any other", () => {
      expect(states(after(20_000, board(session("a")), { a: typed }))).toEqual({ a: "taken" });
    });

    test("still reads as typed when Claude Code reminds that the agent is idle", () => {
      const reminded = board(session("a", { turnWait: { since: new Date(NOW + 62_000).toISOString(), idle: true } }));
      expect(states(after(80_000, reminded, { a: typed }))).toEqual({ a: "typed" });
    });
  });

  describe("an agent that was working", () => {
    const messaged = { a: { at: NOW, place: 100 } };
    const HOUR = 60 * 60_000;
    const talk = (says: [number, Say["who"]][], queued: string[] = []): Record<string, Talk> => ({
      a: { ok: true, says: says.map(([pos, who]) => ({ pos, who, text: "x" })), ...(queued.length > 0 && { queued }) },
    });
    const working = board(session("a", { lastEventTs: new Date(NOW + HOUR).toISOString() }));

    test("has it queued with no limit, and never comes back for it", () => {
      const queue = after(HOUR, working, messaged, talk([[50, "you"], [120, "agent"]], ["x"]));
      expect(states(queue)).toEqual({ a: "queued" });
      expect(queue.waiting).toBe(0);
      expect(states(after(HOUR, working, messaged))).toEqual({ a: "queued" });
    });

    test("took it once his message is in the talk and none is left in its queue", () => {
      expect(states(after(HOUR, working, messaged, talk([[50, "you"], [100, "you"]])))).toEqual({ a: "taken" });
      expect(states(after(HOUR, working, messaged, talk([[100, "you"]], ["the second"])))).toEqual({ a: "queued" });
    });

    test("once seen taken stays so, with no need to read the talk again", () => {
      expect(states(after(HOUR, working, { a: { at: NOW, place: 100, taken: true } }))).toEqual({ a: "taken" });
    });

    test("that stopped with nothing queued and nothing said had it taken back: nothing is claimed", () => {
      const stopped = board(session("a", { turnWait: { since: new Date(NOW + 1_000).toISOString() } }));
      expect(states(after(2_000, stopped, messaged, talk([[50, "you"]])))).toEqual({ a: undefined });
      expect(states(after(2_000, stopped, messaged, talk([[50, "you"]], ["x"])))).toEqual({ a: "queued" });
    });
  });
});

describe("a permission", () => {
  const call: Call = { id: "t1", tool: "Bash", input: { command: "bun run build" } };
  const next: Call = { ...call, id: "t2" };
  const talk: Talk = { ok: true, says: [], pending: [call] };
  const look = (b: Board, { screen, did, ms = 0, talks = talk }: { screen?: ScreenRead; did?: PromptAnswer["did"]; ms?: number; talks?: Talk } = {}) => {
    const { items, waiting } = buildQueue({
      board: b,
      talks: new Map([["a", talks]]),
      pulls: [],
      runs: [],
      windows: [],
      sent: new Map(did && [["a", { at: NOW, wait: ago(5), prompt: { call: "t1", did } }]]),
      screens: new Map(screen && [["a", screen]]),
      now: NOW + ms,
    });
    return { waiting, item: items[0] as SessionItem, state: (items[0] as SessionItem).sent?.state };
  };
  const asking = board(prompted("a", 5));

  test("is answerable only when its call is on the agent's screen", () => {
    expect(look(asking, { screen: { call } }).item).toMatchObject({ why: "prompt", permission: { call: "t1", command: "bun run build", answerable: true } });
    expect(look(asking).item).toMatchObject({ why: "prompt", permission: { call: "t1", answerable: false } });
    expect(look(asking, { screen: {} }).item).toMatchObject({ why: "prompt", permission: { answerable: false } });
  });

  test("a question comes with its options, and apart from a permission", () => {
    const options = [{ label: "Green", description: "Like the hedge." }];
    const asked = { id: "q", tool: "AskUserQuestion", input: { questions: [{ question: "Which colour?", header: "Gate", options, multiSelect: false }] } };
    const asks: Talk = { ok: true, says: [], pending: [asked] };
    const parts = [{ question: "Which colour?", header: "Gate", many: false, options }];
    expect(look(asking, { talks: asks }).item).toMatchObject({ why: "prompt", question: { call: "q", parts, answerable: false } });
    expect(look(asking, { talks: asks, screen: { call: asked } }).item).toMatchObject({ question: { answerable: true } });
    expect(look(asking, { talks: asks }).item).not.toHaveProperty("permission");
    expect(look(asking, { screen: { call } }).item).not.toHaveProperty("question");
  });

  test("is not read into a question with options, nor into a helper's prompt", () => {
    const question: Talk = { ok: true, says: [], pending: [{ id: "q", tool: "AskUserQuestion", input: {} }, call] };
    expect(look(asking, { talks: question }).item).not.toHaveProperty("permission");
    expect(look(board(session("a"), prompted("child", 5, { parentId: "a" }))).item).not.toHaveProperty("permission");
  });

  test("leaves the queue when he answered it in the terminal, though the board still shows it", () => {
    expect(look(asking, { screen: { clear: true } })).toMatchObject({ waiting: 0, item: { state: "working" } });
  });

  test("approved, is taken once its prompt left the screen, however long its command runs", () => {
    expect(look(asking, { did: "answered", screen: { call } })).toMatchObject({ waiting: 0, state: "sent" });
    expect(look(asking, { did: "answered", screen: { clear: true } })).toMatchObject({ waiting: 0, state: "taken" });
    expect(look(asking, { did: "answered", screen: { clear: true }, ms: 20 * 60_000 })).toMatchObject({ waiting: 0, state: "taken", item: { state: "working" } });
  });

  test("approved, comes back when its prompt is still there after 15 seconds", () => {
    expect(look(asking, { did: "answered", screen: { call }, ms: 15_000 })).toMatchObject({ waiting: 1, state: "returned", item: { permission: { answerable: true } } });
  });

  test("approved, gives way to the next prompt, though the board still shows the first", () => {
    expect(look(asking, { did: "answered", screen: { call: next } })).toMatchObject({ waiting: 1, state: "taken", item: { permission: { call: "t2", answerable: true } } });
  });

  test("rejected, leaves the agent stopped, and not at work", () => {
    expect(look(asking, { did: "rejected", screen: { call } })).toMatchObject({ waiting: 0, state: "sent" });
    const { item, ...rest } = look(asking, { did: "rejected", screen: { clear: true }, ms: 60_000 });
    expect(rest).toEqual({ waiting: 1, state: "stopped" });
    expect(item).toMatchObject({ state: "waiting", why: "done", asks: false, since: ago(5) });
    expect(look(board(session("a")), { did: "rejected" }).state).toBeUndefined();
  });

  test("rejected, gives way to the next prompt", () => {
    expect(look(asking, { did: "rejected", screen: { call: next } })).toMatchObject({ waiting: 1, state: "taken", item: { why: "prompt", permission: { call: "t2" } } });
  });

  test("rejected, waits as stopped and not as asking, whatever its talk said last", () => {
    const talks: Talk = { ok: true, says: [{ pos: 0, who: "agent", text: "Shall I build?" }], pending: [call] };
    expect(look(asking, { did: "rejected", screen: { clear: true }, talks }).item).toMatchObject({ why: "done", asks: false });
  });

  test("rejected when it was a forgotten one, counts again", () => {
    const days = 5 * 24 * 60;
    const { items, waiting } = buildQueue({
      board: board(prompted("a", days)), talks: new Map([["a", talk]]), pulls: [], runs: [], windows: [],
      sent: new Map([["a", { at: NOW, wait: ago(days), prompt: { call: "t1", did: "rejected" } }]]), screens: new Map([["a", { clear: true }]]), now: NOW,
    });
    expect(waiting).toBe(1);
    expect(items[0]).not.toHaveProperty("forgotten");
  });

  test("rejected, is still stopped when Claude Code reminds that it is idle", () => {
    const reminded = board(session("a", { turnWait: { since: new Date(NOW + 62_000).toISOString(), idle: true } }));
    for (const screen of [{ clear: true }, undefined])
      expect(look(reminded, { did: "rejected", ms: 80_000, ...(screen && { screen }) })).toMatchObject({ waiting: 1, state: "stopped", item: { why: "done", since: ago(5) } });
  });

  test("rejected with a text that starts with / and starts no turn, waits on him as after any such text", () => {
    const { items, waiting } = buildQueue({
      board: asking, talks: new Map([["a", talk]]), pulls: [], runs: [], windows: [],
      sent: new Map([["a", { at: NOW, wait: ago(5), prompt: { call: "t1", did: "told" }, command: true }]]), screens: new Map([["a", { clear: true }]]), now: NOW + 15_000,
    });
    expect(waiting).toBe(1);
    expect(items[0]).toMatchObject({ why: "done", sent: { state: "typed" } });
  });

  test("rejected with a text the agent did not take, comes back as an agent he can write to", () => {
    expect(look(asking, { did: "told", screen: { clear: true } })).toMatchObject({ waiting: 0, state: "sent" });
    const { item, state } = look(asking, { did: "told", screen: { clear: true }, ms: 15_000 });
    expect(state).toBe("returned");
    expect(item).toMatchObject({ state: "waiting", why: "done" });
    expect(look(board(session("a")), { did: "told" }).state).toBe("taken");
  });
});

describe("an action Tenaza holds", () => {
  const LIMIT = 180_000;
  const hold = (id: string, seconds: number, more: Partial<Hold> = {}): Hold => {
    const at = NOW - seconds * 1000;
    return { id, sessionId: "a", tool: "Bash", command: `run ${id}`, since: new Date(at).toISOString(), until: at + LIMIT, ...more };
  };
  const holding = (holds: Hold[], { sessions = [session("a")], ...more }: { sessions?: BoardSession[]; talks?: Record<string, Talk>; sent?: Sent; now?: number } = {}) =>
    buildQueue({
      board: { ...board(...sessions), holds },
      talks: new Map(Object.entries(more.talks ?? {})),
      pulls: [],
      runs: [],
      windows: [],
      sent: new Map(more.sent && [["a", more.sent]]),
      now: more.now ?? NOW,
    });
  const only = (q: { items: { kind: string }[] }) => q.items[0] as SessionItem;

  test("waits and asks, with its command, though its agent looks at work", () => {
    const q = holding([hold("h", 10)]);
    expect(q.waiting).toBe(1);
    expect(only(q)).toMatchObject({ state: "waiting", why: "hold", asks: true, since: hold("h", 10).since, hold: { id: "h", tool: "Bash", command: "run h", details: [] } });
  });

  test("does not enter once it lapsed, and leaves when it lapses while shown, to the millisecond", () => {
    expect(holding([hold("h", 181)])).toMatchObject({ waiting: 0, items: [{ state: "working" }] });
    const shown = [hold("h", 10)];
    expect(holding(shown, { now: shown[0]!.until }).waiting).toBe(1);
    const after = holding(shown, { now: shown[0]!.until + 1 });
    expect(after.waiting).toBe(0);
    expect(only(after).hold).toBeUndefined();
  });

  test("of a session that waits for something else too is one item, the hold first and the other wait after it", () => {
    const sessions = [prompted("a", 9, { turnWait: { since: ago(8) } })];
    const both = holding([hold("h", 10)], { sessions });
    expect(both).toMatchObject({ waiting: 1, items: [{ why: "hold", hold: { id: "h" } }] });
    expect(both.items).toHaveLength(1);
    const lapsed = holding([hold("h", 181)], { sessions });
    expect(lapsed).toMatchObject({ waiting: 1, items: [{ why: "prompt" }] });
  });

  test("two of one session come one at a time, the first to lapse in front", () => {
    const holds = [hold("late", 10), hold("early", 60)];
    expect(only(holding(holds)).hold?.id).toBe("early");
    const next = holding(holds, { sent: { at: NOW, hold: "early" } });
    expect(next.waiting).toBe(1);
    expect(only(next).hold?.id).toBe("late");
  });

  test("of a subagent shows under its parent", () => {
    const q = holding([hold("h", 10, { sessionId: "kid" })], { sessions: [session("a"), session("kid", { parentId: "a" })] });
    expect(q.items).toHaveLength(1);
    expect(only(q)).toMatchObject({ id: "a", hold: { id: "h" }, waitingHelper: "kid" });
  });

  test("of a session that ended is nobody's", () => {
    expect(holding([hold("h", 10)], { sessions: [session("a", { endedAt: ago(0) })] }).items).toEqual([]);
  });

  test("with no command shows what the talk's one pending call to that tool carries, and says when nothing does", () => {
    const mcp = [hold("h", 10, { tool: "mcp__linear__save", command: undefined })];
    const pending = (...calls: Call[]): Record<string, Talk> => ({ a: { ok: true, says: [], pending: calls } });
    const call = (id: string, tool = "mcp__linear__save"): Call => ({ id, tool, input: { title: "Oven" } });
    expect(only(holding(mcp, { talks: pending(call("1"), call("2", "Read")) })).hold).toMatchObject({ details: [{ name: "title", text: "Oven" }] });
    for (const talks of [{}, pending(), pending(call("1"), call("2"))]) expect(only(holding(mcp, { talks })).hold).toMatchObject({ details: [], detailsUnknown: true });
  });

  test("does not take back a message its agent has queued", () => {
    expect(only(holding([hold("h", 10)], { sent: { at: NOW - 60_000, place: 0 } })).sent?.state).toBe("queued");
  });

  describe("once answered", () => {
    const sent: Sent = { at: NOW, hold: "h" };

    test("leaves the queue at once, though the board still shows it", () => {
      const q = holding([hold("h", 10)], { sent });
      expect(q.waiting).toBe(0);
      expect(only(q)).toMatchObject({ state: "working", sent: { state: "sent" } });
    });

    test("is taken when Tenaza closes it", () => {
      expect(only(holding([], { sent, now: NOW + 60_000 })).sent?.state).toBe("taken");
    });

    test("comes back when its agent has not read the answer after 15 seconds, until it lapses", () => {
      const shown = [hold("h", 10)];
      expect(holding(shown, { sent, now: NOW + 14_999 }).waiting).toBe(0);
      const back = holding(shown, { sent, now: NOW + 15_000 });
      expect(back.waiting).toBe(1);
      expect(only(back)).toMatchObject({ hold: { id: "h" }, sent: { state: "returned" } });
      const lapsed = holding(shown, { sent, now: shown[0]!.until + 1 });
      expect(lapsed.waiting).toBe(0);
      expect(only(lapsed).sent).toBeUndefined();
    });
  });
});

describe("who works", () => {
  const held: Hold = { id: "h", sessionId: "held", tool: "Bash", command: "rm x", since: ago(1), until: NOW + 60_000 };
  const working = (...sessions: BoardSession[]) => agentsWorking(queue({ ...board(...sessions), holds: [held] }).items).map(({ id }) => id);

  test("is whoever is in its turn, and nobody who waits on him", () => {
    expect(working(session("busy"), session("held"), ended("done", 5), prompted("prompt", 3), session("quiet", { lastEventTs: ago(31) }))).toEqual(["busy"]);
  });

  test("leaves out an agent whose helper waits, and counts it once while its helper works", () => {
    expect(working(session("busy"), session("helper", { parentId: "busy" }), session("parent"), prompted("asks", 1, { parentId: "parent" }))).toEqual(["busy"]);
  });

  test("leaves out a pull request whose checks run", () => {
    expect(agentsWorking(pulled(from(pr(1, 5, { running: true }))).items)).toEqual([]);
  });
});

describe("the order", () => {
  test("what asks something goes first, then the rest, each oldest first", () => {
    const b = board(ended("done-new", 5), ended("done-old", 50), ended("asks-new", 2), prompted("prompt-old", 9));
    const talks = { "asks-new": closing("Shall I merge it?"), "done-old": closing("Merged.") };
    expect(queue(b, talks).front).toEqual(["prompt-old", "asks-new", "done-old", "done-new"]);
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
      count: 4,
      question: "Shall I merge?",
      request: { pos: 2, who: "you", text: "ship it" },
      closing: { pos: 3, who: "agent", text: "All green.\n\nShall I merge?" },
    });
  });

  test("an agent that has not answered the last request has no closing message", () => {
    const [item] = queue(board(session("a")), { a: said(["agent", "Shall I?"], ["you", "yes"]) }).items;
    expect((item as SessionItem).talk).toEqual({ ok: true, count: 2, request: { pos: 1, who: "you", text: "yes" } });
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

describe("what a channel needs of an item", () => {
  test("when its thread opened, which a later turn does not change", () => {
    const { items } = queue(board(ended("a", 5, { startedAt: ago(90) })), {}, [from(pr(7, 40, { checkedAt: NOW }))], [
      { project: "aldea", ticket: "aldea/01", title: "One", folder: "aldea", endedAt: NOW - 60_000 },
    ]);
    expect(Object.fromEntries(items.map(({ id, opened }) => [id, opened]))).toEqual({ a: ago(90), "pull:aldea#7": ago(40), "run:aldea/aldea/01": ago(1) });
  });

  test("whether he wrote in it, also once his answer has nothing left to say", () => {
    const b = board(ended("told", 5), ended("other", 5));
    const sent = new Map<string, Sent>([["told", { at: NOW - 60_000, place: 0 }]]);
    const { items } = buildQueue({ board: b, talks: new Map(), pulls: [], runs: [], windows: [], sent, now: NOW });
    expect(items.map(({ id, wrote }) => [id, wrote])).toEqual([["told", true], ["other", undefined]]);
  });

  test("how much was said, and that there is more when the talk's start was not read", () => {
    const talk = said(["you", "do it"], ["agent", "Done."]);
    const { items } = queue(board(ended("a", 5), ended("b", 5)), { a: talk, b: { ...talk, partial: true } as Talk });
    expect(items.map((item) => item.kind === "session" && item.talk)).toMatchObject([{ count: 2 }, { count: 2, partial: true }]);
    expect(items[0]).not.toHaveProperty("talk.partial");
  });
});
