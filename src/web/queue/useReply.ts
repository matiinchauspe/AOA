import { useEffect, useRef, useState } from "react";
import type { PullAction } from "../../model/pulls";
import type { PullItem, QueueItem } from "../../model/queue";
import { actOnPull } from "../pulls/actOnPull";
import { loadReplies, saveReplies, settled, type Kept } from "./kept";

const SENT_MS = 4_000;

type Failure = "failed" | "gone" | { reason: string };
type Sending = "sending" | "sent" | Failure;
type Outcome = { failure: Failure } | { at?: number };

async function toAgent(agent: string, text: string): Promise<Outcome> {
  try {
    const response = await fetch("/api/answer", { method: "POST", body: JSON.stringify({ agent, text }) });
    const body = (await response.json().catch(() => undefined)) as { error?: unknown; at?: number } | undefined;
    if (response.ok) return { at: body?.at };
    return { failure: body?.error === "gone" ? "gone" : "failed" };
  } catch {
    return { failure: "failed" };
  }
}

async function toPull({ project, pull: { number } }: PullItem, order: { action: PullAction } | { action: "comment"; text: string }): Promise<Outcome> {
  const reason = await actOnPull({ project, number, ...order });
  return reason === undefined ? {} : { failure: { reason } };
}

export const takesText = (item: QueueItem) => item.kind === "pull" || (item.runs === "here" && item.why !== "prompt");

export type Reply = ReturnType<typeof useReply>;

export function useReply(queue: { items: readonly QueueItem[]; answered(item: QueueItem): void; refresh(): void }) {
  const [replies, setReplies] = useState(loadReplies);
  const [sendings, setSendings] = useState<Record<string, Sending | undefined>>({});
  const box = useRef<HTMLTextAreaElement>(null);
  const onTheWay = useRef(new Set<string>());
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  // The answer arrives renders later, when he may already be on another item.
  const latest = useRef(queue);
  latest.current = queue;
  useEffect(() => setReplies((all) => settled(all, queue.items)), [queue.items]);
  useEffect(() => saveReplies(replies), [replies]);

  const keep = (id: string, change: (kept: Kept) => Kept) => setReplies((all) => ({ ...all, [id]: change(all[id] ?? { draft: "" }) }));
  const mark = (id: string, sending?: Sending) => setSendings((all) => ({ ...all, [id]: sending }));

  async function deliver(item: QueueItem, go: () => Promise<Outcome>, text?: string): Promise<void> {
    if (onTheWay.current.has(item.id)) return;
    onTheWay.current.add(item.id);
    mark(item.id, "sending");
    box.current?.blur();
    const outcome = await go();
    onTheWay.current.delete(item.id);
    if ("failure" in outcome) {
      mark(item.id, outcome.failure);
      latest.current.refresh();
      return;
    }
    if (text !== undefined)
      keep(item.id, ({ draft }) => ({ draft: draft === text ? "" : draft, ...(outcome.at !== undefined && { sent: { text, at: outcome.at } }) }));
    mark(item.id, "sent");
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      setSendings((all) => (all[item.id] === "sent" ? { ...all, [item.id]: undefined } : all));
    }, SENT_MS);
    timers.current.add(timer);
    latest.current.answered(item);
  }

  return {
    box,
    draftOf: (id: string) => replies[id]?.draft ?? "",
    sendingOf: (id: string) => sendings[id],
    write(id: string, text: string) {
      keep(id, (kept) => ({ ...kept, draft: text }));
      setSendings((all) => (all[id] === "sending" ? all : { ...all, [id]: undefined }));
    },
    async send(item: QueueItem, text: string) {
      if (text.trim() === "") return;
      await deliver(item, () => (item.kind === "pull" ? toPull(item, { action: "comment", text }) : toAgent(item.id, text)), text);
    },
    async act(item: PullItem, action: PullAction) {
      await deliver(item, () => toPull(item, { action }));
    },
  };
}
