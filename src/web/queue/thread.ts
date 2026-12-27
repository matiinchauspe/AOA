import type { Say, Thread } from "../../model/talk";

export type ReadThread = Extract<Thread, { ok: true }>;

/** Answers can come back out of order, so each one is fitted in by place rather than added at the end. */
export function joined(held: ReadThread, next: ReadThread): ReadThread {
  const first = next.says[0];
  const last = next.says.at(-1);
  if (first === undefined || last === undefined) return { ...next, says: held.says, older: held.older };
  const before = held.says.filter((say) => say.pos < first.pos);
  const past = held.says.filter((say) => say.pos > last.pos);
  const { doing } = past.length > 0 ? held : next;
  return { ok: true, says: [...before, ...next.says, ...past], older: before.length > 0 ? held.older : next.older, ...(doing && { doing }) };
}

export interface Opening {
  /** The place of the first message shown before he asks for more. */
  from: number;
  request?: Say;
}

export function openingOf(says: readonly Say[]): Opening {
  const request = says.findLast((say) => say.who === "you");
  const last = says.at(-1);
  if (last === undefined) return { from: 0 };
  return { from: last === request ? last.pos + 1 : last.pos, ...(request && { request }) };
}

export interface View {
  top: number;
  /** The scroll position that shows the last line. */
  end: number;
  marks: readonly { pos: number; top: number }[];
}

const AT_END = 24;
const ROOM_ABOVE = 14;

export function settle(before: View, after: View): number {
  const last = before.marks.at(-1);
  if (last === undefined) return after.top;
  if (before.end - before.top <= AT_END) {
    const added = after.marks.find((mark) => mark.pos > last.pos);
    return added ? Math.min(after.end, added.top - ROOM_ABOVE) : after.end;
  }
  const read = before.marks.findLast((mark) => mark.top <= before.top) ?? before.marks[0]!;
  const now = after.marks.find((mark) => mark.pos === read.pos);
  return now ? before.top + now.top - read.top : after.top;
}
