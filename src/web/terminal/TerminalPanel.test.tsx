import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { act } from "react";
import type { Root } from "react-dom/client";
import type { Apprentice } from "../../model/village";
import type { TerminalWindow } from "../../terminal/host";
import { HOST_TOO_OLD, parsePane } from "../../terminal/protocol";
import { t } from "../../i18n";

const AGENT: Apprentice = { id: "s1", project: "/code/aldea", place: "workshop", nameplate: "aldea", facts: {} as Apprentice["facts"] };
const NEIGHBOUR: Apprentice = { ...AGENT, id: "s2", project: "/code/telar", nameplate: "telar" };
const WINDOWS: TerminalWindow[] = [
  { id: "@1", name: "agent", command: "claude", path: "/code/aldea" },
  { id: "@2", name: "agent", command: "claude", path: "/code/telar" },
];

const MADE: TerminalWindow = { id: "@3", name: "agent", command: "claude", path: "/code/telar" };

class FakeSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static all: FakeSocket[] = [];
  readyState = FakeSocket.CONNECTING;
  binaryType = "";
  onopen: (() => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  onmessage: ((event: { data: ArrayBuffer }) => void) | null = null;
  constructor(readonly url: string) {
    FakeSocket.all.push(this);
  }
  sent: string[] = [];
  send(data: string) {
    this.sent.push(data);
  }
  open() {
    this.readyState = FakeSocket.OPEN;
    this.onopen?.();
  }
  close() {
    if (this.readyState >= FakeSocket.CLOSING) return;
    this.readyState = FakeSocket.CLOSING;
    queueMicrotask(() => this.end());
  }
  end(code = 1000) {
    this.readyState = FakeSocket.CLOSED;
    this.onclose?.({ code });
  }
}

const saved = new Map<string, PropertyDescriptor | undefined>();
let windows: TerminalWindow[];
let root: Root;
let host: HTMLElement;
let click: (agent: Apprentice, others?: Apprentice[]) => Promise<void>;
let shownProject: string | undefined;
let closeRail: () => Promise<void>;
let choose: (project: string | undefined) => Promise<void>;
let train: (project: string) => Promise<void>;
/** Lets the server answer the agent asked for with `train`. */
let trained: () => Promise<void>;
/** Holds each window list back until the test lets it go. */
let held: (() => void)[] | undefined;

beforeAll(() => {
  const dom = new Window({ url: "http://localhost:4790/" });
  const globals: Record<string, unknown> = {
    window: dom,
    document: dom.document,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    navigator: dom.navigator,
    location: dom.location,
    ResizeObserver: dom.ResizeObserver,
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    WebSocket: FakeSocket,
    fetch: async (path: string, init?: RequestInit) => {
      if (path === "/api/apprentice") {
        if (init?.method !== "POST") return Response.json({ ready: true });
        await new Promise<void>((go) => (trained = () => act(async () => go())));
        return Response.json({ window: MADE });
      }
      const waits = held;
      if (waits) await new Promise<void>((go) => waits.push(go));
      return Response.json(path === "/api/terminals" ? windows : []);
    },
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
});

afterAll(() => {
  for (const [name, descriptor] of saved) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

beforeEach(async () => {
  // Imported here, not at the top: React DOM and xterm read the browser's globals as they load.
  const { createRoot } = await import("react-dom/client");
  const { TerminalPanel } = await import("./TerminalPanel");
  const { useTerminalPanel } = await import("./useTerminalPanel");
  const { useSelection } = await import("../useSelection");
  const { useTrain } = await import("../workshop/useTrain");
  windows = WINDOWS;
  held = undefined;
  FakeSocket.all = [];

  function Rail() {
    const { open, select, begin, cancel, close } = useTerminalPanel();
    const selection = useSelection(cancel);
    const training = useTrain(undefined, begin);
    choose = (project) => act(async () => selection.select(project === undefined ? undefined : { project }));
    train = (project) => act(async () => training.train(project));
    closeRail = () => act(async () => close());
    click = (agent, others = []) => act(() => select(agent, agent.nameplate, [agent, ...others]));
    shownProject = open?.project;
    if (!open) return null;
    return "window" in open ? <TerminalPanel key={open.window.id} window={open.window} pane={open.pane} lang="en" resizing={false} /> : <p>{open.reason}</p>;
  }
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(<Rail />));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const latest = () => FakeSocket.all.at(-1)!;
const saysEnded = () => host.textContent!.includes(t("en", "terminalEnded"));

describe("a click on an agent", () => {
  test("whose terminal ended connects it again", async () => {
    await click(AGENT);
    await act(async () => latest().open());
    await act(async () => latest().end());
    expect(saysEnded()).toBe(true);

    await click(AGENT);
    await act(async () => latest().open());

    expect(FakeSocket.all).toHaveLength(2);
    expect(latest().url).toEndWith("window=%401");
    expect(latest().readyState).toBe(FakeSocket.OPEN);
    expect(saysEnded()).toBe(false);
  });

  test("whose terminal is still closing connects it, and the old close does not end the new one", async () => {
    await click(AGENT);
    const old = latest();
    await act(async () => old.open());
    old.readyState = FakeSocket.CLOSING;

    await click(AGENT);
    await act(async () => latest().open());
    await act(async () => old.end());

    expect(FakeSocket.all).toHaveLength(2);
    expect(saysEnded()).toBe(false);
  });

  test("whose terminal is connected keeps the same connection and screen", async () => {
    await click(AGENT);
    await act(async () => latest().open());
    const screen = host.querySelector(".xterm");
    expect(screen).not.toBeNull();

    await click(AGENT);

    expect(FakeSocket.all).toHaveLength(1);
    expect(latest().readyState).toBe(FakeSocket.OPEN);
    expect(host.querySelector(".xterm")).toBe(screen);
  });

  test("whose terminal ended and whose window is gone says why it has none", async () => {
    await click(AGENT);
    await act(async () => latest().end());
    windows = [];

    await click(AGENT);

    expect(FakeSocket.all).toHaveLength(1);
    expect(host.textContent).toBe("outside-tmux");
  });
});

test("a terminal that ends stays ended until a click", async () => {
  await click(AGENT);
  await act(async () => latest().open());
  await click(AGENT);
  await act(async () => latest().end());

  expect(FakeSocket.all).toHaveLength(1);
  expect(saysEnded()).toBe(true);
});

test("another agent's terminal opens while the first one's is still closing", async () => {
  await click(AGENT);
  await act(async () => latest().open());

  await click(NEIGHBOUR);

  expect(FakeSocket.all).toHaveLength(2);
  expect(latest().url).toEndWith("window=%402");
  expect(saysEnded()).toBe(false);
});

describe("answers that come back late", () => {
  /** Two lists per click, in the order of the clicks. */
  async function clickHeld(...agents: Apprentice[]) {
    held = [];
    const clicks = agents.map((agent) => click(agent));
    return { answer: (nth: number) => act(async () => held!.slice(nth * 2, nth * 2 + 2).forEach((go) => go())), done: () => Promise.all(clicks) };
  }

  test("an earlier click's answer does not replace the agent clicked last", async () => {
    const { answer, done } = await clickHeld(AGENT, NEIGHBOUR);
    await answer(1);
    await answer(0);
    await done();
    expect(FakeSocket.all.map((socket) => socket.url.split("?")[1])).toEqual(["window=%402"]);
  });

  test("a panel closed before the answer stays closed", async () => {
    const { answer, done } = await clickHeld(AGENT);
    await closeRail();
    await answer(0);
    await done();
    expect(FakeSocket.all).toHaveLength(0);
    expect(host.textContent).toBe("");
  });

  for (const [what, project] of [["another workshop chosen", "/code/telar"], ["the rail closed from the map", undefined]] as const) {
    test(`${what} before the answer leaves the agent's terminal unopened`, async () => {
      const { answer, done } = await clickHeld(AGENT);
      await choose(project);
      await answer(0);
      await done();
      expect(FakeSocket.all).toHaveLength(0);
    });
  }

  test("an agent made before the click does not replace the one clicked", async () => {
    await train("/code/telar");
    await click(AGENT);
    await trained();
    expect(FakeSocket.all.map((socket) => socket.url.split("?")[1])).toEqual(["window=%401"]);
  });

  test("an agent made after the click opens, and the click's answer does not replace it", async () => {
    const { answer, done } = await clickHeld(AGENT);
    await train("/code/telar");
    await answer(0);
    await done();
    expect(FakeSocket.all).toHaveLength(0);
    await trained();
    expect(FakeSocket.all.map((socket) => socket.url.split("?")[1])).toEqual(["window=%403"]);
  });
});

describe("a window split into panes", () => {
  const at = (pane: string): Apprentice => ({ ...AGENT, id: pane, tmux: { pane, socket: "/s" } });
  const chosen = () => latest().sent.filter((message) => parsePane(message) !== undefined).map(parsePane);
  beforeEach(() => {
    windows = [{ ...WINDOWS[0]!, tmux: { socket: "/s", panes: ["%2", "%3"] } }];
  });

  test("each click makes its agent's pane the one typed in, over the same connection", async () => {
    await click(at("%2"));
    expect(latest().url).toEndWith("window=%401&pane=%252");
    await act(async () => latest().open());
    latest().sent = [];
    for (const pane of ["%2", "%3", "%2"]) await click(at(pane));
    expect(FakeSocket.all).toHaveLength(1);
    expect(chosen()).toEqual(["%2", "%3", "%2"]);
  });

  test("a click on the neighbour over the same connection leaves the keyboard on the terminal", async () => {
    await click(at("%2"));
    await act(async () => latest().open());
    (document.activeElement as HTMLElement).blur();
    expect(document.activeElement).toBe(document.body);
    await click(at("%3"));
    expect(document.activeElement).toBe(host.querySelector(".xterm-helper-textarea"));
  });

  test("an agent outside tmux is not given its neighbour's terminal", async () => {
    windows = [{ ...WINDOWS[0]!, tmux: { socket: "/s", panes: ["%2"] } }];
    await click(AGENT, [at("%2")]);
    expect(FakeSocket.all).toHaveLength(0);
    expect(host.textContent).toBe("outside-tmux");
  });

  test("a click while the terminal still connects is not lost", async () => {
    await click(at("%2"));
    await click(at("%3"));
    await act(async () => latest().open());
    expect(FakeSocket.all).toHaveLength(1);
    expect(chosen()).toEqual(["%3"]);
  });

  test("a pane learned once the terminal is open keeps its connection and screen", async () => {
    windows = [{ ...WINDOWS[0]!, tmux: { socket: "/s", panes: ["%2"] } }];
    await click(AGENT);
    await act(async () => latest().open());
    const screen = host.querySelector(".xterm");
    await click(at("%2"));
    expect(FakeSocket.all).toHaveLength(1);
    expect(host.querySelector(".xterm")).toBe(screen);
    expect(chosen()).toEqual(["%2"]);
  });

  test("a terminal that ended connects again on the pane clicked", async () => {
    await click(at("%2"));
    await act(async () => latest().end());
    await click(at("%3"));
    expect(FakeSocket.all.map((socket) => socket.url.split("?")[1])).toEqual(["window=%401&pane=%252", "window=%401&pane=%253"]);
  });
});

test("a terminal keeps the workshop it was opened for, whatever is chosen after", async () => {
  await train("/code/telar");
  await trained();
  expect(shownProject).toBe("/code/telar");
  await choose("/code/aldea");
  expect(shownProject).toBe("/code/telar");
});

test("a tmux too old to open a terminal on says so, not that the terminal ended", async () => {
  await click(AGENT);
  await act(async () => latest().end(HOST_TOO_OLD));
  expect(host.textContent).toContain(t("en", "terminalTmuxOld"));
  expect(saysEnded()).toBe(false);
});

test("the box the terminal is fitted to has no padding, which the fit addon would count as room and cut the last row", async () => {
  const sheet = document.head.appendChild(document.createElement("style"));
  sheet.textContent = await Bun.file(new URL("../styles.css", import.meta.url)).text();
  try {
    await click(AGENT);
    const box = getComputedStyle(host.querySelector(".xterm")!.parentElement!);
    expect(box.flexGrow).toBe("1");
    expect([box.paddingTop, box.paddingRight, box.paddingBottom, box.paddingLeft].map((side) => parseFloat(side) || 0)).toEqual([0, 0, 0, 0]);
  } finally {
    sheet.remove();
  }
});
