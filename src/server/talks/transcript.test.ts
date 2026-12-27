import { afterEach, describe, expect, test } from "bun:test";
import { appendFileSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTalks, parseTalk } from "./transcript";

const FIXTURES = join(import.meta.dir, "fixtures");
const fixture = (name: string) => parseTalk(readFileSync(join(FIXTURES, `${name}.jsonl`), "utf8"));

describe("parseTalk", () => {
  test("a plain talk is what the human typed and the last thing the agent said before each reply", () => {
    expect(fixture("plain")).toEqual({
      ok: true,
      says: [
        { who: "you", text: "Read the port from the environment", at: "2026-12-27T10:00:00.000Z" },
        { who: "agent", text: "The port now comes from `DEMO_PORT`.", at: "2026-12-27T10:04:00.000Z" },
        { who: "you", text: "Now document it", at: "2026-12-27T10:06:00.000Z" },
        { who: "agent", text: "Documented in the README.", at: "2026-12-27T10:07:00.000Z" },
      ],
    });
  });

  test("a talk that closes with a question keeps it whole, and a slash command reads as it was typed", () => {
    expect(fixture("question")).toMatchObject({
      ok: true,
      says: [
        { who: "you", text: "/deploy the preview" },
        { who: "agent", text: "The preview is ready.\n\nShall I promote it to production?" },
      ],
    });
  });

  test("a file broken after its last readable message is unreadable: an older message must not pass for the closing one", () => {
    expect(fixture("malformed")).toEqual({ ok: false, reason: "unreadable" });
  });

  test("messages in a shape this reader does not know are unreadable, not an empty talk", () => {
    expect(fixture("reshaped")).toEqual({ ok: false, reason: "unreadable" });
  });

  test("a broken line the talk went on from is passed over", () => {
    const lines = readFileSync(join(FIXTURES, "question.jsonl"), "utf8").split("\n");
    expect(parseTalk(["{broken", ...lines].join("\n"))).toMatchObject({ ok: true });
  });

  test("a last line still being written is not a broken file", () => {
    expect(parseTalk(`${readFileSync(join(FIXTURES, "plain.jsonl"), "utf8")}{"type":"assist`)).toMatchObject({ ok: true });
  });

  test("a session that has said nothing yet is an empty talk", () => {
    expect(parseTalk('{"type":"mode","mode":"default"}\n')).toEqual({ ok: true, says: [] });
  });
});

describe("createTalks", () => {
  const made: string[] = [];
  afterEach(() => {
    while (made.length) rmSync(made.pop()!, { recursive: true, force: true });
  });
  function folder(...sessions: [id: string, fixture: string][]) {
    const root = mkdtempSync(join(tmpdir(), "aldea-talks-"));
    made.push(root);
    mkdirSync(join(root, "-demo-aldea"));
    for (const [id, name] of sessions) copyFileSync(join(FIXTURES, `${name}.jsonl`), join(root, "-demo-aldea", `${id}.jsonl`));
    return root;
  }

  test("finds a session's talk in whichever directory of the folder holds it", () => {
    expect(createTalks(folder(["s1", "question"])).read("s1")).toMatchObject({ ok: true });
  });

  test("a session with no file, a folder that is not there, and no folder at all are missing talks", () => {
    expect(createTalks(folder()).read("s1")).toEqual({ ok: false, reason: "missing" });
    expect(createTalks("/nowhere/at/all").read("s1")).toEqual({ ok: false, reason: "missing" });
    expect(createTalks(undefined).read("s1")).toEqual({ ok: false, reason: "missing" });
  });

  test("an id that is a path never leaves the folder", () => {
    const root = folder();
    writeFileSync(join(root, "outside.jsonl"), readFileSync(join(FIXTURES, "plain.jsonl")));
    expect(createTalks(root).read("../outside")).toEqual({ ok: false, reason: "missing" });
  });

  test("what was appended since the last read shows on the next one", () => {
    const root = folder(["s1", "question"]);
    const talks = createTalks(root);
    talks.read("s1");
    appendFileSync(join(root, "-demo-aldea", "s1.jsonl"), `${JSON.stringify({ type: "user", message: { content: "yes" } })}\n`);
    const talk = talks.read("s1");
    expect(talk.ok && talk.says.at(-1)).toEqual({ who: "you", text: "yes" });
  });

  test("a long turn is read back as far as the request that opened it", () => {
    const root = folder(["s1", "question"]);
    const step = JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Bash", input: { command: "x".repeat(900) } }] } });
    appendFileSync(join(root, "-demo-aldea", "s1.jsonl"), `${step}\n`.repeat(60));
    expect(createTalks(root, 4096).read("s1")).toMatchObject({ ok: true, says: [{ who: "you", text: "/deploy the preview" }, { who: "agent" }] });
  });
});
