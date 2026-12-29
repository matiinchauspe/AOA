import { join } from "node:path";

const PREFIX = "sh:";

export const shellName = (project: string) => `${PREFIX}${project}`;

export const isShell = (windowName: string) => windowName.startsWith(PREFIX);

export interface ShellFacts {
  /** The sheet's `path`, already expanded. */
  path?: string;
  /** The clone behind each live session of the workshop that reports a directory; undefined where it has none. */
  sessionRoots: (string | undefined)[];
  projects?: string;
  isDir(path: string): boolean;
  isRepo(path: string): boolean;
}

export type ShellDir = { cwd: string; from: "path" | "session" | "convention" } | { reason: "no-repo" };

export function shellDir(project: string, facts: ShellFacts): ShellDir {
  const clone = facts.projects === undefined || project.includes("/") ? undefined : join(facts.projects, project);
  const rungs = [
    { dir: facts.path, from: "path" as const },
    ...facts.sessionRoots.map((dir) => ({ dir, from: "session" as const })),
    { dir: clone !== undefined && facts.isRepo(clone) ? clone : undefined, from: "convention" as const },
  ];
  const rung = rungs.find((r): r is { dir: string; from: typeof r.from } => r.dir !== undefined && facts.isDir(r.dir));
  return rung === undefined ? { reason: "no-repo" } : { cwd: rung.dir, from: rung.from };
}
