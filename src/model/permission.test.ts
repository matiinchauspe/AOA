import { expect, test } from "bun:test";
import { permissionOf } from "./permission";

test("a permission carries everything its call does, with a shell command apart", () => {
  expect(permissionOf({ id: "t1", tool: "Bash", input: { command: "rm a.txt", run_in_background: true } })).toEqual({
    call: "t1",
    tool: "Bash",
    command: "rm a.txt",
    details: [{ name: "run_in_background", text: "true" }],
  });
  expect(permissionOf({ id: "t2", tool: "Write", input: { file_path: "/a", content: "uno\ndos" } })).toEqual({
    call: "t2",
    tool: "Write",
    details: [
      { name: "file_path", text: "/a" },
      { name: "content", text: "uno\ndos" },
    ],
  });
});

test("a question and a plan are no permission", () => {
  expect(["AskUserQuestion", "ExitPlanMode"].map((tool) => permissionOf({ id: "t1", tool, input: {} }))).toEqual([undefined, undefined]);
});
