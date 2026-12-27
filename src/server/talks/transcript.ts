import { closeSync, existsSync, fstatSync, openSync, readdirSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Say, Talk } from "../../model/talk";

/** Claude Code's transcript format is not a public contract, so nothing outside this file may know its shape. */

/** A transcript can pass 50 MB, and the talk's end is what a waiting agent is read for. */
const FIRST_READ = 2_000_000;

/** The harness writes its own notices as user messages, wrapped in hyphenated tags no person types. */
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

export function parseTalk(text: string): Talk {
  const lines = text.split("\n");
  const unfinished = lines.pop()!;
  if (lines.length === 0 && unfinished !== "") lines.push(unfinished);
  const says: Say[] = [];
  let broken = false;
  for (const line of lines) {
    if (line.trim() === "") continue;
    const row = parseRow(line);
    if (row === undefined) {
      broken = true;
      continue;
    }
    if ((row.type !== "user" && row.type !== "assistant") || row.isMeta || row.isSidechain || row.isCompactSummary) continue;
    const content = textOf((row.message as { content?: unknown } | undefined)?.content);
    if (content === undefined) {
      broken = true;
      continue;
    }
    const said = row.type === "user" ? typed(content) : content.trim() || undefined;
    if (said === undefined) continue;
    broken = false;
    const say: Say = { who: row.type === "user" ? "you" : "agent", text: said, ...(typeof row.timestamp === "string" && { at: row.timestamp }) };
    if (say.who === "agent" && says.at(-1)?.who === "agent") says.pop();
    says.push(say);
  }
  return broken ? { ok: false, reason: "unreadable" } : { ok: true, says };
}

/** The file's last `bytes`, from the first whole line. */
function readEnd(fd: number, size: number, bytes: number): string {
  const start = Math.max(0, size - bytes);
  const buffer = Buffer.alloc(size - start);
  const got = readSync(fd, buffer, 0, buffer.length, start);
  const text = buffer.toString("utf8", 0, got);
  return start === 0 ? text : text.slice(text.indexOf("\n") + 1);
}

function readTalk(file: string, firstRead: number): Talk {
  const fd = openSync(file, "r");
  try {
    const { size } = fstatSync(fd);
    for (let bytes = firstRead; ; bytes *= 4) {
      const talk = parseTalk(readEnd(fd, size, bytes));
      if (bytes >= size || (talk.ok && talk.says.some((say) => say.who === "you"))) return talk;
    }
  } finally {
    closeSync(fd);
  }
}

export interface Talks {
  read(session: string): Talk;
}

/** `folder` holds one directory per project, each with a file per session. Without a folder every talk is missing. */
export function createTalks(folder: string | undefined, firstRead = FIRST_READ): Talks {
  const files = new Map<string, string>();
  const kept = new Map<string, { stamp: string; talk: Talk }>();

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

  return {
    read(session) {
      try {
        const file = find(session);
        if (file === undefined) return { ok: false, reason: "missing" };
        const { mtimeMs, size } = statSync(file);
        const stamp = `${mtimeMs}:${size}`;
        const last = kept.get(session);
        if (last?.stamp === stamp) return last.talk;
        const talk = readTalk(file, firstRead);
        kept.set(session, { stamp, talk });
        return talk;
      } catch (error) {
        files.delete(session);
        const code = (error as NodeJS.ErrnoException).code;
        return { ok: false, reason: code === "ENOENT" || code === "ENOTDIR" ? "missing" : "unreadable" };
      }
    },
  };
}
