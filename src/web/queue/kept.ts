import type { QueueItem } from "../../model/queue";

/** Kept per tab, so two tabs on the same agent do not write over each other's text. */
const KEY = "aldea.replies.v2";

/** `text` is the part he typed, which goes back to the box when it does not arrive. Without `at` it is still on its way. */
export interface SentText {
  said: string;
  text?: string;
  from: number;
  at?: number;
  back?: true;
}

export interface Kept {
  draft: string;
  sent?: SentText;
}

export type Replies = Readonly<Record<string, Kept>>;

export const broughtBack = (draft: string, text: string | undefined) =>
  text === undefined || draft === text ? draft : draft === "" ? text : `${text}\n${draft}`;

/** The page that would have heard whether it arrived is gone. */
const unheard = (kept: Kept): Kept => (kept.sent && kept.sent.at === undefined ? { draft: broughtBack(kept.draft, kept.sent.text) } : kept);

export function loadReplies(): Replies {
  try {
    const replies = (JSON.parse(window.sessionStorage.getItem(KEY) ?? "{}") as Replies | null) ?? {};
    return Object.fromEntries(Object.entries(replies).map(([id, kept]) => [id, unheard(kept)]));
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
  if (sent?.at === undefined || arrival?.at !== sent.at) return kept;
  if (arrival.state === "taken") return sent.back ? { draft: draft === sent.text ? "" : draft, sent: { ...sent, back: undefined } } : kept;
  if (arrival.state !== "returned" || sent.back) return kept;
  return { draft: broughtBack(draft, sent.text), sent: { ...sent, back: true } };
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
