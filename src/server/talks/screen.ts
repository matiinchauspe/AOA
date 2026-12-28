import { basename } from "node:path";
import { questionOf, type Option, type Part } from "../../model/question";
import type { Call } from "../../model/talk";

/** Claude Code's screen is not a public contract, so nothing outside this file may know its shape. */

const RULE = /^─{10,}/;
const DASHES = /^╌{10,}\s*$/;

interface Prompt {
  body: readonly string[];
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

/** Claude Code shows this many untouched lines around a change; fewer means the file starts or ends there. */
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

/** Whole names only: `/etc/hosts` must not match `/etc/hosts.bak`. */
function holds(body: string, text: string): boolean {
  const letters = Array.from(squash(text), (letter) => letter.replace(/[\\^$.*+?()[\]{}|/-]/, "\\$&"));
  return new RegExp(`(?<![\\w./-])${letters.join("\\s*")}(?![\\w./-])`).test(body);
}

const asksFor = ({ question }: Prompt, file: unknown) => holds(question, basename(String(file)));

interface Row {
  number: number;
  text: string;
  tick?: string;
  focused: boolean;
}

interface Menu {
  header: string;
  question: string;
  rows: readonly Row[];
  /** A short pane leaves some options out, and says how many. */
  unseen: number;
  keys: string;
}

const FREE_ENTRY = "Type something else";
/** One digit, since one key picks it. */
const OPTION = /^ {2}([ ❯↑↓]) (\d)\. (?:\[(.)\] )?(.*)$/;
const SUBMIT = /^ {2}([ ❯]) {4}Submit\s*$/;

/** An agent's question, which has its own layout. */
function menuOn(screen: string): Menu | undefined {
  const lines = screen.split("\n").filter((line) => line.trim() !== "");
  const keys = lines.pop();
  if (!keys?.includes("esc to cancel")) return undefined;
  const top = lines.findLastIndex((line) => RULE.test(line)) + 1;
  const header = lines[top]?.match(/^\s*Ask · (.+)$/)?.[1];
  const first = lines.findIndex((line, i) => i > top && OPTION.test(line));
  if (header === undefined || first === -1) return undefined;
  const rows: Row[] = [];
  let unseen = 0;
  for (const line of lines.slice(first)) {
    const option = line.match(OPTION);
    const more = line.match(/^\s*\+(\d+) more options?\s*$/);
    if (option) rows.push({ number: Number(option[2]), text: option[4]!, focused: option[1] === "❯", ...(option[3] !== undefined && { tick: option[3] }) });
    else if (more) unseen = Number(more[1]);
    else if (!SUBMIT.test(line)) rows.at(-1)!.text += line;
  }
  const question = lines.slice(top + 1, first).map((line) => line.replace(/^\s*│/, "")).join("");
  return { header, question, rows, unseen, keys };
}

const optionText = ({ label, description = "" }: Option) => squash(label + description);

function asks(menu: Menu, { question, header, many, options }: Part): boolean {
  if (squash(menu.question) !== squash(question) || squash(menu.header) !== squash(header)) return false;
  if (!menu.keys.includes(many ? "space to toggle" : "enter to select") || (many && menu.unseen > 0)) return false;
  const texts = [...options.map(optionText), squash(FREE_ENTRY)];
  return (
    menu.rows.length + menu.unseen === texts.length &&
    menu.rows.every(({ number, tick }) => number < texts.length || tick === undefined || tick === " ") &&
    menu.rows.every(({ number, text, tick }, i) => number === menu.rows[0]!.number + i && squash(text) === texts[number - 1] && (tick !== undefined) === many)
  );
}

export const ticked = (screen: string): number[] => (menuOn(screen)?.rows ?? []).filter(({ tick = " " }) => tick !== " ").map(({ number }) => number);

export function freeEntryOpen(screen: string): boolean {
  const menu = menuOn(screen);
  return menu?.keys.includes("enter to submit") === true && menu.rows.some(({ focused, text }) => focused && text.trim() === FREE_ENTRY);
}

/** Read from the bottom only: a long text pushes the question out of the pane. */
export function onSubmit(screen: string): boolean {
  const lines = screen.split("\n").filter((line) => line.trim() !== "");
  return lines.at(-1)?.includes("esc to cancel") === true && lines.slice(-3).some((line) => line.match(SUBMIT)?.[1] === "❯");
}

/** A doubt is a no: a key is sent on this answer. */
export function shows(screen: string, call: Call): boolean {
  const { tool, input } = call;
  if (tool === "AskUserQuestion") {
    const [part, ...others] = questionOf(call)?.parts ?? [];
    const menu = menuOn(screen);
    return part !== undefined && others.length === 0 && menu !== undefined && asks(menu, part);
  }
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

export function hasPrompt(screen: string): boolean {
  const lines = screen.split("\n").filter((line) => line.trim() !== "");
  return lines.at(-1)?.includes("esc to cancel") === true && lines.some((line) => /^[\s❯↑↓]*\d+\. /.test(line));
}

/** The one sign that no prompt is open: an unknown prompt has no input box either. */
export function hasInputBox(screen: string): boolean {
  const lines = screen.split("\n");
  const bottom = lines.findLastIndex((line) => RULE.test(line));
  const top = lines.findLastIndex((line, i) => i < bottom && RULE.test(line));
  return top !== -1 && /^❯(?!\s*\d+\.)/.test(lines[top + 1] ?? "");
}
