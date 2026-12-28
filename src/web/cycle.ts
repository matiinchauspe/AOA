import { cycleNext } from "../model/cycle";
import { nextWorkshopWith, type PullKind } from "../model/plates";
import { agentsWorking, type QueueItem } from "../model/queue";
import type { Village } from "../model/village";
import type { Plates } from "./usePlates";

export type Counter = "working" | PullKind;

export type CycleTarget = { kind: "agent"; id: QueueItem["id"] } | { kind: "workshop"; project: string };

interface Counted {
  village: Village;
  plates: Plates | undefined;
  items: readonly QueueItem[];
}

/** `current` is an agent id for `working` but a workshop project for the PR counters. */
export function cycleTarget(counter: Counter, { village, plates, items }: Counted, current?: string): CycleTarget | undefined {
  if (counter === "working") {
    const agent = cycleNext(agentsWorking(items), ({ id }) => id, current);
    return agent && { kind: "agent", id: agent.id };
  }
  const workshop = nextWorkshopWith(village, plates, counter, current);
  return workshop && { kind: "workshop", project: workshop.project };
}
