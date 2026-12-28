import { useEffect, useRef, useState } from "react";
import type { Channel, HomedQueue } from "../../model/channels";
import { foremanBrief, foremanHears, reportsOf, type Followed, type Move, type Report } from "../../model/foreman";
import type { QueueItem } from "../../model/queue";

export type Message = { id: number; at: string } & (
  | { who: "you"; text: string }
  | { who: "foreman"; move: Move; to?: string }
  | { who: "foreman"; report: Report; name: string; project?: string }
);

type Unsaid<M> = M extends unknown ? Omit<M, "id" | "at"> : never;

/** Long enough to read where he is being taken. */
const GO_MS = 600;

interface Around extends Pick<HomedQueue, "items" | "homes" | "projects"> {
  ready: boolean;
  /** False until the pull requests are read too, and his greeting would count fewer than wait. */
  whole: boolean;
  /** Whether his chat is on the screen, where what he says is no longer new. */
  seen: boolean;
  nameOf(item: QueueItem): string;
  onGo(channel: Channel): void;
}

export type Foreman = ReturnType<typeof useForeman>;

export function useForeman(around: Around) {
  const { ready, whole, items, seen } = around;
  const [messages, setMessages] = useState<readonly Message[]>([]);
  const [draft, setDraft] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  const read = useRef(0);
  const greeted = useRef(false);
  const followed = useRef<Followed>(undefined);
  const going = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef(around);
  latest.current = around;
  useEffect(() => () => clearTimeout(going.current), []);

  const add = (...more: Unsaid<Message>[]) => {
    const at = new Date().toISOString();
    setMessages((all) => [...all, ...more.map((message, i) => ({ ...message, id: all.length + i, at }) as Message)]);
  };

  useEffect(() => {
    if (!ready || greeted.current) return;
    greeted.current = whole;
    const move = foremanBrief(latest.current);
    setMessages(([first, ...rest]) => [{ id: 0, at: first?.at ?? new Date().toISOString(), who: "foreman", move }, ...rest]);
  }, [ready, whole, items]);
  useEffect(() => {
    if (!ready) return;
    const { followed: next, reports } = reportsOf(followed.current, items);
    followed.current = next;
    const { homes, nameOf } = latest.current;
    const told = reports.map((report) => ({ who: "foreman" as const, report, name: nameOf(items.find(({ id }) => id === report.item)!), project: homes[report.item]?.project }));
    if (told.length > 0) add(...told);
  }, [ready, items]);

  if (seen) read.current = messages.length;

  return {
    ready,
    messages,
    fresh: messages.slice(read.current).filter(({ who }) => who === "foreman").length,
    draft,
    write: setDraft,
    box,
    say(text: string, channel?: Channel) {
      const said = text.trim();
      if (said === "" || !ready) return;
      const move = foremanHears(said, channel, latest.current);
      add({ who: "you", text: said }, { who: "foreman", move, to: said });
      clearTimeout(going.current);
      if (move.does === "go") going.current = setTimeout(() => latest.current.onGo(move.channel), GO_MS);
    },
  };
}
