import { basename, isAbsolute, join, relative } from "node:path";
import type { Board } from "./board";

/** Each folder under every spelling a session can report: as configured and as its real path. */
export interface PlaceFacts {
  yunque: readonly string[];
  projects: readonly string[];
  /** The folders the sheet's `path` names, with their project. */
  named: ReadonlyMap<string, string>;
  isRepo(path: string): boolean;
  /** Has a table on the sheet, or its clone in the projects folder. */
  isProject(name: string): boolean;
}

/** The project whose clone hands out worktrees that other projects' agents run in. */
export const HARNESS = "yunque";

const FILED = ["worktrees", "artifacts"];

const inside = (root: string, path: string) => {
  const rest = relative(root, path);
  return rest !== ".." && !rest.startsWith("../") ? rest : undefined;
};

const rootOf = (roots: Iterable<string>, path: string) =>
  [...roots].filter((root) => inside(root, path) !== undefined).toSorted((a, b) => b.length - a.length)[0];

const partsIn = (root: string, path: string) => inside(root, path)!.split("/");

/** Whose a folder is by where it stands. */
export function ownerOf(path: string, { yunque, projects, named, isRepo }: PlaceFacts): string | undefined {
  const table = rootOf(named.keys(), path);
  if (table !== undefined) return named.get(table);
  const home = rootOf(yunque, path);
  const [kind, filed] = home === undefined ? [] : partsIn(home, path);
  if (kind !== undefined && FILED.includes(kind)) return filed;
  const root = rootOf(projects, path);
  if (root === undefined || root === path) return undefined;
  let at = root;
  return partsIn(root, path).find((name) => isRepo((at = join(at, name))));
}

/** A repo anywhere else is of the project it is called like: agents of any project run in Orca's worktrees of yunque. */
export function projectAt(path: string, facts: PlaceFacts): string | undefined {
  const name = basename(path);
  return ownerOf(path, facts) ?? (facts.isProject(name) && facts.isRepo(path) ? name : undefined);
}

/** Done once, as the board arrives, so nothing after it has to read a project out of a folder. */
export function placed(board: Board, facts: PlaceFacts): Board {
  const folders = new Set(board.sessions.map(({ project }) => project).filter(isAbsolute));
  const owners = new Map([...folders].map((folder) => [folder, projectAt(folder, facts)]));
  return {
    ...board,
    sessions: board.sessions.map((session) => {
      const project = owners.get(session.project);
      return project === undefined ? session : { ...session, project, dir: session.project };
    }),
  };
}
