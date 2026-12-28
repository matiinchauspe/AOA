import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Call } from "../../model/talk";
import { freeEntryOpen, hasInputBox, hasPrompt, onSubmit, shows, ticked } from "./screen";

const screen = (name: string) => readFileSync(join(import.meta.dir, "fixtures/screens", `${name}.txt`), "utf8");
const call = (tool: string, input: Record<string, unknown>): Call => ({ id: "t1", tool, input });
const bash = (command: string) => call("Bash", { command, description: "Anything" });

const TOUCH = 'touch a.txt && sleep 25 && echo "listo ñ"';
const THREE_LINES = 'touch b.txt\n\necho "| uno │ dos"   &&   echo tres';
const WRAPPED =
  'echo "una línea larga que no entra en un panel angosto y se parte" && touch c.txt && echo otra-palabra-larguísima-sin-espacios-que-también-se-parte-en-dos';
const LONG_LINES = Array.from(
  { length: 60 },
  (_, i) => `line ${i + 1} of the long file, with "quotes", $HOME and \`ticks\` — ñandú, so it wraps past the width of a small terminal pane ${i + 1}`,
);
const LONG = ["cat > long.txt <<'EOF'", ...LONG_LINES, "EOF", 'echo "done | $(wc -l < long.txt)"'].join("\n");
const write = (content: string, file = "/demo/note.txt") => call("Write", { file_path: file, content });
const LIST = Array.from({ length: 60 }, (_, i) => (i === 4 ? "five" : i === 49 ? "fifty" : `row ${i + 1} of the list`));
const edit = (old_string: string, new_string: string, file = "/demo/note.txt") => call("Edit", { file_path: file, old_string, new_string });

describe("shows", () => {
  test.each([
    ["bash", bash(TOUCH)],
    ["multi", bash(THREE_LINES)],
    ["narrow", bash(WRAPPED)],
    ["cut", bash(LONG)],
    ["write", write("uno\ndos")],
    ["overwrite", write("cuatro\ncinco")],
    ["parts", write(LIST.join("\n"), "/demo/list.txt")],
    ["edit", edit("dos", "dos y medio\n  cuatro")],
    ["read", call("Read", { file_path: "/etc/hosts" })],
  ])("the prompt of %s is recognised as the call that opened it", (name, asked) => {
    expect(shows(screen(name), asked)).toBe(true);
    expect(shows(screen(name).trim(), asked)).toBe(true);
  });

  test.each([
    ["a command the one on screen begins with", "bash", bash("touch a.txt && sleep 25")],
    ["a command that begins with the one on screen", "bash", bash(`${TOUCH} --force`)],
    ["a long command with another ending", "cut", bash(`${LONG} && rm long.txt`)],
    ["the end of a command that is whole on screen", "bash", bash(`cd /demo && ${TOUCH}`)],
    ["another tool", "bash", write(TOUCH)],
    ["the same content for another file", "write", write("uno\ndos", "/demo/other.txt")],
    ["more content for the same file", "write", write("uno\ndos\ntres")],
    ["an overwrite that goes on", "overwrite", write("cuatro\ncinco\nseis")],
    ["an overwrite that starts before", "overwrite", write("tres\ncuatro\ncinco")],
    ["the content an overwrite takes away", "overwrite", write("uno\ndos\ntres")],
    ["an overwrite without one of its changes", "parts", write(LIST.with(49, "row 50 of the list").join("\n"), "/demo/list.txt")],
    ["the same overwrite of another file", "parts", write(LIST.join("\n"))],
    ["an edit that leaves something else", "edit", edit("dos", "dos y medio")],
    ["an edit of something else", "edit", edit("uno", "dos y medio\n  cuatro")],
    ["a file whose name goes on", "read", call("Read", { file_path: "/etc/host" })],
    ["a tool with nothing to compare", "read", call("Status", {})],
    ["a helper's prompt", "fetch", call("WebFetch", { url: "https://example.com/" })],
    ["a rejected call", "rejected", bash(THREE_LINES)],
    ["a call that already runs", "running", bash(TOUCH)],
  ])("%s is not what the screen asks", (_, name, asked) => {
    expect(shows(screen(name), asked)).toBe(false);
  });

  test("blank lines around a change, which the terminal trims to their number, do not hide an overwrite", () => {
    const blank = screen("parts").replace(/^( +4) .*$/m, "$1").replace(/^( +6) .*$/m, "$1");
    expect(shows(blank, write(LIST.with(3, "").with(5, "").join("\n"), "/demo/list.txt"))).toBe(true);
  });

  test("a prompt whose first option is no longer a plain yes is not answered", () => {
    expect(shows(screen("bash").replace("1. Yes", "1. Yes, and tell Claude what to do next"), bash(TOUCH))).toBe(false);
  });
});

const ask = (question: string, header: string, options: readonly (readonly [string, string])[], multiSelect = false) =>
  ({ question, header, multiSelect, options: options.map(([label, description]) => ({ label, description })) });
const questions = (...asked: ReturnType<typeof ask>[]) => call("AskUserQuestion", { questions: asked });
const GATE = [
  "Which color should the garden gate be? It faces the street, so the neighbours will see it every day of the year, and the paint must last through a wet winter.",
  "Gate",
  [
    ["Green (Recommended)", "Blends with the hedge, and hides the dirt that the rain throws up from the path, so it needs washing only once a year."],
    ["Ñandú blue", "Bright."],
    ["Leave it", "Bare wood; it costs nothing."],
  ],
] as const;
const FENCE = [["Pickets", "Low, white, and open enough for the cat to come and go as it likes."], ["Wire", "Cheap."], ["Hedge", "Slow to grow."], ["Wall", "Stone, and it lasts for ever."]] as const;
const SHED = ["Which tools should go in the shed?", "Shed", [["Rake", "For the leaves."], ["Spade", "For the beds."], ["Hose", "Twenty metres long."]]] as const;
const BEDS = ask(
  'Which of **these** goes in `beds.txt`?\n\n1. The list is _long_\n2. It uses `$HOME` and "quotes"',
  "Beds",
  [["`Beans`", "Uses **poles** — see `a.txt`."], ["Peas & leeks", "Fast  with two spaces."], ["Corn", "Tall."], ["Kale", "Hardy."]],
  true,
);
const WALL = ask("What should we plant by the wall?", "Wall", [["Roses", "Thorny."], ["Ivy", "Fast."]]);
const START = ask("When should we start?", "Start", [["Spring", "Mild weather."], ["Autumn", "Wet soil."]]);

describe("a question's screen", () => {
  test.each([
    ["question", questions(ask(...GATE))],
    ["question-narrow", questions(ask(...GATE))],
    ["question-cut", questions(ask("Which fence do you prefer?", "Fence", FENCE))],
    ["choices", questions(ask(...SHED, true))],
    ["choices-ticked", questions(ask(...SHED, true))],
    ["choices-markdown", questions(BEDS)],
  ])("%s is recognised as the call that opened it", (name, asked) => {
    expect(shows(screen(name), asked)).toBe(true);
  });

  test.each([
    ["another question with the same options", "question", questions(ask("Which color?", "Gate", GATE[2]))],
    ["the same question under another header", "question", questions(ask(GATE[0], "Door", GATE[2]))],
    ["the same options in another order", "question", questions(ask(GATE[0], "Gate", GATE[2].toReversed()))],
    ["one option more", "question", questions(ask(GATE[0], "Gate", [...GATE[2], ["Red", "Loud."]]))],
    ["one option more, out of sight", "question-cut", questions(ask("Which fence do you prefer?", "Fence", [...FENCE, ["Rope", "Thin."]]))],
    ["several choices where one is asked", "question", questions(ask(...GATE, true))],
    ["one choice where several are asked", "choices", questions(ask(...SHED))],
    ["a question whose free entry already has the keys", "question-free", questions(ask(...GATE))],
    ["choices about to be sent", "choices-submit", questions(ask(...SHED, true))],
    ["the first of several parts", "question-parts", questions(WALL, START)],
    ["the first part alone", "question-parts", questions(WALL)],
    ["the review of several parts", "question-review", questions(WALL, START)],
    ["another tool", "question", bash(GATE[0])],
    ["a permission", "bash", questions(ask(...GATE))],
    ["no prompt", "rejected", questions(ask(...GATE))],
  ])("%s is not answered", (_, name, asked) => {
    expect(shows(screen(name), asked)).toBe(false);
  });

  test("choices whose free entry was ticked and left empty are not answered", () => {
    expect(shows(screen("choices").replace("4. [ ]", "4. [✔]"), questions(ask(...SHED, true)))).toBe(false);
  });

  test("tells which options are ticked", () => {
    expect(["choices", "choices-ticked", "choices-submit", "choices-typed", "question"].map((name) => ticked(screen(name)))).toEqual([[], [1, 3], [1, 3], [3, 4], []]);
  });

  test("a text is typed only into an open and empty free entry, and Enter sends only from Submit", () => {
    const names = ["question", "question-cut", "question-free", "question-typed", "choices", "choices-submit", "choices-typed", "question-review", "bash", "rejected"];
    expect(names.filter((name) => freeEntryOpen(screen(name)))).toEqual(["question-free"]);
    expect(names.filter((name) => onSubmit(screen(name)))).toEqual(["choices-submit", "choices-typed"]);
  });

  test("is a prompt in every state, with no input box, even when its first option is out of sight", () => {
    const names = ["question", "question-cut", "question-free", "question-typed", "choices", "choices-submit", "choices-typed", "question-parts", "question-review"];
    expect(names.filter((name) => hasPrompt(screen(name)))).toEqual(names);
    expect(names.filter((name) => hasInputBox(screen(name)))).toEqual([]);
  });
});

test("a menu is a prompt whether or not its call can be told", () => {
  const prompts = ["bash", "cut", "narrow", "fetch", "rejected", "running"].filter((name) => hasPrompt(screen(name)));
  expect(prompts).toEqual(["bash", "cut", "narrow", "fetch"]);
});

test("the input box is there after a rejection and while a command runs, and never under a prompt", () => {
  const boxes = ["rejected", "running", "bash", "cut", "narrow", "fetch"].filter((name) => hasInputBox(screen(name)));
  expect(boxes).toEqual(["rejected", "running"]);
});
