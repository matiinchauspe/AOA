import type { Say, TalkPage } from "../../model/talk";
import type { SentText } from "./kept";

export type ReadPage = Extract<TalkPage, { ok: true }>;

/** Answers can come back out of order, so adding each one at the end would misplace it. */
export function joined(held: ReadPage, next: ReadPage): ReadPage {
  const first = next.says[0];
  const last = next.says.at(-1);
  if (first === undefined || last === undefined) return { ...next, says: held.says, older: held.older };
  const before = held.says.filter((say) => say.pos < first.pos);
  const past = held.says.filter((say) => say.pos > last.pos);
  const { doing, done, queued } = past.length > 0 ? held : next;
  return { ok: true, says: [...before, ...next.says, ...past], older: before.length > 0 ? held.older : next.older, ...(doing && { doing }), ...(done && { done }), ...(queued && { queued }) };
}

export const openingOf = (says: readonly Say[]) => (says.findLast((say) => say.who === "you") ?? says.at(-1))?.pos ?? 0;

const plain = (text: string) => text.replace(/\s+/g, " ").trim();

/** The agent's clock and the page's can differ a little. */
const CLOCK_SLACK_MS = 1_000;

/** Nowhere while the talk shows it queued. Some answers, a picked option among them, never get a copy of their own in the talk. */
export function placeOf({ said, from }: Pick<SentText, "said" | "from">, says: readonly Say[], queued: readonly string[] = []): { own: number } | { before: number } | undefined {
  const same = (text: string) => plain(text) === plain(said);
  const own = says.findLast((say) => say.who === "you" && same(say.text) && (say.at === undefined || Date.parse(say.at) >= from - CLOCK_SLACK_MS));
  if (own) return { own: own.pos };
  if (queued.some(same)) return undefined;
  const after = says.findIndex((say) => say.at !== undefined && Date.parse(say.at) > from);
  return { before: after === -1 ? says.length : after };
}

export interface View {
  top: number;
  end: number;
  marks: readonly { pos: number; top: number }[];
}

const AT_END = 24;
const ROOM_ABOVE = 14;

export function settle(before: View, after: View): number {
  const last = before.marks.at(-1);
  if (last === undefined) return Math.min(after.end, (after.marks.at(-1)?.top ?? 0) - ROOM_ABOVE);
  if (before.end - before.top <= AT_END) {
    const added = after.marks.find((mark) => mark.pos > last.pos);
    return added ? Math.min(after.end, added.top - ROOM_ABOVE) : after.end;
  }
  const read = before.marks.findLast((mark) => mark.top <= before.top) ?? before.marks[0]!;
  const now = after.marks.find((mark) => mark.pos === read.pos);
  return now ? before.top + now.top - read.top : after.top;
}
