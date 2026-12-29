import { isAbsolute, join } from "node:path";
import { projectAt, type PlaceFacts } from "./places";
import { projectName } from "./village";

/** Tenaza's bucket for a session with no label and no known directory. */
export const NO_PROJECT = "(sin proyecto)";

export interface Home {
  project?: string;
  deduced?: true;
}

export interface HomeFacts {
  projects: readonly string[];
  places: PlaceFacts;
}

export type Touched = ReadonlyMap<string, number>;

function knownAt(path: string, { projects, places }: HomeFacts): string | undefined {
  const project = projectAt(path, places);
  return project !== undefined && projects.includes(project) ? project : undefined;
}

export function needsDeducing(project: string, facts: HomeFacts): boolean {
  if (project === NO_PROJECT) return true;
  return isAbsolute(project) && knownAt(project, facts) === undefined && !facts.places.isRepo(project);
}

export function homeOf(project: string, facts: HomeFacts, touched: Touched = new Map()): Home {
  if (!needsDeducing(project, facts)) return { project: (isAbsolute(project) && projectAt(project, facts.places)) || projectName(project) };
  const score = new Map<string, number>();
  for (const [path, times] of touched) {
    if (!isAbsolute(path) && !isAbsolute(project)) continue;
    const found = knownAt(isAbsolute(path) ? path : join(project, path), facts);
    if (found !== undefined) score.set(found, (score.get(found) ?? 0) + times);
  }
  const most = Math.max(...score.values());
  const deduced = [...score].find(([, times]) => times === most)?.[0];
  return deduced === undefined ? {} : { project: deduced, deduced: true };
}
