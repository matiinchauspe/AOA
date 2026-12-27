import { useEffect, useRef, useState } from "react";
import type { PullAction } from "../../model/pulls";
import type { PullItem, QueueItem } from "../../model/queue";
import { actOnPull } from "../pulls/actOnPull";

const SENT_MS = 4_000;

type Failure = "failed" | "gone" | { reason: string };
type Sending = "sending" | "sent" | Failure;

async function failureOf(response: Response): Promise<Failure | undefined> {
  if (response.ok) return undefined;
  const body = (await response.json().catch(() => undefined)) as { error?: unknown } | undefined;
  return body?.error === "gone" ? "gone" : "failed";
}

const toAgent = (agent: string, text: string): Promise<Failure | undefined> =>
  fetch("/api/answer", { method: "POST", body: JSON.stringify({ agent, text }) }).then(failureOf, () => "failed");

async function toPull({ project, pull: { number } }: PullItem, order: { action: PullAction } | { action: "comment"; text: string }): Promise<Failure | undefined> {
  const reason = await actOnPull({ project, number, ...order });
  return reason === undefined ? undefined : { reason };
}

export const takesText = (item: QueueItem) => item.kind === "pull" || (item.runs === "here" && item.why !== "prompt");

export type Reply = ReturnType<typeof useReply>;

export function useReply(queue: { answered(item: QueueItem): void; refresh(): void }) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [sendings, setSendings] = useState<Record<string, Sending | undefined>>({});
  const box = useRef<HTMLTextAreaElement>(null);
  const onTheWay = useRef(new Set<string>());
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  // The answer arrives renders later, when he may already be on another item.
  const latest = useRef(queue);
  latest.current = queue;

  const mark = (id: string, sending?: Sending) => setSendings((all) => ({ ...all, [id]: sending }));

  /** Resolves to whether it arrived. */
  async function deliver(item: QueueItem, go: () => Promise<Failure | undefined>): Promise<boolean> {
    if (onTheWay.current.has(item.id)) return false;
    onTheWay.current.add(item.id);
    mark(item.id, "sending");
    box.current?.blur();
    const failure = await go();
    onTheWay.current.delete(item.id);
    if (failure) {
      mark(item.id, failure);
      latest.current.refresh();
      return false;
    }
    mark(item.id, "sent");
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      setSendings((all) => (all[item.id] === "sent" ? { ...all, [item.id]: undefined } : all));
    }, SENT_MS);
    timers.current.add(timer);
    latest.current.answered(item);
    return true;
  }

  return {
    box,
    draftOf: (id: string) => drafts[id] ?? "",
    sendingOf: (id: string) => sendings[id],
    write(id: string, text: string) {
      setDrafts((all) => ({ ...all, [id]: text }));
      setSendings((all) => (all[id] === "sending" ? all : { ...all, [id]: undefined }));
    },
    async send(item: QueueItem, text: string) {
      if (text.trim() === "") return;
      const sent = await deliver(item, () => (item.kind === "pull" ? toPull(item, { action: "comment", text }) : toAgent(item.id, text)));
      if (sent) setDrafts((all) => (all[item.id] === text ? { ...all, [item.id]: "" } : all));
    },
    async act(item: PullItem, action: PullAction) {
      await deliver(item, () => toPull(item, { action }));
    },
  };
}
