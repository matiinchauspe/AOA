import { describe, expect, test } from "bun:test";
import { homeOf, type HomeFacts } from "./home";

const WS = "/home/me/ws";
const FACTS: HomeFacts = { projects: ["aldea", "forja", "yunque"], workspaces: [WS], isRepo: (path) => path === "/code/horno" };
const touched = (...paths: string[]) => new Map(paths.map((path) => [path, 1]));

describe("the project of a session", () => {
  test("a label is taken as it comes, even for a project that is not synced", () => {
    expect(homeOf("aldea", FACTS)).toEqual({ project: "aldea" });
    expect(homeOf("telar", FACTS)).toEqual({ project: "telar" });
  });

  test("one opened inside a repo reads as the repo's folder, never as its path", () => {
    expect(homeOf(`${WS}/repos/forja`, FACTS)).toEqual({ project: "forja" });
    expect(homeOf(`${WS}/.worktrees/forja/v2/01-ab`, FACTS)).toEqual({ project: "forja" });
    expect(homeOf("/code/horno", FACTS)).toEqual({ project: "horno" });
  });

  test("one opened at the workspace root is the project whose paths it touches most, marked as deduced", () => {
    const paths = new Map([
      [`${WS}/repos/forja/README.md`, 1],
      [`${WS}/.worktrees/aldea/v8/src/app.ts`, 3],
      [".yun/artifacts/aldea/v8/spec.md", 1],
    ]);
    expect(homeOf(WS, FACTS, paths)).toEqual({ project: "aldea", deduced: true });
  });

  test("on a tie the first project it touched wins, so the answer does not flicker", () => {
    expect(homeOf(WS, FACTS, touched("repos/forja/a.ts", "repos/aldea/a.ts"))).toEqual({ project: "forja", deduced: true });
  });

  test("the harness's own files count only when it touches no other project, since every session reads them", () => {
    const harness = [`${WS}/AGENTS.md`, `${WS}/skills/yun-tdd/SKILL.md`];
    expect(homeOf(WS, FACTS, touched(...harness, "repos/aldea/a.ts"))).toEqual({ project: "aldea", deduced: true });
    expect(homeOf(WS, FACTS, touched(...harness))).toEqual({ project: "yunque", deduced: true });
  });

  test("with nothing to tell it by there is no project, and no path", () => {
    expect(homeOf(WS, FACTS)).toEqual({});
    expect(homeOf(WS, FACTS, touched("/tmp/notes.md", "src/app.ts", "repos/unknown/a.ts", `${WS}/.yun/handoffs/x.md`))).toEqual({});
    expect(homeOf("(sin proyecto)", FACTS, touched("/tmp/notes.md"))).toEqual({});
    expect(homeOf("/home/me/Downloads", FACTS)).toEqual({});
  });

  test("a relative path tells nothing when the session was not opened at the workspace root", () => {
    expect(homeOf("/home/me/Downloads", FACTS, touched("repos/aldea/a.ts"))).toEqual({});
    expect(homeOf("/home/me/Downloads", FACTS, touched(`${WS}/repos/aldea/a.ts`))).toEqual({ project: "aldea", deduced: true });
  });

  test("the workspace's real path counts as the workspace too", () => {
    expect(homeOf("/private/ws", { ...FACTS, workspaces: ["/ws", "/private/ws"] }, touched("/ws/repos/aldea/a.ts"))).toEqual({ project: "aldea", deduced: true });
  });
});
