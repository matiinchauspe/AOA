import { describe, expect, test } from "bun:test";
import { homeOf, type HomeFacts } from "./home";

const CODE = "/home/me/code";
const YUN = "/home/me/.yun";
const REPOS = [`${CODE}/aldea`, `${CODE}/forja`, `${CODE}/harness`, "/elsewhere/horno"];
const FACTS: HomeFacts = {
  projects: ["aldea", "forja", "yunque"],
  places: { yunque: [YUN], projects: [CODE], named: new Map([[`${CODE}/harness`, "yunque"]]), isRepo: (path) => REPOS.includes(path), isProject: () => false },
};
const touched = (...paths: string[]) => new Map(paths.map((path) => [path, 1]));

describe("the project of a session", () => {
  test("a label is taken as it comes, even for a project with no clone", () => {
    expect(homeOf("aldea", FACTS)).toEqual({ project: "aldea" });
    expect(homeOf("telar", FACTS)).toEqual({ project: "telar" });
  });

  test("one opened inside a repo reads as its project, never as its path", () => {
    expect(homeOf(`${CODE}/forja`, FACTS)).toEqual({ project: "forja" });
    expect(homeOf(`${YUN}/worktrees/forja/v2/01-ab`, FACTS)).toEqual({ project: "forja" });
    expect(homeOf(`${CODE}/harness`, FACTS)).toEqual({ project: "yunque" });
    expect(homeOf("/elsewhere/horno", FACTS)).toEqual({ project: "horno" });
  });

  test("one opened in no repo is the project whose paths it touches most, marked as deduced", () => {
    const paths = new Map([
      [`${CODE}/forja/README.md`, 1],
      [`${YUN}/worktrees/aldea/v8/src/app.ts`, 2],
      [`${YUN}/artifacts/aldea/v8/spec.md`, 1],
    ]);
    expect(homeOf(CODE, FACTS, paths)).toEqual({ project: "aldea", deduced: true });
    expect(homeOf("/home/me/Downloads", FACTS, paths)).toEqual({ project: "aldea", deduced: true });
  });

  test("on a tie the first project it touched wins, so the answer does not flicker", () => {
    expect(homeOf(CODE, FACTS, touched("forja/a.ts", "aldea/a.ts"))).toEqual({ project: "forja", deduced: true });
  });

  test("with nothing to tell it by there is no project, and no path", () => {
    expect(homeOf(CODE, FACTS)).toEqual({});
    expect(homeOf(CODE, FACTS, touched("/tmp/notes.md", "unknown/a.ts", `${YUN}/handoffs/x.md`))).toEqual({});
    expect(homeOf(`${CODE}/not-a-repo`, FACTS)).toEqual({});
    expect(homeOf("(sin proyecto)", FACTS, touched("/tmp/notes.md", "aldea/a.ts"))).toEqual({});
  });

  test("a relative path is read from the folder the session was opened in", () => {
    expect(homeOf(CODE, FACTS, touched("aldea/a.ts"))).toEqual({ project: "aldea", deduced: true });
    expect(homeOf("/home/me/Downloads", FACTS, touched("aldea/a.ts"))).toEqual({});
  });
});
