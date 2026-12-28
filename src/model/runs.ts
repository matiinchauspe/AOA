export interface Parked {
  day?: string;
  before?: string;
  question: string;
  recommendation?: string;
}

export interface TicketLog {
  parked?: Parked;
  answered: boolean;
  last?: { day?: string; text: string };
}

type Kind = "parked" | "answered" | "note";

interface Entry {
  kind?: Kind;
  day?: string;
  lines: string[];
}

export interface LogEntry {
  kind?: Kind;
  day?: string;
  text: string;
}

export interface TicketText {
  text: string;
  log: LogEntry[];
  stamp: string;
}

const LEAD = String.raw`^(?:#{2,6}\s+|[-*]\s+)?`;
const DATED = new RegExp(`${LEAD}\\**(\\d{4}-\\d{2}-\\d{2})\\**\\s*(?=$|[—–,:.(-])[—–,:.\\s-]*`);
/** The form the harness declares. Its logs mostly keep the other one, with the date before the kind. */
const KIND_LED = new RegExp(`${LEAD}\\*\\*\`?(parked|answered)\`?\\*\\*(?:\\s*[—–,-]?\\s*(\\d{4}-\\d{2}-\\d{2}))?\\s*$`, "i");
/** Punctuation or a name must follow, or an entry that opens with "parked tickets now…" would count as one. */
const KIND = /^[*_`]*(parked|answered)(?=[*_`]*\s*(?:$|[(:.,;—–-])|\s+(?:by|on)\s)[*_`]*[:.,;—–\s-]*/i;
/** Alone on its line, as `noteEntry` writes it: agents open entries of their own with the word. */
const NOTE = /^(note)\s*$/;

const kindOf = (word: string) => word.toLowerCase() as Entry["kind"];

/** Without its closing mark, a bold that opened before the date or the kind would show as two asterisks. */
const unbold = (text: string) => (text.split("**").length % 2 === 0 ? text.replace("**", "") : text);

export function logOf(text: string): string {
  return text.match(/^## Log\b[^]*/m)?.[0] ?? "";
}

function entriesOf(log: string): Entry[] {
  const entries: Entry[] = [];
  let fenced = false;
  for (const line of log.split(/\r?\n/).slice(1)) {
    if (/^\s*```/.test(line)) fenced = !fenced;
    const dated = fenced ? null : line.match(DATED);
    const led = fenced || dated ? null : line.match(KIND_LED);
    if (dated) {
      const rest = line.slice(dated[0].length);
      const kind = rest.match(NOTE) ?? rest.match(KIND);
      entries.push({ day: dated[1]!, ...(kind && { kind: kindOf(kind[1]!) }), lines: [unbold(kind ? rest.slice(kind[0].length) : rest)] });
    } else if (led) {
      const previous = entries.at(-1);
      const heading = previous?.kind === undefined && previous?.lines.every((l) => l.trim() === "") ? entries.pop() : undefined;
      const day = led[2] ?? heading?.day;
      entries.push({ kind: kindOf(led[1]!), ...(day !== undefined && { day }), lines: [] });
    } else entries.at(-1)?.lines.push(line);
  }
  return entries;
}

const OPENS = String.raw`(?:^[ \t]*(?:[-*]\s+)?|[.?!)]\s+)\**`;
const QUESTION = new RegExp(`${OPENS}question\\b[^:\\n]{0,30}:\\**\\s*`, "im");
const RECOMMENDATION = new RegExp(`${OPENS}(?:(?:the )?(?:run|walk)['’]s )?recommendation\\b[^:\\n]{0,30}:\\**\\s*`, "im");

/** A label can follow a sentence on its own line, whose full stop belongs to what comes before. */
function splitAt(text: string, label: RegExp): [string, string | undefined] {
  const found = text.match(label);
  if (!found) return [text.trim(), undefined];
  const stop = /^[.?!)]/.test(found[0]) ? 1 : 0;
  return [text.slice(0, found.index! + stop).trim(), text.slice(found.index! + found[0].length).trim()];
}

function parkedOf({ day, lines }: Entry): Parked {
  const [asked, recommendation] = splitAt(lines.join("\n").trim(), RECOMMENDATION);
  const [before, question] = splitAt(asked, QUESTION);
  return {
    ...(day !== undefined && { day }),
    ...(question !== undefined && before !== "" && { before }),
    question: question ?? before,
    ...(recommendation && { recommendation }),
  };
}

export function readLog(text: string): TicketLog {
  const entries = entriesOf(logOf(text));
  const asked = entries.findLast(({ kind }) => kind === "parked" || kind === "answered");
  const last = entries.at(-1);
  return {
    ...(asked?.kind === "parked" && { parked: parkedOf(asked) }),
    answered: entries.findLast(({ kind }) => kind !== "note")?.kind === "answered",
    ...(last && { last: { ...(last.day !== undefined && { day: last.day }), text: textOf(last) } }),
  };
}

const textOf = ({ lines }: Entry) => lines.join("\n").trim();

/** The title is left out: the thread already shows it. */
export function ticketText(text: string): Omit<TicketText, "stamp"> {
  const log = logOf(text);
  return {
    text: text.slice(0, text.length - log.length).replace(/^# .*$/m, "").trim(),
    log: entriesOf(log).map((entry) => ({ ...(entry.kind && { kind: entry.kind }), ...(entry.day !== undefined && { day: entry.day }), text: textOf(entry) })),
  };
}

/** An entry has only a day, and a file's own time also moves when something else in it is edited. */
export function movedAt(day: string | undefined, fileAt: number, now: number): number {
  const start = new Date(`${day}T00:00:00`).getTime();
  const end = new Date(`${day}T23:59:59.999`).getTime();
  if (Number.isNaN(end) || (fileAt >= start && fileAt <= end)) return fileAt;
  return Math.min(end, now);
}

const gapAfter = (text: string) => (text.endsWith("\n\n") ? "" : text.endsWith("\n") ? "\n" : "\n\n");

export const answerEntry = (text: string, day: string, answer: string) => `${gapAfter(text)}**${day}** — answered\n\n${answer}\n`;

export const noteEntry = (text: string, day: string, note: string) => `${gapAfter(text)}${logOf(text) === "" ? "## Log\n\n" : ""}**${day}** — note\n\n${note}\n`;
