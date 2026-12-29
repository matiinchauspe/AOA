import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Call, NoTalk, Say, Steps, Talk, TalkPage } from "../../model/talk";
import { askedIn } from "../apprentice";

/** Claude Code's transcript format is not a public contract, so nothing outside this file may know its shape. */

/** A transcript can pass 50 MB, and the talk's end is what a waiting agent is read for. */
const FIRST_READ = 2_000_000;

/** The harness writes notices as user messages; only how the unflagged ones open tells them from a person's. */
const NOTICE = /^(<[a-z]+(-[a-z]+)+[\s>]|\[SYSTEM|\[Request interrupted|Base directory for this skill|Another Claude session)/;

const REFUSED = "The user doesn't want to proceed with this tool use.";

function typed(text: string): string | undefined {
  const said = text.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "").trim();
  const command = said.match(/<command-name>([\s\S]*?)<\/command-name>/)?.[1];
  if (command !== undefined && said.startsWith("<command-")) {
    const args = said.match(/<command-args>([\s\S]*?)<\/command-args>/)?.[1] ?? "";
    return `${command.trim()} ${args.trim()}`.trim();
  }
  return said === "" || NOTICE.test(said) ? undefined : (askedIn(said) ?? said);
}

function parseRow(line: string): Record<string, unknown> | undefined {
  try {
    const row: unknown = JSON.parse(line);
    return typeof row === "object" && row !== null ? (row as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

function textOf(content: unknown): string | undefined {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return undefined;
  return content.flatMap((part) => (part?.type === "text" && typeof part.text === "string" ? [part.text] : [])).join("\n");
}

type StepKind = keyof Steps;

const STEP: Record<string, StepKind> = {
  Edit: "edited",
  MultiEdit: "edited",
  Write: "edited",
  NotebookEdit: "edited",
  Bash: "ran",
  Read: "read",
  Grep: "searched",
  Glob: "searched",
  WebSearch: "searched",
  Agent: "delegated",
  Task: "delegated",
};

interface Step {
  id: unknown;
  kind: StepKind;
  file?: unknown;
}

function stepOf(part: Record<string, unknown>): Step {
  const kind = STEP[String(part.name)] ?? "other";
  const input = (part.input ?? {}) as Record<string, unknown>;
  return { id: part.id, kind, ...((kind === "edited" || kind === "read") && { file: input.file_path ?? input.notebook_path }) };
}

const PATH_INPUTS = ["file_path", "notebook_path", "path"];

function pathsOf({ name, input }: Record<string, unknown>): Set<string> {
  const given = (input ?? {}) as Record<string, unknown>;
  const words = name === "Bash" && typeof given.command === "string" ? given.command.split(/[\s"'`;|&<>()=]+/) : [];
  const files = PATH_INPUTS.map((key) => given[key]).filter((path) => typeof path === "string");
  return new Set([...files, ...words.filter((word) => word.includes("/"))]);
}

function countSteps(steps: readonly Step[]): Steps | undefined {
  if (steps.length === 0) return undefined;
  const counts: Steps = {};
  const files = new Set<string>();
  for (const { kind, file } of steps) {
    const once = `${kind} ${file}`;
    if (file !== undefined && files.has(once)) continue;
    files.add(once);
    counts[kind] = (counts[kind] ?? 0) + 1;
  }
  return counts;
}

interface Reading {
  start: number;
  end: number;
  says: Say[];
  steps: Step[];
  queued: string[];
  pending: Map<unknown, Call>;
  started: Set<unknown>;
  touched: Map<string, number>;
  broken: boolean;
}

const readingFrom = (start: number): Reading => ({ start, end: start, says: [], steps: [], queued: [], pending: new Map(), started: new Set(), touched: new Map(), broken: false });

/** What a person typed leaves the queue before any notice, so a dequeue takes his first message. */
function takeQueued({ queued }: Reading, { operation, content }: Record<string, unknown>): void {
  if (operation === "dequeue") queued.shift();
  const text = typeof content === "string" ? typed(content) : undefined;
  if (text === undefined) return;
  if (operation === "enqueue") queued.push(text);
  else if (queued.includes(text)) queued.splice(queued.indexOf(text), 1);
}

function takeSay(reading: Reading, pos: number, who: Say["who"], text: string, at: unknown): void {
  reading.broken = false;
  const steps = countSteps(reading.steps);
  reading.steps = [];
  reading.says.push({ pos, who, text, ...(typeof at === "string" && { at }), ...(steps && { steps }) });
}

/** An approved call can be marked as started before the row that asks for it is written. */
function takeCall({ pending, started }: Reading, { id, name, input }: Record<string, unknown>): void {
  if (typeof id !== "string" || typeof name !== "string" || started.has(id)) return;
  pending.set(id, { id, tool: name, input: (input ?? {}) as Record<string, unknown> });
}

function takeLine(reading: Reading, line: string, pos: number): void {
  if (line.trim() === "") return;
  const row = parseRow(line);
  if (row === undefined) {
    reading.broken = true;
    return;
  }
  if (row.isMeta || row.isSidechain || row.isCompactSummary) return;
  if (row.type === "queue-operation") return takeQueued(reading, row);
  if (row.type === "call-started") {
    reading.started.add(row.toolUseId);
    reading.pending.delete(row.toolUseId);
    return;
  }
  if (row.type === "attachment") {
    const { type, prompt } = (row.attachment ?? {}) as Record<string, unknown>;
    // What the agent takes in the middle of a turn is written only here, never as a user's message.
    const text = type === "queued_command" ? typed(textOf(prompt) ?? "") : undefined;
    if (text !== undefined) takeSay(reading, pos, "you", text, row.timestamp);
    return;
  }
  if (row.type !== "user" && row.type !== "assistant") return;
  const content = (row.message as { content?: unknown } | undefined)?.content;
  const text = textOf(content);
  if (text === undefined) {
    reading.broken = true;
    return;
  }
  const said = row.type === "user" ? typed(text) : text.trim() || undefined;
  if (said !== undefined && row.type === "user") reading.pending.clear();
  if (said !== undefined) takeSay(reading, pos, row.type === "user" ? "you" : "agent", said, row.timestamp);
  if (!Array.isArray(content)) return;
  for (const part of content) {
    if (part?.type === "tool_use") {
      reading.steps.push(stepOf(part));
      takeCall(reading, part);
      for (const path of pathsOf(part)) reading.touched.set(path, (reading.touched.get(path) ?? 0) + 1);
    }
    if (part?.type === "tool_result") reading.pending.delete(part.tool_use_id);
    // A command that failed still ran, but an edit that failed changed no file.
    if (part?.type === "tool_result" && part.is_error) {
      const refused = textOf(part.content)?.startsWith(REFUSED);
      reading.steps = reading.steps.filter(({ id, kind }) => id !== part.tool_use_id || (kind !== "edited" && !refused));
    }
  }
}

/** The last line may still be being written, so it waits for its newline. */
function take(reading: Reading, bytes: Buffer): void {
  let from = 0;
  for (let to = bytes.indexOf(10); to !== -1; to = bytes.indexOf(10, from)) {
    takeLine(reading, bytes.toString("utf8", from, to), reading.end + from);
    from = to + 1;
  }
  reading.end += from;
}

const talkOf = ({ start, says, steps, queued, pending, broken }: Reading): Extract<Talk, { ok: true }> | NoTalk => {
  const doing = countSteps(steps);
  const done = pending.size > 0 ? countSteps(steps.filter(({ id }) => !pending.has(id))) : undefined;
  if (broken) return { ok: false, reason: "unreadable" };
  return {
    ok: true,
    says,
    ...(start > 0 && { partial: true }),
    ...(doing && { doing }),
    ...(done && { done }),
    ...(queued.length > 0 && { queued: [...queued] }),
    ...(pending.size > 0 && { pending: [...pending.values()] }),
  };
};

export function parseTalk(text: string): Talk {
  const reading = readingFrom(0);
  take(reading, Buffer.from(text));
  return talkOf(reading);
}

function readBytes(fd: number, from: number, to: number): Buffer {
  const buffer = Buffer.alloc(to - from);
  return buffer.subarray(0, readSync(fd, buffer, 0, buffer.length, from));
}

/** Reads from one byte before `at`, so a line that begins exactly there is not skipped. */
function readFrom(fd: number, at: number, size: number): Reading {
  if (at <= 0) {
    const reading = readingFrom(0);
    take(reading, readBytes(fd, 0, size));
    return reading;
  }
  const bytes = readBytes(fd, at - 1, size);
  const edge = bytes.indexOf(10);
  const reading = readingFrom(edge === -1 ? size : at + edge);
  if (edge !== -1) take(reading, bytes.subarray(edge + 1));
  return reading;
}

const lastRequest = (says: readonly Say[]) => says.findLastIndex((say) => say.who === "you");

export interface Stretch {
  after?: number;
  whole?: boolean;
}

export interface Talks {
  read(session: string): Talk;
  thread(session: string, stretch?: Stretch): TalkPage;
  /** Any message said from now on has this place or a later one. */
  end(session: string): number;
  touched(session: string): ReadonlyMap<string, number>;
}

export function createTalks(folder: string | undefined, firstRead = FIRST_READ): Talks {
  const files = new Map<string, string>();
  const kept = new Map<string, Reading>();

  function find(session: string): string | undefined {
    if (folder === undefined || !existsSync(folder) || !/^[\w-]+$/.test(session)) return undefined;
    const known = files.get(session);
    if (known !== undefined) return known;
    for (const dir of readdirSync(folder)) {
      const file = join(folder, dir, `${session}.jsonl`);
      if (existsSync(file)) {
        files.set(session, file);
        return file;
      }
    }
    return undefined;
  }

  /** A transcript only grows, so what was read stays read. */
  function reach(session: string, file: string, back: number | undefined): Reading {
    const { size } = statSync(file);
    let reading = kept.get(session);
    if (reading !== undefined && size < reading.end) reading = undefined;
    const enough = ({ start, says }: Reading) => start === 0 || (back === undefined ? lastRequest(says) !== -1 : start <= back);
    if (reading?.end === size && enough(reading)) return reading;
    const fd = openSync(file, "r");
    try {
      if (reading !== undefined) take(reading, readBytes(fd, reading.end, size));
      let bytes = Math.max(firstRead, reading === undefined ? 0 : (size - reading.start) * 4);
      while (reading === undefined || !enough(reading)) {
        reading = readFrom(fd, back === undefined ? size - bytes : Math.min(back, size), size);
        bytes *= 4;
      }
    } finally {
      closeSync(fd);
    }
    kept.set(session, reading);
    return reading;
  }

  function tryRead<T>(session: string, use: (reading: Reading) => T, back?: number): T | NoTalk {
    try {
      const file = find(session);
      return file === undefined ? { ok: false, reason: "missing" } : use(reach(session, file, back));
    } catch (error) {
      files.delete(session);
      kept.delete(session);
      const code = (error as NodeJS.ErrnoException).code;
      return { ok: false, reason: code === "ENOENT" || code === "ENOTDIR" ? "missing" : "unreadable" };
    }
  }

  return {
    end(session) {
      const file = find(session);
      return (file !== undefined && statSync(file, { throwIfNoEntry: false })?.size) || 0;
    },
    touched(session) {
      const touched = tryRead(session, (reading) => reading.touched);
      return touched instanceof Map ? touched : new Map();
    },
    read: (session) => tryRead(session, talkOf),
    thread: (session, { after, whole = false } = {}) =>
      tryRead(
        session,
        (reading) => {
          const talk = talkOf(reading);
          if (!talk.ok) return talk;
          const { says } = reading;
          const past = after === undefined ? -1 : says.findIndex((say) => say.pos > after);
          const first = whole ? 0 : after === undefined ? Math.max(0, lastRequest(says)) : past === -1 ? says.length : past;
          const { pending: _pending, partial: _partial, ...rest } = talk;
          return { ...rest, says: says.slice(first), older: first > 0 || reading.start > 0 };
        },
        whole ? 0 : after,
      ),
  };
}
