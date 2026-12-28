import { movedAt, type TicketLog } from "./runs";
import { blockersOf, FILE_TICKET, isClosed, ticketId, type FileTicket, type Ticket, type TicketList } from "./tickets";

export interface FiledTicket {
  ticket: FileTicket;
  last?: TicketLog["last"];
  fileAt: number;
}

export interface ProjectTickets {
  /** The label Delegate gives its agent. `home` is the channel. */
  project: string;
  home: string;
  folder: string;
  files: readonly FiledTicket[];
  /** Trackers list only what is open. */
  listed: readonly Ticket[];
  /** The thread of the agent or the run that has the ticket. It has no id until a new agent's session appears. */
  threadOf(ticket: string): { id?: string } | undefined;
}

export type UnreadSource = TicketList["unavailable"][number] & { home: string };

export interface Backlog {
  items: TicketItem[];
  unavailable: UnreadSource[];
  /** Only with every channel's. */
  day?: DayEntry[];
}

export interface DayTickets extends Pick<ProjectTickets, "home" | "files"> {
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
  runs: number;
}

export const homeOfTicket = (id: string): string | undefined => id.match(/^ticket:([^/]+)\//)?.[1];

const DAY_MS = 24 * 60 * 60_000;

const itemId = (home: string, ticket: string) => `ticket:${home}/${ticket}`;

const isOpen = ({ status }: FileTicket) => status === "open";

function filedItems({ project, home, folder, files, threadOf }: ProjectTickets): TicketItem[] {
  const tickets = files.map(({ ticket }) => ticket);
  const open = tickets.filter(isOpen).map((ticket) => ({ ticket, id: ticketId(ticket), blockers: blockersOf(ticket, tickets) }));
  return open
    .filter(({ id }) => !threadOf(id))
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
        const opens = !found || !isOpen(found) ? undefined : (threadOf(blocker) ?? { id: itemId(home, blocker) }).id;
        return { ticket: blocker, ...(found && { title: found.title }), ...(opens !== undefined && { opens }) };
      }),
    }));
}

function listedItems({ project, home, listed, threadOf }: ProjectTickets): TicketItem[] {
  return listed
    .filter(({ id }) => !threadOf(id))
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

export function ticketGroups(items: readonly TicketItem[], project: string): TicketGroup[] {
  const mine = items.filter(({ home }) => home === project);
  const inOrder = (a: TicketItem, b: TicketItem) => a.home.localeCompare(b.home) || a.ticket.localeCompare(b.ticket, undefined, { numeric: true });
  const groups: TicketGroup[] = [
    { state: "ready", tickets: mine.filter(({ state }) => state === "ready") },
    { state: "blocked", tickets: mine.filter(({ state }) => state === "blocked").toSorted(inOrder) },
  ];
  return groups.filter(({ tickets }) => tickets.length > 0);
}

export function lastDay(projects: readonly DayTickets[], now: number): DayEntry[] {
  const entries = projects.flatMap(({ home, files, ended }) => {
    const found = new Map<string, DayEntry>();
    const runs = Map.groupBy(ended.filter(({ at }) => now - at < DAY_MS), ({ ticket }) => ticket);
    const add = (ticket: string, title: string, closed: boolean, at: number) => {
      if (now - at >= DAY_MS || (found.get(ticket)?.at ?? 0) >= at) return;
      found.set(ticket, { id: itemId(home, ticket), home, ticket, title, closed, at, runs: runs.get(ticket)?.length ?? 0 });
    };
    const inFiles = new Map(files.map(({ ticket }) => [ticketId(ticket), ticket]));
    for (const { ticket, last, fileAt } of files) {
      const closed = isClosed(ticket);
      if (closed || last) add(ticketId(ticket), ticket.title, closed, movedAt(last?.day, fileAt, now));
    }
    for (const { ticket, title, at, open } of ended) {
      const file = inFiles.get(ticket);
      // A label with a typo, or of a deleted file, is no ticket that closed.
      if (file ? isOpen(file) : open !== undefined && !FILE_TICKET.test(ticket)) add(ticket, file?.title ?? title ?? "", file === undefined && open === false, at);
    }
    return [...found.values()];
  });
  return entries.toSorted((a, b) => Number(b.closed) - Number(a.closed) || b.at - a.at);
}
