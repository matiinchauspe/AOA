import type { QueueItem } from "../../model/queue";
import type { Message } from "./useForeman";
import { cardsOf } from "./words";

export type Asked = Readonly<Record<QueueItem["id"], QueueItem>>;

const isStopped = (item: QueueItem) => item.kind === "session" && item.sent?.state === "stopped";

/** In the rail an agent at work comes without its talk, and its card's title would fall back to its name. */
export const lastAsked = (held: Asked, items: readonly QueueItem[]): Asked => ({
  ...held,
  ...Object.fromEntries(items.filter((item) => item.state === "waiting" && !isStopped(item)).map((item) => [item.id, item])),
});

/** Only the newest card of an agent follows it, so an older one keeps what the agent asked until then. */
export function withOlder(messages: readonly Message[], asked: Asked): readonly Message[] {
  const newer = new Set<QueueItem["id"]>();
  return messages
    .toReversed()
    .map((message) => {
      const cards = cardsOf(message);
      const known = message.older ?? {};
      const older = cards.filter((id) => newer.has(id) && !(id in known));
      cards.forEach((id) => newer.add(id));
      return older.length === 0 ? message : { ...message, older: { ...known, ...Object.fromEntries(older.map((id) => [id, asked[id]])) } };
    })
    .toReversed();
}
