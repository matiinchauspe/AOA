import { describe, expect, test } from "bun:test";
import type { Say } from "../../model/talk";
import { joined, openingOf, settle } from "./thread";

const say = (pos: number, who: Say["who"] = "agent", text = `m${pos}`): Say => ({ pos, who, text });
const thread = (says: Say[], more: { older?: boolean; doing?: { ran: number }; queued?: string[] } = {}) => ({ ok: true as const, older: false, says, ...more });
const at = (t: { says: readonly Say[] }) => t.says.map((s) => s.pos);

describe("joining what arrives to what is held", () => {
  test("new messages go at the end, and what the agent is doing is the newest word on it", () => {
    const next = joined(thread([say(1), say(2)], { older: true, doing: { ran: 4 } }), thread([say(3)]));
    expect(at(next)).toEqual([1, 2, 3]);
    expect(next.older).toBe(true);
    expect(next.doing).toBeUndefined();
  });

  test("an answer with nothing new still updates what the agent is doing", () => {
    expect(joined(thread([say(1)], { older: true }), thread([], { older: true, doing: { ran: 1 } }))).toEqual(thread([say(1)], { older: true, doing: { ran: 1 } }));
  });

  test("what is queued is what the newest answer says", () => {
    const held = thread([say(1), say(2)], { queued: ["later"] });
    expect(joined(held, thread([say(3)])).queued).toBeUndefined();
    expect(joined(held, thread([say(3)], { queued: ["more"] })).queued).toEqual(["more"]);
    expect(joined(held, thread([say(1)])).queued).toEqual(["later"]);
  });

  test("the whole talk brings what came before, and keeps a message that landed while it was on its way", () => {
    const next = joined(thread([say(5), say(9)], { older: true, doing: { ran: 2 } }), thread([say(1), say(5)], { doing: { ran: 7 } }));
    expect(at(next)).toEqual([1, 5, 9]);
    expect(next.older).toBe(false);
    expect(next.doing).toEqual({ ran: 2 });
  });

  test("an answer that arrives late repeats nothing", () => {
    expect(at(joined(thread([say(1), say(2), say(3)]), thread([say(2)], { older: true })))).toEqual([1, 2, 3]);
  });
});

describe("where a talk opens", () => {
  test("on the agent's last message, with the request it answers", () => {
    expect(openingOf([say(1, "you"), say(2), say(3), say(4)])).toEqual({ from: 4, request: say(1, "you") });
  });

  test("after a request that has no answer yet", () => {
    expect(openingOf([say(1, "you"), say(2), say(3, "you")])).toEqual({ from: 4, request: say(3, "you") });
  });

  test("at the start of a talk nobody opened with a request", () => {
    expect(openingOf([])).toEqual({ from: 0 });
    expect(openingOf([say(1), say(2)])).toEqual({ from: 2 });
  });
});

describe("where the reader is left when the talk grows", () => {
  const marks = (...tops: [pos: number, top: number][]) => tops.map(([pos, top]) => ({ pos, top }));

  test("one who scrolled up keeps the same line in place, though something above it changed height", () => {
    const before = { top: 300, end: 900, marks: marks([1, 0], [2, 250], [3, 800]) };
    expect(settle(before, { top: 300, end: 1400, marks: marks([1, 0], [2, 250], [3, 800], [4, 1200]) })).toBe(300);
    expect(settle(before, { top: 300, end: 860, marks: marks([1, 0], [2, 190], [3, 740], [4, 1100]) })).toBe(240);
  });

  test("one at the end is shown the new message from its first line", () => {
    const before = { top: 890, end: 900, marks: marks([1, 0], [2, 700]) };
    expect(settle(before, { top: 890, end: 1000, marks: marks([1, 0], [2, 700], [3, 1200]) })).toBe(1000);
    expect(settle(before, { top: 890, end: 3000, marks: marks([1, 0], [2, 700], [3, 1200]) })).toBeLessThan(1200);
    expect(settle(before, { top: 890, end: 3000, marks: marks([1, 0], [2, 700], [3, 1200]) })).toBeGreaterThan(1150);
  });

  test("one at the end stays there when only the steps grew", () => {
    expect(settle({ top: 900, end: 900, marks: marks([1, 0]) }, { top: 900, end: 924, marks: marks([1, 0]) })).toBe(924);
  });

  test("a talk that just arrived opens at its top", () => {
    expect(settle({ top: 0, end: 0, marks: [] }, { top: 0, end: 700, marks: marks([1, 60]) })).toBe(0);
  });
});
