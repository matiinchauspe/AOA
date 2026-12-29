import { existsSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { PlaceFacts } from "../model/places";
import type { Sheet } from "../model/sheet";

export interface Places {
  /** Yunque's home, with its batons, artifacts, ideas and worktrees. */
  yunque?: string;
  /** The folder with one clone per project. */
  projects?: string;
}

export const expand = (path: string, home = homedir()) => (path.startsWith("~/") ? join(home, path.slice(2)) : path);

export function placesFrom(env: Record<string, string | undefined>, home: string): Places {
  const folder = (value: string | undefined) => (value ? resolve(expand(value, home)) : undefined);
  const projects = folder(env.ALDEA_PROJECTS);
  return { yunque: folder(env.YUN_HOME) ?? join(home, ".yun"), ...(projects !== undefined && { projects }) };
}

export function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** A worktree's `.git` is a file. */
export const isRepo = (path: string) => existsSync(join(path, ".git"));

export function real(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

const spellings = (path: string | undefined) => (path === undefined ? [] : [...new Set([path, real(path)])]);

/** For one reading of the board: each folder is looked at on disk once. */
export function placeFacts({ yunque, projects }: Places, sheet: Sheet): PlaceFacts {
  const named = [...sheet].flatMap(([project, { path }]) => spellings(path && expand(path)).map((folder) => [folder, project] as const));
  const asked = new Map<string, boolean>();
  const isRepoOnce = (path: string) => {
    const known = asked.get(path) ?? isRepo(path);
    asked.set(path, known);
    return known;
  };
  return {
    yunque: spellings(yunque),
    projects: spellings(projects),
    named: new Map(named),
    isRepo: isRepoOnce,
    isProject: (name) => sheet.has(name) || (projects !== undefined && isRepoOnce(join(projects, name))),
  };
}
