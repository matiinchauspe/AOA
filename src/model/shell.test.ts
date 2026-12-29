import { describe, expect, test } from "bun:test";
import { shellDir, shellName, type ShellFacts } from "./shell";

const dirs = (...existing: string[]) => (path: string) => existing.includes(path);

const facts = (over: Partial<ShellFacts>): ShellFacts => ({ sessionRoots: [], isDir: () => true, isRepo: () => true, ...over });

describe("shellDir", () => {
  test("the sheet's path wins over a live session's repo and the projects folder", () => {
    const all = facts({ path: "/own/aldea", sessionRoots: ["/work/aldea"], projects: "/code", isDir: dirs("/own/aldea", "/work/aldea", "/code/aldea") });
    expect(shellDir("aldea", all)).toEqual({ cwd: "/own/aldea", from: "path" });
  });

  test("a live session's repo wins over the projects folder", () => {
    const all = facts({ sessionRoots: ["/work/aldea"], projects: "/code", isDir: dirs("/work/aldea", "/code/aldea") });
    expect(shellDir("aldea", all)).toEqual({ cwd: "/work/aldea", from: "session" });
  });

  test("with nothing above it, the projects folder answers", () => {
    expect(shellDir("aldea", facts({ projects: "/code", isDir: dirs("/code/aldea") }))).toEqual({ cwd: "/code/aldea", from: "convention" });
  });

  test("a rung naming a directory that does not exist does not answer", () => {
    const all = facts({ path: "/gone", sessionRoots: [undefined, "/also-gone", "/work/aldea"], projects: "/code", isDir: dirs("/work/aldea", "/code/aldea") });
    expect(shellDir("aldea", all)).toEqual({ cwd: "/work/aldea", from: "session" });
    expect(shellDir("aldea", facts({ path: "/gone", projects: "/code", isDir: dirs() }))).toEqual({ reason: "no-repo" });
  });

  test("a folder of the project's name that is no repo does not answer", () => {
    expect(shellDir("aldea", facts({ projects: "/code", isRepo: dirs("/code/other") }))).toEqual({ reason: "no-repo" });
  });

  test("nothing answering asks for the sheet's path, never a guess", () => {
    expect(shellDir("aldea", facts({}))).toEqual({ reason: "no-repo" });
  });

  test("a workshop keyed by a directory never joins it under the projects folder", () => {
    expect(shellDir("/elsewhere/tool", facts({ projects: "/code" }))).toEqual({ reason: "no-repo" });
  });
});

test("a shell's window is named after its workshop", () => {
  expect(shellName("aldea")).toBe("sh:aldea");
});
