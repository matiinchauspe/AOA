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

interface Entry {
  kind?: "parked" | "answered";
  day?: string;
  lines: string[];
}

const LEAD = String.raw`^(?:#{2,6}\s+|[-*]\s+)?`;
const DATED = new RegExp(`${LEAD}\\**(\\d{4}-\\d{2}-\\d{2})\\**\\s*(?=$|[—–,:.(-])[—–,:.\\s-]*`);
/** The form the harness declares. Its logs mostly keep the other one, with the date before the kind. */
const KIND_LED = new RegExp(`${LEAD}\\*\\*\`?(parked|answered)\`?\\*\\*(?:\\s*[—–,-]?\\s*(\\d{4}-\\d{2}-\\d{2}))?\\s*$`, "i");
/** Punctuation or a name must follow, or an entry that opens with "parked tickets now…" would count as one. */
const KIND = /^[*_`]*(parked|answered)(?=[*_`]*\s*(?:$|[(:.,;—–-])|\s+(?:by|on)\s)[*_`]*[:.,;—–\s-]*/i;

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
      const kind = rest.match(KIND);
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
  const asked = entries.findLast(({ kind }) => kind !== undefined);
  const last = entries.at(-1);
  return {
    ...(asked?.kind === "parked" && { parked: parkedOf(asked) }),
    answered: last?.kind === "answered",
    ...(last && { last: { ...(last.day !== undefined && { day: last.day }), text: last.lines.join("\n").trim() } }),
  };
}

/** An entry has only a day, and a file's own time also moves when something else in it is edited. */
export function movedAt(day: string | undefined, fileAt: number, now: number): number {
  const start = new Date(`${day}T00:00:00`).getTime();
  const end = new Date(`${day}T23:59:59.999`).getTime();
  if (Number.isNaN(end) || (fileAt >= start && fileAt <= end)) return fileAt;
  return Math.min(end, now);
}

export function answerEntry(text: string, day: string, answer: string): string {
  const gap = text.endsWith("\n\n") ? "" : text.endsWith("\n") ? "\n" : "\n\n";
  return `${gap}**${day}** — answered\n\n${answer}\n`;
}
