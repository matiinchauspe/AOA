import { describe, expect, test } from "bun:test";
import type { TerminalWindow } from "./host";
import { linkFor } from "./link";

const win = (id: string, path: string): TerminalWindow => ({ id, name: id, command: "claude", path });

const SERVER = "/private/tmp/tmux-501/default";
const paned = (id: string, path: string, panes: string[], socket = SERVER, name = id): TerminalWindow => ({
  id,
  name,
  command: "claude",
  path,
  tmux: { socket, panes },
});

describe("linkFor by pane", () => {
  const first = paned("@1", "/work", ["%1"]);
  const second = paned("@2", "/work", ["%2", "%3"]);

  test("two agents in one directory each open the window holding their own pane", () => {
    expect(linkFor("/work", [first, second], [], { tmux: { pane: "%1", socket: SERVER } })).toEqual({ window: first, pane: "%1" });
    expect(linkFor("/work", [first, second], [], { tmux: { pane: "%3", socket: SERVER } })).toEqual({ window: second, pane: "%3" });
  });

  test("a pane on another tmux server is elsewhere, even when its id is one of aldea's", () => {
    expect(linkFor("/work", [first, second], [], { tmux: { pane: "%1", socket: "/private/tmp/tmux-501/other" } })).toEqual({ reason: "elsewhere" });
  });

  test("a pane in another session of aldea's server is elsewhere", () => {
    const away = paned("@9", "/work", ["%9"]);
    expect(linkFor("/work", [first], [away], { tmux: { pane: "%9", socket: SERVER } })).toEqual({ reason: "elsewhere" });
  });

  test("a pane is never matched to a shell, though the shell is the pane's window", () => {
    const shell = paned("@4", "/work", ["%4"], SERVER, "sh:reservee");
    expect(linkFor("/work", [shell], [], { tmux: { pane: "%4", socket: SERVER } })).toEqual({ reason: "elsewhere" });
  });

  test("a window whose host reports no panes is never matched by pane", () => {
    expect(linkFor("/work", [win("@1", "/work")], [], { tmux: { pane: "%1", socket: SERVER } })).toEqual({ reason: "elsewhere" });
  });
});

describe("linkFor for an agent that reports no pane", () => {
  const taken = paned("@1", "/work", ["%1"]);
  const others = [{ pane: "%1", socket: SERVER }];

  test("a window whose panes are other agents' is not its own, in aldea's session or elsewhere", () => {
    expect(linkFor("/work", [taken], [], {}, others)).toEqual({ reason: "outside-tmux" });
    expect(linkFor("/work", [], [taken], {}, others)).toEqual({ reason: "outside-tmux" });
    const free = paned("@2", "/work", ["%2"]);
    expect(linkFor("/work", [taken, free], [], {}, others)).toEqual({ window: free });
  });

  test("one known to run outside tmux has no terminal, whatever window shares its directory", () => {
    const starting = paned("@5", "/work", ["%5"]);
    expect(linkFor("/work", [starting], [starting], { outsideTmux: true })).toEqual({ reason: "outside-tmux" });
  });

  test("the same pane id on another tmux server is not that agent's", () => {
    expect(linkFor("/work", [taken], [], {}, [{ pane: "%1", socket: "/other" }])).toEqual({ window: taken });
  });

  test("a window split into panes is ambiguous, even with one left over by the other agents", () => {
    const split = paned("@3", "/work", ["%1", "%4"]);
    expect(linkFor("/work", [split], [])).toEqual({ reason: "ambiguous" });
    expect(linkFor("/work", [split], [], {}, others)).toEqual({ reason: "ambiguous" });
  });
});

describe("linkFor", () => {
  test("a shell is never the directory's window", () => {
    const shell = { ...win("@3", "/work/reservee"), name: "sh:reservee" };
    const mine = win("@1", "/work/reservee");
    expect(linkFor("/work/reservee", [shell, mine], [])).toEqual({ window: mine });
    expect(linkFor("/work/reservee", [shell], [])).toEqual({ reason: "outside-tmux" });
  });

  test("exactly one window in aldea's session is the apprentice's terminal", () => {
    const mine = win("@1", "/work/reservee");
    expect(linkFor("/work/reservee", [mine, win("@2", "/work/rudy")], [])).toEqual({ window: mine });
  });

  test("a window in a subdirectory still belongs to the project", () => {
    const mine = win("@1", "/work/reservee/api");
    expect(linkFor("/work/reservee", [mine], [])).toEqual({ window: mine });
  });

  test("a sibling directory that merely shares a prefix is not the project", () => {
    expect(linkFor("/work/res", [win("@1", "/work/reservee")], [])).toEqual({ reason: "outside-tmux" });
  });

  test("two windows sharing the directory are ambiguous, never guessed", () => {
    const windows = [win("@1", "/work/reservee"), win("@2", "/work/reservee/api")];
    expect(linkFor("/work/reservee", windows, [])).toEqual({ reason: "ambiguous" });
  });

  test("a window only in another tmux session is elsewhere", () => {
    expect(linkFor("/work/reservee", [win("@1", "/work/rudy")], [win("@9", "/work/reservee")])).toEqual({ reason: "elsewhere" });
  });

  test("no window anywhere on the tmux server is outside tmux", () => {
    expect(linkFor("/work/reservee", [win("@1", "/work/rudy")], [win("@9", "/work/diez")])).toEqual({ reason: "outside-tmux" });
  });

  test("ambiguity inside aldea's session wins over a window elsewhere", () => {
    const windows = [win("@1", "/work/reservee"), win("@2", "/work/reservee")];
    expect(linkFor("/work/reservee", windows, [win("@9", "/work/reservee")])).toEqual({ reason: "ambiguous" });
  });
});
