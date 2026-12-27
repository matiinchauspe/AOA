import { describe, expect, test } from "bun:test";
import { parseBoard } from "./board";

describe("parseBoard", () => {
  test("a session in tmux keeps its pane and socket", () => {
    const tmux = { pane: "%11", socket: "/private/tmp/tmux-501/default" };
    expect(parseBoard({ sessions: [{ id: "a", project: "/w", tmux }] })?.sessions[0]?.tmux).toEqual(tmux);
  });

  test("a session is outside tmux only when Tenaza knows the terminal it runs in", () => {
    const outside = (fields: object) => parseBoard({ sessions: [{ id: "a", project: "/w", ...fields }] })?.sessions[0]?.outsideTmux;
    expect(outside({ terminalReach: "exact", terminalAppLabel: "Orca" })).toBe(true);
    expect(outside({ terminalReach: "app", terminalAppLabel: "Terminal" })).toBe(true);
    expect(outside({ terminalReach: "unknown" })).toBeUndefined();
    expect(outside({})).toBeUndefined();
    expect(outside({ terminalReach: "app", terminalAppLabel: "tmux" })).toBeUndefined();
    expect(outside({ terminalReach: "exact", terminalAppLabel: "tmux", tmux: { pane: "%1", socket: "/s" } })).toBeUndefined();
  });

  test("a session outside tmux is kept, with no pane", () => {
    const [session] = parseBoard({ sessions: [{ id: "a", project: "/w" }] })!.sessions;
    expect(session).toMatchObject({ id: "a", project: "/w" });
    expect(session?.tmux).toBeUndefined();
  });

  test("a pane without its socket is no pane, since its id means nothing on its own", () => {
    const [session] = parseBoard({ sessions: [{ id: "a", project: "/w", tmux: { pane: "%11" } }] })!.sessions;
    expect(session).toMatchObject({ id: "a" });
    expect(session?.tmux).toBeUndefined();
  });

  test("Claude Code's idle notice is a turn that ended, not a prompt", () => {
    const waits = (fields: object) => {
      const { turnWait, nativeWait } = parseBoard({ sessions: [{ id: "a", project: "/w", ...fields }] })!.sessions[0]!;
      return { turnWait, nativeWait };
    };
    expect(waits({ nativeWait: { kind: "idle_prompt", since: "s1" } })).toEqual({ turnWait: { since: "s1" }, nativeWait: undefined });
    expect(waits({ nativeWait: { kind: "permission_prompt", since: "s1" } })).toEqual({ turnWait: undefined, nativeWait: { since: "s1" } });
  });
});
