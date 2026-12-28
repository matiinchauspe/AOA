import { describe, expect, test } from "bun:test";
import { answerEntry, movedAt, noteEntry, readLog } from "./runs";

const ticket = (log: string) => `# 03 — Paint the sign\n\n**Status:** open\n\n- [ ] A \`parked\` entry is shown.\n\n## Log\n\n${log}`;
const parked = (log: string) => readLog(ticket(log)).parked;

describe("a parked question in a ticket's log", () => {
  test("is read in every form the logs keep", () => {
    const forms = [
      "**2026-12-22** — parked\n\nWhich red?\n",
      "### 2026-12-22 — parked\nWhich red?\n",
      "- 2026-12-22 — **parked** (walk `signs`): Which red?\n",
      "- 2026-12-22 — Parked: Which red?\n",
      "- 2026-12-22 — **parked on Ana: Which red?**\n",
      "### 2026-12-22\n\n**`parked`**\n\nWhich red?\n",
      "**`parked`**\n\nWhich red?\n",
    ];
    for (const form of forms) expect([form, parked(form)?.question]).toEqual([form, expect.stringContaining("Which red?")]);
  });

  test("is over once an answer follows it, in every form", () => {
    const answers = [
      "**2026-12-23** — answered\n\nThe dark one.\n",
      "**2026-12-23** — answered by Ana: yes to all three\n",
      "**2026-12-23** — answered (look chosen on the prototype)\n",
      "- 2026-12-23 — **answered.** The dark one.\n",
      "- 2026-12-23 — Answered by her: the dark one.\n",
      "**`answered`**\n\nThe dark one.\n",
    ];
    for (const answer of answers) expect([answer, parked(`**2026-12-22** — parked\n\nWhich red?\n\n${answer}`)]).toEqual([answer, undefined]);
  });

  test("comes back when a later run parks again", () => {
    expect(parked("**2026-12-22** — parked\n\nWhich red?\n\n**2026-12-23** — answered\n\nDark.\n\n**2026-12-24** — parked\n\nWhich font?\n")?.question).toBe("Which font?");
  });

  test("is not found in prose, code or the ticket's framing", () => {
    const prose = [
      "**2026-12-22** — the run parked on a licence, and it was answered\n",
      "**2026-12-22** — parked tickets leave the list\n",
      "**2026-12-22** — checkpoint (resume, parked)\n- Parked: criterion 5 needs Ana.\n",
      "- `**2026-12-22** — parked`, with the text below it\n",
      "```\n**2026-12-22** — parked\n```\n",
      "  - 2026-12-22 — parked: an indented note\n",
    ];
    for (const log of prose) expect([log, parked(log)]).toEqual([log, undefined]);
    expect(readLog("# 03\n\n**2026-12-22** — parked\n\nWhich red?\n").parked).toBeUndefined();
  });

  test("an answer only mentioned in prose leaves it waiting", () => {
    expect(parked("**2026-12-22** — parked\n\nWhich red?\n\n**2026-12-23** — nobody answered yet\n")?.question).toBe("Which red?");
  });

  test("comes apart in question, recommendation and what the run told before", () => {
    const labelled = "**2026-12-22** — parked\nRun `signs-03`, clean.\n\n- question: Which red?\n- recommendation (run): the dark one.\n  1. It reads at night.\n";
    expect(parked(labelled)).toMatchObject({ before: "Run `signs-03`, clean.", question: "Which red?", recommendation: "the dark one.\n  1. It reads at night." });
    expect(parked("**2026-12-22** — parked\n\nWhich red?\n\nRecommendation: the dark one.\n")).toMatchObject({ question: "Which red?", recommendation: "the dark one." });
    expect(parked("- 2026-12-22 — Parked: third stop. Question for her: go on? Recommendation: yes.\n")).toMatchObject({ before: "third stop.", question: "go on?", recommendation: "yes." });
    expect(parked("**2026-12-22** — parked\n- Question (criterion 6): enough?\n- Run's recommendation: yes.\n")).toMatchObject({ question: "enough?", recommendation: "yes." });
    expect(parked("**2026-12-22** — parked\n**Question:** Which red?\n**Recommendation:** dark.\n")).toMatchObject({ question: "Which red?", recommendation: "dark." });
    expect(parked("**2026-12-22** — parked\n\nWhich red?\n")?.recommendation).toBeUndefined();
  });
});

describe("what comes last in the log", () => {
  test("an answer nobody took yet waits for whoever walks the plan", () => {
    const answered = "**2026-12-22** — parked\n\nWhich red?\n\n**2026-12-23** — answered\n\nDark.\n";
    expect(readLog(ticket(answered)).answered).toBe(true);
    expect(readLog(ticket(`${answered}\n**2026-12-23** — resumed\n- name: signs-03b\n`)).answered).toBe(false);
  });

  test("is told with its day", () => {
    expect(readLog(ticket("**2026-12-22** — parked\n\nWhich red?\n\n- 2026-12-23 — Awaiting review. All green.\n")).last).toEqual({ day: "2026-12-23", text: "Awaiting review. All green." });
    expect(readLog("# 03\n\n**Status:** open\n").last).toBeUndefined();
  });
});

describe("when a log last moved", () => {
  const at = (text: string) => new Date(text).getTime();
  const now = at("2026-12-27T12:00:00");

  test("is the file's own time while that agrees with the entry's day", () => {
    expect(movedAt("2026-12-22", at("2026-12-22T09:30:00"), now)).toBe(at("2026-12-22T09:30:00"));
  });

  test("is the end of the entry's day when the file was touched later", () => {
    expect(movedAt("2026-12-22", at("2026-12-26T09:30:00"), now)).toBe(at("2026-12-22T23:59:59.999"));
    expect(movedAt("2026-12-27", at("2026-12-26T09:30:00"), now)).toBe(now);
  });

  test("is the file's time when the entry has no day", () => {
    expect(movedAt(undefined, at("2026-12-26T09:30:00"), now)).toBe(at("2026-12-26T09:30:00"));
  });
});

describe("an answer written in the log", () => {
  test("closes the question and says what he said", () => {
    const before = ticket("**2026-12-22** — parked\n\nWhich red?\n");
    const after = before + answerEntry(before, "2026-12-27", "The dark one.\nAnd bigger.");
    expect(after).toEndWith("Which red?\n\n**2026-12-27** — answered\n\nThe dark one.\nAnd bigger.\n");
    expect(readLog(after)).toMatchObject({ answered: true, last: { day: "2026-12-27" } });
    expect(readLog(after).parked).toBeUndefined();
  });

  test("starts on a line of its own whatever the file ends with", () => {
    expect(answerEntry("text", "2026-12-27", "Yes")).toBe("\n\n**2026-12-27** — answered\n\nYes\n");
    expect(answerEntry("text\n\n", "2026-12-27", "Yes")).toBe("**2026-12-27** — answered\n\nYes\n");
  });
});

describe("a note he leaves", () => {
  const noted = (text: string, note: string) => text + noteEntry(text, "2026-12-28", note);

  test("opens the log of a ticket that has none", () => {
    expect(noted("# 01 — Oven\n\n**Status:** open\n", "Red clay.")).toBe("# 01 — Oven\n\n**Status:** open\n\n## Log\n\n**2026-12-28** — note\n\nRed clay.\n");
  });

  test("neither answers a parked question nor asks one, whatever it says", () => {
    const parked = "## Log\n\n**2026-12-27** — parked\n\nOne or two?\n";
    expect(readLog(noted(parked, "answered: two")).parked?.question).toBe("One or two?");
    expect(readLog(noted("## Log\n", "parked: one or two?")).parked).toBeUndefined();
  });

  test("leaves an answered question answered", () => {
    expect(readLog(noted("## Log\n\n**2026-12-27** — answered\n\nTwo.\n", "Hurry.")).answered).toBe(true);
  });
});
