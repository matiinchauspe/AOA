import { useEffect, useRef, useState } from "react";
import type { QueueItem } from "../../model/queue";

const SENT_MS = 4_000;

type Failure = "failed" | "gone";
type Sending = "sending" | "sent" | Failure;

async function failureOf(response: Response): Promise<Failure | undefined> {
  if (response.ok) return undefined;
  const body = (await response.json().catch(() => undefined)) as { error?: unknown } | undefined;
  return body?.error === "gone" ? "gone" : "failed";
}

export const takesText = (item: QueueItem) => item.runs === "here" && item.why !== "prompt";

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

  return {
    box,
    draftOf: (id: string) => drafts[id] ?? "",
    sendingOf: (id: string) => sendings[id],
    write(id: string, text: string) {
      setDrafts((all) => ({ ...all, [id]: text }));
      setSendings((all) => (all[id] === "sending" ? all : { ...all, [id]: undefined }));
    },
    async send(item: QueueItem, text: string) {
      if (text.trim() === "" || onTheWay.current.has(item.id)) return;
      onTheWay.current.add(item.id);
      mark(item.id, "sending");
      box.current?.blur();
      const failure = await fetch("/api/answer", { method: "POST", body: JSON.stringify({ agent: item.id, text }) }).then(
        failureOf,
        (): Failure => "failed",
      );
      onTheWay.current.delete(item.id);
      if (failure) {
        mark(item.id, failure);
        latest.current.refresh();
        return;
      }
      setDrafts((all) => (all[item.id] === text ? { ...all, [item.id]: "" } : all));
      mark(item.id, "sent");
      const timer = setTimeout(() => {
        timers.current.delete(timer);
        setSendings((all) => (all[item.id] === "sent" ? { ...all, [item.id]: undefined } : all));
      }, SENT_MS);
      timers.current.add(timer);
      latest.current.answered(item);
    },
  };
}
