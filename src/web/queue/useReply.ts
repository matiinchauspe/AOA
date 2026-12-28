import { useEffect, useRef, useState } from "react";
import type { PullAction } from "../../model/pulls";
import type { PullItem, QueueItem, RunItem } from "../../model/queue";
import { actOnPull } from "../pulls/actOnPull";
import { loadReplies, saveReplies, settled, type Kept } from "./kept";

const SENT_MS = 4_000;

const REFUSALS = ["gone", "prompt", "changed", "untold", "unfinished"] as const;

type Failure = "failed" | (typeof REFUSALS)[number] | { reason: string } | { over: string };
type Sending = "sending" | "sent" | Failure;
type Outcome = { failure: Failure } | { at?: number };

export type Decision = "approve" | "reject";

async function post(url: string, order: object, hold?: string): Promise<Outcome> {
  try {
    const response = await fetch(url, { method: "POST", body: JSON.stringify(order) });
    const body = (await response.json().catch(() => undefined)) as { error?: unknown; at?: number } | undefined;
    if (response.ok) return { at: body?.at };
    if (hold !== undefined && body?.error === "over") return { failure: { over: hold } };
    return { failure: REFUSALS.find((refusal) => refusal === body?.error) ?? "failed" };
  } catch {
    return { failure: "failed" };
  }
}

const toAgent = (agent: string, said: { text: string } | { call: string; picks: readonly number[]; text?: string } | { call: string; answer: Decision; text?: string }) =>
  post("/api/answer", { agent, ...said });

const toHold = (hold: string, said: { answer: Decision; text?: string }) => post("/api/hold", { hold, ...said }, hold);

const toRun = ({ folder, ticket, stamp }: RunItem, text: string) => post("/api/run", { folder, ticket, stamp, text });

async function toPull({ project, pull: { number } }: PullItem, order: { action: PullAction } | { action: "comment"; text: string }): Promise<Outcome> {
  const reason = await actOnPull({ project, number, ...order });
  return reason === undefined ? {} : { failure: { reason } };
}

export const heldOf = (item: QueueItem) => (item.kind === "session" ? item.hold : undefined);

export const askedOf = (item: QueueItem) => (item.kind === "session" && item.permission?.answerable ? item.permission : undefined);

export const posedOf = (item: QueueItem) => (item.kind === "session" && item.question?.answerable ? item.question : undefined);

export const takesText = (item: QueueItem) =>
  item.kind === "pull" || heldOf(item) !== undefined || (item.kind === "run" ? item.parked !== undefined : item.runs === "here" && (item.why !== "prompt" || askedOf(item) !== undefined || posedOf(item) !== undefined));

export type Reply = ReturnType<typeof useReply>;

export function useReply(queue: { items: readonly QueueItem[]; answered(item: QueueItem): void; stay(item: QueueItem): void; refresh(): void }) {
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
      if (typeof outcome.failure === "object" && "over" in outcome.failure) latest.current.stay(item);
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
    write(item: QueueItem, text: string) {
      const { id } = item;
      // A hold can lapse at any moment, and the next item must not take the place of the one he is writing to.
      if (heldOf(item)) latest.current.stay(item);
      keep(id, (kept) => ({ ...kept, draft: text }));
      setSendings((all) => (all[id] === "sending" ? all : { ...all, [id]: undefined }));
    },
    async send(item: QueueItem, text: string, picks: readonly number[] = []) {
      if (text.trim() === "") return;
      const hold = heldOf(item);
      if (hold) return deliver(item, () => toHold(hold.id, { answer: "reject", text }), text);
      const asked = askedOf(item);
      const posed = posedOf(item);
      const said = asked ? { call: asked.call, answer: "reject" as const, text } : posed ? { call: posed.call, picks, text } : { text };
      await deliver(item, () => (item.kind === "pull" ? toPull(item, { action: "comment", text }) : item.kind === "run" ? toRun(item, text) : toAgent(item.id, said)), text);
    },
    async decide(item: QueueItem, answer: Decision) {
      const hold = heldOf(item);
      const asked = askedOf(item);
      if (hold) await deliver(item, () => toHold(hold.id, { answer }));
      else if (asked) await deliver(item, () => toAgent(item.id, { call: asked.call, answer }));
    },
    async pick(item: QueueItem, call: string, picks: readonly number[]) {
      await deliver(item, () => toAgent(item.id, { call, picks }));
    },
    async act(item: PullItem, action: PullAction) {
      await deliver(item, () => toPull(item, { action }));
    },
  };
}
