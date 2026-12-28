import { basename } from "node:path";
import type { Call } from "../../model/talk";

/** Claude Code's screen is not a public contract, so nothing outside this file may know its shape. */

const RULE = /^─{10,}/;
const DASHES = /^╌{10,}\s*$/;

interface Prompt {
  body: readonly string[];
  /** Everything between the body and the menu. */
  question: string;
  /** A call taller than the pane loses its beginning. */
  cut: boolean;
}

const squash = (text: string) => text.replace(/\s+/g, "");

function promptOn(screen: string): Prompt | undefined {
  const lines = screen.split("\n").filter((line) => line.trim() !== "");
  if (!lines.at(-1)?.includes("esc to cancel")) return undefined;
  const yes = lines.findLastIndex((line) => /^[\s❯]*1\. Yes\s*$/.test(line));
  const bottom = lines.findLastIndex((line, i) => i < yes && DASHES.test(line));
  if (bottom === -1) return undefined;
  const rule = lines.findLastIndex((line, i) => i < bottom && RULE.test(line));
  const top = lines.findIndex((line, i) => i > rule && i < bottom && DASHES.test(line));
  const cut = top === -1;
  if (cut && !lines.slice(yes).some((line) => /^\s*↑ \d+ more lines?\s*$/.test(line))) return undefined;
  // A helper's call is not in its parent's transcript, so it could only match by accident.
  if (!cut && / · from the .+ agent/.test(lines[rule + 1] ?? "")) return undefined;
  return { body: lines.slice(top + 1, bottom), question: lines.slice(bottom + 1, yes).join(""), cut };
}

/** The first line can come without its leading space, since a host may trim the screen. */
const ungutter = (line: string) => line.replace(/^ ?│/, "");

function sameText({ body, cut }: Prompt, text: string): boolean {
  const shown = squash(body.join(""));
  return shown !== "" && (cut ? squash(text).endsWith(shown) : squash(text) === shown);
}

/** A wrapped line goes on without a number, so only the number that follows the last one is taken off. */
function unnumber(body: readonly string[]): string[] {
  let next: number | undefined;
  return body.map((line) => {
    const number = line.match(/^\s*(\d+)(?=\s|$)/);
    if (number === null || (next !== undefined && Number(number[1]) !== next)) return line;
    next = Number(number[1]) + 1;
    return line.slice(number[0].length);
  });
}

interface Change {
  before: string;
  after: string;
  /** How many untouched lines the screen shows on each side. */
  lead: number;
  trail: number;
}

function changeIn(lines: readonly string[]): Change {
  const change: Change = { before: "", after: "", lead: 0, trail: 0 };
  let side = " ";
  let touched = false;
  for (const line of lines) {
    if (/^\s*\\ No newline at end of file/.test(line)) continue;
    // The terminal trims a blank line down to its number.
    const row = line.match(/^\s*\d+(?: ([ +-])(.*))?$/);
    if (row) {
      side = row[1] ?? " ";
      if (side !== " ") [touched, change.trail] = [true, 0];
      else change[touched ? "trail" : "lead"] += 1;
    }
    const text = squash(row ? (row[2] ?? "") : line);
    if (side !== "+") change.before += text;
    if (side !== "-") change.after += text;
  }
  return change;
}

/** Around each change Claude Code shows this many lines; fewer means the file starts or ends there. */
const AROUND = 3;

function sameOverwrite({ body, cut }: Prompt, content: string): boolean {
  if (cut) return false;
  const text = squash(content);
  const parts: string[][] = [[]];
  for (const line of body) {
    if (/^\s*\.\.\.\s*$/.test(line)) parts.push([]);
    else parts.at(-1)!.push(line);
  }
  let from = 0;
  return parts.map(changeIn).every(({ after, lead, trail }) => {
    const at = trail < AROUND ? text.length - after.length : text.indexOf(after, from);
    if (after === "" || at < from || !text.startsWith(after, at) || (lead < AROUND && at !== 0)) return false;
    from = at + after.length;
    return true;
  });
}

function sameEdit({ body, cut }: Prompt, from: string, to: string): boolean {
  if (cut) return false;
  const { before, after } = changeIn(body);
  const [gone, come] = [squash(from), squash(to)];
  if (before.replaceAll(gone, () => come) === after && before.includes(gone)) return true;
  for (let at = before.indexOf(gone); at !== -1 && at < before.length; at = before.indexOf(gone, at + 1)) {
    if (before.slice(0, at) + come + before.slice(at + gone.length) === after) return true;
  }
  return false;
}

function stringsIn(value: unknown): string[] {
  if (typeof value === "string") return squash(value) === "" ? [] : [value];
  return typeof value === "object" && value !== null ? Object.values(value).flatMap(stringsIn) : [];
}

/** Bounded on both sides, so `/etc/hosts` is not found in `/etc/hosts.bak`. */
function holds(body: string, text: string): boolean {
  const letters = Array.from(squash(text), (letter) => letter.replace(/[\\^$.*+?()[\]{}|/-]/, "\\$&"));
  return new RegExp(`(?<![\\w./-])${letters.join("\\s*")}(?![\\w./-])`).test(body);
}

const asksFor = ({ question }: Prompt, file: unknown) => holds(question, basename(String(file)));

/** Whether the screen asks for a permission for this very call. A doubt is a no: a key is sent on this answer. */
export function shows(screen: string, { tool, input }: Call): boolean {
  const prompt = promptOn(screen);
  if (prompt === undefined) return false;
  const body = prompt.body.map(ungutter);
  if (tool === "Bash") return sameText({ ...prompt, body }, String(input.command));
  if (tool === "Write") {
    if (!asksFor(prompt, input.file_path)) return false;
    const content = String(input.content);
    return /^\s*Do you want to overwrite /.test(prompt.question) ? sameOverwrite(prompt, content) : sameText({ ...prompt, body: unnumber(body) }, content);
  }
  if (tool === "Edit") return asksFor(prompt, input.file_path) && sameEdit(prompt, String(input.old_string), String(input.new_string));
  const texts = stringsIn(input);
  return !prompt.cut && texts.length > 0 && texts.every((text) => holds(body.join("\n"), text));
}

/** Any prompt with a menu, a permission or not: Enter there picks an option. */
export function hasPrompt(screen: string): boolean {
  const lines = screen.split("\n").filter((line) => line.trim() !== "");
  return lines.at(-1)?.includes("esc to cancel") === true && lines.some((line) => /^[\s❯]*1\. /.test(line));
}

/** The one sign that no prompt is open: an unknown prompt has no input box either. */
export function hasInputBox(screen: string): boolean {
  const lines = screen.split("\n");
  const bottom = lines.findLastIndex((line) => RULE.test(line));
  const top = lines.findLastIndex((line, i) => i < bottom && RULE.test(line));
  return top !== -1 && /^❯(?!\s*\d+\.)/.test(lines[top + 1] ?? "");
}
