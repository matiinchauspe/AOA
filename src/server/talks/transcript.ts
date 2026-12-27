import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import type { NoTalk, Say, Steps, Talk, Thread } from "../../model/talk";

/** Claude Code's transcript format is not a public contract, so nothing outside this file may know its shape. */

/** A transcript can pass 50 MB, and the talk's end is what a waiting agent is read for. */
const FIRST_READ = 2_000_000;

/** The harness writes notices as user messages; only how the unflagged ones open tells them from a person's. */
const NOTICE = /^(<[a-z]+(-[a-z]+)+[\s>]|\[SYSTEM|\[Request interrupted|Base directory for this skill|Another Claude session)/;

function typed(text: string): string | undefined {
  const said = text.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "").trim();
  const command = said.match(/<command-name>([\s\S]*?)<\/command-name>/)?.[1];
  if (command !== undefined && said.startsWith("<command-")) {
    const args = said.match(/<command-args>([\s\S]*?)<\/command-args>/)?.[1] ?? "";
    return `${command.trim()} ${args.trim()}`.trim();
  }
  return said === "" || NOTICE.test(said) ? undefined : said;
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

/** What is known of one transcript: its bytes from `start` to `end`, both at the edge of a line. */
interface Reading {
  start: number;
  end: number;
  says: Say[];
  steps: Step[];
  broken: boolean;
}

const readingFrom = (start: number): Reading => ({ start, end: start, says: [], steps: [], broken: false });

function takeLine(reading: Reading, line: string, pos: number): void {
  if (line.trim() === "") return;
  const row = parseRow(line);
  if (row === undefined) {
    reading.broken = true;
    return;
  }
  if ((row.type !== "user" && row.type !== "assistant") || row.isMeta || row.isSidechain || row.isCompactSummary) return;
  const content = (row.message as { content?: unknown } | undefined)?.content;
  const text = textOf(content);
  if (text === undefined) {
    reading.broken = true;
    return;
  }
  const said = row.type === "user" ? typed(text) : text.trim() || undefined;
  if (said !== undefined) {
    reading.broken = false;
    const steps = countSteps(reading.steps);
    reading.steps = [];
    reading.says.push({ pos, who: row.type === "user" ? "you" : "agent", text: said, ...(typeof row.timestamp === "string" && { at: row.timestamp }), ...(steps && { steps }) });
  }
  if (!Array.isArray(content)) return;
  for (const part of content) {
    if (part?.type === "tool_use") reading.steps.push(stepOf(part));
    // A command that failed still ran, but an edit that failed or was refused changed no file.
    if (part?.type === "tool_result" && part.is_error) reading.steps = reading.steps.filter((step) => step.kind !== "edited" || step.id !== part.tool_use_id);
  }
}

/** Takes the complete lines only: the last one may still be being written. */
function take(reading: Reading, bytes: Buffer): void {
  let from = 0;
  for (let to = bytes.indexOf(10); to !== -1; to = bytes.indexOf(10, from)) {
    takeLine(reading, bytes.toString("utf8", from, to), reading.end + from);
    from = to + 1;
  }
  reading.end += from;
}

const talkOf = ({ says, steps, broken }: Reading): Extract<Talk, { ok: true }> | NoTalk => {
  const doing = countSteps(steps);
  return broken ? { ok: false, reason: "unreadable" } : { ok: true, says, ...(doing && { doing }) };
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

/** Starts at the first line that begins at `at` or after it. */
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
  /** Only the messages after this place. */
  after?: number;
  whole?: boolean;
}

export interface Talks {
  /** The end of the talk, back to his last request at least. */
  read(session: string): Talk;
  /** From his last request, unless the stretch says otherwise. */
  thread(session: string, stretch?: Stretch): Thread;
}

export function createTalks(folder: string | undefined, firstRead = FIRST_READ): Talks {
  const files = new Map<string, string>();
  const kept = new Map<string, Reading>();

  function find(session: string): string | undefined {
    if (folder === undefined || !/^[\w-]+$/.test(session)) return undefined;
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

  /** A transcript only grows, so what was read stays read; `back` is the place it has to reach. */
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
          return { ...talk, says: says.slice(first), older: first > 0 || reading.start > 0 };
        },
        whole ? 0 : after,
      ),
  };
}
