import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { act } from "react";
import type { Root } from "react-dom/client";
import type { Apprentice } from "../../model/village";
import type { TerminalWindow } from "../../terminal/host";
import { t } from "../../i18n";

const AGENT: Apprentice = { id: "s1", project: "/code/aldea", place: "workshop", nameplate: "aldea", facts: {} as Apprentice["facts"] };
const NEIGHBOUR: Apprentice = { ...AGENT, id: "s2", project: "/code/telar", nameplate: "telar" };
const WINDOWS: TerminalWindow[] = [
  { id: "@1", name: "agent", command: "claude", path: "/code/aldea" },
  { id: "@2", name: "agent", command: "claude", path: "/code/telar" },
];

class FakeSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static all: FakeSocket[] = [];
  readyState = FakeSocket.CONNECTING;
  binaryType = "";
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((event: { data: ArrayBuffer }) => void) | null = null;
  constructor(readonly url: string) {
    FakeSocket.all.push(this);
  }
  send() {}
  open() {
    this.readyState = FakeSocket.OPEN;
    this.onopen?.();
  }
  /** As in a browser, the close event comes after `close` returns. */
  close() {
    if (this.readyState >= FakeSocket.CLOSING) return;
    this.readyState = FakeSocket.CLOSING;
    queueMicrotask(() => this.end());
  }
  end() {
    this.readyState = FakeSocket.CLOSED;
    this.onclose?.();
  }
}

const saved = new Map<string, PropertyDescriptor | undefined>();
let windows: TerminalWindow[];
let root: Root;
let host: HTMLElement;
let click: (agent: Apprentice) => Promise<void>;

beforeAll(() => {
  const dom = new Window({ url: "http://localhost:4790/" });
  const globals: Record<string, unknown> = {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    location: dom.location,
    ResizeObserver: dom.ResizeObserver,
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    WebSocket: FakeSocket,
    fetch: async (path: string) => Response.json(path === "/api/terminals" ? windows : []),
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
  // Both read the DOM's globals as they load.
  const { createRoot } = await import("react-dom/client");
  const { TerminalPanel } = await import("./TerminalPanel");
  const { useTerminalPanel } = await import("./useTerminalPanel");
  windows = WINDOWS;
  FakeSocket.all = [];

  function Rail() {
    const { open, select } = useTerminalPanel();
    click = (agent) => act(() => select(agent, agent.nameplate));
    if (!open) return null;
    return "window" in open ? <TerminalPanel key={open.window.id} window={open.window} lang="en" resizing={false} /> : <p>{open.reason}</p>;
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
