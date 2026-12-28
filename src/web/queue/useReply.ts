import { useEffect, useRef, useState } from "react";
import type { PullAction } from "../../model/pulls";
import type { TicketItem } from "../../model/backlog";
import type { PullItem, QueueItem, RunItem, SessionItem, ThreadItem } from "../../model/queue";
import type { Question } from "../../model/question";
import { actOnPull } from "../pulls/actOnPull";
import { broughtBack, loadReplies, saveReplies, settled, type Kept } from "./kept";

const SENT_MS = 4_000;

const REFUSALS = ["gone", "prompt", "changed", "untold", "unfinished"] as const;

export type ReadTicket = TicketItem & { folder: string; stamp: string };

/** What his text can go to. A ticket takes a note once it was read, since the note answers to its stamp. */
export type Repliable = QueueItem | ReadTicket;

type Failure = "failed" | (typeof REFUSALS)[number] | { reason: string } | { over: string };
type Sending = "sending" | "sent" | Failure;
export type Outcome = { failure: Failure } | { at?: number };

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

const toTicket = ({ folder, ticket, stamp }: ReadTicket, text: string) => post("/api/ticket", { folder, ticket, stamp, text });

async function toPull({ project, pull: { number } }: PullItem, order: { action: PullAction } | { action: "comment"; text: string }): Promise<Outcome> {
  const reason = await actOnPull({ project, number, ...order });
  return reason === undefined ? {} : { failure: { reason } };
}

export const heldOf = (item: Repliable) => (item.kind === "session" ? item.hold : undefined);

export const askedOf = (item: Repliable) => (item.kind === "session" && item.permission?.answerable ? item.permission : undefined);

export const posedOf = (item: Repliable) => (item.kind === "session" && item.question?.answerable ? item.question : undefined);

const picked = ({ parts }: Question, picks: readonly number[]) => picks.flatMap((n) => parts[0]?.options[n - 1]?.label ?? []);

export const takesText = (item: QueueItem) =>
  item.kind !== "idea" && (item.kind === "pull" || heldOf(item) !== undefined || (item.kind === "run" ? item.parked !== undefined : item.runs === "here" && (item.why !== "prompt" || askedOf(item) !== undefined || posedOf(item) !== undefined)));

export type Reply = ReturnType<typeof useReply>;

export function useReply(queue: { items: readonly QueueItem[]; front?: ThreadItem; answered(item: ThreadItem, goesOn: boolean): void; stay(item: ThreadItem): void; refresh(): void }) {
  const [replies, setReplies] = useState(loadReplies);
  const [sendings, setSendings] = useState<Record<string, Sending | undefined>>({});
  const box = useRef<HTMLTextAreaElement>(null);
  const onTheWay = useRef(new Map<string, Promise<Outcome>>());
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  // The answer arrives renders later, when he may already be on another item.
  const latest = useRef(queue);
  latest.current = queue;
  const written = useRef(replies);
  written.current = replies;
  useEffect(() => setReplies((all) => settled(all, queue.items)), [queue.items]);
  useEffect(() => saveReplies(replies), [replies]);

  const keep = (id: string, change: (kept: Kept) => Kept) => setReplies((all) => ({ ...all, [id]: change(all[id] ?? { draft: "" }) }));
  const mark = (id: string, sending?: Sending) => setSendings((all) => ({ ...all, [id]: sending }));

  async function deliver(item: ThreadItem, go: () => Promise<Outcome>, { said, text, goesOn = false, focus = !goesOn }: { said?: string; text?: string; goesOn?: boolean; focus?: boolean }): Promise<Outcome | undefined> {
    if (onTheWay.current.has(item.id)) return undefined;
    mark(item.id, "sending");
    const from = Date.now();
    const before = written.current[item.id];
    const typed = text !== undefined && before?.draft === text;
    keep(item.id, (kept) => ({ draft: typed ? "" : kept.draft, sent: said === undefined ? kept.sent : { said, text, from } }));
    if (!goesOn) latest.current.stay(item);
    if (focus) box.current?.focus();
    const going = go();
    onTheWay.current.set(item.id, going);
    const outcome = await going;
    onTheWay.current.delete(item.id);
    if ("failure" in outcome) {
      keep(item.id, ({ draft }) => ({ draft: typed ? broughtBack(draft, text) : draft, sent: before?.sent }));
      mark(item.id, outcome.failure);
      if (typeof outcome.failure === "object" && "over" in outcome.failure) latest.current.stay(item);
      latest.current.refresh();
      return outcome;
    }
    if (said !== undefined) keep(item.id, ({ draft }) => ({ draft, sent: { said, text, from, at: outcome.at ?? from } }));
    mark(item.id, "sent");
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      setSendings((all) => (all[item.id] === "sent" ? { ...all, [item.id]: undefined } : all));
    }, SENT_MS);
    timers.current.add(timer);
    // Or J and K, which move him on, would be typed into the next one's box.
    if (goesOn && latest.current.front?.id === item.id) box.current?.blur();
    latest.current.answered(item, goesOn);
    return outcome;
  }

  return {
    box,
    draftOf: (id: string) => replies[id]?.draft ?? "",
    sentOf: (id: string) => replies[id]?.sent,
    sendingOf: (id: string) => sendings[id],
    write(item: Repliable, text: string) {
      const { id } = item;
      // Whoever starts waiting may sort first, and this one can stop waiting at any moment.
      latest.current.stay(item);
      keep(id, (kept) => ({ ...kept, draft: text }));
      setSendings((all) => (all[id] === "sending" ? all : { ...all, [id]: undefined }));
    },
    /** From outside its thread, whose box keeps what he was writing there and never gets this text back. */
    async pass(item: SessionItem, text: string): Promise<Outcome> {
      while (onTheWay.current.has(item.id)) await onTheWay.current.get(item.id);
      return (await deliver(item, () => toAgent(item.id, { text }), { said: text, focus: false }))!;
    },
    async send(item: Repliable, text: string, picks: readonly number[] = []) {
      if (text.trim() === "" || item.kind === "idea") return;
      const hold = heldOf(item);
      if (hold) return deliver(item, () => toHold(hold.id, { answer: "reject", text }), { said: text, text });
      if (item.kind === "pull") return deliver(item, () => toPull(item, { action: "comment", text }), { said: text, text });
      if (item.kind === "ticket") return deliver(item, () => toTicket(item, text), { text });
      if (item.kind === "run") return deliver(item, () => toRun(item, text), { text, goesOn: true });
      const asked = askedOf(item);
      if (asked) return deliver(item, () => toAgent(item.id, { call: asked.call, answer: "reject", text }), { said: text, text });
      const posed = posedOf(item);
      if (posed) return deliver(item, () => toAgent(item.id, { call: posed.call, picks, text }), { said: [...picked(posed, picks), text].join("\n"), text });
      await deliver(item, () => toAgent(item.id, { text }), { said: text, text });
    },
    async decide(item: QueueItem, answer: Decision) {
      const hold = heldOf(item);
      const asked = askedOf(item);
      if (hold) await deliver(item, () => toHold(hold.id, { answer }), { goesOn: true });
      else if (asked) await deliver(item, () => toAgent(item.id, { call: asked.call, answer }), { goesOn: true });
    },
    async pick(item: QueueItem, picks: readonly number[]) {
      const posed = posedOf(item);
      if (posed) await deliver(item, () => toAgent(item.id, { call: posed.call, picks }), { said: picked(posed, picks).join("\n") });
    },
    async act(item: PullItem, action: PullAction) {
      await deliver(item, () => toPull(item, { action }), { goesOn: true });
    },
  };
}
