import { backlogOf, lastDay, type Backlog, type DayTickets, type ProjectTickets, type UnreadSource } from "../model/backlog";
import type { RunItem } from "../model/queue";
import { sheetKey, type Spawn } from "../model/village";
import type { createWorkshopService, Snapshot } from "./workshop";

export interface Channel {
  name: string;
  /** What Delegate labels its agent with. */
  label: string;
}

type Workshops = ReturnType<typeof createWorkshopService>;

function threadsByPlace({ board, sheet }: Snapshot, { runs }: Workshops, spawns: readonly Spawn[], items: readonly RunItem[]): Map<string, string | undefined> {
  const placeOf = (project: string, ticket: string) => runs.placeOf(sheet, sheetKey(project, sheet) ?? project, ticket);
  const live = board.sessions.filter(({ endedAt }) => endedAt === undefined);
  const threads = new Map<string, string | undefined>();
  for (const { project, ticket, id } of items) threads.set(placeOf(project, ticket), id);
  for (const { project, ticket } of spawns) if (ticket !== undefined) threads.set(placeOf(project, ticket), undefined);
  // A subagent can carry its run's labels, and its waits show in its parent's thread.
  const parentsLast = live.toSorted((a, b) => Number(a.parentId === undefined) - Number(b.parentId === undefined));
  for (const { id, parentId, project, ticket } of parentsLast) {
    if (ticket !== undefined) threads.set(placeOf(project, ticket), live.some((other) => other.id === parentId) ? parentId : id);
  }
  return threads;
}

/** From the board, since the memory of ended runs forgets a ticket once it closes. */
function endedOn({ board, sheet }: Snapshot, { runs }: Workshops, { project, listed }: ProjectTickets): DayTickets["ended"] {
  const keyOf = (label: string) => sheetKey(label, sheet) ?? label;
  const ticketOf = new Map(board.sessions.map(({ id, ticket }) => [id, ticket]));
  return board.sessions.flatMap(({ project: label, ticket, parentId, endedAt }) => {
    // A helper can carry its run's labels, and is not one more run.
    const isRun = parentId === undefined || ticketOf.get(parentId) !== ticket;
    if (ticket === undefined || endedAt === undefined || !isRun || runs.placeOf(sheet, keyOf(label), ticket) !== runs.placeOf(sheet, project, ticket)) return [];
    const title = listed.find(({ id }) => id === ticket)?.title;
    return [{ ticket, at: Date.parse(endedAt), open: runs.isOpen(sheet, project, ticket), ...(title !== undefined && { title }) }];
  });
}

export async function readBacklog(snapshot: Snapshot, channels: readonly Channel[], workshops: Workshops, spawns: readonly Spawn[], items: readonly RunItem[], { fresh, day }: { fresh: boolean; day: boolean }): Promise<Backlog> {
  const threads = threadsByPlace(snapshot, workshops, spawns, items);
  const unavailable: UnreadSource[] = [];

  const read = await Promise.all(
    channels.map(async ({ name, label }): Promise<ProjectTickets> => {
      const folder = workshops.folder(snapshot.sheet.get(label), label);
      const placeOf = (ticket: string) => workshops.runs.placeOf(snapshot.sheet, label, ticket);
      const { items: listed, unavailable: failed } = await workshops.tracked(snapshot, label, fresh);
      unavailable.push(...failed.map((source) => ({ home: name, ...source })));
      let files: ProjectTickets["files"] = [];
      try {
        files = workshops.runs.filed(folder);
      } catch (error) {
        unavailable.push({ home: name, source: "artifacts", reason: error instanceof Error ? error.message : String(error) });
      }
      return { project: label, home: name, folder, files, listed, threadOf: (ticket) => (threads.has(placeOf(ticket)) ? { id: threads.get(placeOf(ticket)) } : undefined) };
    }),
  );
  return { items: backlogOf(read), unavailable, ...(day && { day: lastDay(read.map((project) => ({ ...project, ended: endedOn(snapshot, workshops, project) })), Date.now()) }) };
}
