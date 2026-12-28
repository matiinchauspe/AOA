import { expect, test } from "bun:test";
import { questionOf } from "./question";

const call = (input: Record<string, unknown>, tool = "AskUserQuestion") => ({ id: "t1", tool, input });
const options = [{ label: "Green", description: "Like the hedge." }, { label: "Blue" }];

test("a question carries its parts, their options, and whether several can be chosen", () => {
  const questions = [{ question: "Which colour?", header: "Gate", options, multiSelect: false }, { question: "What else?", header: "Shed", options, multiSelect: true }];
  expect(questionOf(call({ questions }))).toEqual({
    call: "t1",
    parts: [
      { question: "Which colour?", header: "Gate", many: false, options },
      { question: "What else?", header: "Shed", many: true, options },
    ],
  });
});

test("another tool, or a question of another shape, is none", () => {
  expect(questionOf(call({ questions: [{ question: "?", header: "A", options }] }, "Bash"))).toBeUndefined();
  for (const questions of [undefined, "?", [], [null], [{ question: "?", header: "A" }], [{ question: "?", header: "A", options: ["Green"] }], [{ header: "A", options }]])
    expect(questionOf(call({ questions }))).toBeUndefined();
});
