import { join } from "node:path";
import { homeOf, needsDeducing, type HomeFacts, type Touched } from "../model/home";
import type { Queue } from "../model/queue";
import type { Sheet } from "../model/sheet";
import type { HomedQueue } from "../model/channels";
import { foldersIn } from "./artifacts";
import { isRepo, placeFacts, type Places } from "./places";
import type { Snapshot } from "./workshop";

function projectsOf({ projects }: Places, sheet: Sheet, named: ReadonlyMap<string, string>): string[] {
  const clones = projects === undefined ? [] : foldersIn(projects).filter((name) => !name.startsWith(".") && !named.has(join(projects, name)) && isRepo(join(projects, name)));
  return [...new Set([...clones, ...sheet.keys()])].toSorted();
}

export function homed(queue: Queue, became: HomedQueue["became"], places: Places, { sheet, onlyListed }: Pick<Snapshot, "sheet" | "onlyListed">, touched: (session: string) => Touched): HomedQueue {
  const at = placeFacts(places, sheet);
  const projects = onlyListed ? [...sheet.keys()].toSorted() : projectsOf(places, sheet, at.named);
  const facts: HomeFacts = { projects, places: at };
  const homes: HomedQueue["homes"] = {};
  for (const { id, kind, project } of queue.items) {
    // Only a session can be about another project than the one it reports.
    if (kind === "idea") homes[id] = { project };
    else homes[id] = homeOf(project, facts, kind === "session" && needsDeducing(project, facts) ? touched(id) : undefined);
    const { project: home } = homes[id]!;
    if (onlyListed && home !== undefined && !sheet.has(home)) homes[id] = {};
  }
  return { ...queue, projects, homes, became };
}
