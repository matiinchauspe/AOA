import { expect, test } from "bun:test";
import { backlogOf, lastDay, ticketGroups, type DayTickets, type FiledTicket, type ProjectTickets } from "./backlog";

const NOW = new Date("2026-12-27T15:00:00").getTime();
const HOUR = 60 * 60_000;

const filed = (number: string, { feature = "pan", namespace = "implementation", status = "open", blockedBy = [], afk = true, last, fileAt = NOW - 90 * HOUR }: Partial<FiledTicket["ticket"]> & Omit<Partial<FiledTicket>, "ticket"> = {}): FiledTicket => ({
  ticket: { feature, namespace, number, title: `Ticket ${number}`, status, blockedBy, afk },
  ...(last && { last }),
  fileAt,
});

const project = (files: FiledTicket[], rest: Partial<ProjectTickets & DayTickets> = {}): ProjectTickets & DayTickets => ({ project: "horno", home: "horno", folder: "horno", files, listed: [], threadOf: () => undefined, ended: [], ...rest });

const threads = (of: Record<string, { id?: string }>): Partial<ProjectTickets> => ({ threadOf: (ticket) => of[ticket] });

const find = (projects: ProjectTickets[], ticket: string) => backlogOf(projects).find((item) => item.ticket === ticket);

test("an open ticket with nothing before it is ready, and says how many wait for it", () => {
  const files = [filed("01"), filed("02", { blockedBy: ["01"] }), filed("03", { blockedBy: ["1", "02"] }), filed("04", { status: "resolved", blockedBy: ["01"] })];
  expect(find([project(files)], "pan/01")).toMatchObject({ id: "ticket:horno/pan/01", state: "ready", unblocks: 2, waitsFor: [], folder: "horno", home: "horno" });
});

test("a blocked ticket names what it waits for, with the thread that opens it", () => {
  const files = [filed("01"), filed("02"), filed("03", { status: "resolved" }), filed("04", { blockedBy: ["01", "02", "03", "09"] })];
  expect(find([project(files, threads({ "pan/02": { id: "agent-7" } }))], "pan/04")).toMatchObject({
    state: "blocked",
    waitsFor: [
      { ticket: "pan/01", title: "Ticket 01", opens: "ticket:horno/pan/01" },
      { ticket: "pan/02", title: "Ticket 02", opens: "agent-7" },
      { ticket: "pan/09" },
    ],
  });
});

test("a blocker in a state that is neither open nor closed still blocks, with nothing to open", () => {
  const files = [filed("01", { status: "claimed" }), filed("02", { blockedBy: ["01"] })];
  expect(backlogOf([project(files)])).toEqual([expect.objectContaining({ ticket: "pan/02", waitsFor: [{ ticket: "pan/01", title: "Ticket 01" }] })]);
});

test("a decision and an implementation ticket with one number are two tickets", () => {
  const files = [filed("01", { namespace: "decision", status: "open" }), filed("01", { status: "resolved" }), filed("02", { blockedBy: ["01"] })];
  expect(find([project(files)], "pan/02")).toMatchObject({ state: "ready" });
  expect(find([project(files)], "pan/D01")).toMatchObject({ unblocks: 0 });
});

test("a ticket shown elsewhere, with its agent or as a run, is not offered", () => {
  const files = [filed("01"), filed("02")];
  expect(backlogOf([project(files, threads({ "pan/01": { id: "agent-7" }, "pan/02": {} }))])).toEqual([]);
});

test("a tracker's ticket is ready, with its address and no folder", () => {
  const listed = [{ id: "GH-7", title: "Encender", status: "open", url: "https://github.com/x/y/issues/7", source: "github" as const }];
  const [item] = backlogOf([project([], { listed })]);
  expect(item).toMatchObject({ id: "ticket:horno/GH-7", state: "ready", source: "github", url: "https://github.com/x/y/issues/7" });
  expect(item).not.toHaveProperty("folder");
});

test("what an agent can do alone comes first, then what unblocks more", () => {
  const files = [filed("01", { namespace: "decision", afk: false }), filed("02", { namespace: "decision", afk: false, blockedBy: ["01"] }), filed("05"), filed("06"), filed("07", { blockedBy: ["06"] })];
  expect(ticketGroups(backlogOf([project(files)]), "horno").map(({ state, tickets }) => [state, tickets.map(({ ticket }) => ticket)])).toEqual([
    ["ready", ["pan/06", "pan/05", "pan/D01"]],
    ["blocked", ["pan/07", "pan/D02"]],
  ]);
});

test("a chosen project shows only its tickets, and an empty group is left out", () => {
  const all = backlogOf([project([filed("01")]), project([filed("01"), filed("02", { blockedBy: ["01"] })], { project: "telar", home: "telar", folder: "telar" })]);
  expect(ticketGroups(all, "horno").map(({ state, tickets }) => [state, tickets.length])).toEqual([["ready", 1]]);
  expect(ticketGroups(all, "forja")).toEqual([]);
});

test("the last day holds what closed and what an open ticket's log says moved", () => {
  const files = [
    filed("01", { status: "resolved", last: { day: "2026-12-27", text: "" }, fileAt: NOW - HOUR }),
    filed("02", { status: "resolved", last: { day: "2026-12-20", text: "" }, fileAt: NOW - HOUR }),
    filed("03", { last: { day: "2026-12-27", text: "" }, fileAt: NOW - 2 * HOUR }),
    filed("04", { fileAt: NOW - HOUR }),
    filed("05", { status: "out-of-scope", fileAt: NOW - 3 * HOUR }),
    filed("06", { status: "resolved", fileAt: NOW - 24 * HOUR }),
  ];
  expect(lastDay([project(files)], NOW)).toEqual([
    { id: "ticket:horno/pan/01", home: "horno", ticket: "pan/01", title: "Ticket 01", closed: true, at: NOW - HOUR, runs: 0 },
    { id: "ticket:horno/pan/05", home: "horno", ticket: "pan/05", title: "Ticket 05", closed: true, at: NOW - 3 * HOUR, runs: 0 },
    { id: "ticket:horno/pan/03", home: "horno", ticket: "pan/03", title: "Ticket 03", closed: false, at: NOW - 2 * HOUR, runs: 0 },
  ]);
});

test("a run that ended in the last day is progress, and closes a tracker's ticket no longer listed", () => {
  const ended = [
    { ticket: "pan/01", at: NOW - HOUR, open: true },
    { ticket: "GH-7", title: "Encender", at: NOW - HOUR, open: true },
    { ticket: "GH-8", at: NOW - HOUR, open: false },
    { ticket: "GH-9", at: NOW - HOUR, open: undefined },
    { ticket: "GH-10", at: NOW - 25 * HOUR, open: true },
  ];
  expect(lastDay([project([filed("01")], { ended })], NOW).map(({ ticket, title, closed }) => [ticket, title, closed])).toEqual([
    ["GH-8", "", true],
    ["pan/01", "Ticket 01", false],
    ["GH-7", "Encender", false],
  ]);
});

test("a label whose ticket file does not exist is not a ticket that closed", () => {
  expect(lastDay([project([filed("01")], { ended: [{ ticket: "pan/99", at: NOW - HOUR, open: false }] })], NOW)).toEqual([]);
});

test("a run that ended on a ticket already closed counts it once", () => {
  const files = [filed("01", { status: "resolved", last: { day: "2026-12-27", text: "" }, fileAt: NOW - HOUR })];
  expect(lastDay([project(files, { ended: [{ ticket: "pan/01", at: NOW - 2 * HOUR, open: false }] })], NOW)).toHaveLength(1);
});

test("each ticket says how many of its runs ended in the last day", () => {
  const files = [filed("01", { status: "resolved", last: { day: "2026-12-27", text: "" }, fileAt: NOW - HOUR }), filed("02")];
  const ended = [2, 3, 25].flatMap((hours) => ["pan/01", "pan/02"].map((ticket) => ({ ticket, at: NOW - hours * HOUR, open: ticket === "pan/02" })));
  expect(lastDay([project(files, { ended })], NOW).map(({ ticket, runs }) => [ticket, runs])).toEqual([
    ["pan/01", 2],
    ["pan/02", 2],
  ]);
});
