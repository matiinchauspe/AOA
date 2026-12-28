import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { homeOf, needsDeducing, type HomeFacts, type Touched } from "../model/home";
import type { Queue } from "../model/queue";
import { HARNESS, REPOS } from "../model/shell";
import type { HomedQueue } from "../model/channels";
import { foldersIn } from "./artifacts";

export function homed(queue: Queue, became: HomedQueue["became"], workspace: string | undefined, touched: (session: string) => Touched): HomedQueue {
  const workspaces = workspace === undefined || !existsSync(workspace) ? [] : [...new Set([workspace, realpathSync(workspace)])];
  const projects = workspaces.length === 0 ? [] : [...foldersIn(join(workspaces[0]!, REPOS)).filter((name) => !name.startsWith(".") && name !== HARNESS), HARNESS];
  const facts: HomeFacts = { projects, workspaces, isRepo: (path) => existsSync(join(path, ".git")) };
  const homes: HomedQueue["homes"] = {};
  for (const { id, kind, project } of queue.items) {
    // A pull request or a run found at the workspace's root is the harness's own; a session there can be about any project.
    if (kind === "idea") homes[id] = { project };
    else if (kind !== "session" && workspaces.includes(project)) homes[id] = { project: HARNESS };
    else homes[id] = homeOf(project, facts, kind === "session" && needsDeducing(project, facts) ? touched(id) : undefined);
  }
  return { ...queue, projects, homes, became };
}
