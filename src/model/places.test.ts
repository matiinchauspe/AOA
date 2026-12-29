import { describe, expect, test } from "bun:test";
import { placed, projectAt, type PlaceFacts } from "./places";

const REPOS = ["/home/me/code/aldea", "/home/me/code/group/veloce", "/elsewhere/horno"];

const FACTS: PlaceFacts = {
  yunque: ["/home/me/.yun", "/private/me/.yun"],
  projects: ["/home/me/code"],
  named: new Map([["/home/me/code/old-name", "forja"], ["/elsewhere/tool", "torno"], ["/elsewhere/tool/inner", "buril"]]),
  isRepo: (path) => REPOS.includes(path),
  isProject: (name) => ["aldea", "horno"].includes(name),
};

describe("the project a folder belongs to", () => {
  test("a clone in the projects folder, and anything inside it, is its project's", () => {
    expect(projectAt("/home/me/code/aldea", FACTS)).toBe("aldea");
    expect(projectAt("/home/me/code/aldea/src/a.ts", FACTS)).toBe("aldea");
  });

  test("a worktree or an artifact in Yunque's home is of the project it is filed under, however deep, under any spelling", () => {
    expect(projectAt("/home/me/.yun/worktrees/aldea/aw/v6/18-08", FACTS)).toBe("aldea");
    expect(projectAt("/private/me/.yun/worktrees/aldea/fix-x", FACTS)).toBe("aldea");
    expect(projectAt("/home/me/.yun/artifacts/horno/v1/spec.md", FACTS)).toBe("horno");
  });

  test("a folder the sheet names is that table's, whatever the folder is called", () => {
    expect(projectAt("/home/me/code/old-name/README.md", FACTS)).toBe("forja");
    expect(projectAt("/elsewhere/tool", FACTS)).toBe("torno");
    expect(projectAt("/elsewhere/tool-two", FACTS)).toBeUndefined();
  });

  test("of two folders the sheet names, one inside the other, the deepest wins", () => {
    expect(projectAt("/elsewhere/tool/inner/a.ts", FACTS)).toBe("buril");
    expect(projectAt("/elsewhere/tool/other/a.ts", FACTS)).toBe("torno");
  });

  test("a folder that only groups repos is no project: a repo inside it goes by its own name", () => {
    expect(projectAt("/home/me/code/group/veloce", FACTS)).toBe("veloce");
    expect(projectAt("/home/me/code/group/veloce/src/a.ts", FACTS)).toBe("veloce");
    expect(projectAt("/home/me/code/group", FACTS)).toBeUndefined();
    expect(projectAt("/home/me/code/group/notes.md", FACTS)).toBeUndefined();
  });

  test("a repo anywhere else is of the project it is called like, and a plain folder is not", () => {
    expect(projectAt("/elsewhere/horno", FACTS)).toBe("horno");
    expect(projectAt("/elsewhere/horno/src", FACTS)).toBeUndefined();
    expect(projectAt("/elsewhere/aldea", FACTS)).toBeUndefined();
  });

  test("anywhere else is nobody's, the projects folder and Yunque's home included", () => {
    for (const path of ["/home/me/code", "/home/me/.yun", "/home/me/.yun/worktrees", "/home/me/.yun/handoffs/x.md", "/home/me/Downloads", "/home/me/codes/aldea"]) expect(projectAt(path, FACTS)).toBeUndefined();
  });
});

test("a board's unlabelled sessions take their project and keep their folder; labels and folders of nobody stay as they came", () => {
  const sessions = [{ id: "clone", project: "/home/me/code/aldea" }, { id: "label", project: "aldea" }, { id: "nobody", project: "/elsewhere/aldea" }];
  expect(placed({ sessions }, FACTS).sessions).toEqual([{ id: "clone", project: "aldea", dir: "/home/me/code/aldea" }, sessions[1]!, sessions[2]!]);
});
