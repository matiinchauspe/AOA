import type { QueueItem } from "../../model/queue";

/** `picked` is an agent he chose to look at, which stays in front whether or not it waits. */
export interface Place {
  id?: string;
  picked?: boolean;
}

export const inQueue = (items: readonly QueueItem[]) => items.filter((item) => item.state === "waiting");

export function frontOf(items: readonly QueueItem[], { id, picked = false }: Place): QueueItem | undefined {
  const chosen = id === undefined ? undefined : items.find((item) => item.id === id || item.helpers.includes(id));
  if (chosen && (picked || chosen.state === "waiting")) return chosen;
  return inQueue(items)[0];
}

export function besides(items: readonly QueueItem[], front: QueueItem | undefined, step: 1 | -1): string | undefined {
  const queue = inQueue(items);
  const at = queue.findIndex((item) => item.id === front?.id);
  if (at === -1) return queue.at(step === 1 ? 0 : -1)?.id;
  return queue[(at + step + queue.length) % queue.length]?.id;
}
