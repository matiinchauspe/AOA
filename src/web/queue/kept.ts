import type { QueueItem } from "../../model/queue";

/** Kept per tab, so two tabs on the same agent do not write over each other's text. */
const KEY = "aldea.replies";

export interface Kept {
  draft: string;
  sent?: { text: string; at: number; back?: true };
}

export type Replies = Readonly<Record<string, Kept>>;

export function loadReplies(): Replies {
  try {
    return (JSON.parse(window.sessionStorage.getItem(KEY) ?? "{}") as Replies | null) ?? {};
  } catch {
    return {};
  }
}

export function saveReplies(replies: Replies): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(replies));
  } catch {
    // Without storage the text still lives as long as the page.
  }
}

function settledOne(kept: Kept, item: QueueItem): Kept {
  const { draft, sent } = kept;
  const arrival = item.kind === "session" ? item.sent : undefined;
  // The queue on the page can be older than his last answer, and would speak of the one before.
  if (sent === undefined || arrival?.at !== sent.at) return kept;
  if (arrival.state === "taken") return { draft: sent.back && draft === sent.text ? "" : draft };
  if (arrival.state !== "returned" || sent.back) return kept;
  return { draft: draft === "" || draft === sent.text ? sent.text : `${sent.text}\n${draft}`, sent: { ...sent, back: true } };
}

export function settled(replies: Replies, items: readonly QueueItem[]): Replies {
  let next = replies;
  for (const item of items) {
    const kept = replies[item.id];
    const now = kept && settledOne(kept, item);
    if (now !== undefined && now !== kept) next = { ...next, [item.id]: now };
  }
  return next;
}
