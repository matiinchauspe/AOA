import { movedAt, type TicketLog } from "./runs";
import type { Chosen } from "./threads";
import { blockersOf, isClosed, ticketId, type FileTicket, type Ticket } from "./tickets";

export interface FiledTicket {
  ticket: FileTicket;
  last?: TicketLog["last"];
  fileAt: number;
}

export interface ProjectTickets {
  /** What Delegate labels the agent with: a git root path, for the workshop of an unlabelled session. */
  project: string;
  home: string;
  folder: string;
  files: readonly FiledTicket[];
  /** What the trackers list, which is only what is open. */
  listed: readonly Ticket[];
  /** Tickets that already have a thread, their agent's or their run's; undefined while a new agent has not said who it is. */
  placed: ReadonlyMap<string, string | undefined>;
  ended: readonly { ticket: string; title?: string; at: number; open: boolean | undefined }[];
}

export interface Blocker {
  ticket: string;
  title?: string;
  opens?: string;
}

export interface TicketItem extends Pick<Ticket, "title" | "source" | "url" | "afk"> {
  kind: "ticket";
  id: string;
  state: "ready" | "blocked";
  project: string;
  home: string;
  ticket: string;
  folder?: string;
  unblocks: number;
  waitsFor: Blocker[];
}

export interface DayEntry {
  id: string;
  home: string;
  ticket: string;
  title: string;
  closed: boolean;
  at: number;
}

const DAY_MS = 24 * 60 * 60_000;

const itemId = (home: string, ticket: string) => `ticket:${home}/${ticket}`;

const isOpen = ({ status }: FileTicket) => status === "open";

function filedItems({ project, home, folder, files, placed }: ProjectTickets): TicketItem[] {
  const tickets = files.map(({ ticket }) => ticket);
  const open = tickets.filter(isOpen).map((ticket) => ({ ticket, id: ticketId(ticket), blockers: blockersOf(ticket, tickets) }));
  return open
    .filter(({ id }) => !placed.has(id))
    .map(({ ticket, id, blockers }) => ({
      kind: "ticket",
      id: itemId(home, id),
      state: blockers.length > 0 ? "blocked" : "ready",
      project,
      home,
      ticket: id,
      title: ticket.title,
      source: "artifacts",
      afk: ticket.afk,
      folder,
      unblocks: open.filter((other) => other.blockers.some((blocker) => blocker.id === id)).length,
      waitsFor: blockers.map(({ id: blocker, ticket: found }) => {
        const opens = !found || !isOpen(found) ? undefined : placed.has(blocker) ? placed.get(blocker) : itemId(home, blocker);
        return { ticket: blocker, ...(found && { title: found.title }), ...(opens !== undefined && { opens }) };
      }),
    }));
}

function listedItems({ project, home, listed, placed }: ProjectTickets): TicketItem[] {
  return listed
    .filter(({ id }) => !placed.has(id))
    .map(({ id, title, source, url, afk }) => ({
      kind: "ticket",
      id: itemId(home, id),
      state: "ready",
      project,
      home,
      ticket: id,
      title,
      source,
      ...(url !== undefined && { url }),
      ...(afk !== undefined && { afk }),
      unblocks: 0,
      waitsFor: [],
    }));
}

export function backlogOf(projects: readonly ProjectTickets[]): TicketItem[] {
  return projects
    .flatMap((project) => [...filedItems(project), ...listedItems(project)])
    .toSorted((a, b) => Number(b.afk === true) - Number(a.afk === true) || b.unblocks - a.unblocks || a.home.localeCompare(b.home) || a.ticket.localeCompare(b.ticket, undefined, { numeric: true }));
}

export interface TicketGroup {
  state: TicketItem["state"];
  tickets: TicketItem[];
}

export function ticketGroups(items: readonly TicketItem[], chosen?: Chosen): TicketGroup[] {
  const mine = items.filter(({ home }) => chosen === undefined || home === chosen.project);
  const inOrder = (a: TicketItem, b: TicketItem) => a.home.localeCompare(b.home) || a.ticket.localeCompare(b.ticket, undefined, { numeric: true });
  const groups: TicketGroup[] = [
    { state: "ready", tickets: mine.filter(({ state }) => state === "ready") },
    { state: "blocked", tickets: mine.filter(({ state }) => state === "blocked").toSorted(inOrder) },
  ];
  return groups.filter(({ tickets }) => tickets.length > 0);
}

export function lastDay(projects: readonly ProjectTickets[], now: number): DayEntry[] {
  const entries = projects.flatMap(({ home, files, ended }) => {
    const found = new Map<string, DayEntry>();
    const add = (ticket: string, title: string, closed: boolean, at: number) => {
      if (now - at >= DAY_MS || (found.get(ticket)?.at ?? 0) >= at) return;
      found.set(ticket, { id: itemId(home, ticket), home, ticket, title, closed, at });
    };
    const inFiles = new Map(files.map(({ ticket }) => [ticketId(ticket), ticket]));
    for (const { ticket, last, fileAt } of files) {
      const closed = isClosed(ticket);
      if (closed || last) add(ticketId(ticket), ticket.title, closed, movedAt(last?.day, fileAt, now));
    }
    for (const { ticket, title, at, open } of ended) {
      const file = inFiles.get(ticket);
      if (file ? isOpen(file) : open !== undefined) add(ticket, file?.title ?? title ?? "", file === undefined && open === false, at);
    }
    return [...found.values()];
  });
  return entries.toSorted((a, b) => Number(b.closed) - Number(a.closed) || b.at - a.at);
}
