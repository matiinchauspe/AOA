import type { Home } from "./home";
import { isQueued, type Queue, type QueueItem } from "./queue";

export interface HomedQueue extends Queue {
  projects: string[];
  homes: Record<QueueItem["id"], Home>;
}

export const THREAD_STATES = ["needs", "running"] as const;

export interface ThreadGroup {
  state: (typeof THREAD_STATES)[number];
  threads: QueueItem[];
  forgotten: QueueItem[];
}

/** Without a `project`, the threads that have none. */
export type Chosen = Pick<Home, "project">;

const lastMoved = ({ since }: QueueItem) => Date.parse(since ?? "") || 0;

export const inProject = (items: readonly QueueItem[], homes: HomedQueue["homes"], chosen?: Chosen) =>
  items.filter(({ id }) => chosen === undefined || homes[id]?.project === chosen.project);

export function threadGroups(items: readonly QueueItem[], homes: HomedQueue["homes"], chosen?: Chosen): ThreadGroup[] {
  const mine = inProject(items, homes, chosen);
  const groups: Record<ThreadGroup["state"], Omit<ThreadGroup, "state">> = {
    needs: { threads: mine.filter(isQueued), forgotten: mine.filter((item) => item.forgotten) },
    running: { threads: mine.filter((item) => item.state !== "waiting").toSorted((a, b) => lastMoved(b) - lastMoved(a)), forgotten: [] },
  };
  return THREAD_STATES.map((state) => ({ state, ...groups[state] })).filter(({ threads, forgotten }) => threads.length + forgotten.length > 0);
}

export interface ProjectRow extends Chosen {
  needs: number;
  threads: number;
}

export function projectRows(items: readonly QueueItem[], homes: HomedQueue["homes"], projects: readonly string[]): ProjectRow[] {
  const rows = new Map<string | undefined, ProjectRow>(projects.map((project) => [project, { project, needs: 0, threads: 0 }]));
  for (const item of items) {
    const project = homes[item.id]?.project;
    const row = rows.get(project) ?? { ...(project !== undefined && { project }), needs: 0, threads: 0 };
    row.threads += 1;
    if (isQueued(item)) row.needs += 1;
    rows.set(project, row);
  }
  return [...rows.values()].toSorted((a, b) => Number(a.project === undefined) - Number(b.project === undefined) || b.threads - a.threads || a.project!.localeCompare(b.project!));
}
