import { afterAll, beforeAll, expect, mock, spyOn, test } from "bun:test";
import { Window } from "happy-dom";
import { act } from "react";
import type { Root } from "react-dom/client";
import type { Village } from "../../model/village";

const VILLAGE: Village = { workshops: [], apprentices: [], outskirts: { x: 0, y: 0 } as unknown as Village["outskirts"], world: 1 };

const saved = new Map<string, PropertyDescriptor | undefined>();
let asked: ((now: number) => void)[] = [];
let beats: (() => void)[] = [];
let host: Element;
let root: Root;
let VillageCanvas: typeof import("./canvas").VillageCanvas;

beforeAll(async () => {
  const report = console.error;
  spyOn(console, "error").mockImplementation((...said) => {
    if (!String(said[0]).startsWith("Pixi did not start")) report(...said);
  });
  const dom = new Window({ url: "http://localhost:4790/" });
  const globals: Record<string, unknown> = {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    location: dom.location,
    Element: dom.Element,
    MutationObserver: dom.MutationObserver,
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
    IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: (run: (now: number) => void) => asked.push(run),
    cancelAnimationFrame: () => {},
    setInterval: (beat: () => void) => beats.push(beat),
    clearInterval: () => {},
  };
  for (const [name, value] of Object.entries(globals)) {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
  ({ VillageCanvas } = await import("./canvas"));
  const { createRoot } = await import("react-dom/client");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterAll(async () => {
  await act(async () => root.unmount());
  mock.restore();
  for (const [name, descriptor] of saved) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

const draw = (covered: boolean) => act(async () => root.render(<VillageCanvas village={VILLAGE} plates={{} as never} lang="en" covered={covered} />));
const framesAfter = (run: () => void) => {
  for (const frame of asked.splice(0)) frame(0);
  asked = [];
  run();
  return asked.length;
};
const everythingAsks = () => {
  for (const beat of beats) beat();
  window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "j", bubbles: true }));
};

test("a covered map asks for no frame and offers no button, and wakes when uncovered", async () => {
  await draw(false);
  expect(framesAfter(everythingAsks)).toBeGreaterThan(0);

  await draw(true);
  expect(framesAfter(everythingAsks)).toBe(0);
  expect(host.querySelector(".zoom")?.hasAttribute("inert")).toBe(true);

  await draw(false);
  expect(asked.length).toBeGreaterThan(0);
  expect(host.querySelector(".zoom")?.hasAttribute("inert")).toBe(false);
});
