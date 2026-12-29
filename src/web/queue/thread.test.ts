import { describe, expect, test } from "bun:test";
import type { Say } from "../../model/talk";
import { joined, openingOf, placeOf, settle } from "./thread";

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
  test("on his last request, with all that came after it", () => {
    expect(openingOf([say(1, "you"), say(2), say(3, "you"), say(4), say(5)])).toBe(3);
  });

  test("on the agent's last message where he asked for nothing", () => {
    expect(openingOf([])).toBe(0);
    expect(openingOf([say(1), say(2)])).toBe(2);
  });
});

describe("where the message he sent goes", () => {
  const FROM = 1_000_000;
  const late = (pos: number, who: Say["who"], text: string, ms: number): Say => ({ ...say(pos, who, text), at: new Date(FROM + ms).toISOString() });
  const sent = { said: "Go  on\nplease", from: FROM };

  test("at the end, until something is said after it", () => {
    const old = late(1, "agent", "Ready.", -5_000);
    expect(placeOf(sent, [old])).toEqual({ before: 1 });
    expect(placeOf(sent, [old, late(2, "agent", "On it.", 3_000)])).toEqual({ before: 1 });
  });

  test("in the talk's own copy once there is one, however its spaces came", () => {
    expect(placeOf(sent, [late(1, "agent", "Ready.", -5_000), late(2, "you", "Go on please", -200)])).toEqual({ own: 2 });
    expect(placeOf(sent, [say(3, "you", "Go on please")])).toEqual({ own: 3 });
  });

  test("the same words said long before, or by the agent, are not it", () => {
    expect(placeOf(sent, [late(1, "you", "Go on please", -60_000), late(2, "agent", "Go on please", 10)])).toEqual({ before: 1 });
  });

  test("nowhere while the talk shows it queued", () => {
    expect(placeOf(sent, [say(1)], ["Go on please"])).toBeUndefined();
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

  test("one with no marks stays where he left it", () => {
    expect(settle({ top: 60, end: 124, marks: [] }, { top: 60, end: 124, marks: [] })).toBe(60);
  });

  test("a talk that just arrived opens on the start of its last block", () => {
    const opens = (end: number) => settle({ top: 0, end: 0, marks: [] }, { top: 0, end, marks: marks([1, 0], [2, 600]) });
    expect(opens(400)).toBe(400);
    expect(opens(2000)).toBeLessThan(600);
    expect(opens(2000)).toBeGreaterThan(550);
  });
});
