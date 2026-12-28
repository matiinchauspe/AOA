import { isQueued, type QueueItem } from "../../model/queue";

export interface Place {
  id?: string;
  picked?: boolean;
  /** Whose thread shows a subagent's work, kept because the subagent ends first. */
  owner?: string;
  /** He opened no thread or closed it. The rail, which always shows one, does not look at this. */
  none?: boolean;
}

export const inQueue = (items: readonly QueueItem[]) => items.filter(isQueued);

export function frontOf(items: readonly QueueItem[], { id, picked = false, owner }: Place): QueueItem | undefined {
  const chosen = id === undefined ? undefined : items.find((item) => item.id === id || item.id === owner || (item.kind === "session" && item.helpers.includes(id)));
  if (chosen && (picked || isQueued(chosen))) return chosen;
  if (picked) return undefined;
  return inQueue(items)[0];
}

export function besides(items: readonly QueueItem[], front: QueueItem | undefined, step: 1 | -1): string | undefined {
  const queue = inQueue(items);
  const at = queue.findIndex((item) => item.id === front?.id);
  if (at === -1) return queue.at(step === 1 ? 0 : -1)?.id;
  return queue[(at + step + queue.length) % queue.length]?.id;
}
