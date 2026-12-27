import type { QueueItem } from "../../model/queue";

export interface Place {
  id?: string;
  picked?: boolean;
}

export const isQueued = (item: QueueItem) => item.state === "waiting" && !item.forgotten;

export const inQueue = (items: readonly QueueItem[]) => items.filter(isQueued);

export function frontOf(items: readonly QueueItem[], { id, picked = false }: Place): QueueItem | undefined {
  const chosen = id === undefined ? undefined : items.find((item) => item.id === id || (item.kind === "session" && item.helpers.includes(id)));
  if (chosen && (picked || isQueued(chosen))) return chosen;
  return inQueue(items)[0];
}

export function besides(items: readonly QueueItem[], front: QueueItem | undefined, step: 1 | -1): string | undefined {
  const queue = inQueue(items);
  const at = queue.findIndex((item) => item.id === front?.id);
  if (at === -1) return queue.at(step === 1 ? 0 : -1)?.id;
  return queue[(at + step + queue.length) % queue.length]?.id;
}
