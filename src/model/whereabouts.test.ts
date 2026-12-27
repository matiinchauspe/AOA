import { expect, test } from "bun:test";
import type { TerminalWindow } from "../terminal/host";
import { whereabouts } from "./whereabouts";

const window = (id: string, socket: string, ...panes: string[]): TerminalWindow => ({ id, name: "forja", command: "claude", path: "/code/forja", tmux: { socket, panes } });
const windows = [window("@1", "/s/aldea", "%1"), window("@2", "/s/aldea", "%2", "%3")];

test("a session runs here only when its own pane, on its own socket, is in one of aldea's windows", () => {
  expect(whereabouts({ tmux: { pane: "%3", socket: "/s/aldea" } }, windows)).toEqual({ runs: "here", window: "@2", pane: "%3" });
  expect(whereabouts({ tmux: { pane: "%3", socket: "/s/default" } }, windows)).toEqual({ runs: "outside" });
  expect(whereabouts({ tmux: { pane: "%9", socket: "/s/aldea" } }, windows)).toEqual({ runs: "outside" });
});

test("with no pane, it runs outside only when Tenaza knows the terminal", () => {
  expect(whereabouts({ outsideTmux: true }, windows)).toEqual({ runs: "outside" });
  expect(whereabouts({}, windows)).toEqual({ runs: "unknown" });
});
