import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { act, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { t } from "../../i18n";
import type { Queue, QueueItem } from "../../model/queue";
import type { Say, Thread } from "../../model/talk";
import type { Village } from "../../model/village";
import type { useQueue as UseQueue } from "./useQueue";

const VILLAGE = {} as Village;

const item = (id: string, more: Partial<QueueItem> = {}): QueueItem => ({
  id,
  key: `${id}@1`,
  project: "/code/forja",
  state: "waiting",
  why: "done",
  asks: false,
  helpers: [],
  ...more,
});

const say = (pos: number, who: Say["who"], text: string, steps?: Say["steps"]): Say => ({ pos, who, text, ...(steps && { steps }) });

/** Answers as the server does, so the tests see the page ask for each stretch. */
function talkAnswer(params: URLSearchParams): Thread {
  const talk = talks[params.get("agent")!] ?? { ok: true, says: [], older: false };
  if (!talk.ok) return talk;
  const after = params.get("after");
  const first = params.has("whole") ? 0 : after === null ? talk.says.findLastIndex((s) => s.who === "you") : talk.says.findIndex((s) => s.pos > Number(after));
  return { ...talk, says: first === -1 ? [] : talk.says.slice(first), older: first > 0 };
}

const saved = new Map<string, PropertyDescriptor | undefined>();
let dom: Window;
let root: Root;
let host: HTMLElement;
let answer: Queue;
let asked: string[];
let talks: Record<string, Thread>;
let beats: (() => void)[];
let queue: ReturnType<typeof UseQueue>;
let modules: {
  Conversation: typeof import("./Conversation").Conversation;
  useQueue: typeof UseQueue;
  useQueueKeys: typeof import("./useQueueKeys").useQueueKeys;
};

beforeAll(async () => {
  dom = new Window({ url: "http://localhost:4790/" });
  const globals: Record<string, unknown> = {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    Element: dom.Element,
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async (url: string) => {
      asked.push(url);
      return Response.json(url.startsWith("/api/talk") ? talkAnswer(new URL(url, "http://aldea").searchParams) : answer);
    },
    setInterval: (beat: () => void) => beats.push(beat),
    clearInterval: (beat: number) => delete beats[beat - 1],
  };
  for (const [name, value] of Object.entries(globals)) {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
  modules = { ...(await import("./Conversation")), ...(await import("./useQueue")), ...(await import("./useQueueKeys")) };
});

afterAll(() => {
  for (const [name, descriptor] of saved) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

beforeEach(async () => {
  asked = [];
  talks = {};
  beats = [];
  answer = { items: [item("a"), item("b"), item("c")], waiting: 3 };
  const { createRoot } = await import("react-dom/client");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const render = (node: ReactNode) => act(async () => root.render(node));

function Rail({ village = VILLAGE }: { village?: Village }) {
  queue = modules.useQueue(village);
  modules.useQueueKeys(queue.open, queue);
  return (
    <>
      <modules.Conversation
        ready={queue.ready}
        queue={queue.queue}
        front={queue.front}
        whoOf={({ id }) => ({ name: id, workshop: "forja" })}
        nameOf={(id) => id}
        now={0}
        lang="en"
        onGo={queue.go}
        onLater={queue.leaveForLater}
      />
      <input />
    </>
  );
}

async function press(key: string, more: { target?: Element; metaKey?: boolean } = {}): Promise<boolean> {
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

const front = () => host.querySelector("h2")?.firstChild?.nextSibling?.textContent;

describe("the queue's keys", () => {
  test("J and K move through the queue", async () => {
    await render(<Rail />);
    expect(front()).toBe("a");
    await press("j");
    expect(front()).toBe("b");
    await press("K");
    expect(front()).toBe("a");
  });

  test("S asks for the item last and shows the next one", async () => {
    await render(<Rail />);
    answer = { items: [item("b"), item("c"), item("a")], waiting: 3 };
    await press("s");
    expect(asked.findLast((url) => url.startsWith("/api/queue"))).toContain(`later=${encodeURIComponent("a@1")}`);
    expect(front()).toBe("b");
  });

  test("the village's shortcuts sleep while the queue is open, but not Esc or the shortcut sheet", async () => {
    await render(<Rail />);
    expect(await press("r")).toBe(false);
    expect(await press("0")).toBe(false);
    expect(await press("Escape")).toBe(true);
    expect(await press("?")).toBe(true);
  });

  test("a closed queue leaves every key to the village", async () => {
    await render(<Rail />);
    await act(async () => queue.close());
    expect(await press("r")).toBe(true);
    expect(await press("j")).toBe(true);
    expect(front()).toBe("a");
  });

  test("typing and the browser's own shortcuts move nothing", async () => {
    await render(<Rail />);
    await press("j", { target: host.querySelector("input")! });
    await press("j", { metaKey: true });
    expect(front()).toBe("a");
  });
});

describe("a closed queue", () => {
  test("reopens on the agent that was in front, and only then moves on", async () => {
    await render(<Rail />);
    await press("j");
    await act(async () => queue.close());
    await act(async () => queue.next());
    expect(queue.open).toBe(true);
    expect(front()).toBe("b");
    await act(async () => queue.next());
    expect(front()).toBe("c");
  });

  test("reopens on that agent though another now sorts first", async () => {
    await render(<Rail />);
    await act(async () => queue.close());
    answer = { items: [item("new"), item("a"), item("b")], waiting: 3 };
    await render(<Rail village={{ ...VILLAGE }} />);
    await act(async () => queue.next());
    expect(front()).toBe("a");
  });
});

describe("the conversation", () => {
  test("says so when nobody waits", async () => {
    answer = { items: [], waiting: 0 };
    await render(<Rail />);
    expect(host.textContent).toContain(t("en", "queueEmpty"));
  });

  test("shows HTML from the agent, its question and his request as text", async () => {
    const html = "<img src=x onerror=alert(1)>";
    answer = { items: [item("a", { why: "question", asks: true, talk: { ok: true, question: `${html}?` } })], waiting: 1 };
    talks.a = { ok: true, older: false, says: [say(0, "you", html), say(1, "agent", `- ${html}\n\n**${html}**\n\n${html}?`)] };
    await render(<Rail />);
    expect(host.querySelector("img")).toBeNull();
    expect(paper().textContent!.split(html)).toHaveLength(6);
  });

  test("says when a talk cannot be read, and keeps its agent in front", async () => {
    answer = { items: [item("a")], waiting: 1 };
    talks.a = { ok: false, reason: "unreadable" };
    await render(<Rail />);
    expect(front()).toBe("a");
    expect(host.querySelector('[role="status"]')!.textContent).toBe(t("en", "talkUnreadable"));
  });

  test("keeps what was read when a later read fails", async () => {
    talks.a = talked();
    await render(<Rail />);
    talks.a = { ok: false, reason: "unreadable" };
    await beat();
    expect(paper().textContent).toContain("Documented.");
    expect(paper().textContent).toContain(t("en", "talkUnreadable"));
  });

  test("marks an agent picked in the village that is not waiting, and leaves the queue as it was", async () => {
    answer = { items: [item("a"), item("busy", { state: "working", why: undefined })], waiting: 1 };
    await render(<Rail />);
    expect(host.textContent).not.toContain(t("en", "notWaiting"));
    await act(async () => queue.show("busy"));
    expect(front()).toBe("busy");
    expect(host.textContent).toContain(t("en", "notWaiting"));
    expect(queue.picked).toBe("busy");
    expect(host.querySelectorAll(".queue-steps button")).toHaveLength(1);
    expect(host.querySelector(".queue-steps [aria-current]")).toBeNull();
    expect(queue.waiting).toBe(1);
  });
});

const paper = () => host.querySelector(".queue-paper")!;
const beat = () => act(async () => beats.forEach((run) => run()));
const click = (words: Parameters<typeof t>[1]) =>
  act(async () => {
    [...host.querySelectorAll("button")].find((button) => button.textContent === t("en", words))!.click();
  });
const talked = (): Extract<Thread, { ok: true }> => ({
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

describe("the whole talk", () => {
  beforeEach(() => {
    answer = { items: [item("a")], waiting: 1 };
    talks.a = talked();
  });

  test("opens on his last request and the closing message, with the steps between them on one line", async () => {
    await render(<Rail />);
    inOrder(t("en", "youAsked"), "Document it.", "1 file read", "Documented.");
    expect(paper().textContent).not.toContain("DEMO_PORT");
  });

  test("goes back to the first message and closes again", async () => {
    await render(<Rail />);
    await click("talkOlder");
    inOrder("Read the port.", "Looking.", "1 file edited · 2 commands run", "It comes from DEMO_PORT.", "Document it.", "1 file read", "Documented.");
    await click("talkHide");
    expect(paper().textContent).not.toContain("Read the port.");
    expect(paper().textContent).toContain("Documented.");
  });

  test("asks for the whole talk once, and then only for what is new", async () => {
    await render(<Rail />);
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
    await render(<Rail />);
    inOrder("Documented.", "1 command run");
    talks.a = { ...talked(), says: [...talked().says, say(60, "agent", "Tests pass.", { ran: 3 })] };
    await beat();
    inOrder("Document it.", "Documented.", "3 commands run", "Tests pass.");
    expect(paper().textContent).not.toContain("1 command run");
  });

  test("steps are not shown where the message before them is hidden", async () => {
    const says = talked().says.slice(0, 3);
    talks.a = { ...talked(), says };
    await render(<Rail />);
    inOrder("Read the port.", "It comes from DEMO_PORT.");
    expect(paper().textContent).not.toContain("1 file edited");
  });

  test("a question that comes later stands with the message that asks it", async () => {
    await render(<Rail />);
    talks.a = { ...talked(), says: [...talked().says, say(60, "agent", "All set. Ship it?")] };
    answer = { items: [item("a", { why: "question", asks: true, talk: { ok: true, question: "Ship it?" } })], waiting: 1 };
    await beat();
    inOrder("Documented.", "Ship it?", "All set.");
  });
});
