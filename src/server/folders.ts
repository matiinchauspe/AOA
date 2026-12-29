import { basename, dirname, isAbsolute, join } from "node:path";
import { HARNESS, ownerOf, projectAt } from "../model/places";
import { shellDir, type ShellDir } from "../model/shell";
import { gitCommonDir, gitRoot } from "./github";
import { expand, isDir, isRepo, placeFacts, real, type Places } from "./places";
import type { Snapshot } from "./workshop";

export interface FolderOptions {
  gitRoot?(dir: string): Promise<string | undefined>;
  commonDir?(dir: string): Promise<string | undefined>;
}

export interface Found {
  dir: ShellDir;
  /** All there is of it is a worktree of another project's clone, whose GitHub is not this project's. */
  lent: boolean;
}

export type Folders = ReturnType<typeof createFolders>;

/** Where each project's repo is, for the terminal, the GitHub lookup and the agents alike. */
export function createFolders(places: Places, options: FolderOptions = {}) {
  const rootOf = options.gitRoot ?? gitRoot;
  const commons = new Map<string, Promise<string | undefined>>();

  function commonOf(dir: string): Promise<string | undefined> {
    const known = commons.get(dir);
    if (known) return known;
    const asked = (options.commonDir ?? gitCommonDir)(dir);
    commons.set(dir, asked);
    asked.catch(() => commons.delete(dir));
    return asked;
  }

  /** A worktree has its own agent at work in it, so a new one goes to the clone it was cut from. */
  async function cloneOf(root: string): Promise<string> {
    const common = await commonOf(root);
    const clone = common !== undefined && basename(common) === ".git" ? dirname(common) : root;
    return real(clone) === real(root) || !isDir(clone) ? root : clone;
  }

  return {
    /** Throws when git fails, which must not read as a project with no folder. */
    async find({ village, sheet }: Snapshot, project: string): Promise<Found> {
      const facts = placeFacts(places, sheet);
      if (isAbsolute(project)) {
        const root = isDir(project) ? await rootOf(project) : undefined;
        if (root === undefined) return { dir: { reason: "no-repo" }, lent: false };
        return { dir: { cwd: root, from: "session" }, lent: projectAt(await cloneOf(root), facts) === HARNESS };
      }

      const named = sheet.get(project)?.path;
      const path = named === undefined ? undefined : expand(named);
      const isNamed = path !== undefined && isDir(path);
      // A removed folder is skipped before git is asked, which would otherwise fail rather than say "no repo".
      const dirs = new Set(village.apprentices.flatMap(({ place, project: of, dir }) => (!isNamed && place === "workshop" && of === project && dir !== undefined && isAbsolute(dir) && isDir(dir) ? [dir] : [])));
      const direct = places.projects === undefined ? undefined : join(places.projects, project);
      let lent = false;
      const sessionRoots = await Promise.all(
        [...dirs].map(async (dir) => {
          const root = await rootOf(dir);
          if (root === undefined) return undefined;
          const clone = await cloneOf(root);
          // A worktree only called like the project, such as Orca's of yunque, leads to another project's clone.
          if (ownerOf(root, facts) === undefined && ![undefined, project].includes(projectAt(clone, facts))) {
            lent = true;
            return undefined;
          }
          // Two clones in the projects folder can share a name: the one right in it is the project's.
          return direct !== undefined && isRepo(direct) && facts.projects.some((folder) => clone.startsWith(`${folder}/`)) ? direct : clone;
        }),
      );
      const dir = shellDir(project, { path, sessionRoots, projects: places.projects, isDir, isRepo });
      return { dir, lent: lent && "reason" in dir };
    },
  };
}
