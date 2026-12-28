import type { Home } from "./home";
import type { Outcome } from "./starts";
import { isQueued, type Queue, type QueueItem, type SessionItem } from "./queue";

export interface HomedQueue extends Queue {
  projects: string[];
  homes: Record<QueueItem["id"], Home>;
  /** What came of each thread that opened before its agent had a session. */
  became: Record<QueueItem["id"], Outcome>;
}

/** A project's name. Without one it is `# general`. */
export type Channel = string | undefined;

const openedAt = ({ opened }: QueueItem) => Date.parse(opened ?? "") || Number.POSITIVE_INFINITY;

/** By when each thread opened, which never changes, so a post stays where he saw it. */
const byOpening = (a: QueueItem, b: QueueItem) => (openedAt(a) === openedAt(b) ? a.id.localeCompare(b.id) : openedAt(a) - openedAt(b));

export function postsOf(items: readonly QueueItem[], homes: HomedQueue["homes"], channel?: Channel): QueueItem[] {
  const inGeneral = (item: QueueItem) => isQueued(item) || item.wrote === true || homes[item.id]?.project === undefined;
  return items.filter((item) => (channel === undefined ? inGeneral(item) : homes[item.id]?.project === channel)).toSorted(byOpening);
}

export interface ProjectRow {
  project: string;
  waiting: number;
  threads: number;
}

export function projectRows(items: readonly QueueItem[], homes: HomedQueue["homes"], projects: readonly string[]): ProjectRow[] {
  const rows = new Map<string, ProjectRow>(projects.map((project) => [project, { project, waiting: 0, threads: 0 }]));
  for (const item of items) {
    const project = homes[item.id]?.project;
    if (project === undefined) continue;
    const row = rows.get(project) ?? { project, waiting: 0, threads: 0 };
    row.threads += 1;
    if (isQueued(item)) row.waiting += 1;
    rows.set(project, row);
  }
  return [...rows.values()].toSorted((a, b) => b.waiting - a.waiting || Number(b.threads > 0) - Number(a.threads > 0) || a.project.localeCompare(b.project));
}

/** The items already come with the ones that wait first. */
export const agentsOf = (items: readonly QueueItem[]) => items.filter((item): item is SessionItem => item.kind === "session");

export interface Messages {
  count: number;
  /** The start of a long talk is not read, so there are more. */
  partial?: true;
}

export function messagesIn(item: QueueItem): Messages | undefined {
  if (item.kind === "session") return item.talk?.ok ? { count: item.talk.count, ...(item.talk.partial && { partial: true }) } : undefined;
  if (item.kind === "pull") return { count: item.pull.remarks.some(({ mine, text }) => !mine && text !== "") ? 2 : 1 };
  if (item.kind === "idea") return undefined;
  const { parked, last } = item;
  return { count: (parked ? [parked.question, parked.recommendation, parked.before] : [last?.text]).filter(Boolean).length };
}
