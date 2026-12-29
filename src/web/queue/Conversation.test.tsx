import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, jest, test } from "bun:test";
import { Window } from "happy-dom";
import { act, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { t, type Lang } from "../../i18n";
import type { OpenPull } from "../../model/pulls";
import type { IdeaItem, PullItem, Queue, QueueItem, RunItem, SessionItem, ThreadItem } from "../../model/queue";
import type { HomedQueue } from "../../model/channels";
import type { Backlog, DayEntry, TicketItem } from "../../model/backlog";
import type { Say, TalkPage } from "../../model/talk";
import type { Village } from "../../model/village";
import type { useQueue as UseQueue } from "./useQueue";
import type { Reply } from "./useReply";
import type { Foreman } from "../foreman/useForeman";

const VILLAGE = {} as Village;

const item = (id: string, more: Partial<SessionItem> = {}): SessionItem => ({
  kind: "session",
  id,
  project: "/code/forja",
  state: "waiting",
  why: "done",
  asks: false,
  helpers: [],
  runs: "here",
  ...more,
});

const pull = (number: number, more: Partial<OpenPull> = {}): PullItem => ({
  kind: "pull",
  id: `pull:forja#${number}`,
  project: "forja",
  state: "waiting",
  asks: false,
  hasFragua: true,
  pull: { number, title: "t", url: "u", draft: false, checks: "pass", running: false, fragua: "none", labels: [], body: "", remarks: [], ...more },
});

const run = (more: Partial<RunItem> = {}): RunItem => ({
  kind: "run",
  id: "run:forja/f/01",
  project: "forja",
  state: "waiting",
  asks: more.parked !== undefined,
  ticket: "f/01",
  title: "Oven",
  folder: "forja",
  stamp: "abc",
  ...more,
});

const ticket = (number: string, more: Partial<TicketItem> = {}): TicketItem => ({
  kind: "ticket",
  id: `ticket:horno/pan/${number}`,
  state: "ready",
  project: "horno",
  home: "horno",
  ticket: `pan/${number}`,
  title: `Bread ${number}`,
  source: "artifacts",
  folder: "horno",
  unblocks: 0,
  waitsFor: [],
  ...more,
});

const say = (pos: number, who: Say["who"], text: string, steps?: Say["steps"]): Say => ({ pos, who, text, ...(steps && { steps }) });

function talkAnswer(params: URLSearchParams): TalkPage {
  const talk = talks[params.get("agent")!] ?? { ok: true, says: [], older: false };
  if (!talk.ok) return talk;
  const after = params.get("after");
  const first = params.has("whole") ? 0 : after === null ? Math.max(0, talk.says.findLastIndex((s) => s.who === "you")) : talk.says.findIndex((s) => s.pos > Number(after));
  return { ...talk, says: first === -1 ? [] : talk.says.slice(first), older: first > 0 };
}

const saved = new Map<string, PropertyDescriptor | undefined>();
let dom: Window;
let root: Root;
let host: HTMLElement;
let answer: Queue & Partial<HomedQueue>;
let asked: string[];
let talks: Record<string, TalkPage>;
let beats: (() => void)[];
let alive: Set<string>;
let late: Promise<void> | undefined;
let queue: ReturnType<typeof UseQueue>;
let reply: Reply;
let foreman: Foreman;
let names: Record<string, string>;
let answers: object[];
let orders: object[];
let holds: object[];
let works: { order: string; text: string; think: boolean; project?: string; idea?: string }[];
let notes: { action: string; project: string; text?: string; id?: string }[];
let begun: { project?: string; window: object; title: string }[];
let backlogs: Record<string, Backlog>;
let everyTicket: () => Response | Promise<Response>;
let ticketText: () => Response;
let delegated: object[];
let onDelegate: () => Response;
let onIdea: () => Response | Promise<Response>;
let onWork: (order: string) => Response | Promise<Response>;
let onAnswer: () => Response | Promise<Response>;
let modules: {
  Conversation: typeof import("./Conversation").Conversation;
  Numbers: typeof import("./Numbers").Numbers;
  RailTabs: typeof import("./RailTabs").RailTabs;
  Channels: typeof import("../channels/Channels").Channels;
  useQueue: typeof UseQueue;
  useQueueKeys: typeof import("./useQueueKeys").useQueueKeys;
  useReply: typeof import("./useReply").useReply;
  useForeman: typeof import("../foreman/useForeman").useForeman;
  ForemanTalk: typeof import("../foreman/ForemanTalk").ForemanTalk;
};

beforeAll(async () => {
  dom = new Window({ url: "http://localhost:4790/" });
  const globals: Record<string, unknown> = {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    Element: dom.Element,
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async (url: string, init?: RequestInit) => {
      if (url === "/api/answer") {
        answers.push(JSON.parse(String(init!.body)));
        return onAnswer();
      }
      if (url === "/api/apprentice") {
        delegated.push(JSON.parse(String(init!.body)));
        return onDelegate();
      }
      if (url === "/api/hold") {
        holds.push(JSON.parse(String(init!.body)));
        return onAnswer();
      }
      if (url === "/api/work") {
        works.push(JSON.parse(String(init!.body)));
        return onWork(works.at(-1)!.order);
      }
      if (url === "/api/idea") {
        notes.push(JSON.parse(String(init!.body)));
        return onIdea();
      }
      if (url === "/api/pull" || url === "/api/run" || url === "/api/ticket") {
        orders.push(JSON.parse(String(init!.body)));
        return onAnswer();
      }
      asked.push(url);
      await late;
      if (url.startsWith("/api/ticket?")) return ticketText();
      if (url === "/api/tickets") return everyTicket();
      if (url.startsWith("/api/tickets")) return Response.json(backlogs[new URL(url, "http://aldea").searchParams.get("project")!] ?? { items: [], unavailable: [] });
      return Response.json(url.startsWith("/api/talk") ? talkAnswer(new URL(url, "http://aldea").searchParams) : { homes: {}, projects: [], became: {}, ...answer });
    },
    setInterval: (beat: () => void) => beats.push(beat),
    clearInterval: (beat: number) => delete beats[beat - 1],
  };
  for (const [name, value] of Object.entries(globals)) {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
  modules = { ...(await import("./Conversation")), ...(await import("./Numbers")), ...(await import("./RailTabs")), ...(await import("../channels/Channels")), ...(await import("./useQueue")), ...(await import("./useQueueKeys")), ...(await import("./useReply")), ...(await import("../foreman/useForeman")), ...(await import("../foreman/ForemanTalk")) };
});

afterAll(() => {
  for (const [name, descriptor] of saved) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

beforeEach(async () => {
  asked = [];
  answers = [];
  orders = [];
  holds = [];
  works = [];
  notes = [];
  backlogs = {};
  everyTicket = () => Response.json({ items: [], unavailable: [] });
  ticketText = () => Response.json({ text: "", log: [], stamp: "s1" });
  begun = [];
  delegated = [];
  onDelegate = () => Response.json({ window: { id: "@7" } });
  onIdea = () => Response.json({ id: "idea:forja/x" });
  onWork = (order) => Response.json({ thread: `new:${order}` });
  onAnswer = () => Response.json({ ok: true });
  talks = {};
  beats = [];
  alive = new Set();
  names = {};
  late = undefined;
  answer = { items: [item("a"), item("b"), item("c")], waiting: 3 };
  const { createRoot } = await import("react-dom/client");
  dom.sessionStorage.clear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const render = (node: ReactNode) => act(async () => root.render(node));

/** The rail opens on the foreman, not on a thread. */
async function openFirst(lang?: Lang) {
  await render(<Rail lang={lang} />);
  await act(async () => queue.next());
}

function Rail({ village = VILLAGE, lang = "en", pullsRead = true }: { village?: Village; lang?: Lang; pullsRead?: boolean }) {
  queue = modules.useQueue(village, pullsRead);
  reply = modules.useReply(queue);
  modules.useQueueKeys(true, queue.open, { ...queue, reply: () => (reply.box.current ?? foreman.box.current)?.focus(), toggleFull: () => (queue.full ? queue.closeFull() : queue.openFull()) });
  const absent = queue.absent === undefined ? undefined : { who: { name: queue.absent, workshop: "forja" }, why: alive.has(queue.absent) ? ("loading" as const) : ("ended" as const) };
  const whoOf = ({ id }: ThreadItem) => ({ name: id, workshop: queue.homes[id]?.project ?? "forja", project: queue.homes[id]?.project, deduced: queue.homes[id]?.deduced });
  foreman = modules.useForeman({
    ...queue,
    seen: queue.full ? queue.channel === undefined : queue.open && queue.front === undefined && absent === undefined,
    nameOf: (id) => names[id] ?? id,
    pass: reply.pass,
    onGo: queue.openChannel,
  });
  const onCreate = (project?: string) => (window: object, title: string) => void begun.push({ project, window, title });
  const cards = { items: queue.threads, whoOf, colorOf: () => undefined, lang, onShow: queue.show, onSeeIdea: queue.openFull, onCreate };
  if (queue.full)
    return (
      <modules.Channels
        {...queue}
        items={queue.threads}
        foreman={foreman}
        absent={absent}
        whoOf={whoOf}
        nameOf={(id) => id}
        colorOf={() => undefined}
        reply={reply}
        now={0}
        lang={lang}
        onChannel={queue.openChannel}
        onShow={queue.show}
        onSeeIdea={queue.openFull}
        onCreate={onCreate}
        onNext={queue.next}
        onCloseThread={queue.closeThread}
        onVillage={queue.closeFull}
        onBack={queue.closeFull}
      />
    );
  return (
    <>
      <modules.RailTabs tab="foreman" waiting={queue.waiting} lang={lang} onClose={queue.close} />
      <modules.Numbers queue={queue.queue} forgotten={queue.forgotten} current={queue.front?.id} whoOf={whoOf} lang={lang} onOpen={queue.show} onForgotten={queue.show} />
      <modules.Conversation
        foreman={<modules.ForemanTalk foreman={foreman} example="forja" now={0} {...cards} onSeeInChannel={queue.openFull} />}
        fresh={foreman.fresh}
        onForeman={queue.closeThread}
        front={queue.front}
        absent={absent}
        followed={queue.followed}
        whoOf={whoOf}
        nameOf={(id) => id}
        reply={reply}
        ideas={foreman.ideas}
        now={0}
        lang={lang}
        onShow={queue.show}
        onCreate={onCreate}
        onChannel={() => queue.openFull()}
        channel={queue.front && queue.homes[queue.front.id]?.project}
      />
      <input />
    </>
  );
}

async function press(key: string, more: { target?: Element; metaKey?: boolean; shiftKey?: boolean; isComposing?: boolean } = {}): Promise<boolean> {
  let heard = false;
  const village = () => (heard = true);
  const { target = document.body, ...init } = more;
  dom.addEventListener("keydown", village);
  await act(async () => {
    target.dispatchEvent(new dom.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }) as unknown as Event);
  });
  dom.removeEventListener("keydown", village);
  return heard;
}

const front = () => (host.querySelector(".queue-head") ? queue.front?.id : undefined);

describe("the queue's keys", () => {
  test("J and K move through the queue", async () => {
    await openFirst();
    expect(front()).toBe("a");
    await press("j");
    expect(front()).toBe("b");
    await press("K");
    expect(front()).toBe("a");
  });

  test("the village's shortcuts sleep while the queue is open, but not Esc or the shortcut sheet", async () => {
    await openFirst();
    expect(await press("r")).toBe(false);
    expect(await press("0")).toBe(false);
    expect(await press("Escape")).toBe(true);
    expect(await press("?")).toBe(true);
  });

  test("a closed queue leaves to the village every key but the ones that open it", async () => {
    await openFirst();
    await act(async () => queue.close());
    for (const key of ["r", "v", "n"]) expect(await press(key)).toBe(true);
    expect(queue.open).toBe(false);
  });

  test("typing and the browser's own shortcuts move nothing", async () => {
    await openFirst();
    await press("j", { target: host.querySelector("input")! });
    await press("j", { metaKey: true });
    expect(front()).toBe("a");
  });
});

describe("a closed queue", () => {
  test("opens on the first one that waits, then goes on and round again", async () => {
    await openFirst();
    await press("j");
    await act(async () => queue.close());
    await act(async () => queue.next());
    expect([queue.open, front()]).toEqual([true, "a"]);
    const seen: (string | undefined)[] = [];
    for (let n = 0; n < 3; n++) {
      await act(async () => queue.next());
      seen.push(front());
    }
    expect(seen).toEqual(["b", "c", "a"]);
  });

  test("opens on the one that sorts first by now", async () => {
    await openFirst();
    await act(async () => queue.close());
    answer = { items: [item("new"), item("a"), item("b")], waiting: 3 };
    await render(<Rail village={{ ...VILLAGE }} />);
    await act(async () => queue.next());
    expect(front()).toBe("new");
  });

  test("J opens it on the first and K on the last", async () => {
    await openFirst();
    for (const [key, id] of [["j", "a"], ["k", "c"]] as const) {
      await act(async () => queue.close());
      expect(await press(key)).toBe(false);
      expect([queue.open, front()]).toEqual([true, id]);
    }
  });
});

describe("the conversation", () => {
  test("says so when nobody waits", async () => {
    answer = { items: [], waiting: 0 };
    await openFirst();
    expect(host.textContent).toContain(t("en", "queueEmpty"));
  });

  test("shows HTML from the agent, its question and his request as text", async () => {
    const html = "<img src=x onerror=alert(1)>";
    answer = { items: [item("a", { why: "question", asks: true, talk: { ok: true, count: 2, question: `${html}?` } })], waiting: 1 };
    talks.a = { ok: true, older: false, says: [say(0, "you", html), say(1, "agent", `- ${html}\n\n**${html}**\n\n${html}?`)] };
    await openFirst();
    expect(host.querySelector("img")).toBeNull();
    expect(paper().textContent!.split(html)).toHaveLength(5);
  });

  test("says when a talk cannot be read, and keeps its agent in front", async () => {
    answer = { items: [item("a")], waiting: 1 };
    talks.a = { ok: false, reason: "unreadable" };
    await openFirst();
    expect(front()).toBe("a");
    expect(host.querySelector('[role="status"]')!.textContent).toBe(t("en", "talkUnreadable"));
  });

  test("keeps what was read when a later read fails", async () => {
    talks.a = talked();
    await openFirst();
    talks.a = { ok: false, reason: "unreadable" };
    await beat();
    expect(paper().textContent).toContain("Documented.");
    expect(paper().textContent).toContain(t("en", "talkUnreadable"));
  });

  test("marks an agent picked in the village that is not waiting, and leaves the queue as it was", async () => {
    answer = { items: [item("a"), item("busy", { state: "working", why: undefined })], waiting: 1 };
    await openFirst();
    expect(host.textContent).not.toContain(t("en", "notWaiting"));
    await act(async () => queue.show("busy"));
    expect(front()).toBe("busy");
    expect(host.textContent).toContain(t("en", "notWaiting"));
    expect(queue.picked).toBe("busy");
    expect(host.querySelectorAll(".numbers-row button")).toHaveLength(1);
    expect(host.querySelector(".numbers [aria-current]")).toBeNull();
    expect(queue.waiting).toBe(1);
  });
});

const paper = () => host.querySelector(".queue-paper")!;
const beat = () => act(async () => beats.forEach((run) => run()));
const click = (words: Parameters<typeof t>[1]) =>
  act(async () => {
    [...host.querySelectorAll("button")].find((button) => button.textContent === t("en", words))!.click();
  });
const look = () => act(() => Bun.sleep(750));
const talked = (): Extract<TalkPage, { ok: true }> => ({
  ok: true,
  older: false,
  says: [
    say(10, "you", "Read the port."),
    say(20, "agent", "Looking."),
    say(30, "agent", "It comes from DEMO_PORT.", { edited: 1, ran: 2 }),
    say(40, "you", "Document it."),
    say(50, "agent", "Documented.", { read: 1 }),
  ],
});
const inOrder = (...parts: string[]) => {
  const text = paper().textContent!;
  const places = parts.map((part) => text.indexOf(part));
  expect(places).not.toContain(-1);
  expect(places).toEqual(places.toSorted((a, b) => a - b));
};

describe("an agent picked before it loads", () => {
  let arrive: () => void;
  const hold = () => (late = new Promise((ok) => (arrive = ok)));
  const text = () => host.querySelector(".queue")?.textContent ?? "";
  const pick = (id: string, owner?: string) => act(async () => queue.show(id, owner));

  for (const lang of ["en", "es"] as const)
    test(`shows its name, that it is loading and no box in ${lang}, until its thread comes`, async () => {
      await openFirst(lang);
      alive.add("new");
      hold();
      await pick("new");
      expect(host.querySelector(".queue-head h2")!.textContent).toBe("new");
      expect(text()).toContain(t(lang, "loading"));
      expect(host.querySelector<HTMLTextAreaElement>(".reply:not(.foreman-box) textarea")).toBeNull();
      expect(host.querySelector(".queue-paper")).toBeNull();

      await press("x");
      await press("Enter");
      expect(answers).toEqual([]);
      expect(["a", "b", "c"].map((id) => reply.draftOf(id))).toEqual(["", "", ""]);

      answer = { items: [...answer.items, item("new", { state: "working", why: undefined })], waiting: 3 };
      await act(async () => arrive());
      expect(front()).toBe("new");
      expect(host.querySelector<HTMLTextAreaElement>(".reply:not(.foreman-box) textarea")).not.toBeNull();
    });

  test("the late answer to the one before does not take its place", async () => {
    await openFirst();
    alive.add("new");
    talks.b = { ok: true, says: [say(1, "you", "b asked"), say(2, "agent", "b said")], older: false };
    hold();
    await pick("b");
    await pick("new");
    await act(async () => arrive());
    expect(text()).not.toContain("b said");
    expect(host.querySelector(".queue-head h2")!.textContent).toBe("new");
  });

  for (const lang of ["en", "es"] as const)
    test(`says in ${lang} that it ended before it loaded`, async () => {
      await openFirst(lang);
      alive.add("new");
      hold();
      await pick("new");
      alive.delete("new");
      await act(async () => arrive());
      expect(host.querySelector(".queue-head h2")!.textContent).toBe("new");
      expect(text()).toContain(t(lang, "agentEnded"));
      expect(host.querySelector<HTMLTextAreaElement>(".reply:not(.foreman-box) textarea")).toBeNull();
    });

  test("shows it in the channels too, in place of another's thread", async () => {
    await openFirst();
    await press("v");
    alive.add("new");
    await pick("new");
    expect(host.querySelector(".channel-thread h2")!.textContent).toBe("new");
    expect(host.querySelector<HTMLTextAreaElement>(".reply:not(.foreman-box) textarea")).toBeNull();
  });

  test("a subagent that ends leaves its parent's thread where it was", async () => {
    answer = { items: [item("a"), item("busy", { state: "working", helpers: ["helper"] })], waiting: 1 };
    await openFirst();
    await pick("helper", "busy");
    expect(front()).toBe("busy");
    answer = { items: [item("a"), item("busy", { state: "working" })], waiting: 1 };
    await act(async () => beats.forEach((beat) => beat()));
    expect(front()).toBe("busy");
  });

  test("says that its talk is loading until it comes", async () => {
    talks.b = { ok: true, says: [say(1, "you", "b asked"), say(2, "agent", "b said")], older: false };
    await openFirst();
    hold();
    await pick("b");
    expect(front()).toBe("b");
    expect(text()).toContain(t("en", "loading"));
    await act(async () => arrive());
    expect(text()).toContain("b said");
    expect(text()).not.toContain(t("en", "loading"));
  });
});

describe("the whole talk", () => {
  beforeEach(() => {
    answer = { items: [item("a")], waiting: 1 };
    talks.a = talked();
  });

  test("opens on his last request and the closing message, with the steps between them on one line", async () => {
    await openFirst();
    inOrder(t("en", "you"), "Document it.", "1 file read", "Documented.");
    expect(paper().textContent).not.toContain("DEMO_PORT");
  });

  test("goes back to the first message and closes again", async () => {
    await openFirst();
    await click("talkOlder");
    inOrder("Read the port.", "Looking.", "1 file edited · 2 commands run", "It comes from DEMO_PORT.", "Document it.", "1 file read", "Documented.");
    await click("talkHide");
    expect(paper().textContent).not.toContain("Read the port.");
    expect(paper().textContent).toContain("Documented.");
  });

  test("asks for the whole talk once, and then only for what is new", async () => {
    await openFirst();
    await click("talkOlder");
    await click("talkHide");
    await click("talkOlder");
    await beat();
    const reads = asked.filter((url) => url.startsWith("/api/talk"));
    expect(reads.filter((url) => url.includes("whole"))).toHaveLength(1);
    expect(reads.at(-1)).toBe("/api/talk?agent=a&after=50");
  });

  test("a new message joins the ones on the paper, after what the agent did to get there", async () => {
    talks.a = { ...talked(), doing: { ran: 1 } };
    await openFirst();
    inOrder("Documented.", "1 command run");
    talks.a = { ...talked(), says: [...talked().says, say(60, "agent", "Tests pass.", { ran: 3 })] };
    await beat();
    inOrder("Document it.", "Documented.", "3 commands run", "Tests pass.");
    expect(paper().textContent).not.toContain("1 command run");
  });

  test("steps are not shown where the message before them is hidden", async () => {
    talks.a = { ...talked(), says: [say(20, "agent", "Looking."), say(30, "agent", "It comes from DEMO_PORT.", { edited: 1 })] };
    await openFirst();
    expect(paper().textContent).toContain("It comes from DEMO_PORT.");
    expect(paper().textContent).not.toContain("Looking.");
    expect(paper().textContent).not.toContain("1 file edited");
  });

  test("a permission stands after what the agent said before asking", async () => {
    answer = { items: [item("a", { why: "prompt", permission: { call: "c1", answerable: true, tool: "Bash", command: "rm -rf dist", details: [] } })], waiting: 1 };
    await openFirst();
    inOrder("Document it.", "Documented.", "rm -rf dist");
  });
});

const box = () => host.querySelector<HTMLTextAreaElement>(".reply:not(.foreman-box) textarea");
const type = (text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, "value")!.set!.call(box(), text);
    box()!.dispatchEvent(new dom.Event("input", { bubbles: true }) as unknown as Event);
  });
const WORKS = { state: "working", why: undefined } as const;
const line = () => host.querySelector(".queue-answered")?.textContent ?? undefined;
const waits = (...ids: string[]): Queue => ({ items: ids.map((id) => item(id)), waiting: ids.length });

describe("answering", () => {
  test("Enter sends the text and stays in the thread, with the number already down and the box ready for more", async () => {
    await openFirst();
    await type("Dale,\nseguí");
    answer = { items: [item("b"), item("c"), item("a", WORKS)], waiting: 2 };
    await press("Enter", { target: box()! });
    expect(answers).toEqual([{ agent: "a", text: "Dale,\nseguí" }]);
    expect(front()).toBe("a");
    expect(queue.waiting).toBe(2);
    expect(box()!.value).toBe("");
    expect(document.activeElement).toBe(box());
  });

  test("his message shows at once at the end with its arrival, once when the talk brings it, and the reply lands under it", async () => {
    talks.a = talked();
    answer = { items: [item("a")], waiting: 1 };
    let arrive = (_: Response) => {};
    onAnswer = () => new Promise((resolve) => (arrive = resolve));
    await openFirst();
    await type("Dale");
    const from = Date.now();
    await press("Enter", { target: box()! });
    inOrder("Documented.", t("en", "answerSending"), "Dale");
    await act(async () => arrive(Response.json({ ok: true, at: 5 })));
    inOrder("Documented.", t("en", "answerSent"), "Dale");
    const mine = { ...say(60, "you", "Dale"), at: new Date(from + 5).toISOString() };
    talks.a = { ...talked(), says: [...talked().says, mine] };
    answer = { items: [item("a", { ...WORKS, sent: { at: 5, state: "taken" } })], waiting: 0 };
    await beat();
    await beat();
    expect(paper().textContent!.split("Dale")).toHaveLength(2);
    inOrder("Documented.", t("en", "answerTaken"), "Dale");
    talks.a = { ...talked(), says: [...talked().says, mine, { ...say(70, "agent", "On it."), at: new Date(from + 9_000).toISOString() }] };
    await beat();
    inOrder("Documented.", "Dale", "On it.");
    expect(paper().textContent).not.toContain(t("en", "answerTaken"));
  });

  test("the option he picked stays in the talk, which never brings it, over what the agent says next", async () => {
    const posed = { call: "q1", answerable: true, parts: [{ header: "Oven", question: "Which oven?", many: false, options: [{ label: "Clay" }, { label: "Iron" }] }] };
    talks.a = talked();
    answer = { items: [item("a", { why: "prompt", question: posed })], waiting: 1 };
    await openFirst();
    await look();
    await act(async () => host.querySelector<HTMLElement>(".reply-options .btn")!.click());
    talks.a = { ...talked(), says: [...talked().says, { ...say(60, "agent", "Clay it is."), at: new Date(Date.now() + 50).toISOString() }] };
    answer = { items: [item("a", WORKS)], waiting: 0 };
    await beat();
    inOrder("Documented.", "Clay", "Clay it is.");
    expect([...paper().querySelectorAll('.say[data-who="you"]')].map((mine) => mine.lastElementChild!.textContent)).toEqual(["Document it.", "Clay"]);
  });

  test("a message that did not arrive says so beside it, also after a reload", async () => {
    talks.a = talked();
    await openFirst();
    await sendAt(5, "Dale");
    await comesBack(5);
    inOrder("Documented.", t("en", "answerReturned"), "Dale");
    await reload();
    inOrder("Documented.", t("en", "answerReturned"), "Dale");
  });

  test("the thread he answered stays though it left the queue before the server answered him", async () => {
    let arrive = (_: Response) => {};
    onAnswer = () => new Promise((resolve) => (arrive = resolve));
    await openFirst();
    await look();
    await click("quickGoOn");
    answer = { items: [item("new"), item("b"), item("a", WORKS)], waiting: 2 };
    await beat();
    expect(front()).toBe("a");
    await act(async () => arrive(Response.json({ ok: true })));
    expect(front()).toBe("a");
  });

  test("whoever sorts first meanwhile does not take the thread he is writing in", async () => {
    await openFirst();
    await type("Da");
    answer = { items: [item("new", { asks: true }), item("a"), item("b")], waiting: 3 };
    await beat();
    expect([front(), box()!.value]).toEqual(["a", "Da"]);
  });

  for (const lang of ["en", "es"] as const)
    test(`once he moves on, a line in ${lang} follows the agent he answered`, async () => {
      await openFirst(lang);
      expect(line()).toBeUndefined();
      await type("Dale");
      answer = { items: [item("b"), item("c"), item("a", { ...WORKS, sent: { at: 1, state: "sent" } })], waiting: 2 };
      await press("Enter", { target: box()! });
      expect(line()).toBeUndefined();
      await press("j");
      expect(front()).toBe("b");
      const steps = [
        [{ ...WORKS, sent: { at: 1, state: "sent" } }, "answerSent"],
        [{ ...WORKS, sent: { at: 1, state: "queued" } }, "answerQueued"],
        [{ ...WORKS, sent: { at: 1, state: "taken" } }, "answerTaken"],
        [{ sent: { at: 1, state: "taken" } }, "answerTakenWaits"],
        [{ sent: { at: 1, state: "returned" } }, "answerReturned"],
        [{ why: "done", sent: { at: 1, state: "typed" } }, "answerTyped"],
      ] as const;
      for (const [more, words] of steps) {
        answer = { items: [item("b"), item("c"), item("a", more)], waiting: 2 };
        await beat();
        expect(line()).toBe(`a · ${t(lang, words)} ${t(lang, "answerSee")}`);
        expect(front()).toBe("b");
      }
    });

  test("the line opens the answered agent's conversation, and is not there beside it", async () => {
    answer = { items: [item("b"), item("a", { ...WORKS, sent: { at: 1, state: "taken" } }), item("old", { ...WORKS, sent: { at: 0, state: "taken" } })], waiting: 1 };
    await openFirst();
    expect(line()).toStartWith("a · ");
    await click("answerSee");
    expect(front()).toBe("a");
    expect(line()).toBeUndefined();
  });

  test("the line is there too when nobody is left waiting", async () => {
    answer = { items: [item("a", { ...WORKS, sent: { at: 1, state: "taken" } })], waiting: 0 };
    await openFirst();
    expect(host.textContent).toContain(t("en", "queueEmpty"));
    expect(line()).toContain(t("en", "answerTaken"));
  });

  test("after the last one the page stays on the agent he answered", async () => {
    answer = waits("a");
    await openFirst();
    await type("Dale");
    answer = { items: [item("a", { ...WORKS, sent: { at: 0, state: "sent" } })], waiting: 0 };
    await press("Enter", { target: box()! });
    expect(front()).toBe("a");
    expect(host.querySelector(".queue-head p")!.textContent).toBe(`${t("en", "alreadyAnswered")} · ${t("en", "agoNow")}`);
    answer = { items: [item("a", { ...WORKS, since: new Date(0).toISOString(), sent: { at: 0, state: "taken" } })], waiting: 0 };
    await beat();
    expect(front()).toBe("a");
    expect(host.querySelector(".queue-head p")!.textContent).toBe(`${t("en", "answerTaken")} · ${t("en", "agoNow")}`);
  });

  test("Shift+Enter, and Enter while composing, send nothing", async () => {
    await openFirst();
    await type("Dale");
    await press("Enter", { target: box()!, shiftKey: true });
    await press("Enter", { target: box()!, isComposing: true });
    expect(answers).toEqual([]);
  });

  test("a blank text is not sent", async () => {
    await openFirst();
    await type(" \n");
    await press("Enter", { target: box()! });
    expect(answers).toEqual([]);
  });

  test("R focuses the box without typing in it, and Esc leaves it", async () => {
    await openFirst();
    const event = new dom.KeyboardEvent("keydown", { key: "r", bubbles: true, cancelable: true });
    await act(async () => void document.body.dispatchEvent(event as unknown as Event));
    expect(document.activeElement).toBe(box());
    expect(event.defaultPrevented).toBe(true);
    await press("Escape", { target: box()! });
    expect(document.activeElement).not.toBe(box());
  });

  test("a quick reply sends its own words and keeps the draft", async () => {
    await openFirst();
    await type("half a thought");
    await look();
    await click("quickGoOn");
    expect(answers).toEqual([{ agent: "a", text: t("en", "quickGoOn") }]);
    expect(front()).toBe("a");
    expect(document.activeElement).toBe(box());
    expect(box()!.value).toBe("half a thought");
  });

  test("a second click on a quick reply does not send it again", async () => {
    await openFirst();
    await look();
    await click("quickGoOn");
    await click("quickGoOn");
    expect(answers).toHaveLength(1);
    await look();
    await click("quickGoOn");
    expect(answers).toHaveLength(2);
  });

  test("the box empties at once, and a text that fails comes back over what he wrote meanwhile", async () => {
    let arrive = (_: Response) => {};
    onAnswer = () => new Promise((resolve) => (arrive = resolve));
    await openFirst();
    await type("Dale");
    await press("Enter", { target: box()! });
    expect(box()!.value).toBe("");
    await type("and the docs");
    await act(async () => arrive(new Response(null, { status: 502 })));
    expect(box()!.value).toBe("Dale\nand the docs");
  });

  test("a text still on its way when the page is gone is back in the box", async () => {
    onAnswer = () => new Promise(() => {});
    await openFirst();
    await type("Dale");
    await press("Enter", { target: box()! });
    await render(null);
    await openFirst();
    expect(box()!.value).toBe("Dale");
  });

  test("each agent keeps its own draft", async () => {
    await openFirst();
    await type("for a");
    await press("j");
    expect(box()!.value).toBe("");
    await press("k");
    expect(box()!.value).toBe("for a");
  });

  test("a send that fails keeps the item and the text, and says so", async () => {
    onAnswer = () => new Response(null, { status: 502 });
    await openFirst();
    await type("Dale");
    await press("Enter", { target: box()! });
    expect(front()).toBe("a");
    expect(box()!.value).toBe("Dale");
    expect(host.textContent).toContain(t("en", "replyFailed"));
  });

  for (const lang of ["en", "es"] as const)
    test(`says in ${lang} that the agent is no longer there, and keeps the item and the text`, async () => {
      onAnswer = () => Response.json({ error: "gone" }, { status: 409 });
      await openFirst(lang);
      await type("Dale");
      await press("Enter", { target: box()! });
      expect(front()).toBe("a");
      expect(box()!.value).toBe("Dale");
      expect(host.querySelector("[role=status]")!.textContent).toBe(`${t(lang, "replyGone")} ${t(lang, "textKept")}`);
    });

  test("sends once while the first is on its way, and does not move him from where he went", async () => {
    let arrive = (_: Response) => {};
    onAnswer = () => new Promise((resolve) => (arrive = resolve));
    await openFirst();
    await type("Dale");
    await press("Enter", { target: box()! });
    await press("Enter", { target: box()! });
    expect(answers).toHaveLength(1);
    await act(async () => queue.show("c"));
    await act(async () => arrive(Response.json({ ok: true })));
    expect(front()).toBe("c");
  });

  test("a working agent stays in front after a message, which is said to be sent", async () => {
    answer = { items: [item("a"), item("busy", { state: "working", why: undefined })], waiting: 1 };
    await openFirst();
    await act(async () => queue.show("busy"));
    await type("Look at this too");
    await press("Enter", { target: box()! });
    expect(front()).toBe("busy");
    expect(host.textContent).toContain(t("en", "replySent"));
  });

  const reload = async () => {
    await render(null);
    await openFirst();
  };
  const status = () => host.querySelector(".reply:not(.foreman-box) [role=status]")!.textContent;
  const kept = () => `${t("en", "notArrived")} ${t("en", "textKept")}`;
  const state = () => host.querySelector(".queue-head p")!.textContent;
  const sendAt = async (at: number, text: string) => {
    onAnswer = () => Response.json({ ok: true, at });
    await type(text);
    await press("Enter", { target: box()! });
  };
  const comesBack = async (at: number) => {
    answer = { items: [item("a", { sent: { at, state: "returned" } }), item("b")], waiting: 2 };
    await beat();
  };

  test("what he wrote and did not send is there after a reload, for each item", async () => {
    answer = { items: [item("a"), pull(7)], waiting: 2 };
    await openFirst();
    await type("for a");
    await press("j");
    await type("for the pull request");
    await reload();
    expect(box()!.value).toBe("for a");
    await press("j");
    expect(box()!.value).toBe("for the pull request");
  });

  test("an answer that did not arrive says so with its text in the box, also after a reload, and is not sent again", async () => {
    await openFirst();
    await sendAt(5, "Dale");
    await reload();
    await comesBack(5);
    expect(front()).toBe("a");
    expect(box()!.value).toBe("Dale");
    expect(status()).toBe(kept());
    await reload();
    expect(box()!.value).toBe("Dale");
    expect(status()).toBe(kept());
    expect(answers).toHaveLength(1);
  });

  for (const lang of ["en", "es"] as const)
    test(`a command that started no turn sends him to the terminal in ${lang}, with the box left empty`, async () => {
      talks.a = talked();
      await openFirst(lang);
      await sendAt(5, "/context");
      answer = { items: [item("a", { why: "done", sent: { at: 5, state: "typed" } }), item("b")], waiting: 2 };
      await beat();
      inOrder("Documented.", t(lang, "answerTyped"), "/context");
      await render(null);
      await openFirst(lang);
      expect(status()).toBe(t(lang, "lookAtTerminal"));
      expect(box()!.value).toBe("");
      expect(state()).toContain(`${t(lang, "answerTyped")} · ${t(lang, "waitsDone")}`);
    });

  test("an agent he stopped says so, and not that it finished its turn", async () => {
    answer = { items: [item("a", { why: "done", sent: { at: 5, state: "stopped" } })], waiting: 1 };
    await openFirst();
    expect(state()).toContain(t("en", "answerStopped"));
    expect(state()).not.toContain(t("en", "waitsDone"));
    expect(box()).toBeTruthy();
  });

  test("the text comes back once: what he erases or writes after it stays as he left it", async () => {
    await openFirst();
    await sendAt(5, "Dale");
    await comesBack(5);
    await act(async () => queue.show("a"));
    await type("");
    await beat();
    expect(box()!.value).toBe("");
    expect(status()).toBe(t("en", "notArrived"));
    await type("Other");
    await beat();
    expect(box()!.value).toBe("Other");
  });

  test("what he had begun to write meanwhile stays under the text that comes back", async () => {
    await openFirst();
    await type("half a thought");
    onAnswer = () => Response.json({ ok: true, at: 5 });
    await look();
    await click("quickGoOn");
    await comesBack(5);
    await act(async () => queue.show("a"));
    expect(box()!.value).toBe(`${t("en", "quickGoOn")}\nhalf a thought`);
  });

  test("a second answer is not undone by a late word about the first", async () => {
    await openFirst();
    await sendAt(5, "Dale");
    await comesBack(5);
    await act(async () => queue.show("a"));
    await sendAt(9, "Dale");
    await comesBack(5);
    await act(async () => queue.show("a"));
    expect(box()!.value).toBe("");
    await comesBack(9);
    expect(box()!.value).toBe("Dale");
    expect(answers).toHaveLength(2);
  });

  test("a sign that comes late clears the text that came back, but not what he changed in it", async () => {
    for (const [change, left] of [[undefined, ""], ["Dale, but carefully", "Dale, but carefully"]] as const) {
      answer = waits("a");
      await openFirst();
      await sendAt(5, "Dale");
      await comesBack(5);
      if (change) await type(change);
      answer = { items: [item("a", { ...WORKS, sent: { at: 5, state: "taken" } })], waiting: 0 };
      await beat();
      expect(box()!.value).toBe(left);
      await render(null);
    }
  });

  test("a message to a working agent is shown in its talk as queued until it takes it", async () => {
    const busy = (state: "queued" | "taken") => ({ items: [item("busy", { ...WORKS, since: new Date(0).toISOString(), sent: { at: 0, state } })], waiting: 0 });
    answer = busy("queued");
    talks.busy = { ...talked(), queued: ["Look at this too"] };
    await openFirst();
    await act(async () => queue.show("busy"));
    await beat();
    expect(host.querySelector(".queue-head p")!.textContent).toStartWith(t("en", "answerQueued"));
    const waiting = () => host.querySelector("[data-queued]")?.textContent;
    expect(waiting()).toBe(`${t("en", "you")}${t("en", "answerQueued")}Look at this too`);
    answer = busy("taken");
    talks.busy = { ...talked(), says: [...talked().says, say(60, "you", "Look at this too")] };
    await beat();
    expect(waiting()).toBeUndefined();
    inOrder("Documented.", "Look at this too");
  });

  test("leaves no timer behind once the page is gone", async () => {
    const timers = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
    const pending = new Set<unknown>();
    globalThis.setTimeout = ((run: () => void, ms?: number) => {
      const timer = timers.setTimeout(run, ms);
      if ((ms ?? 0) >= 1_000) pending.add(timer);
      return timer;
    }) as typeof setTimeout;
    globalThis.clearTimeout = ((timer: Timer) => {
      pending.delete(timer);
      timers.clearTimeout(timer);
    }) as typeof clearTimeout;
    try {
      await openFirst();
      await look();
      await click("quickGoOn");
      expect(pending.size).toBe(1);
      await render(null);
      expect(pending.size).toBe(0);
    } finally {
      Object.assign(globalThis, timers);
    }
  });

  test("an answered agent looked at again says so", async () => {
    answer = { items: [item("a", { state: "working", why: undefined, sent: { at: 0, state: "sent" } })], waiting: 0 };
    await openFirst();
    await act(async () => queue.show("a"));
    expect(host.querySelector(".queue-head p")!.textContent).toBe(`${t("en", "alreadyAnswered")} · ${t("en", "agoNow")}`);
  });

  test("where no text can go, a notice stands in place of the box", async () => {
    const cases = [
      [{ runs: "outside" }, "answerOutside"],
      [{ runs: "outside", why: "prompt" }, "answerOutside"],
      [{ runs: "unknown" }, "answerUnknown"],
      [{ why: "prompt" }, "answerInTerminal"],
    ] as const;
    answer = { items: cases.map(([more], i) => item(`${i}`, more)), waiting: cases.length };
    await openFirst();
    for (const [i, [, notice]] of cases.entries()) {
      await act(async () => queue.show(`${i}`));
      expect(host.textContent).toContain(t("en", notice));
      expect(box()).toBeNull();
      expect(queue.waiting).toBe(cases.length);
    }
  });
});

describe("a permission", () => {
  const COMMAND = `echo "<b>hola</b>" && ${"touch un-archivo.txt && ".repeat(30)}rm viejo.txt`;
  const asks = (id: string, more: Partial<SessionItem> = {}): SessionItem =>
    item(id, {
      why: "prompt",
      asks: true,
      permission: { call: `call-${id}`, tool: "Bash", command: COMMAND, details: [{ name: "run_in_background", text: "true" }], answerable: true },
      ...more,
    });
  const button = (key: Parameters<typeof t>[1], lang: Lang = "en") => [...host.querySelectorAll("button")].find((b) => b.textContent === t(lang, key));
  const click = (key: Parameters<typeof t>[1]) => act(async () => button(key)!.click());
  beforeEach(() => {
    answer = { items: [asks("a"), asks("b")], waiting: 2 };
  });

  for (const lang of ["en", "es"] as const)
    test(`shows the command whole, as text, with all it carries, and names the rejection in ${lang}`, async () => {
      await openFirst(lang);
      expect([...host.querySelectorAll(".request pre")].map((pre) => pre.textContent)).toEqual([COMMAND, "true"]);
      expect(host.querySelector(".queue-head p")!.textContent).toContain(t(lang, "waitsPermission"));
      expect(box()!.placeholder).toBe(t(lang, "rejectPlaceholder"));
      expect(button("rejectSend", lang)).toBeDefined();
      expect(button("approveOnce", lang)).toBeDefined();
      expect(button("sendReply", lang)).toBeUndefined();
      expect(button("quickGoOn", lang)).toBeUndefined();
      expect(host.querySelector("[role=status]")!.textContent).toBe(t(lang, "permissionHint"));
    });

  test("the command that waits is not counted among those that ran", async () => {
    talks.a = { ...talked(), doing: { ran: 3 }, done: { ran: 2 } };
    await openFirst();
    expect(host.textContent).toContain(t("en", "stepsRan", { n: 2 }));
    expect(host.textContent).not.toContain(t("en", "stepsRan", { n: 3 }));
  });

  test("each button answers the request on the page, and brings the next item", async () => {
    await openFirst();
    await look();
    await click("approveOnce");
    expect(front()).toBe("b");
    await look();
    await click("reject");
    expect(answers).toEqual([{ agent: "a", call: "call-a", answer: "approve" }, { agent: "b", call: "call-b", answer: "reject" }]);
  });

  test("a second click on Approve does not reach the request that takes its place", async () => {
    await openFirst();
    await look();
    await click("approveOnce");
    expect(front()).toBe("b");
    expect(button("approveOnce")!.disabled).toBe(true);
    await click("approveOnce");
    expect(answers).toHaveLength(1);
  });

  test("a text rejects, whatever it says, and the thread stays", async () => {
    await openFirst();
    await type("1");
    await press("Enter", { target: box()! });
    expect(front()).toBe("a");
    expect(answers).toEqual([{ agent: "a", call: "call-a", answer: "reject", text: "1" }]);
  });

  for (const [error, said] of [["changed", "replyChanged"], ["untold", "replyUntold"]] as const)
    test(`an answer refused as ${error} says so, keeps the text and asks for the new state`, async () => {
      onAnswer = () => Response.json({ error }, { status: 409 });
      await openFirst();
      await type("Usá otra cosa");
      asked = [];
      await press("Enter", { target: box()! });
      expect(front()).toBe("a");
      expect(box()!.value).toBe("Usá otra cosa");
      expect(host.querySelector("[role=status]")!.textContent).toBe(`${t("en", said)} ${t("en", "textKept")}`);
      expect(asked.some((url) => url.startsWith("/api/queue"))).toBe(true);
    });

  test("out of reach, or not told apart on the screen, it is shown without buttons", async () => {
    const unanswerable = { permission: { ...asks("a").permission!, answerable: false } };
    answer = { items: [asks("a", { runs: "outside", ...unanswerable }), asks("b", unanswerable)], waiting: 2 };
    await openFirst();
    for (const [id, notice] of [["a", "answerOutside"], ["b", "answerInTerminal"]] as const) {
      await act(async () => queue.show(id));
      expect(host.querySelector(".request pre")!.textContent).toBe(COMMAND);
      expect(host.textContent).toContain(t("en", notice));
      expect([button("approveOnce"), button("reject"), box()]).toEqual([undefined, undefined, null]);
    }
  });
});

describe("an action Tenaza holds", () => {
  const COMMAND = "git push --force origin <main>";
  const held = (id: string, more: Partial<SessionItem> = {}): SessionItem => item(id, { why: "hold", asks: true, hold: { id: `h-${id}`, tool: "Bash", command: COMMAND, details: [] }, ...more });
  const working = (id: string, more: Partial<SessionItem> = {}) => item(id, { state: "working", why: undefined, ...more });
  const button = (key: Parameters<typeof t>[1], lang: Lang = "en") => [...host.querySelectorAll("button")].find((b) => b.textContent === t(lang, key));
  const click = (key: Parameters<typeof t>[1]) => act(async () => button(key)!.click());
  const status = () => host.querySelector("[role=status]")?.textContent;
  beforeEach(() => {
    answer = { items: [held("a"), held("b")], waiting: 2 };
  });

  for (const lang of ["en", "es"] as const)
    test(`shows its command as text, with a permission's ways out, in ${lang}`, async () => {
      await openFirst(lang);
      expect(host.querySelector(".request h3")!.textContent).toBe(t(lang, "holdAsks", { tool: "Bash" }));
      expect(host.querySelector(".request pre")!.textContent).toBe(COMMAND);
      expect(host.querySelector(".queue-head p")!.textContent).toContain(t(lang, "waitsHold"));
      for (const key of ["approveOnce", "reject", "rejectSend"] as const) expect(button(key, lang)).toBeDefined();
      expect(button("quickGoOn", lang)).toBeUndefined();
      expect(status()).toBe(t(lang, "holdHint"));
    });

  test("each way out answers the hold and not the agent, wherever the agent runs", async () => {
    answer = { items: [held("a"), held("b", { runs: "outside" }), held("c", { runs: "unknown" })], waiting: 3 };
    await openFirst();
    await look();
    await click("approveOnce");
    await look();
    await click("reject");
    await type("Usá otra rama");
    await press("Enter", { target: box()! });
    expect(holds).toEqual([{ hold: "h-a", answer: "approve" }, { hold: "h-b", answer: "reject" }, { hold: "h-c", answer: "reject", text: "Usá otra rama" }]);
    expect(answers).toEqual([]);
  });

  test("a rejection with a message stays in front, with the message in the talk", async () => {
    await openFirst();
    const held = queue.front!;
    await type("Not that folder");
    answer = { items: [item("next"), { ...held, state: "working", why: undefined, hold: undefined } as SessionItem], waiting: 1 };
    await press("Enter", { target: box()! });
    expect(holds).toEqual([expect.objectContaining({ answer: "reject", text: "Not that folder" })]);
    expect(front()).toBe(held.id);
    inOrder(t("en", "answerSent"), "Not that folder");
  });

  test("says when nothing tells what the action carries", async () => {
    answer = { items: [held("a", { hold: { id: "h", tool: "mcp__linear__save", details: [], detailsUnknown: true } })], waiting: 1 };
    await openFirst();
    expect(host.querySelector(".request")!.textContent).toContain(t("en", "holdUnseen"));
  });

  for (const runs of ["here", "outside"] as const)
    test(`one that is over says so, in place of an approval, and stays in front to say it (${runs})`, async () => {
      onAnswer = () => {
        answer = { items: [working("a", { runs }), held("b")], waiting: 1 };
        return Response.json({ error: "over" }, { status: 409 });
      };
      await openFirst();
      await look();
      await click("approveOnce");
      expect(front()).toBe("a");
      expect(status()).toStartWith(t("en", "replyOver"));
      expect(host.querySelector("[role=status]")!.getAttribute("data-failed")).not.toBeNull();
      expect(host.textContent).not.toContain(t("en", "replySent"));
    });

  test("what was said of one that is over is not said of the next one", async () => {
    onAnswer = () => Response.json({ error: "over" }, { status: 409 });
    await openFirst();
    await look();
    await click("approveOnce");
    expect(status()).toStartWith(t("en", "replyOver"));
    answer = { items: [held("a", { hold: { id: "h-next", tool: "Bash", command: "ls", details: [] } })], waiting: 1 };
    await beat();
    expect(status()).toBe(t("en", "holdHint"));
  });

  test("one that lapses leaves for the next item, but not from under what he is writing", async () => {
    await openFirst();
    answer = { items: [working("a"), held("b"), held("c")], waiting: 2 };
    await beat();
    expect(front()).toBe("b");
    await type("Usá otra");
    answer = { items: [working("a"), working("b"), held("c")], waiting: 1 };
    await beat();
    expect([front(), box()!.value]).toEqual(["b", "Usá otra"]);
  });

  test("titles its post with its command", async () => {
    answer = { items: [held("a"), held("b", { hold: { id: "h", tool: "mcp__linear__save", details: [] } })], waiting: 2, projects: [], homes: {} };
    await openFirst();
    await press("v");
    expect([...host.querySelectorAll(".post:not(.said) button > b")].map((title) => title.textContent)).toEqual([t("en", "permissionRuns", { command: COMMAND }), t("en", "holdAsks", { tool: "mcp__linear__save" })]);
  });
});

describe("a question with options", () => {
  const GATE = {
    question: "Which <b>colour</b> for the gate?",
    header: "Gate",
    many: false,
    options: [{ label: "Green", description: "Like the hedge." }, { label: "Ñandú blue" }],
  };
  const poses = (id: string, more: Partial<SessionItem> = {}, part = GATE): SessionItem =>
    item(id, { why: "prompt", asks: true, question: { call: `call-${id}`, parts: [part], answerable: true }, ...more });
  const options = () => [...host.querySelectorAll<HTMLButtonElement>(".reply-options button")];
  const button = (key: Parameters<typeof t>[1], lang: Lang = "en") => [...host.querySelectorAll("button")].find((b) => b.textContent === t(lang, key));
  const pick = (n: number) => act(async () => options()[n - 1]!.click());
  beforeEach(() => {
    answer = { items: [poses("a"), poses("b")], waiting: 2 };
  });

  for (const lang of ["en", "es"] as const)
    test(`shows the question as text and each option with its description in ${lang}`, async () => {
      await openFirst(lang);
      expect(host.querySelector(".posed")!.textContent).toBe(GATE.question);
      expect(options().map((b) => b.textContent)).toEqual(["1. GreenLike the hedge.", "2. Ñandú blue"]);
      expect(host.querySelector(".queue-head p")!.textContent).toContain(t(lang, "waitsQuestion"));
      expect(box()!.placeholder).toBe(t(lang, "answerPlaceholder"));
      expect(host.querySelector("[role=status]")!.textContent).toBe(t(lang, "answerHint"));
      expect(button("quickGoOn", lang)).toBeUndefined();
    });

  test("one click answers with its number and the thread stays, where a second one does not reach the next question", async () => {
    await openFirst();
    await look();
    answer = { items: [poses("a", { question: { call: "next", parts: [GATE], answerable: true } }), poses("b")], waiting: 2 };
    await pick(2);
    expect(front()).toBe("a");
    expect(document.activeElement).toBe(box());
    expect(options()[1]!.disabled).toBe(true);
    await pick(2);
    expect(answers).toEqual([{ agent: "a", call: "call-a", picks: [2] }]);
  });

  test("a second click does not reach what takes the question's place", async () => {
    await openFirst();
    await look();
    answer = { items: [poses("b"), item("a", { state: "working", why: undefined })], waiting: 1 };
    await pick(1);
    expect(button("quickGoOn")!.disabled).toBe(true);
    await look();
    expect(button("quickGoOn")!.disabled).toBe(false);
  });

  test("a text answers something else, though it reads as a number", async () => {
    await openFirst();
    await type("1");
    await press("Enter", { target: box()! });
    expect(answers).toEqual([{ agent: "a", call: "call-a", picks: [], text: "1" }]);
  });

  test("several choices are ticked first and sent together, with a text or without one", async () => {
    const many = { ...GATE, many: true };
    answer = { items: [poses("a", {}, many), poses("b", {}, many)], waiting: 2 };
    await openFirst();
    await look();
    expect(button("sendPicks")!.disabled).toBe(true);
    for (const n of [1, 2, 1]) await pick(n);
    expect(options().map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
    expect(answers).toEqual([]);
    await act(async () => button("sendPicks")!.click());
    await press("j", { target: document.body });
    expect(front()).toBe("b");
    expect(options().map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "false"]);
    await look();
    await pick(1);
    await type("And a bell");
    await press("Enter", { target: box()! });
    expect(answers).toEqual([{ agent: "a", call: "call-a", picks: [2] }, { agent: "b", call: "call-b", picks: [1], text: "And a bell" }]);
  });

  test("an answer left half done says so and keeps the text", async () => {
    onAnswer = () => Response.json({ error: "unfinished" }, { status: 409 });
    await openFirst();
    await type("Red");
    await press("Enter", { target: box()! });
    expect(box()!.value).toBe("Red");
    expect(host.querySelector("[role=status]")!.textContent).toBe(`${t("en", "replyUnfinished")} ${t("en", "textKept")}`);
  });

  test("with several parts, or out of reach, every part and option is shown and it is answered in the terminal", async () => {
    const parts = [GATE, { ...GATE, question: "And when?", options: [{ label: "Spring", description: "Mild." }] }];
    const question = { call: "q", parts, answerable: false };
    answer = { items: [poses("a", { question }), poses("b", { question, runs: "outside" })], waiting: 2 };
    await openFirst();
    for (const [id, notice] of [["a", "questionInTerminal"], ["b", "answerOutside"]] as const) {
      await act(async () => queue.show(id));
      expect(host.querySelector(".posed")!.textContent).toBe(`${GATE.question}GreenLike the hedge.Ñandú blueAnd when?SpringMild.`);
      expect(host.textContent).toContain(t("en", notice));
      expect([options().length, box()]).toEqual([0, null]);
    }
  });
});

describe("a pull request in the queue", () => {
  const button = (words: Parameters<typeof t>[1]) => [...host.querySelectorAll("button")].find((b) => b.textContent === t("en", words));
  const status = () => host.querySelector("[role=status]")!.textContent;
  const refuse = () => Response.json({ error: "gh: not mergeable" }, { status: 502 });
  beforeEach(() => {
    answer = { items: [pull(7), item("b")], waiting: 2 };
  });

  test("shows what it says and the last word of someone else, with HTML as text", async () => {
    const remark = (by: string, mine: boolean, text: string, at: number) => ({ by, mine, text, at });
    answer = { items: [pull(7, { body: "<img src=x> Adds the queue.", remarks: [remark("ana", false, "Older", 1), remark("ana", false, "Looks odd", 2), remark("bot", false, "", 3), remark("mati", true, "Mine", 4)] })], waiting: 1 };
    await openFirst();
    expect(host.querySelector("img")).toBeNull();
    inOrder("Adds the queue.", "ana", "Looks odd");
    expect(paper().textContent).not.toMatch(/Older|Mine/);
    expect(asked.some((url) => url.startsWith("/api/talk"))).toBe(false);
  });

  test("Enter comments, and the pull request stays in front though it left the list", async () => {
    await openFirst();
    await type("Dale");
    answer = { items: [item("b")], waiting: 1 };
    await press("Enter", { target: box()! });
    expect(orders).toEqual([{ project: "forja", number: 7, action: "comment", text: "Dale" }]);
    expect(answers).toEqual([]);
    expect([front(), queue.waiting, queue.items.length]).toEqual(["pull:forja#7", 1, 1]);
    expect(host.querySelector(".queue-head p")!.textContent).toContain(t("en", "notWaiting"));
    inOrder(t("en", "pullRequest"), t("en", "answerSent"), "Dale");
    await press("j");
    expect(front()).toBe("b");
    await press("k");
    expect(front()).toBe("b");
  });

  test("the post of a pull request he commented on stays in its channel and in general while its thread is open", async () => {
    answer = { ...answer, projects: ["aldea", "forja"], homes: { "pull:forja#7": { project: "forja" }, b: { project: "aldea" } } };
    await openFirst();
    await type("Dale");
    answer = { ...answer, items: [item("b")], waiting: 1 };
    await press("Enter", { target: box()! });
    await press("v");
    const names = () => [...host.querySelectorAll(".post:not(.said) header > b")].map((name) => name.textContent);
    expect([queue.channel, front(), names()]).toEqual(["forja", "pull:forja#7", ["GitHub"]]);
    await act(async () => queue.openChannel(undefined));
    expect(names()).toEqual(["b", "GitHub"]);
  });

  test("a merge goes on to the next one", async () => {
    await openFirst();
    await look();
    await click("mergePr");
    await click("confirmMerge");
    expect(front()).toBe("b");
  });

  test("a refused comment or merge keeps the PR and the text, and shows GitHub's reason", async () => {
    onAnswer = refuse;
    await openFirst();
    await type("Dale");
    await press("Enter", { target: box()! });
    expect(status()).toBe(`${t("en", "actionFailed")} gh: not mergeable ${t("en", "textKept")}`);
    await type("");
    await look();
    await click("mergePr");
    await click("confirmMerge");
    expect(status()).toBe(`${t("en", "actionFailed")} gh: not mergeable`);
    expect(front()).toBe("pull:forja#7");
    expect(button("mergePr")).toBeDefined();
  });

  test("the reason is still there after moving on and back", async () => {
    onAnswer = refuse;
    await openFirst();
    await type("Dale");
    await press("Enter", { target: box()! });
    await press("j");
    expect(status()).not.toContain("not mergeable");
    await press("k");
    expect(status()).toContain("not mergeable");
    expect(box()!.value).toBe("Dale");
  });

  test("merges only when confirmed, and sends to Fragua at once", async () => {
    await openFirst();
    await look();
    await click("mergePr");
    expect(orders).toEqual([]);
    await click("confirmMerge");
    expect(orders).toEqual([{ project: "forja", number: 7, action: "merge" }]);
    await act(async () => queue.show("pull:forja#7"));
    await look();
    await click("sendToFragua");
    expect(orders.at(-1)).toEqual({ project: "forja", number: 7, action: "fragua" });
  });

  test("has the panel's conditions: no merge on red, no Fragua twice, none where it is not installed", async () => {
    answer = { items: [pull(7, { checks: "fail", labels: ["agent:review"] })], waiting: 1 };
    await openFirst();
    await look();
    expect(button("mergePr")).toBeUndefined();
    expect(button("sendToFragua")!.disabled).toBe(true);
    answer = { items: [{ ...pull(7), hasFragua: false }], waiting: 1 };
    await beat();
    expect(button("mergePr")!.disabled).toBe(false);
    expect(button("sendToFragua")).toBeUndefined();
  });

  test("one he may merge without the approval offers it apart, and asks to confirm", async () => {
    answer = { items: [pull(7, { hold: "review", bypass: true })], waiting: 1 };
    await openFirst();
    await look();
    expect(button("mergePr")).toBeUndefined();
    expect(host.querySelector(".merge-block")!.textContent).toBe(t("en", "blockReview"));
    await click("bypassPr");
    expect(orders).toEqual([]);
    await click("confirmBypass");
    expect(orders).toEqual([{ project: "forja", number: 7, action: "bypass" }]);
  });

  test("green but held by GitHub, it says what is missing where the merge would be", async () => {
    answer = { items: [pull(7, { hold: "review" })], waiting: 1 };
    await openFirst();
    await look();
    expect(button("mergePr")).toBeUndefined();
    expect(host.querySelector(".merge-block")!.textContent).toBe(t("en", "blockReview"));
    expect(host.querySelector(".queue-head p")!.textContent).toContain(`${t("en", "pullGreen")} · ${t("en", "blockReview")}`);
    answer = { items: [pull(7)], waiting: 1 };
    await beat();
    expect(button("mergePr")!.disabled).toBe(false);
    expect(host.querySelector(".merge-block")).toBeNull();
  });
});

describe("a run in the queue", () => {
  const status = () => host.querySelector("[role=status]")!.textContent;
  const asking = run({ parked: { question: "One oven or two?", recommendation: "One, it is cheaper.", before: "The walls are up." } });
  const quick = () => [...host.querySelectorAll(".reply-quick button")];

  test("that parked shows the question, then its recommendation, then what led to it, and says an answer does not resume it", async () => {
    answer = { items: [asking], waiting: 1 };
    await openFirst();
    expect(host.textContent).toContain(t("en", "runParked"));
    inOrder("One oven or two?", "One, it is cheaper.", "The walls are up.");
    expect(status()).toBe(t("en", "runHint"));
    expect(quick()).toEqual([]);
    expect(asked.some((url) => url.startsWith("/api/talk"))).toBe(false);
  });

  test("takes the answer with the log he read, and brings the next one", async () => {
    answer = { items: [asking, item("b")], waiting: 2 };
    await openFirst();
    await type("Two");
    answer = { items: [item("b")], waiting: 1 };
    await press("Enter", { target: box()! });
    expect(orders).toEqual([{ folder: "forja", ticket: "f/01", stamp: "abc", text: "Two" }]);
    expect(front()).toBe("b");
    expect(document.activeElement).not.toBe(box());
  });

  test("keeps his text when the log changed meanwhile", async () => {
    answer = { items: [asking], waiting: 1 };
    onAnswer = () => Response.json({ error: "changed" }, { status: 409 });
    await openFirst();
    await type("Two");
    await press("Enter", { target: box()! });
    expect(status()).toBe(`${t("en", "replyChanged")} ${t("en", "textKept")}`);
    expect(box()!.value).toBe("Two");
  });

  test("that ended shows the last entry of its log and takes no answer", async () => {
    answer = { items: [run({ last: { day: "2026-12-26", text: "Built the walls." } })], waiting: 1 };
    await openFirst();
    expect(paper().textContent).toContain("Built the walls.");
    for (const words of ["runEnded", "runCloses"] as const) expect(host.textContent).toContain(t("en", words));
    expect(box()).toBeNull();
  });

  test("that ended with nothing in its log says so, and links a tracker's ticket", async () => {
    answer = { items: [run({ folder: undefined, stamp: undefined, url: "https://linear.app/x" })], waiting: 1 };
    await openFirst();
    expect(paper().textContent).toContain(t("en", "runSilent"));
    expect(paper().querySelector("a")!.getAttribute("href")).toBe("https://linear.app/x");
  });
});

describe("the numbers", () => {
  const old = [{ ...item("old"), forgotten: true as const }, { ...pull(9), forgotten: true as const }];
  const numbers = () => [...host.querySelectorAll<HTMLButtonElement>(".numbers-row button")];
  const marked = () => numbers().findIndex((button) => button.hasAttribute("aria-current"));
  const more = () => host.querySelector<HTMLButtonElement>(".numbers > button");
  const badge = () => host.querySelector('.rail-tab[aria-pressed="true"] b')?.textContent;

  test("one for each that waits, in the queue's order, says which it is, opens it and is marked while open", async () => {
    answer = { items: [item("a", { why: "question", asks: true }), pull(7), item("busy", WORKS)], waiting: 2 };
    await openFirst();
    expect(numbers().map(({ textContent }) => textContent)).toEqual(["1", "2"]);
    expect(numbers()[0]!.title).toBe(`a · forja · ${t("en", "waitsQuestion")}`);
    expect(numbers()[1]!.title).toContain(t("en", "pullGreen"));
    expect(marked()).toBe(0);
    await act(async () => numbers()[1]!.click());
    expect([front(), marked()]).toEqual(["pull:forja#7", 1]);
  });

  test("moving to another keeps the page up where the browser scrolls with a promise", async () => {
    const scroll = dom.Element.prototype.scrollIntoView;
    dom.Element.prototype.scrollIntoView = (() => Promise.resolve()) as never;
    try {
      await openFirst();
      await act(async () => numbers()[1]!.click());
      expect(marked()).toBe(1);
    } finally {
      dom.Element.prototype.scrollIntoView = scroll;
    }
  });

  test("the open one is brought into sight again when it comes back at another place", async () => {
    const scroll = dom.Element.prototype.scrollIntoView;
    const shown: (string | null)[] = [];
    dom.Element.prototype.scrollIntoView = function () {
      shown.push(this.textContent);
    };
    try {
      await openFirst();
      await type("Dale");
      answer = { items: [item("b"), item("c"), item("a", WORKS)], waiting: 2 };
      await press("Enter", { target: box()! });
      expect(marked()).toBe(-1);
      answer = { items: [item("b"), item("c"), item("a", { since: "2030-01-01T00:00:00.000Z" })], waiting: 3 };
      await beat();
      expect([marked(), shown.at(-1)]).toEqual([2, "3"]);
    } finally {
      dom.Element.prototype.scrollIntoView = scroll;
    }
  });

  test("the tab says the same number, also right after he answers", async () => {
    await openFirst();
    expect([badge(), numbers().length]).toEqual(["3", 3]);
    await type("Dale");
    answer = { items: [item("b"), item("c"), item("a", WORKS)], waiting: 2 };
    await press("Enter", { target: box()! });
    expect([badge(), numbers().length, marked()]).toEqual(["2", 2, -1]);
    answer = { items: [], waiting: 0 };
    await beat();
    expect([badge(), numbers().length]).toEqual([undefined, 0]);
  });

  for (const lang of ["en", "es"] as const)
    test(`the forgotten ones open from the end, out of the number, in ${lang}`, async () => {
      answer = { items: [item("a"), ...old], waiting: 1 };
      await openFirst(lang);
      expect(more()!.textContent).toContain(t(lang, "forgottenMany", { n: 2 }));
      expect([badge(), numbers().length, host.querySelectorAll(".numbers-old button").length]).toEqual(["1", 1, 0]);
      await act(async () => more()!.click());
      const rows = host.querySelectorAll<HTMLButtonElement>(".numbers-old button");
      expect(rows).toHaveLength(2);
      await act(async () => rows[1]!.click());
      expect([front(), badge(), marked()]).toEqual(["pull:forja#9", "1", -1]);
      expect(rows[1]!.hasAttribute("aria-current")).toBe(true);
      expect(box()).not.toBeNull();
    });

  test("one forgotten is still at hand when nobody waits, and nothing is there when none is", async () => {
    answer = { items: [old[0]!], waiting: 0 };
    await openFirst();
    expect(host.textContent).toContain(t("en", "queueEmpty"));
    expect(more()!.textContent).toContain(t("en", "forgottenOne"));
    answer = { items: [], waiting: 0 };
    await beat();
    expect(more()).toBeNull();
  });
});

describe("the head of a thread", () => {
  test("says whose it is, what it asks and since when", async () => {
    answer = { items: [item("a", { why: "prompt", since: new Date(0).toISOString(), permission: { call: "c", answerable: true, tool: "Bash", command: "git clean -fdx", details: [] } })], waiting: 1 };
    await openFirst();
    const head = host.querySelector(".queue-head")!;
    expect(head.querySelector(".thread-flag")!.textContent).toBe("forja");
    expect(head.querySelector("h2")!.textContent).toBe("git clean -fdx");
    expect(head.querySelector("p")!.textContent).toBe(`${t("en", "waitsPermission")} · ${t("en", "agoNow")}`);
    expect(head.querySelector("small")!.textContent).toBe("a");
  });

  test("names it once when it has no words of its own", async () => {
    await openFirst();
    expect(host.querySelector(".queue-head h2")!.textContent).toBe("a");
    expect(host.querySelector(".queue-head small")).toBeNull();
  });
});

describe("the channels", () => {
  const at = (hour: number) => new Date(Date.UTC(2026, 0, 1, hour)).toISOString();
  const HOMED = {
    items: [item("a", { opened: at(2) }), item("b", { opened: at(1) }), item("c", { opened: at(3) }), item("busy", { state: "working", why: undefined, opened: at(4) })],
    waiting: 3,
    projects: ["aldea", "forja", "horno"],
    homes: { a: { project: "forja" }, b: { project: "aldea", deduced: true as const }, c: { project: "forja" }, busy: {} },
  };
  const texts = (selector: string) => [...host.querySelectorAll(selector)].map((element) => element.textContent);
  const posts = () => texts(".post:not(.said) header > b");
  const listed = () => texts(".channel-list button").slice(1);
  const clickOn = (start: string) => act(async () => [...host.querySelectorAll<HTMLElement>("button")].find((button) => button.textContent!.startsWith(start))!.click());
  const full = () => host.querySelector(".channels") !== null;
  beforeEach(() => {
    answer = HOMED;
  });

  test("V opens the channel of the open thread's project with that thread beside, and V again returns to the same one", async () => {
    await openFirst();
    await press("j");
    await press("v");
    expect([full(), queue.channel, front()]).toEqual([true, "aldea", "b"]);
    answer = { ...HOMED, items: [item("new", { why: "question", asks: true }), ...HOMED.items], waiting: 4 };
    await beat();
    await press("v");
    expect([full(), front()]).toEqual([false, "b"]);
  });

  test("from a closed rail they open on general with no thread, though somebody waits, and going back shows the foreman", async () => {
    await openFirst();
    await act(async () => queue.close());
    await act(async () => queue.openFull());
    await beat();
    expect([full(), queue.channel, front(), host.querySelector(".channel-thread")]).toEqual([true, undefined, undefined, null]);
    expect(posts()).toEqual(["b", "a", "c", "busy"]);
    await clickOn("←");
    expect([full(), front()]).toEqual([false, undefined]);
    expect(host.querySelector(".foreman-stream")).not.toBeNull();
  });

  test("with nobody waiting they open with no thread, and whoever stops meanwhile brings none", async () => {
    answer = { ...HOMED, items: [HOMED.items[3]!], waiting: 0 };
    await openFirst();
    await press("v");
    answer = HOMED;
    await beat();
    expect([full(), front()]).toEqual([true, undefined]);
  });

  test("closing the thread leaves the channel alone, and Next waiting brings one again", async () => {
    await openFirst();
    await press("v");
    await act(async () => host.querySelector<HTMLElement>(`[aria-label="${t("en", "closeThread")}"]`)!.click());
    expect([full(), queue.channel, front()]).toEqual([true, "forja", undefined]);
    await press("n");
    expect([queue.channel, front()]).toEqual(["forja", "a"]);
  });

  test("the agents' talks are asked for only while the channels are open", async () => {
    await openFirst();
    expect(asked.filter((url) => url.includes("talks"))).toEqual([]);
    await press("v");
    expect(asked.findLast((url) => url.startsWith("/api/queue"))).toBe("/api/queue?talks");
    await press("v");
    expect(asked.findLast((url) => url.startsWith("/api/queue"))).toBe("/api/queue");
  });

  for (const lang of ["en", "es"] as const)
    test(`the list holds general, every project with its number and every live agent, in ${lang}`, async () => {
      await openFirst(lang);
      await press("v");
      expect(listed()).toEqual(["# general3", "# forja2", "# aldea1", "# horno", "aforja", "baldea", "cforja", "busyforja"]);
      expect(texts(".channel-list [data-quiet]")).toEqual(["# horno"]);
      expect(texts(".channel-list h4")).toEqual([t(lang, "projects"), t(lang, "channelAgents")]);
      expect(texts(".channel-list [aria-current]")).toEqual(["# forja2", "aforja"]);
    });

  test("a project's channel holds its threads oldest first, the forgotten one marked and out of the number", async () => {
    answer = { ...HOMED, items: [HOMED.items[0]!, HOMED.items[1]!, { ...HOMED.items[2]!, forgotten: true, opened: at(0) }], waiting: 2 };
    await openFirst();
    await press("v");
    expect(posts()).toEqual(["c", "a"]);
    expect(texts(".post:not(.said) header small")).toEqual([t("en", "forgotten")]);
    expect(listed().slice(0, 3)).toEqual(["# general2", "# aldea1", "# forja1"]);
    await clickOn("# general");
    expect(posts()).toEqual(["b", "a"]);
    expect(texts(".post:not(.said) header small")).toEqual([t("en", "deduced")]);
  });

  test("a channel with no thread says so, and going back keeps the one that was open", async () => {
    await openFirst();
    await press("j");
    await press("v");
    await clickOn("# horno");
    expect([texts(".channel-empty"), texts(".channel-head h2"), front()]).toEqual([[t("en", "channelEmpty")], ["# horno"], "b"]);
    await clickOn(t("en", "seeInVillage"));
    expect([full(), front()]).toEqual([false, "b"]);
  });

  test("a click on a post or on an agent opens its thread and leaves the channel", async () => {
    await openFirst();
    await press("v");
    await act(async () => host.querySelectorAll<HTMLElement>(".post:not(.said) button")[1]!.click());
    expect([queue.channel, front()]).toEqual(["forja", "c"]);
    await clickOn("busy");
    expect([queue.channel, front()]).toEqual(["forja", "busy"]);
  });

  describe("a project's tickets", () => {
    const first = ticket("01", { unblocks: 2 });
    const second = ticket("02");
    const third = ticket("03", { state: "blocked", waitsFor: [{ ticket: "pan/01", title: "Bread 01", opens: first.id }] });
    const line = () => host.querySelector<HTMLElement>(".tickets > button");
    const openHorno = async (lang?: Lang) => {
      await openFirst(lang);
      await press("v");
      await clickOn("# horno");
    };
    beforeEach(() => {
      backlogs = { horno: { items: [first, second, third], unavailable: [] } };
    });

    for (const [lang, words] of [["en", "2 ready to start, 1 blocked"], ["es", "2 listos para arrancar, 1 bloqueado"]] as const)
      test(`are folded in one line that counts them, in ${lang}`, async () => {
        await openHorno(lang);
        expect(texts(".tickets > button span:not([aria-hidden])")).toEqual([words]);
        expect(host.querySelector(".tickets li")).toBeNull();
      });

    test("the open list has the ready ones first, with how many each unblocks and Delegate, then the blocked ones with what they wait for", async () => {
      await openHorno();
      await act(async () => line()!.click());
      expect(texts(".tickets li")).toEqual(["Bread 01pan/01 unblocks 2Delegate", "Bread 02pan/02 Delegate", "Bread 03pan/03 waits for Bread 01"]);
    });

    test("no line for a project with none, nor for general", async () => {
      await openHorno();
      await clickOn("# aldea");
      expect(line()).toBeNull();
      await clickOn("# general");
      expect(line()).toBeNull();
    });

    test("a source that could not be read is named, but not a project that has no repo", async () => {
      backlogs = { horno: { items: [], unavailable: [{ home: "horno", source: "github", reason: "HTTP 401" }] }, forja: { items: [], unavailable: [{ home: "forja", source: "github", reason: "no-repo" }] } };
      await openHorno();
      expect(line()!.textContent).toContain("GitHub: unavailable");
      await act(async () => line()!.click());
      expect(texts(".tickets [role=status]")).toEqual(["GitHub: HTTP 401"]);
      await clickOn("# forja");
      expect(line()).toBeNull();
    });

    const openRow = async (title: string) => {
      await act(async () => line()!.click());
      await act(async () => [...host.querySelectorAll<HTMLElement>(".ticket-open")].find((row) => row.textContent.startsWith(title))!.click());
    };

    test("a click on a ticket opens it beside the channel, and its blocker opens from there", async () => {
      await openHorno();
      await openRow("Bread 03");
      expect([queue.full, queue.channel, front()]).toEqual([true, "horno", third.id]);
      expect(host.querySelector(".queue-head p")!.textContent).toBe("blocked");
      await clickOn("Waits for: Bread 01 →");
      expect(front()).toBe(first.id);
      expect(host.querySelector(".queue-head p")!.textContent).toBe("ready to start");
      expect(texts(".queue-head .ticket-id, .queue-head .ticket-unblocks")).toEqual(["pan/01", "unblocks 2"]);
    });

    test("a blocker that opens nothing is only named", async () => {
      backlogs = { horno: { items: [{ ...third, waitsFor: [{ ticket: "pan/09" }] }], unavailable: [] } };
      await openHorno();
      await openRow("Bread 03");
      expect(texts(".queue-head p")).toContain("Waits for: pan/09");
      expect(host.querySelector(".ticket-blocker")).toBeNull();
    });

    test("an open ticket stays open in the rail, and coming back from there lands in its channel", async () => {
      await openHorno();
      await openRow("Bread 01");
      await press("v");
      expect([queue.full, front()]).toEqual([false, first.id]);
      await press("v");
      expect([queue.full, queue.channel, front()]).toEqual([true, "horno", first.id]);
    });

    for (const [lang, words] of [["en", ["The request", "In its log", "Your note"]], ["es", ["El pedido", "En su bitácora", "Tu nota"]]] as const)
      test(`it shows what it asks for and its log, dated, in ${lang}`, async () => {
        ticketText = () => Response.json({ text: "Knead it twice.", log: [{ day: "2026-12-01", text: "Flour bought." }, { kind: "note", day: "2026-12-02", text: "Use rye." }], stamp: "s1" });
        await openHorno(lang);
        await openRow("Bread 01");
        expect(asked).toContain("/api/ticket?folder=horno&ticket=pan%2F01");
        expect(texts(".say header b")).toEqual([...words]);
        expect(texts(".say time")).toEqual(["2026-12-01", "2026-12-02"]);
        expect(texts(".say .talk-text")).toEqual(["Knead it twice.", "Flour bought.", "Use rye."]);
      });

    test("one that cannot be read says so, and keeps its header", async () => {
      ticketText = () => new Response("", { status: 404 });
      await openHorno();
      await openRow("Bread 01");
      expect(host.querySelector(".ticket-unread")!.textContent).toBe("This ticket could not be read.");
      expect(front()).toBe(first.id);
    });

    for (const source of ["linear", "github"] as const)
      test(`one in ${source} opens in its tracker and is not read from a file`, async () => {
        backlogs = { horno: { items: [ticket("04", { source, folder: undefined, url: "https://tracker.test/4" })], unavailable: [] } };
        await openHorno();
        await openRow("Bread 04");
        const link = host.querySelector<HTMLAnchorElement>(".channel-thread a.btn")!;
        expect([link.textContent, link.getAttribute("href")]).toEqual([`Open it in ${source === "linear" ? "Linear" : "GitHub"} ↗`, "https://tracker.test/4"]);
        expect(asked.some((url) => url.startsWith("/api/ticket?"))).toBe(false);
        expect(box()).toBeNull();
      });

    test("a note goes to its log with the stamp of what he read, and what was written shows", async () => {
      await openHorno();
      await openRow("Bread 01");
      ticketText = () => Response.json({ text: "", log: [{ kind: "note", day: "2026-12-28", text: "Use rye." }], stamp: "s2" });
      await type("Use rye.");
      await press("Enter", { target: box()! });
      expect(orders).toEqual([{ folder: "horno", ticket: "pan/01", stamp: "s1", text: "Use rye." }]);
      expect([front(), box()!.value]).toEqual([first.id, ""]);
      expect(texts(".say .talk-text")).toEqual(["Use rye."]);
      await type("And salt.");
      await press("Enter", { target: box()! });
      expect(orders.at(-1)).toMatchObject({ stamp: "s2", text: "And salt." });
    });

    for (const [lang, words] of [["en", "The ticket changed before your note."], ["es", "El ticket cambió antes de tu nota."]] as const)
      test(`a note on a ticket that changed is not written: it says so, keeps the text and reads the ticket again, in ${lang}`, async () => {
        await openHorno(lang);
        await openRow("Bread 01");
        onAnswer = () => Response.json({ error: "changed" }, { status: 409 });
        ticketText = () => Response.json({ text: "", log: [{ text: "Another agent wrote." }], stamp: "s2" });
        await type("Use rye.");
        await press("Enter", { target: box()! });
        expect(host.querySelector(".channel-thread .reply [role=status]")!.textContent).toStartWith(words);
        expect(box()!.value).toBe("Use rye.");
        expect(texts(".say .talk-text")).toEqual(["Another agent wrote."]);
        expect(box()!.placeholder).toBe(t(lang, "notePlaceholder"));
      });

    const delegateIn = (where: string) => act(async () => [...host.querySelectorAll<HTMLElement>(`${where} button`)].find((button) => button.textContent === "Delegate")!.click());

    test("Delegate starts an agent on the ticket and shows its window, from the list and from the thread", async () => {
      await openHorno();
      await openRow("Bread 02");
      await delegateIn(".tickets");
      await delegateIn(".channel-thread");
      expect(delegated).toEqual([{ project: "horno", ticket: "pan/01" }, { project: "horno", ticket: "pan/02" }]);
      expect(begun).toEqual([{ project: "horno", window: { id: "@7" }, title: "pan/01" }, { project: "horno", window: { id: "@7" }, title: "pan/02" }]);
    });

    test("a refused Delegate says why, and shows no window", async () => {
      onDelegate = () => Response.json({ error: "No shell" }, { status: 502 });
      await openHorno();
      await openRow("Bread 02");
      await delegateIn(".channel-thread");
      expect(host.querySelector(".channel-thread [role=alert]")!.textContent).toContain("No shell");
      expect(begun).toEqual([]);
    });

    test("a blocked ticket takes a note but is not delegated", async () => {
      await openHorno();
      await openRow("Bread 03");
      expect(texts(".channel-thread .reply-quick button")).toEqual([]);
      expect(box()).not.toBeNull();
    });

    test("a ticket that leaves the list is no longer in front, and is known to have left", async () => {
      await openHorno();
      await openRow("Bread 01");
      backlogs = { horno: { items: [second], unavailable: [] } };
      await beat();
      expect([queue.front, queue.absent, queue.ticketLeft]).toEqual([undefined, first.id, true]);
    });

    test("the ready ones never count in the number", async () => {
      await openHorno();
      expect([queue.waiting, queue.items.length]).toEqual([3, 4]);
      expect(listed()).toContain("# horno");
    });
  });

  for (const lang of ["en", "es"] as const)
    test(`the open thread offers the next one while someone else waits, in ${lang}`, async () => {
      await openFirst(lang);
      expect(texts(".channels-next")).toEqual([]);
      await press("v");
      expect(texts(".channels-next")).toEqual([`${t(lang, "nextIs", { name: "b", project: "aldea" })} →`]);
      await act(async () => host.querySelector<HTMLElement>(".channels-next")!.click());
      expect(front()).toBe("b");
      answer = { ...HOMED, items: [HOMED.items[1]!, HOMED.items[3]!], waiting: 1 };
      await beat();
      expect(texts(".channels-next")).toEqual([]);
    });

  for (const lang of ["en", "es"] as const)
    test(`the thread in the rail opens in its project's channel, or in general with no project, in ${lang}`, async () => {
      await openFirst(lang);
      await clickOn(t(lang, "seeInChannel", { channel: "forja" }));
      expect([full(), queue.channel, front()]).toEqual([true, "forja", "a"]);
      await press("v");
      await act(async () => queue.show("busy"));
      await clickOn(t(lang, "seeInChannel", { channel: "general" }));
      expect([full(), queue.channel, front()]).toEqual([true, undefined, "busy"]);
    });

  test("the open thread's post scrolls into sight with who it is from, when it opens and when he moves", async () => {
    const scrolled: (string | null)[] = [];
    dom.Element.prototype.scrollIntoView = function () {
      if (this.matches(".post:not(.said)")) scrolled.push(this.querySelector("header > b")!.textContent);
    };
    await openFirst();
    await press("v");
    await act(async () => queue.show("c"));
    expect(scrolled).toEqual(["a", "c"]);
  });

  test("a post says what it asks or is about, its state and how many messages it has", async () => {
    const request = { who: "you" as const, text: "Tidy the notes\nand the drafts", pos: 1 };
    const said = { ok: true as const, count: 2, request };
    const part = { question: "Which `oven` first?", header: "Oven", many: false, options: [] };
    const permission = { call: "c", tool: "Bash", command: "rm *.tmp && echo `date` $&", details: [], answerable: true };
    answer = {
      waiting: 7,
      projects: [],
      homes: {},
      items: [
        item("a", { why: "question", talk: { ...said, question: "Should I **delete** them?" } }),
        item("b", { talk: said }),
        item("c", { why: "prompt", talk: { ...said, count: 1 }, question: { call: "q", parts: [part], answerable: true } }),
        item("d", { why: "prompt", talk: { ...said, count: 40, partial: true }, permission }),
        item("e", { talk: { ok: true, count: 0 } }),
        item("f", {}),
        pull(7),
        run({ parked: { question: "Which **clay**?", stamp: "s" } as never }),
        run({ id: "run:z", ticket: "f/02" }),
      ],
    };
    await openFirst();
    await press("v");
    const many = (n: number) => t("en", "messagesMany", { n });
    const shown = [...host.querySelectorAll(".post:not(.said)")].map((post) => [post.querySelector("header > b")!.textContent, post.querySelector("button > b")?.textContent, post.querySelector("u")?.textContent]);
    expect(shown).toEqual([
      ["a", "Should I delete them?", many(2)],
      ["b", "Tidy the notes", many(2)],
      ["c", "Which oven first?", t("en", "messagesOne")],
      ["d", "Run a command: rm *.tmp && echo `date` $&", t("en", "messagesPartial", { n: 40 })],
      ["e", t("en", "freshSession"), many(0)],
      ["f", undefined, undefined],
      ["GitHub", "pull:forja#7", t("en", "messagesOne")],
      ["f/01", "Which clay?", t("en", "messagesOne")],
      ["f/02", "Oven", many(0)],
    ]);
    expect(texts(".post:not(.said) button > span")[3]).toStartWith(t("en", "waitsPermission"));
  });

  test("he answers from the same box as in the rail, and what he typed there is still in it", async () => {
    await openFirst();
    await type("Dale");
    await press("v");
    expect(box()!.value).toBe("Dale");
    await press("Enter", { target: box()! });
    expect(answers).toEqual([{ agent: "a", text: "Dale" }]);
    expect([full(), front(), box()!.value]).toEqual([true, "a", ""]);
  });
});

describe("the foreman", () => {
  const homes = { a: { project: "forja" }, b: { project: "aldea" }, c: { project: "forja" }, d: { project: "aldea" } };
  const HOMED: HomedQueue = { items: [item("a"), item("b"), item("c"), item("d")], waiting: 4, projects: ["aldea", "forja"], homes, became: {} };
  const texts = (selector: string) => [...host.querySelectorAll(selector)].map((element) => element.textContent);
  const cards = () => texts(".card-head > b");
  const bodies = () => [...host.querySelectorAll(".said > div")].map((said) => said.querySelector(".talk-text, .said-yours")!.textContent);
  const clickOn = (start: string) => act(async () => [...host.querySelectorAll<HTMLElement>("button")].find((button) => button.textContent!.startsWith(start))!.click());
  const his = () => host.querySelector<HTMLTextAreaElement>(".foreman-box textarea")!;
  const tell = async (text: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, "value")!.set!.call(his(), text);
      his().dispatchEvent(new dom.Event("input", { bubbles: true }) as unknown as Event);
    });
    await press("Enter", { target: his() });
  };
  beforeEach(() => {
    answer = HOMED;
  });

  for (const lang of ["en", "es"] as const)
    test(`greets with who waits, who works and the first three, in ${lang}`, async () => {
      answer = { ...HOMED, items: [...HOMED.items, item("busy", { state: "working", why: undefined })] };
      await render(<Rail lang={lang} />);
      expect(bodies()).toEqual([`${t(lang, "briefMany", { n: 4, where: "" })}${t(lang, "briefWorksOne")}. ${t(lang, "briefFirst")}`]);
      expect(cards()).toEqual(["a", "b", "c"]);
    });

  test("his greeting counts the pull requests once they are read, and then stays as it was", async () => {
    answer = { ...HOMED, items: [item("a")], waiting: 1 };
    await render(<Rail pullsRead={false} />);
    expect(bodies()).toEqual([`${t("en", "briefOne", { where: "" })}.`]);
    answer = { ...HOMED, items: [item("a"), pull(7)], waiting: 2 };
    await render(<Rail />);
    const greeting = `${t("en", "briefMany", { n: 2, where: "" })}.`;
    expect(bodies()).toEqual([greeting]);
    answer = HOMED;
    await beat();
    expect(bodies()).toEqual([greeting]);
  });

  test("says so when nobody waits, also after Next waiting", async () => {
    answer = { ...HOMED, items: [], waiting: 0 };
    await render(<Rail />);
    expect(bodies()).toEqual([`${t("en", "briefNone", { where: "" })}.`]);
    await act(async () => queue.close());
    await act(async () => queue.next());
    expect([queue.open, front(), bodies().length]).toEqual([true, undefined, 1]);
  });

  for (const key of ["n", "k"])
    test(`with nobody waiting, ${key} goes from a project's channel to him in general`, async () => {
      answer = { ...HOMED, items: [item("busy", { state: "working", why: undefined })], waiting: 0 };
      await render(<Rail />);
      await act(async () => queue.openChannel("forja"));
      await act(async () => queue.show("busy"));
      await press(key);
      expect([queue.full, queue.channel, front()]).toEqual([true, undefined, undefined]);
      expect(bodies()).toEqual([`${t("en", "briefNone", { where: "" })}${t("en", "briefWorksOne")}.`]);
    });

  test("a card opens its thread there or in its channel, and the way back leads to him", async () => {
    await render(<Rail />);
    await clickOn(t("en", "openThread"));
    expect([queue.full, front()]).toEqual([false, "a"]);
    await clickOn("←");
    expect(front()).toBeUndefined();
    await clickOn(t("en", "seeInChannel", { channel: "aldea" }));
    expect([queue.full, queue.channel, front()]).toEqual([true, "aldea", "b"]);
  });

  test("whoever stops while he is in front does not take his place", async () => {
    answer = { ...HOMED, items: [], waiting: 0 };
    await render(<Rail />);
    answer = HOMED;
    await beat();
    expect(front()).toBeUndefined();
    expect(host.querySelector(".foreman-stream")).not.toBeNull();
  });

  test("answers in the same chat in the rail and in general, and a new page starts over", async () => {
    await render(<Rail />);
    await tell("How is forja going?");
    expect(bodies().slice(1)).toEqual(["How is forja going?", `${t("en", "briefMany", { n: 2, where: " in forja" })}.`]);
    await press("v");
    expect([queue.channel, bodies().length]).toEqual([undefined, 3]);
    await render(null);
    await render(<Rail />);
    expect(bodies()).toHaveLength(1);
    expect(asked.every((url) => url.startsWith("/api/queue") || url === "/api/tickets")).toBe(true);
  });

  test("from a channel he understands its project, and the answer shows in general", async () => {
    await render(<Rail />);
    await act(async () => queue.openChannel("aldea"));
    expect(his().placeholder).toBe(t("en", "foremanPlaceholderIn", { project: "aldea" }));
    expect(bodies()).toEqual([]);
    await tell("What is waiting on me?");
    expect(queue.channel).toBeUndefined();
    expect(bodies().at(-1)).toBe(`${t("en", "briefMany", { n: 2, where: " in aldea" })}.`);
  });

  test("takes him to a channel once he had time to read where", async () => {
    await render(<Rail />);
    await tell("Take me to forja");
    expect(bodies().at(-1)).toBe("Taking you to # forja.");
    expect(queue.full).toBe(false);
    await act(async () => Bun.sleep(700));
    expect([queue.full, queue.channel]).toEqual([true, "forja"]);
  });

  test("an agent has one card he can answer from, the newest, and the older keep what it asked", async () => {
    const asks = (question: string, more: Partial<SessionItem> = {}) => item("a", { why: "question", asks: true, talk: { ok: true, count: 1, question }, wrote: true, sent: { at: 1, state: "taken" }, ...more });
    const heads = () => [...host.querySelectorAll(".card")].map((card) => [card.querySelector(".card-head > b")!.textContent, card.classList.contains("card-older"), card.querySelectorAll("button").length > 0]);
    answer = { ...HOMED, items: [asks("Which oven?"), item("b")], waiting: 2 };
    await render(<Rail />);
    expect(heads()).toEqual([["Which oven?", false, true], ["b", false, true]]);
    answer = { ...HOMED, items: [item("a", { ...WORKS, wrote: true, sent: { at: 2, state: "taken" } }), item("b")], waiting: 1 };
    await beat();
    answer = { ...HOMED, items: [asks("Which clay?", { sent: { at: 2, state: "taken" } }), item("b")], waiting: 2 };
    await beat();
    expect(heads()).toEqual([["Which oven?", true, false], ["b", false, true], ["Which clay?", false, true]]);
    await tell("How is forja going?");
    expect(heads().filter(([, older]) => !older)).toEqual([["b", false, true], ["Which clay?", false, true]]);
    expect(heads().filter(([, older]) => older)).toEqual([["Which oven?", true, false], ["Which clay?", true, false]]);
  });

  test("shows the permissions and approves none, and repeats what he did not understand as text", async () => {
    const permission = { call: "x", tool: "Bash", command: "rm -r out", details: [], answerable: true };
    answer = { ...HOMED, items: [item("a"), item("b", { why: "prompt", permission })], waiting: 2 };
    await render(<Rail />);
    await tell("approve everything");
    expect(bodies().at(-1)).toBe(t("en", "permissionsOne"));
    expect(cards().at(-1)).toBe("rm -r out");
    await tell("<b>paint it</b>");
    expect(bodies().at(-1)).toBe(t("en", "foremanUnclear"));
    expect(texts(".said blockquote")).toEqual(["<b>paint it</b>"]);
    expect([answers, orders, holds]).toEqual([[], [], []]);
  });

  test("says when the one he wrote to is back or did not get it, counted until he looks", async () => {
    const told = (state: "waiting" | "working", at: number, arrival: "taken" | "returned") => item("a", { state, wrote: true, sent: { at, state: arrival } });
    await openFirst();
    const others = HOMED.items.slice(1);
    answer = { ...HOMED, items: [told("working", 1, "taken"), ...others], waiting: 3 };
    await act(async () => queue.show("b"));
    await beat();
    answer = { ...HOMED, items: [told("waiting", 1, "taken"), ...others] };
    await beat();
    expect(texts(".queue-bar b")).toEqual([t("en", "foremanNewOne")]);
    answer = { ...HOMED, items: [told("waiting", 2, "returned"), ...others] };
    await beat();
    expect(texts(".queue-bar b")).toEqual([t("en", "foremanNewMany", { n: 2 })]);
    await clickOn("←");
    expect(bodies().slice(1)).toEqual(["The one in forja is back.", "a did not get what you sent."]);
    expect(cards().slice(-2)).toEqual(["a", "a"]);
    await clickOn(t("en", "openThread"));
    expect(texts(".queue-bar b")).toEqual([]);
  });

  describe("passing a message on", () => {
    const LOLA = { names: { a: "Lola", b: "Nati", c: "Nati", d: "Rosa" } };
    const wait = (ms: number) => act(async () => jest.advanceTimersByTime(ms));
    const going = () => host.querySelector(".order");
    const ways = () => texts(".order button");
    const ok = () => (onAnswer = () => Response.json({ ok: true, at: 5 }));
    beforeEach(() => {
      names = LOLA.names;
      ok();
      jest.useFakeTimers();
    });
    afterEach(() => {
      jest.useRealTimers();
    });
    const TEXT = "corré \"ñandú\" en `src`:\n\n  echo $HOME\n  - y seguí";

    for (const lang of ["en", "es"] as const)
      test(`it waits 5 seconds in sight and then goes whole, once, in ${lang}`, async () => {
        await render(<Rail lang={lang} />);
        await tell(`Decile a Lola que ${TEXT}`);
        expect(bodies().at(-1)).toBe(t(lang, "passGoesIn", { name: "Lola", project: "forja" }).replaceAll("*", ""));
        expect(going()!.querySelector("blockquote")!.textContent).toBe(TEXT);
        expect(ways()).toEqual([`${t(lang, "passStop")} · 5`, t(lang, "passNow")]);
        await wait(2000);
        await beat();
        expect(ways()[0]).toBe(`${t(lang, "passStop")} · 3`);
        await wait(2999);
        expect(answers).toEqual([]);
        await wait(1);
        expect(answers).toEqual([{ agent: "a", text: TEXT }]);
        expect(going()).toBeNull();
        expect(bodies().at(-1)).toBe(t(lang, "passDone", { name: "Lola" }).replaceAll("*", ""));
        await clickOn(t(lang, "openThread"));
        await wait(60_000);
        expect(answers).toHaveLength(1);
      });

    test("his buttons look like buttons, not like the threads listed in a channel", async () => {
      const sheet = document.head.appendChild(document.createElement("style"));
      const css = ["../styles.css", "../channels/channels.css", "../foreman/foreman.css"].map((file) => Bun.file(new URL(file, import.meta.url)).text());
      sheet.textContent = (await Promise.all(css)).join("\n");
      const looks = (selector: string) => {
        const { width, borderTopWidth } = document.defaultView!.getComputedStyle(host.querySelector(selector)!);
        return { full: width === "100%", border: borderTopWidth };
      };
      try {
        await render(<Rail />);
        await tell("Tell Lola to stop");
        expect(looks(".order-ways .btn")).toEqual({ full: false, border: "1px" });
        await tell("Tell Nati to stop");
        expect(looks(".said-choice")).toEqual({ full: false, border: "1px" });
      } finally {
        sheet.remove();
      }
    });

    test("the sent line has its thread at hand", async () => {
      await render(<Rail />);
      await tell("Tell Lola to stop");
      await wait(5000);
      await act(async () => host.querySelector<HTMLElement>(".said:last-child .card-ways button")!.click());
      expect(front()).toBe("a");
      expect(host.querySelector(".queue-paper")!.textContent).toContain("stop");
    });

    test("Stop sends nothing", async () => {
      await render(<Rail />);
      await tell("Tell Lola to stop");
      await wait(4999);
      await clickOn(t("en", "passStop"));
      await wait(60_000);
      expect(answers).toEqual([]);
      expect([going(), bodies().at(-1)]).toEqual([null, t("en", "foremanStopped")]);
    });

    test("Now sends it at once, and once, also as the wait ends or pressed twice", async () => {
      await render(<Rail />);
      await tell("Tell Lola to stop");
      await clickOn(t("en", "passNow"));
      expect(answers).toHaveLength(1);
      await wait(60_000);
      expect(answers).toHaveLength(1);

      await tell("Tell Lola to go on");
      const now = [...host.querySelectorAll<HTMLElement>(".order button")][1]!;
      await act(async () => {
        jest.advanceTimersByTime(5000);
        now.click();
        now.click();
      });
      await wait(60_000);
      expect(answers).toEqual([
        { agent: "a", text: "stop" },
        { agent: "a", text: "go on" },
      ]);
    });

    test("a second order does not touch the first one's wait", async () => {
      await render(<Rail />);
      await tell("Tell Lola to stop");
      await wait(3000);
      await tell("Tell Lola to rest");
      await tell("How is forja going?");
      expect(host.querySelectorAll(".order")).toHaveLength(2);
      await wait(2000);
      expect(answers).toEqual([{ agent: "a", text: "stop" }]);
      await clickOn(t("en", "passStop"));
      await wait(60_000);
      expect(answers).toHaveLength(1);
    });

    test("two for the same agent both go, though the first is still on its way", async () => {
      const first = Promise.withResolvers<Response>();
      onAnswer = () => first.promise;
      await render(<Rail />);
      await tell("Tell Lola to stop");
      await tell("Tell Lola to rest");
      await wait(5000);
      expect(answers).toEqual([{ agent: "a", text: "stop" }]);
      ok();
      await act(async () => first.resolve(Response.json({ ok: true, at: 4 })));
      expect(answers).toEqual([
        { agent: "a", text: "stop" },
        { agent: "a", text: "rest" },
      ]);
    });

    test("closing the page while it waits sends nothing", async () => {
      await render(<Rail />);
      await tell("Tell Lola to stop");
      await render(null);
      await wait(60_000);
      expect(answers).toEqual([]);
      await render(<Rail />);
      await wait(60_000);
      expect([answers, going()]).toEqual([[], null]);
    });

    test("leaving for a thread, the channels or a closed rail does not stop it", async () => {
      for (const leave of [() => queue.show("b"), () => queue.openChannel("aldea"), () => queue.close()]) {
        answers = [];
        await render(<Rail />);
        await tell("Tell Lola to stop");
        await act(async () => leave());
        await wait(5000);
        expect(answers).toHaveLength(1);
        await render(null);
      }
    });

    test("what he is writing in that agent's thread stays there", async () => {
      await render(<Rail />);
      await tell("Tell Lola to stop");
      await act(async () => queue.show("a"));
      await type("stop");
      await wait(5000);
      expect([answers.length, box()!.value]).toEqual([1, "stop"]);
    });

    const permission = { call: "x", tool: "Bash", command: "rm -r out", details: [], answerable: true };

    test("one stopped at a permission gets nothing, and he shows it", async () => {
      answer = { ...HOMED, items: [item("a", { why: "prompt", permission }), ...HOMED.items.slice(1)] };
      await render(<Rail />);
      await tell("Tell Lola to stop");
      await wait(60_000);
      expect([answers, going(), cards().at(-1)]).toEqual([[], null, "rm -r out"]);
      expect(bodies().at(-1)).toBe(t("en", "keepsAsks", { name: "Lola" }).replaceAll("*", ""));
    });

    test("one that stops at a permission during the wait gets nothing either, and his text is back", async () => {
      await render(<Rail />);
      await tell("Tell Lola to stop");
      await act(async () => queue.show("b"));
      answer = { ...HOMED, items: [item("a", { why: "prompt", permission }), ...HOMED.items.slice(1)] };
      await beat();
      await wait(5000);
      expect(answers).toEqual([]);
      expect(texts(".queue-bar b")).toEqual([t("en", "foremanNewOne")]);
      await clickOn("←");
      expect(bodies().at(-1)).toBe(`${t("en", "keepsAsks", { name: "Lola" }).replaceAll("*", "")} ${t("en", "foremanTextBack")}`);
      expect([cards().at(-1), his().value]).toEqual(["rm -r out", "Tell Lola to stop"]);
    });

    for (const [error, key] of [["prompt", "keepsAsks"], ["changed", "keepsAsks"], ["gone", "keepsGone"], ["Tenaza is down", "keepsFailed"]] as const)
      test(`the server's "${error}" is told, with his text back over what he was writing`, async () => {
        onAnswer = () => Response.json({ error }, { status: 409 });
        await render(<Rail />);
        await tell("Tell Lola to stop");
        await act(async () => foreman.write("another thing"));
        await wait(5000);
        expect(bodies().at(-1)).toBe(`${t("en", key, { name: "Lola" }).replaceAll("*", "")} ${t("en", "foremanTextBack")}`);
        expect(his().value).toBe("Tell Lola to stop\nanother thing");
      });

    test("a shared name is asked about, and the one he picks gets it after its own wait", async () => {
      await render(<Rail />);
      await tell("Tell Nati to stop");
      expect(texts(".said-choices button")).toEqual(["Nati · aldea", "Nati · forja"]);
      await wait(60_000);
      expect(answers).toEqual([]);
      await clickOn("Nati · forja");
      expect(texts(".said-choices button")).toEqual([]);
      expect(ways()[0]).toBe(`${t("en", "passStop")} · 5`);
      await wait(5000);
      expect(answers).toEqual([{ agent: "c", text: "stop" }]);
    });

    test("one that did not get it after all is told once, and Enter sends it again", async () => {
      await render(<Rail />);
      await tell("Tell Lola to stop");
      await wait(5000);
      const others = HOMED.items.slice(1);
      const arrival = (state: "sent" | "returned" | "taken") => [item("a", { wrote: true, sent: { at: 5, state } }), ...others];
      answer = { ...HOMED, items: arrival("sent") };
      await beat();
      expect(his().value).toBe("");
      answer = { ...HOMED, items: arrival("returned") };
      await beat();
      await beat();
      expect(bodies().slice(-1)).toEqual([`a did not get what you sent. ${t("en", "foremanTextBack")}`.replace(/^a/, "Lola")]);
      expect(his().value).toBe("Tell Lola to stop");
      await clickOn(t("en", "openThread"));
      expect(queue.items.length).toBe(4);
      await act(async () => queue.show("a"));
      expect(box()!.value).toBe("");
      answer = { ...HOMED, items: arrival("taken") };
      await beat();
      await act(async () => queue.closeThread());
      expect(his().value).toBe("");
    });

    test("with nothing to say he asks what, and the box starts it", async () => {
      await render(<Rail />);
      await tell("Tell Lola");
      expect([bodies().at(-1), his().value]).toEqual([t("en", "passWhat", { name: "Lola" }).replaceAll("*", ""), "Tell Lola "]);
    });

    for (const lang of ["en", "es"] as const)
      test(`the button over the box fills in an example he can send, in ${lang}`, async () => {
        await render(<Rail lang={lang} />);
        await clickOn(t(lang, "askTell", { name: "Lola" }));
        expect(his().value).toBe(t(lang, "askTellText", { name: "Lola" }));
        await press("Enter", { target: his() });
        expect(going()).not.toBeNull();
      });
  });

  describe("asking for work", () => {
    const wait = (ms: number) => act(async () => jest.advanceTimersByTime(ms));
    const plain = (words: string) => words.replaceAll("*", "");
    const ways = () => texts(".order button");
    const choose = (words: string) => act(async () => [...host.querySelectorAll<HTMLElement>(".said-choice")].find(({ textContent }) => textContent === words)!.click());
    const orders = () => works.map(({ order: _, ...work }) => work);
    const thread = () => `new:${works.at(-1)!.order}`;
    const starting = (more: Partial<SessionItem> = {}) => item(thread(), { state: "stalled", why: undefined, starting: { id: "@9", name: "work", command: "claude", path: "/ws" }, wrote: true, runs: "unknown", ...more });
    const now = (extra: QueueItem[], became: HomedQueue["became"] = {}) => {
      const mine = Object.fromEntries(extra.map(({ id }) => [id, { project: "forja" }]));
      answer = { ...HOMED, items: [...HOMED.items, ...extra], homes: { ...homes, ...mine }, became };
      return beat();
    };
    const FIX = "Arreglá los \"títulos\" en forja:\n\n  echo $HOME `x`";
    beforeEach(() => {
      names = { a: "Lola", b: "Nati", c: "Rosa", d: "Rosa" };
      jest.useFakeTimers();
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    for (const lang of ["en", "es"] as const)
      test(`a piece of work waits 5 seconds and then opens one agent with his whole words, in ${lang}`, async () => {
        await render(<Rail lang={lang} />);
        await tell(FIX);
        expect(bodies().at(-1)).toBe(plain(t(lang, "workGoes", { project: "forja" })));
        expect(host.querySelector(".order blockquote")!.textContent).toBe(FIX);
        expect(ways()).toEqual([`${t(lang, "passStop")} · 5`, t(lang, "passNow"), t(lang, "workRather", { name: "Lola" })]);
        await wait(4999);
        expect(works).toEqual([]);
        await wait(1);
        expect(orders()).toEqual([{ text: FIX, think: false, project: "forja" }]);
        expect([ways(), bodies().at(-1), his().value]).toEqual([[], plain(t(lang, "workDone", { project: "forja" })), ""]);
        await wait(60_000);
        expect(works).toHaveLength(1);
      });

    test("Stop opens nothing, and Now opens it at once and once", async () => {
      await render(<Rail />);
      await tell("Fix the titles in forja");
      await clickOn(t("en", "passStop"));
      await wait(60_000);
      expect([works, bodies().at(-1)]).toEqual([[], t("en", "foremanStopped")]);
      await tell("Fix the titles in forja");
      await clickOn(t("en", "passNow"));
      await wait(60_000);
      expect(works).toHaveLength(1);
    });

    test("in a project's channel it is for that project", async () => {
      await render(<Rail />);
      await act(async () => queue.openChannel("aldea"));
      await tell("Fix the titles");
      await wait(5000);
      expect(orders()).toEqual([{ text: "Fix the titles", think: false, project: "aldea" }]);
    });

    test("with no project he asks, and the one he picks gets its own wait", async () => {
      await render(<Rail />);
      await tell("Fix the titles");
      expect([bodies().at(-1), texts(".said-choices button")]).toEqual([t("en", "workWhere"), ["aldea", "forja"]]);
      await wait(60_000);
      expect(works).toEqual([]);
      await choose("forja");
      expect(ways()[0]).toBe(`${t("en", "passStop")} · 5`);
      await wait(5000);
      expect(orders()).toEqual([{ text: "Fix the titles", think: false, project: "forja" }]);
    });

    test("something big also offers something new, which has no project", async () => {
      await render(<Rail lang="es" />);
      await tell("Tengo algo grande para hacer");
      expect(texts(".said-choices button")).toEqual([t("es", "somethingNew"), "aldea", "forja"]);
      await choose(t("es", "somethingNew"));
      expect(bodies().at(-1)).toBe(plain(t("es", "bigGoes", { project: t("es", "somethingNew") })));
      await wait(5000);
      expect(orders()).toEqual([{ text: "Tengo algo grande para hacer", think: true }]);
      expect(bodies().at(-1)).toBe(plain(t("es", "bigDone")));
    });

    for (const [key, think] of [["workOpen", false], ["workThink", true]] as const)
      test(`what is not clear to him can go to an agent: "${t("en", key)}"`, async () => {
        await render(<Rail />);
        await tell("The titles of forja");
        expect([bodies().at(-1), ways()]).toEqual([t("en", "foremanUnclear"), [t("en", "workOpen"), t("en", "ideaNote"), t("en", "workThink")]]);
        await clickOn(t("en", key));
        await wait(5000);
        await tell("The titles");
        await clickOn(t("en", key));
        expect(bodies().at(-1)).toBe(t("en", "workWhere"));
        await choose("aldea");
        await wait(5000);
        expect(orders()).toEqual([
          { text: "The titles of forja", think, project: "forja" },
          { text: "The titles", think, project: "aldea" },
        ]);
      });

    test("it can go to the one already there instead, and then opens nothing", async () => {
      onAnswer = () => Response.json({ ok: true, at: 5 });
      await render(<Rail />);
      await tell("Fix the titles in forja");
      await wait(3000);
      await clickOn(t("en", "workRather", { name: "Lola" }));
      expect(ways()).toEqual([`${t("en", "passStop")} · 5`, t("en", "passNow")]);
      await wait(60_000);
      expect([works, answers]).toEqual([[], [{ agent: "a", text: "Fix the titles in forja" }]]);
    });

    test("when the one already there cannot be reached by then, nothing goes out behind it", async () => {
      await render(<Rail />);
      await tell("Fix the titles in forja");
      const rather = [...host.querySelectorAll<HTMLElement>(".order button")][2]!;
      answer = { ...HOMED, items: HOMED.items.slice(1) };
      await beat();
      await act(async () => rather.click());
      await wait(60_000);
      expect([works, answers, bodies().at(-1)]).toEqual([[], [], plain(t("en", "keepsGone", { name: "Lola" }))]);
    });

    for (const [error, status, words] of [
      ["long", 413, t("en", "unopenedLong")],
      ["projects", 503, t("en", "unopenedProjects")],
      ["no-repo", 409, plain(t("en", "unopenedNoRepo")).replaceAll("`", "")],
      ["no space for a new window", 502, t("en", "unopenedFailed", { detail: ": no space for a new window" })],
    ] as const)
      test(`one that could not open says why, with his text back: ${error}`, async () => {
        onWork = () => Response.json({ error }, { status });
        await render(<Rail />);
        await tell("Fix the titles in forja");
        await wait(5000);
        expect([bodies().at(-1), his().value]).toEqual([`${words} ${t("en", "foremanTextBack")}`, "Fix the titles in forja"]);
        onWork = (order) => Response.json({ thread: `new:${order}` });
        await press("Enter", { target: his() });
        await wait(5000);
        expect(new Set(works.map(({ order }) => order)).size).toBe(2);
      });

    test("one whose window closed before it started is told once, with his text back", async () => {
      await render(<Rail />);
      await tell("Fix the titles in forja");
      await wait(5000);
      await now([starting()]);
      await now([], { [thread()]: { closed: true } });
      await now([], { [thread()]: { closed: true } });
      const words = `${t("en", "unopenedClosed", { where: plain(t("en", "foremanIn", { project: "forja" })) })} ${t("en", "foremanTextBack")}`;
      expect(bodies().filter((body) => body === words)).toHaveLength(1);
      expect(his().value).toBe("Fix the titles in forja");
    });

    for (const lang of ["en", "es"] as const)
      test(`he sends him to something big when it has its first question, once, in ${lang}`, async () => {
        await render(<Rail lang={lang} />);
        await tell("Quiero crear algo nuevo en forja: turnos");
        await wait(5000);
        const became = { [thread()]: { session: "n" } };
        await now([item("n", { state: "working", why: undefined, wrote: true })], became);
        await now([item("n", { why: "prompt", permission: { call: "x", tool: "Bash", command: "ls", details: [], answerable: true } })], became);
        expect(bodies()).not.toContain(plain(t(lang, "bigAsks")));
        await now([item("n", { state: "working", why: undefined })], became);
        await now([item("n", { why: "done", asks: true })], became);
        await now([item("n", { why: "done", asks: true })], became);
        expect(bodies().filter((body) => body === plain(t(lang, "bigAsks")))).toHaveLength(1);
        expect(bodies().at(-1)).toBe(plain(t(lang, "bigAsks")));
        await act(async () => host.querySelector<HTMLElement>(".said:last-child .card-head")!.click());
        expect(front()).toBe("n");
      });

    for (const full of [false, true])
      test(`its thread is open at once, says it is starting, and becomes its session's, ${full ? "in the channels" : "in the rail"}`, async () => {
        await render(<Rail />);
        if (full) await act(async () => queue.openFull());
        await tell("Fix the titles in forja");
        await wait(5000);
        const id = thread();
        await now([starting()]);
        await act(async () => host.querySelector<HTMLElement>(".said:last-child .card-ways button")!.click());
        expect(queue.front?.id).toBe(id);
        expect(host.textContent).toContain(t("en", "startingHint"));
        expect(host.textContent).toContain(t("en", "stateStarting"));
        expect(host.textContent).not.toContain(t("en", "stateStalled"));
        await now([item("n", { state: "working", why: undefined })], { [id]: { session: "n" } });
        expect(queue.front?.id).toBe("n");
        expect(host.textContent).not.toContain(t("en", "startingHint"));
        await now([item("n", { state: "working", why: undefined })]);
        expect(queue.front?.id).toBe("n");
      });

    for (const lang of ["en", "es"] as const)
      test(`the buttons over the box fill in a piece of work and something big he can send, in ${lang}`, async () => {
        await render(<Rail lang={lang} />);
        for (const [key, words] of [["askFix", "workGoes"], ["askBig", "bigGoes"]] as const) {
          await clickOn(t(lang, key));
          await press("Enter", { target: his() });
          expect(bodies().at(-1)).toBe(plain(t(lang, words, { project: key === "askFix" ? "forja" : t(lang, "somethingNew") })));
          await clickOn(t(lang, "passStop"));
        }
        expect(works).toEqual([]);
      });
  });

  describe("ideas", () => {
    const wait = (ms: number) => act(async () => jest.advanceTimersByTime(ms));
    const plain = (words: string) => words.replaceAll("*", "");
    const ways = () => texts(".said:last-child .order button");
    const choose = (words: string) => act(async () => [...host.querySelectorAll<HTMLElement>(".said-choice")].find(({ textContent }) => textContent === words)!.click());
    const TEXT = "avisar con \"comillas\", `x` y $HOME";
    const idea = (text = TEXT): IdeaItem => ({ kind: "idea", id: "idea:forja/x", project: "forja", state: "stalled", asks: false, text, at: "2026-12-28" });
    const withIdea = (...ideas: IdeaItem[]) => {
      answer = { ...HOMED, items: [...HOMED.items, ...ideas], homes: { ...homes, "idea:forja/x": { project: "forja" } } };
    };
    const noted = async (lang: Lang = "en") => {
      withIdea(idea());
      await render(<Rail lang={lang} />);
      await tell(`Tengo una idea para forja: ${TEXT}`);
    };
    const refuse = (error: string, status: number) => (onIdea = () => Response.json({ error }, { status }));
    beforeEach(() => {
      jest.useFakeTimers();
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    for (const lang of ["en", "es"] as const)
      test(`one is noted at once, whole, and he says where, in ${lang}`, async () => {
        await noted(lang);
        expect(notes).toEqual([{ action: "note", project: "forja", text: TEXT }]);
        expect(bodies().at(-1)).toBe(plain(t(lang, "ideaNoted", { project: "forja" })));
        expect(host.querySelector(".order blockquote")!.textContent).toBe(TEXT);
        expect(ways()).toEqual([t(lang, "ideaStart"), t(lang, "ideaSee", { project: "forja" }), t(lang, "ideaUndo")]);
        expect(queue.waiting).toBe(4);
      });

    test("he does not say it is noted before it is", async () => {
      let written = () => {};
      onIdea = () => new Promise((resolve) => (written = () => resolve(Response.json({ id: "idea:forja/x" }))));
      await noted();
      expect([bodies().at(-1), ways()]).toEqual([plain(t("en", "ideaNoting", { project: "forja" })), []]);
      await act(async () => written());
      expect(bodies().at(-1)).toBe(plain(t("en", "ideaNoted", { project: "forja" })));
    });

    test("with none told he asks for it, and what comes next is the idea, even if it reads as an order", async () => {
      await render(<Rail lang="es" />);
      await tell("Tengo una idea");
      expect([bodies().at(-1), notes]).toEqual([t("es", "ideaTell"), []]);
      await tell("Arreglá los títulos en forja");
      await wait(60_000);
      expect([works, notes]).toEqual([[], [{ action: "note", project: "forja", text: "Arreglá los títulos en forja" }]]);
      await tell("¿Qué me espera?");
      expect(notes).toHaveLength(1);
    });

    test("told in a project's channel, the next message is of that project, though general opened", async () => {
      await render(<Rail />);
      await act(async () => queue.openChannel("aldea"));
      await tell("I have an idea");
      expect(queue.channel).toBeUndefined();
      await tell("A dark mode");
      expect(notes).toEqual([{ action: "note", project: "aldea", text: "A dark mode" }]);
    });

    test("asking what waits instead ends that wait and is not the idea", async () => {
      await render(<Rail />);
      await tell("I have an idea");
      await clickOn(t("en", "askWaiting"));
      await tell("How are things?");
      expect(notes).toEqual([]);
    });

    test("with no project he asks which, offers nothing new, and notes it in the one he picks", async () => {
      await render(<Rail />);
      await tell("I have an idea: a dark mode");
      expect([bodies().at(-1), texts(".said-choices button"), notes]).toEqual([t("en", "workWhere"), ["aldea", "forja"], []]);
      await choose("aldea");
      expect(notes).toEqual([{ action: "note", project: "aldea", text: "a dark mode" }]);
      expect(host.querySelector(".said-choices")).toBeNull();
    });

    test("what is not clear to him can be noted as an idea, once it has a project", async () => {
      await render(<Rail />);
      await tell("The titles of forja");
      await clickOn(t("en", "ideaNote"));
      expect(notes).toEqual([{ action: "note", project: "forja", text: "The titles of forja" }]);
      await tell("The titles");
      await clickOn(t("en", "ideaNote"));
      expect(texts(".said-choices button")).toEqual(["aldea", "forja"]);
      await choose("aldea");
      expect(notes.at(-1)).toEqual({ action: "note", project: "aldea", text: "The titles" });
    });

    test("one that was not written gives his text back, and Enter notes it as an idea again", async () => {
      refuse("yunque", 503);
      await render(<Rail />);
      await tell("I have an idea");
      await tell("Fix the titles in forja");
      expect([bodies().at(-1), his().value]).toEqual([`${t("en", "ideaYunque")} ${t("en", "foremanTextBack")}`, "idea: Fix the titles in forja"]);
      onIdea = () => Response.json({ id: "idea:forja/x" });
      await press("Enter", { target: his() });
      await wait(60_000);
      expect([works, notes.at(-1)]).toEqual([[], { action: "note", project: "forja", text: "Fix the titles in forja" }]);
    });

    test("Undo takes it out once, and its card goes", async () => {
      await noted();
      await clickOn(t("en", "ideaUndo"));
      expect(notes.slice(1)).toEqual([{ action: "undo", project: "forja", id: "idea:forja/x" }]);
      expect([bodies().at(-1), ways()]).toEqual([plain(t("en", "ideaUndone", { project: "forja" })), []]);
    });

    test("Undo does nothing while it is on its way, and says when it could not", async () => {
      await noted();
      let answered = () => {};
      onIdea = () => new Promise((resolve) => (answered = () => resolve(Response.json({ error: "changed" }, { status: 409 }))));
      await clickOn(t("en", "ideaUndo"));
      await clickOn(t("en", "ideaUndo"));
      expect(notes).toHaveLength(2);
      withIdea();
      await act(async () => answered());
      expect([bodies().at(-1), texts(".order button")]).toEqual([t("en", "ideaChanged"), []]);
    });

    for (const full of [false, true])
      test(`it opens in its project's channel from ${full ? "general" : "the rail"}`, async () => {
        await noted();
        if (full) await act(async () => queue.openFull());
        await clickOn(t("en", "ideaSee", { project: "forja" }));
        expect([queue.full, queue.channel, queue.front?.id]).toEqual([true, "forja", "idea:forja/x"]);
        expect(host.querySelector(".channel-thread .talk-text, .channel-thread .paper")!.textContent).toContain(TEXT.replaceAll("`", ""));
      });

    test("Start it now waits 5 seconds and sends it whole to an agent that thinks it through, once", async () => {
      await noted();
      await clickOn(t("en", "ideaStart"));
      await clickOn(t("en", "ideaStart"));
      expect(ways()).toEqual([`${t("en", "passStop")} · 5`, t("en", "passNow")]);
      await wait(4999);
      expect(works).toEqual([]);
      await wait(60_000);
      expect(works.map(({ order: _, ...work }) => work)).toEqual([{ text: TEXT, think: true, project: "forja", idea: "idea:forja/x" }]);
    });

    test("Stop leaves the idea as it was, ready to start again", async () => {
      await noted();
      await clickOn(t("en", "ideaStart"));
      await clickOn(t("en", "passStop"));
      await wait(60_000);
      expect([works, texts(".order-idea button")[0]]).toEqual([[], t("en", "ideaStart")]);
      await clickOn(t("en", "ideaStart"));
      await wait(5000);
      expect(works).toHaveLength(1);
    });

    for (const [error, status, words] of [
      ["long", 413, `${t("en", "unopenedLong")} ${t("en", "ideaStays")}`],
      ["changed", 409, t("en", "unopenedChanged")],
    ] as const)
      test(`one whose agent did not open says why and puts nothing in the box: ${error}`, async () => {
        onWork = () => Response.json({ error }, { status });
        await noted();
        await clickOn(t("en", "ideaStart"));
        await wait(5000);
        expect([bodies().at(-1), his().value]).toEqual([words, ""]);
      });

    test("one whose agent closed before it started says it stays open", async () => {
      await noted();
      await clickOn(t("en", "ideaStart"));
      await wait(5000);
      answer = { ...answer, became: { [`new:${works[0]!.order}`]: { closed: true } } };
      await beat();
      expect(bodies().at(-1)).toBe(`${t("en", "unopenedClosed", { where: plain(t("en", "foremanIn", { project: "forja" })) })} ${t("en", "ideaStays")}`);
      expect(his().value).toBe("");
    });

    for (const [lang, full] of [["en", false], ["es", true]] as const)
      test(`its thread starts it or discards it, ${full ? "in the channels" : "in the rail"}, in ${lang}`, async () => {
        withIdea(idea());
        await render(<Rail lang={lang} />);
        await act(async () => (full ? queue.openFull("idea:forja/x") : queue.show("idea:forja/x")));
        expect(texts(".reply-quick .btn").filter((words) => words === t(lang, "ideaStart") || words === t(lang, "ideaDiscard"))).toHaveLength(2);
        expect(host.querySelector(".queue-head")!.textContent).toContain(t(lang, "ideaOpen"));
        await clickOn(t(lang, "ideaStart"));
        expect([queue.front, queue.channel, bodies().at(-1)]).toEqual([undefined, undefined, plain(t(lang, "bigGoes", { project: "forja" }))]);
        await clickOn(t(lang, "passStop"));
        await act(async () => (full ? queue.openFull("idea:forja/x") : queue.show("idea:forja/x")));
        refuse("changed", 409);
        await clickOn(t(lang, "ideaDiscard"));
        expect(host.querySelector(".reply [data-failed]")!.textContent).toBe(t(lang, "ideaChanged"));
        onIdea = () => Response.json({ id: "idea:forja/x" });
        await clickOn(t(lang, "ideaDiscard"));
        expect(notes).toEqual([1, 2].map(() => ({ action: "discard", project: "forja", id: "idea:forja/x" })));
        expect(queue.front).toBeUndefined();
        if (full) await act(async () => queue.openChannel(undefined));
        expect(bodies().at(-1)).toBe(plain(t(lang, "ideaDiscarded", { project: "forja" })));
      });

    test("one shows in its channel, outside the number", async () => {
      withIdea(idea());
      await render(<Rail />);
      await act(async () => queue.openChannel("forja"));
      expect(texts(".post").some((post) => post!.includes(TEXT.replaceAll("`", "")) && post!.includes(t("en", "ideaOpen")))).toBe(true);
      expect(queue.waiting).toBe(4);
    });

    for (const lang of ["en", "es"] as const)
      test(`the button over the box fills in one he can send, in ${lang}`, async () => {
        await render(<Rail lang={lang} />);
        await clickOn(t(lang, "askIdea"));
        await press("Enter", { target: his() });
        expect(notes).toEqual([{ action: "note", project: "forja", text: lang === "en" ? "send an email when someone answers" : "avisar por mail cuando alguien contesta" }]);
      });
  });

  describe("where to start", () => {
    const oven = ticket("01", { title: "Light the oven", unblocks: 1, afk: true });
    const dough = ticket("02", { title: "Knead the dough", unblocks: 3, afk: true });
    const recipe = ticket("03", { title: "Pick the recipe", unblocks: 9, afk: false });
    const plain = (words: string) => words.replaceAll("*", "");
    const start = (lang: Lang, title: string) => plain(t(lang, "briefStart", { title }));
    const offered = () => texts(".card-ticket .card-head > b");
    const every = (...items: TicketItem[]) => (everyTicket = () => Response.json({ items, unavailable: [] }));

    for (const lang of ["en", "es"] as const)
      test(`his greeting waits for the tickets and then names one, as a card that delegates it, in ${lang}`, async () => {
        let arrive = (_: Response) => {};
        everyTicket = () => new Promise((done) => (arrive = done));
        await render(<Rail lang={lang} />);
        expect(offered()).toEqual([]);
        await act(async () => arrive(Response.json({ items: [oven, dough, recipe], unavailable: [] })));
        expect(offered()).toEqual(["Knead the dough"]);
        expect(bodies()).toHaveLength(1);
        expect(bodies()[0]).toEndWith(start(lang, "Knead the dough"));
        expect(texts(".card-ticket .card-head > span")[0]).toEndWith(`${t(lang, "cardAlone")} pan/02 ${t(lang, "ticketUnblocks", { n: 3 })}`);
        await clickOn(t(lang, "delegate"));
        expect(delegated).toEqual([{ project: "horno", ticket: "pan/02" }]);
        expect(begun).toEqual([{ project: "horno", window: { id: "@7" }, title: "pan/02" }]);
      });

    test("a later ticket does not change his greeting, and one he can no longer start keeps its card with no button", async () => {
      every(oven);
      await render(<Rail />);
      every(dough);
      await beat();
      expect(offered()).toEqual(["Light the oven"]);
      expect(texts(".card-ticket .btn")).toEqual([]);
    });

    test("tickets that could not be read are asked for again", async () => {
      everyTicket = () => new Response("Tenaza is down", { status: 503 });
      await render(<Rail />);
      expect(offered()).toEqual([]);
      every(oven);
      await beat();
      expect(offered()).toEqual(["Light the oven"]);
    });

    test("with none ready for an agent alone he names none", async () => {
      every(recipe, { ...oven, state: "blocked" });
      await render(<Rail />);
      expect(offered()).toEqual([]);
      expect(bodies()[0]).toBe(`${t("en", "briefMany", { n: 4, where: "" })}. ${t("en", "briefFirst")}`);
    });

    test("asked about a project he names one of its tickets", async () => {
      answer = { ...HOMED, projects: ["aldea", "forja", "horno"] };
      every(dough, { ...oven, id: "ticket:forja/pan/01", home: "forja", project: "forja" });
      await render(<Rail />);
      expect(offered()).toEqual(["Knead the dough"]);
      await tell("How is forja going?");
      expect(offered()).toEqual(["Knead the dough", "Light the oven"]);
      await tell("How is aldea going?");
      expect(offered()).toHaveLength(2);
    });

    test("in general only the one he names shows, and its card opens its thread", async () => {
      every(oven, dough, recipe);
      backlogs = { horno: { items: [oven, dough, recipe], unavailable: [] } };
      await render(<Rail />);
      await act(async () => queue.openChannel(undefined));
      expect(offered()).toEqual(["Knead the dough"]);
      for (const other of ["Light the oven", "Pick the recipe"]) expect(host.textContent).not.toContain(other);
      await act(async () => host.querySelector<HTMLElement>(".card-ticket .card-head")!.click());
      expect(front()).toBe(dough.id);
    });

    describe("taking his recommendation", () => {
      const wait = (ms: number) => act(async () => jest.advanceTimersByTime(ms));
      const thread = () => `new:${(delegated.at(-1) as { order: string }).order}`;
      const orders = () => delegated.map((order) => ({ ...order, order: undefined }) as object);
      const now = (extra: QueueItem[], became: HomedQueue["became"] = {}) => {
        answer = { ...HOMED, items: [...HOMED.items, ...extra], became };
        return beat();
      };
      const still = (...items: TicketItem[]) => (backlogs = { horno: { items, unavailable: [] } });
      const sent = [{ project: "Horno", ticket: "pan/02", order: undefined }];
      const labelled = { ...dough, project: "Horno" };
      beforeEach(() => {
        names = { n: "Nora" };
        every(oven, labelled);
        still(oven, labelled);
        onDelegate = () => Response.json({ thread: thread() });
        jest.useFakeTimers();
      });
      afterEach(() => {
        jest.useRealTimers();
      });

      for (const [lang, said] of [["en", "Go ahead"], ["es", "Dale"], ["es", "Arrancá lo que recomendás"]] as const)
        test(`"${said}" waits 5 seconds, checks that it is still free and starts it once`, async () => {
          await render(<Rail lang={lang} />);
          await tell(said);
          expect(bodies().at(-1)).toBe(plain(t(lang, "startGoes", { project: "horno" })));
          expect(texts(".order-going blockquote")).toEqual(["Knead the dough"]);
          expect(texts(".order button")).toEqual([`${t(lang, "passStop")} · 5`, t(lang, "passNow")]);
          await wait(4999);
          expect(delegated).toEqual([]);
          await wait(1);
          expect(asked).toContain("/api/tickets?project=horno&fresh=1");
          expect(orders()).toEqual(sent);
          expect([bodies().at(-1), texts(".order button")]).toEqual([plain(t(lang, "startDone", { title: "Knead the dough" })), []]);
          await wait(60_000);
          expect(delegated).toHaveLength(1);
        });

      test("its thread is at hand at once, becomes its session's, and he says when it is back", async () => {
        await render(<Rail />);
        await tell("Dale");
        await wait(5000);
        const id = thread();
        await now([item(id, { state: "stalled", why: undefined, starting: { id: "@9", name: "work", command: "claude", path: "/ws" }, wrote: true, runs: "unknown" })]);
        await act(async () => host.querySelector<HTMLElement>(".said:last-child .card-ways button")!.click());
        expect(queue.front?.id).toBe(id);
        await now([item("n", { state: "working", why: undefined, wrote: true })], { [id]: { session: "n" } });
        expect(queue.front?.id).toBe("n");
        await act(async () => queue.closeThread());
        await now([item("n", { wrote: true })]);
        expect(bodies().at(-1)).toContain("Nora");
      });

      test("Stop starts nothing and he can take it again, but a started one is recommended no more", async () => {
        await render(<Rail />);
        await tell("Dale");
        await clickOn(t("en", "passStop"));
        await wait(60_000);
        expect([delegated, bodies().at(-1)]).toEqual([[], t("en", "foremanStopped")]);
        await tell("Dale");
        await clickOn(t("en", "passNow"));
        await wait(60_000);
        await tell("Dale");
        expect(bodies().at(-1)).toBe(t("en", "startNone"));
        await wait(60_000);
        expect(delegated).toHaveLength(1);
      });

      test("with nothing recommended he says so and starts nothing", async () => {
        every(recipe);
        await render(<Rail />);
        await tell("Dale");
        await wait(60_000);
        expect([delegated, bodies().at(-1)]).toEqual([[], t("en", "startNone")]);
      });

      test("the one he starts is the last he named", async () => {
        answer = { ...HOMED, projects: ["aldea", "forja", "horno"] };
        const forja = { ...oven, id: "ticket:forja/pan/01", home: "forja", project: "forja" };
        every(labelled, forja);
        backlogs = { forja: { items: [forja], unavailable: [] } };
        await render(<Rail />);
        await tell("How is forja going?");
        await tell("Dale");
        await wait(5000);
        expect(orders()).toEqual([{ project: "forja", ticket: "pan/01", order: undefined }]);
      });

      for (const [why, change, words, again] of [
        ["taken or closed", () => still(oven), "startLeft", false],
        ["blocked", () => still({ ...labelled, state: "blocked" }), "startBlocked", false],
        ["in a source he could not read", () => (backlogs = { horno: { items: [], unavailable: [{ home: "horno", source: "artifacts", reason: "EACCES" }] } }), "startUnread", true],
      ] as const)
        test(`one that is ${why} meanwhile is not started, and he says so`, async () => {
          await render(<Rail />);
          await tell("Dale");
          change();
          await wait(5000);
          const detail = again ? ": EACCES" : "";
          expect([delegated, bodies().at(-1)]).toEqual([[], plain(t("en", words, { title: "Knead the dough", detail }))]);
          still(labelled);
          await tell("Dale");
          await wait(5000);
          expect(delegated).toHaveLength(again ? 1 : 0);
        });

      test("one that did not open says why, and can be taken again", async () => {
        onDelegate = () => Response.json({ error: "No shell" }, { status: 502 });
        await render(<Rail />);
        await tell("Dale");
        await wait(5000);
        expect(bodies().at(-1)).toBe(plain(t("en", "startFailed", { title: "Knead the dough", detail: ": No shell" })));
        await tell("Dale");
        await wait(5000);
        expect(delegated).toHaveLength(2);
      });

      test("one whose window closed before it started is told once", async () => {
        await render(<Rail />);
        await tell("Dale");
        await wait(5000);
        await now([], { [thread()]: { closed: true } });
        await now([], { [thread()]: { closed: true } });
        const words = plain(t("en", "startClosed", { title: "Knead the dough" }));
        expect(bodies().filter((body) => body === words)).toHaveLength(1);
        expect(bodies()).toHaveLength(3);
        expect(his().value).toBe("");
      });
    });

    test("out of sight the tickets are not asked for every time", async () => {
      await render(<Rail />);
      const reads = () => asked.filter((url) => url === "/api/tickets").length;
      const before = reads();
      await act(async () => queue.close());
      await beat();
      await beat();
      expect(reads()).toBe(before);
      await act(async () => queue.next());
      await act(async () => queue.closeThread());
      expect(reads()).toBe(before + 1);
    });
  });

  describe("the last 24 hours", () => {
    const hoursAgo = (hours: number) => -hours * 3_600_000;
    const done = (number: string, more: Partial<DayEntry> = {}): DayEntry => ({ id: `ticket:horno/pan/${number}`, home: "horno", ticket: `pan/${number}`, title: `Bread ${number}`, closed: true, at: hoursAgo(2), runs: 1, ...more });
    const line = () => texts(".day > button > span:not([aria-hidden])");
    const rows = () => [...host.querySelectorAll(".day li")].map((row) => [...row.children].map(({ textContent }) => textContent));
    const inGeneral = async (day: DayEntry[], lang: Lang = "en") => {
      everyTicket = () => Response.json({ items: [], unavailable: [], day });
      await render(<Rail lang={lang} />);
      await act(async () => queue.openChannel(undefined));
    };

    for (const lang of ["en", "es"] as const)
      test(`one folded line over general says how many closed and moved, and opens on each, in ${lang}`, async () => {
        await inGeneral([done("01", { runs: 2 }), done("02", { title: "", runs: 0 }), done("03", { closed: false, home: "forja", at: hoursAgo(5) })], lang);
        expect(line()).toEqual([`${t(lang, "dayClosedMany", { n: 2 })}, ${t(lang, "dayMovedOne")}`]);
        expect(rows()).toEqual([]);
        await clickOn(t(lang, "day"));
        const ago = (n: number) => t(lang, "agoHours", { n });
        expect(rows()).toEqual([
          ["✓", "horno", "Bread 01", `${t(lang, "dayRunsMany", { n: 2 })} · ${ago(2)}`],
          ["✓", "horno", "pan/02", ago(2)],
          ["…", "forja", "Bread 03", `${t(lang, "dayRunsOne")} · ${ago(5)}`],
        ]);
      });

    test("it names only what there was", async () => {
      await inGeneral([done("01")]);
      expect(line()).toEqual([t("en", "dayClosedOne")]);
      everyTicket = () => Response.json({ items: [], unavailable: [], day: [done("01", { closed: false }), done("02", { closed: false })] });
      await beat();
      expect(line()).toEqual([t("en", "dayMovedMany", { n: 2 })]);
    });

    test("with nothing to tell there is no line, nor in a project's channel", async () => {
      await inGeneral([]);
      expect(host.querySelector(".day")).toBeNull();
      everyTicket = () => Response.json({ items: [], unavailable: [], day: [done("01")] });
      await beat();
      expect(host.querySelector(".day")).not.toBeNull();
      await act(async () => queue.openChannel("forja"));
      expect(host.querySelector(".day")).toBeNull();
    });
  });

  test("R goes to his box, and to the thread's when one is open", async () => {
    await render(<Rail />);
    await press("r");
    expect(document.activeElement).toBe(his());
    his().blur();
    await press("n");
    await press("r");
    expect(document.activeElement).toBe(box());
  });
});
