import type { QueueItem } from "../../model/queue";

export type Asked = Readonly<Record<QueueItem["id"], QueueItem>>;

/** The rail reads no talk of an agent at work, so its item alone would leave a card with no title but a name. */
export const lastAsked = (held: Asked, items: readonly QueueItem[]): Asked => ({
  ...held,
  ...Object.fromEntries(items.filter(({ state }) => state === "waiting").map((item) => [item.id, item])),
});
