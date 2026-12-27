import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { act, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { t } from "../../i18n";
import type { Queue, QueueItem } from "../../model/queue";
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

const saved = new Map<string, PropertyDescriptor | undefined>();
let dom: Window;
let root: Root;
let host: HTMLElement;
let answer: Queue;
let asked: string[];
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
      return Response.json(answer);
    },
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
    expect(asked.at(-1)).toContain(`later=${encodeURIComponent("a@1")}`);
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
    const talk = { ok: true as const, question: `${html}?`, request: { pos: 0, who: "you" as const, text: html }, closing: { pos: 1, who: "agent" as const, text: `- ${html}\n\n**${html}**\n\n${html}?` } };
    answer = { items: [item("a", { why: "question", asks: true, talk })], waiting: 1 };
    await render(<Rail />);
    expect(host.querySelector("img")).toBeNull();
    expect(host.querySelector(".queue-paper")!.textContent!.split(html)).toHaveLength(6);
  });

  test("says when a talk cannot be read, and keeps its agent in front", async () => {
    answer = { items: [item("a", { talk: { ok: false, reason: "unreadable" } })], waiting: 1 };
    await render(<Rail />);
    expect(front()).toBe("a");
    expect(host.querySelector('[role="status"]')!.textContent).toBe(t("en", "talkUnreadable"));
  });
});
