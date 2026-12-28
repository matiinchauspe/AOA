import { afterEach, describe, expect, test } from "bun:test";
import { appendFileSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TalkPage } from "../../model/talk";
import { workPrompt } from "../apprentice";
import { createTalks, parseTalk } from "./transcript";

const FIXTURES = join(import.meta.dir, "fixtures");
const jsonl = (name: string) => readFileSync(join(FIXTURES, `${name}.jsonl`), "utf8");
const fixture = (name: string) => parseTalk(jsonl(name));

describe("parseTalk", () => {
  test("a plain talk is everything the human typed and the agent said, and nothing the harness wrote", () => {
    expect(fixture("plain")).toMatchObject({
      ok: true,
      says: [
        { who: "you", text: "Read the port from the environment", at: "2026-12-27T10:00:00.000Z" },
        { who: "agent", text: "Looking for where the port is set.", at: "2026-12-27T10:01:00.000Z" },
        { who: "agent", text: "The port now comes from `DEMO_PORT`.", at: "2026-12-27T10:04:00.000Z" },
        { who: "you", text: "Now document it", at: "2026-12-27T10:06:00.000Z" },
        { who: "agent", text: "Documented in the README.", at: "2026-12-27T10:07:00.000Z" },
      ],
    });
  });

  test("what the agent did between two messages is counted: files once each, failed edits not at all", () => {
    const talk = fixture("steps");
    expect(talk.ok && talk.says.map((say) => say.steps)).toEqual([
      undefined,
      undefined,
      { edited: 2, ran: 2, read: 1, searched: 1, delegated: 1, other: 1 },
      undefined,
      undefined,
    ]);
    expect(talk).toMatchObject({ ok: true, doing: { edited: 1 } });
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

  test("an agent started with his message opens with his words alone", () => {
    const text = "arreglá el <b>título</b>\n\n  - y el menú";
    const says = (work: Parameters<typeof workPrompt>[0]) => {
      const talk = parseTalk(`${JSON.stringify({ type: "user", message: { role: "user", content: workPrompt(work) } })}\n`);
      return talk.ok && talk.says.map((say) => say.text);
    };
    expect(says({ text, where: { project: "telar", folder: "telar" } })).toEqual([text]);
    expect(says({ text, think: true })).toEqual([text]);
  });

  test("what is done leaves out a call that waits, and a refused command never ran", () => {
    const refusal = { type: "tool_result", tool_use_id: "t2", is_error: true, content: "The user doesn't want to proceed with this tool use. The tool use was rejected" };
    const failure = { ...refusal, content: "Exit code 1" };
    const result = (part: object) => `${jsonl("permission")}${JSON.stringify({ type: "user", message: { role: "user", content: [part] } })}\n`;
    expect(parseTalk(jsonl("permission"))).toMatchObject({ doing: { read: 1, ran: 1 }, done: { read: 1 } });
    expect(parseTalk(result(refusal))).toMatchObject({ doing: { read: 1 } });
    expect(parseTalk(result(refusal))).not.toHaveProperty("doing.ran");
    expect(parseTalk(result(failure))).toMatchObject({ doing: { read: 1, ran: 1 } });
    expect(parseTalk(result(failure))).not.toHaveProperty("done");
  });

  test("a call is pending with its whole input until it starts or has its result", () => {
    const pending = (text: string) => {
      const talk = parseTalk(text);
      return talk.ok ? talk.pending : talk;
    };
    const call = {
      id: "t2",
      tool: "Bash",
      input: { command: 'touch a.txt && sleep 25 && echo "listo ñ"', description: "Touch a.txt, wait 25 seconds, then print the message" },
    };
    const text = jsonl("permission");
    const started = `${JSON.stringify({ type: "call-started", toolUseId: "t2", name: "Bash", input: call.input })}\n`;
    expect(pending(text)).toEqual([call]);
    expect(pending(text + started)).toBeUndefined();
    expect(pending(started + text)).toBeUndefined();
    expect(pending(`${text}${JSON.stringify({ type: "user", message: { role: "user", content: "Do something else" } })}\n`)).toBeUndefined();
    expect(pending(jsonl("ask"))).toMatchObject([{ tool: "AskUserQuestion" }]);
  });

  test("a message written while the agent works is queued until taken, in the middle of its turn or at the end", () => {
    const lines = readFileSync(join(FIXTURES, "queued.jsonl"), "utf8").trimEnd().split("\n");
    const upTo = (line: number) => {
      const talk = parseTalk(`${lines.slice(0, line).join("\n")}\n`);
      return talk.ok && { his: talk.says.filter((say) => say.who === "you").map((say) => say.text), queued: talk.queued };
    };
    const at = (words: string) => lines.findIndex((line) => line.includes(words)) + 1;
    expect(upTo(at("Lint it too"))).toEqual({ his: ["Run the checks"], queued: ["Lint it too"] });
    expect(upTo(at("queued_command"))).toEqual({ his: ["Run the checks", "Lint it too"], queued: undefined });
    expect(upTo(at("Never mind"))).toMatchObject({ queued: ["Then push\nthe branch", "Never mind this one"] });
    expect(upTo(at("popAll"))).toMatchObject({ queued: ["Then push\nthe branch"] });
    expect(upTo(lines.length)).toEqual({ his: ["Run the checks", "Lint it too", "Then push\nthe branch"], queued: ["And open the pull request"] });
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

  describe("the paths a session touched", () => {
    const used = (name: string, input: object) => `${JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id: `${name}-1`, name, input }] } })}\n`;

    function touched(text: string) {
      const root = folder();
      writeFileSync(join(root, "-demo-aldea", "s1.jsonl"), text);
      return Object.fromEntries(createTalks(root).touched("s1"));
    }

    test("come from its file tools and its commands, counted once a call", () => {
      expect(
        touched(
          used("Read", { file_path: "/ws/a.ts" }) +
            used("Edit", { file_path: "/ws/a.ts", new_string: "from repos/other/b.ts" }) +
            used("Grep", { pattern: "x/y", path: "repos/aldea" }) +
            used("NotebookEdit", { notebook_path: "/ws/n.ipynb" }) +
            used("Bash", { command: `cd "/ws/repos/aldea" && bun test src/a.test.ts src/a.test.ts | tail -3` }),
        ),
      ).toEqual({ "/ws/a.ts": 2, "repos/aldea": 1, "/ws/n.ipynb": 1, "/ws/repos/aldea": 1, "src/a.test.ts": 1 });
    });

    test("are none for a talk that is missing", () => {
      expect(createTalks(folder()).touched("s1").size).toBe(0);
    });
  });

  test("finds a session's talk in whichever directory of the folder holds it", () => {
    expect(createTalks(folder(["s1", "question"])).read("s1")).toMatchObject({ ok: true });
  });

  test("its end is a place no message said so far has, and every later one does", () => {
    const root = folder(["s1", "question"]);
    const talks = createTalks(root);
    const end = talks.end("s1");
    appendFileSync(join(root, "-demo-aldea", "s1.jsonl"), '{"type":"user","message":{"content":"And then?"}}\n');
    const talk = talks.read("s1");
    expect(talk.ok && talk.says.filter((say) => say.pos >= end).map((say) => say.text)).toEqual(["And then?"]);
    expect([talks.end("nobody"), createTalks("/nowhere/at/all").end("s1"), createTalks(undefined).end("s1")]).toEqual([0, 0, 0]);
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
    expect(talk.ok && talk.says.at(-1)).toMatchObject({ who: "you", text: "yes" });
  });

  test("a long turn is read back as far as the request that opened it", () => {
    const root = folder(["s1", "question"]);
    const step = JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Bash", input: { command: "x".repeat(900) } }] } });
    appendFileSync(join(root, "-demo-aldea", "s1.jsonl"), `${step}\n`.repeat(60));
    expect(createTalks(root, 4096).read("s1")).toMatchObject({ ok: true, says: [{ who: "you", text: "/deploy the preview" }, { who: "agent" }] });
  });

  const file = (root: string) => join(root, "-demo-aldea", "s1.jsonl");
  const line = (type: "user" | "assistant", text: string) => `${JSON.stringify({ type, message: { content: type === "user" ? text : [{ type: "text", text }] } })}\n`;
  const texts = (thread: TalkPage) => (thread.ok ? thread.says.map((say) => say.text) : thread.reason);
  function long() {
    const root = folder(["s1", "plain"]);
    for (let i = 1; i <= 40; i++) appendFileSync(file(root), line("user", `request ${i}`) + line("assistant", `${"x".repeat(400)} ${i}`) + line("assistant", `done ${i}`));
    return root;
  }

  test("a long talk read only near its end says that part of it is missing", () => {
    const root = long();
    expect(createTalks(root, 4096).read("s1")).toMatchObject({ ok: true, partial: true });
    expect(createTalks(root).read("s1")).not.toHaveProperty("partial");
    expect(createTalks(root, 4096).thread("s1")).not.toHaveProperty("partial");
  });

  test("a thread opens on his last request and says that there is more before it", () => {
    const thread = createTalks(long(), 4096).thread("s1");
    expect(texts(thread)).toEqual(["request 40", expect.stringContaining("x 40"), "done 40"]);
    expect(thread).toMatchObject({ ok: true, older: true });
  });

  test("the whole thread reaches the first message of the session", () => {
    const thread = createTalks(long(), 4096).thread("s1", { whole: true });
    expect(texts(thread)).toHaveLength(5 + 120);
    expect(thread).toMatchObject({ ok: true, older: false });
    expect(texts(thread)[0]).toBe("Read the port from the environment");
  });

  test("a place past the end of the file answers nothing, and the next read still works", () => {
    const talks = createTalks(long(), 4096);
    expect(texts(talks.thread("s1", { after: 9_999_999 }))).toEqual([]);
    expect(talks.read("s1")).toMatchObject({ ok: true });
    expect(texts(talks.thread("s1"))).toHaveLength(3);
  });

  test("a thread with nothing before his last request says so", () => {
    expect(createTalks(folder(["s1", "question"])).thread("s1")).toMatchObject({ ok: true, older: false });
  });

  test("a message keeps its place however far back the talk was read", () => {
    const root = long();
    const [near, whole] = [createTalks(root, 4096).thread("s1"), createTalks(root, 4096).thread("s1", { whole: true })];
    if (!near.ok || !whole.ok) throw new Error("unread");
    expect(whole.says.slice(-3).map((say) => say.pos)).toEqual(near.says.map((say) => say.pos));
  });

  test("only what came after a place is answered, and the bytes already read are not read again", () => {
    const root = long();
    const talks = createTalks(root, 4096);
    const opened = talks.thread("s1");
    const after = opened.ok ? opened.says.at(-1)!.pos : 0;
    expect(texts(talks.thread("s1", { after }))).toEqual([]);
    const size = statSync(file(root)).size;
    writeFileSync(file(root), Buffer.concat([Buffer.alloc(size, "?"), Buffer.from(line("assistant", "one more ñ"))]));
    expect(texts(talks.thread("s1", { after }))).toEqual(["one more ñ"]);
  });

  test("a place further back than what was read is still answered in full", () => {
    const root = long();
    const whole = createTalks(root).thread("s1", { whole: true });
    const after = whole.ok ? whole.says[0]!.pos : 0;
    expect(texts(createTalks(root, 4096).thread("s1", { after }))).toHaveLength(124);
  });

  test("a message caught half-written shows once it is complete", () => {
    const root = folder(["s1", "question"]);
    const talks = createTalks(root);
    const row = Buffer.from(line("user", "mañana"));
    const cut = row.indexOf("ñ") + 1;
    appendFileSync(file(root), row.subarray(0, cut));
    expect(texts(talks.thread("s1"))).toEqual(["/deploy the preview", expect.any(String)]);
    appendFileSync(file(root), row.subarray(cut));
    expect(texts(talks.thread("s1"))).toEqual(["mañana"]);
  });

  test("a file that got shorter is read anew", () => {
    const root = long();
    const talks = createTalks(root);
    talks.thread("s1");
    copyFileSync(join(FIXTURES, "question.jsonl"), file(root));
    expect(texts(talks.thread("s1"))).toEqual(["/deploy the preview", expect.any(String)]);
  });
});
