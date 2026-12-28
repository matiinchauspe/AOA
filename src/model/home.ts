import { isAbsolute, join, relative } from "node:path";
import { HARNESS, REPOS } from "./shell";
import { projectName } from "./village";

/** Tenaza's bucket for a session with no label and no known directory. */
export const NO_PROJECT = "(sin proyecto)";

export interface Home {
  project?: string;
  deduced?: true;
}

export interface HomeFacts {
  projects: readonly string[];
  /** Its real path too, since a session can report either. */
  workspaces: readonly string[];
  isRepo(path: string): boolean;
}

export type Touched = ReadonlyMap<string, number>;

const inside = (root: string, path: string) => {
  const rest = relative(root, path);
  return rest !== ".." && !rest.startsWith("../") ? rest : undefined;
};

function underWorkspace(path: string, { workspaces }: HomeFacts): string | undefined {
  return workspaces.map((root) => inside(root, path)).find((rest) => rest !== undefined);
}

/** The folder's project, when the path is inside a repo, a worktree or a project's artifacts. */
function projectAt(rest: string): string | undefined {
  const parts = rest.split("/");
  if (parts[0] === REPOS || parts[0] === ".worktrees") return parts[1];
  return parts[0] === ".yun" && parts[1] === "artifacts" ? parts[2] : undefined;
}

export function needsDeducing(project: string, facts: HomeFacts): boolean {
  if (project === NO_PROJECT) return true;
  if (!isAbsolute(project)) return false;
  const rest = underWorkspace(project, facts);
  return rest === undefined ? !facts.isRepo(project) : projectAt(rest) === undefined;
}

export function homeOf(project: string, facts: HomeFacts, touched: Touched = new Map()): Home {
  if (!needsDeducing(project, facts)) {
    const rest = isAbsolute(project) ? underWorkspace(project, facts) : undefined;
    return { project: (rest !== undefined && projectAt(rest)) || projectName(project) };
  }
  const opened = isAbsolute(project) && underWorkspace(project, facts) !== undefined ? project : undefined;
  const score = new Map<string, number>();
  let harness = false;
  for (const [path, times] of touched) {
    const whole = isAbsolute(path) ? path : opened && join(opened, path);
    const rest = whole === undefined ? undefined : underWorkspace(whole, facts);
    if (rest === undefined) continue;
    const found = projectAt(rest);
    if (found !== undefined && facts.projects.includes(found)) score.set(found, (score.get(found) ?? 0) + times);
    // A relative path may be from a folder the agent moved to, so only a whole one tells the harness's files.
    if (found === undefined && isAbsolute(path) && rest !== "" && ![".yun", REPOS, ".worktrees"].includes(rest.split("/")[0]!)) harness = true;
  }
  const most = Math.max(...score.values());
  const deduced = [...score].find(([, times]) => times === most)?.[0] ?? (harness ? HARNESS : undefined);
  return deduced === undefined ? {} : { project: deduced, deduced: true };
}
