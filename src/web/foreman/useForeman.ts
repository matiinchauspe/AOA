import { useEffect, useRef, useState } from "react";
import type { Channel, HomedQueue } from "../../model/channels";
import { anyoneToTell, foremanBrief, asksFirst, asksWhere, foremanHears, foremanPasses, foremanWorks, reportsOf, type Addressee, type Followed, type Kept, type Move, type Pass, type Report, type Village, type Working } from "../../model/foreman";
import type { Work } from "../../model/work";
import type { QueueItem, SessionItem } from "../../model/queue";
import { broughtBack } from "../queue/kept";
import type { Outcome } from "../queue/useReply";
import { createCountdowns } from "./countdowns";
import { openWork } from "./openWork";

export type Stage = { is: "waits"; until: number } | { is: "goes" | "done" | "stopped" };

export type Message = { id: number; at: string } & (
  | { who: "you"; text: string }
  | { who: "foreman"; move: Move; to?: string; stage?: Stage; back?: true }
  | { who: "foreman"; report: Report; name: string; project?: string; back?: true }
);

type Unsaid<M> = M extends unknown ? Omit<M, "id" | "at"> : never;

/** Long enough to read where he is being taken. */
const GO_MS = 600;
const WAIT_MS = 5_000;

const isSession = (item: QueueItem): item is SessionItem => item.kind === "session";

interface Around extends Pick<HomedQueue, "items" | "homes" | "projects" | "became"> {
  ready: boolean;
  /** False until the pull requests are read too, and his greeting would count fewer than wait. */
  whole: boolean;
  seen: boolean;
  nameOf(id: string): string;
  pass(item: SessionItem, text: string): Promise<Outcome>;
  onGo(channel: Channel): void;
  refresh(): void;
}

interface Passed {
  agent: string;
  at: number;
  said: string;
  back?: true;
}

function whyNot(outcome: Outcome): Kept["why"] | undefined {
  if (!("failure" in outcome)) return undefined;
  const { failure } = outcome;
  return failure === "prompt" || failure === "changed" ? "asks" : failure === "gone" ? "gone" : "failed";
}

export type Foreman = ReturnType<typeof useForeman>;

export function useForeman(around: Around) {
  const { ready, whole, items, became, seen } = around;
  const [messages, setMessages] = useState<readonly Message[]>([]);
  const [draft, setDraft] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  const nextId = useRef(1);
  const read = useRef(-1);
  const greeted = useRef(false);
  const followed = useRef<Followed>(undefined);
  const passed = useRef<readonly Passed[]>([]);
  const opened = useRef<readonly { thread: string; said: string; move: Working }[]>([]);
  const thinking = useRef<ReadonlySet<string>>(new Set());
  const going = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [countdowns] = useState(createCountdowns);
  const latest = useRef(around);
  latest.current = around;
  useEffect(
    () => () => {
      clearTimeout(going.current);
      countdowns.stopAll();
    },
    [],
  );

  const village = (): Village => {
    const { items, homes, projects, nameOf } = latest.current;
    const ids = items.filter(isSession).flatMap(({ id, helpers }) => [id, ...helpers]);
    return { items, homes, projects, names: Object.fromEntries(ids.map((id) => [id, nameOf(id)])) };
  };
  const add = (...more: Unsaid<Message>[]) => {
    const at = new Date().toISOString();
    const added = more.map((message) => ({ ...message, id: nextId.current++, at }) as Message);
    setMessages((all) => [...all, ...added]);
    return added.at(-1)!.id;
  };
  const drop = (id: number) => setMessages((all) => all.filter((message) => message.id !== id));
  const change = (id: number, more: { move?: Move; stage?: Stage }) => setMessages((all) => all.map((message) => (message.id === id ? ({ ...message, ...more } as Message) : message)));

  const order = (id: number, said: string, move: Move, go: () => Promise<Move | undefined>) => {
    change(id, { move, stage: { is: "waits", until: Date.now() + WAIT_MS } });
    countdowns.start(id, WAIT_MS, async () => {
      change(id, { stage: { is: "goes" } });
      const instead = await go();
      if (instead === undefined) return change(id, { stage: { is: "done" } });
      // A line added is counted as new, and he may be in a thread by now.
      drop(id);
      add({ who: "foreman", move: instead, to: said, back: true });
      setDraft((draft) => broughtBack(draft, said));
    });
  };
  const passOn = (id: number, said: string, move: Pass) =>
    order(id, said, move, async () => {
      const now = foremanPasses(move, move.text, village());
      if (now.does !== "pass") return now;
      const item = latest.current.items.filter(isSession).find((one) => one.id === move.agent)!;
      const outcome = await latest.current.pass(item, move.text);
      const why = whyNot(outcome);
      if (why !== undefined) return { does: "keeps", agent: move.agent, name: move.name, project: move.project, why };
      if ("at" in outcome && outcome.at !== undefined) passed.current = [...passed.current, { agent: move.agent, at: outcome.at, said }];
      return undefined;
    });

  const work = (id: number, said: string, move: Working) =>
    order(id, said, move, async () => {
      const { project } = move;
      const outcome = await openWork(move, project);
      if ("why" in outcome) return { does: "unopened", ...outcome, project };
      const { thread } = outcome;
      opened.current = [...opened.current, { thread, said, move }];
      change(id, { move: { ...move, thread } });
      latest.current.refresh();
      return undefined;
    });

  useEffect(() => {
    if (!ready || greeted.current) return;
    greeted.current = whole;
    const move = foremanBrief(latest.current);
    setMessages(([first, ...rest]) => [{ id: 0, at: first?.at ?? new Date().toISOString(), who: "foreman", move }, ...rest]);
  }, [ready, whole, items]);
  useEffect(() => {
    const settled = opened.current.filter(({ thread }) => became[thread] !== undefined);
    if (settled.length === 0) return;
    opened.current = opened.current.filter((one) => !settled.includes(one));
    for (const { thread, said, move } of settled) {
      const outcome = became[thread]!;
      if ("session" in outcome) {
        if (move.think) thinking.current = new Set([...thinking.current, outcome.session]);
        setMessages((all) => all.map((message) => ("move" in message && message.move.does === "work" && message.move.thread === thread ? { ...message, move: { ...message.move, thread: outcome.session } } : message)));
      } else {
        setMessages((all) => all.filter((message) => !("move" in message && message.move.does === "work" && message.move.thread === thread)));
        add({ who: "foreman", move: { does: "unopened", why: "closed", project: move.project }, to: said, back: true });
        setDraft((draft) => broughtBack(draft, said));
      }
    }
  }, [became]);
  useEffect(() => {
    if (!ready) return;
    const { followed: next, reports: all } = reportsOf(followed.current, items);
    const asking = items.filter(isSession).flatMap((item) => (thinking.current.has(item.id) && asksFirst(item) ? [item.id] : []));
    thinking.current = new Set([...thinking.current].filter((id) => !asking.includes(id)));
    const reports: Report[] = [...all.filter(({ item }) => !asking.includes(item)), ...asking.map((item) => ({ does: "asks" as const, item }))];
    followed.current = next;
    const { homes, nameOf } = latest.current;
    const returned = new Set<string>();
    for (const { id, sent } of items.filter(isSession)) {
      if (!sent) continue;
      const mine = passed.current.filter(({ agent, at }) => agent === id && at <= sent.at);
      if (sent.state === "returned") {
        const fresh = mine.filter(({ back }) => !back);
        if (fresh.length === 0) continue;
        returned.add(id);
        passed.current = passed.current.map((one) => (fresh.includes(one) ? { ...one, back: true } : one));
        setDraft((draft) => broughtBack(draft, fresh.map(({ said }) => said).join("\n")));
      } else if (sent.state !== "sent") {
        passed.current = passed.current.filter((one) => !mine.includes(one));
        // It arrived late, and Enter would send it twice.
        setDraft((draft) => (mine.some(({ back, said }) => back && said === draft) ? "" : draft));
      }
    }
    const told = reports.map((report) => ({ who: "foreman" as const, report, name: nameOf(report.item), project: homes[report.item]?.project, ...(returned.has(report.item) && { back: true as const }) }));
    if (told.length > 0) add(...told);
  }, [ready, items]);

  if (seen) read.current = messages.at(-1)?.id ?? -1;

  return {
    ready,
    messages,
    fresh: messages.filter(({ who, id }) => who === "foreman" && id > read.current).length,
    draft,
    write: setDraft,
    box,
    anyone: (channel?: Channel) => anyoneToTell(channel, village()),
    hurry: countdowns.hurry,
    stop(id: number) {
      if (countdowns.stop(id)) change(id, { stage: { is: "stopped" } });
    },
    pick(id: number, said: string, to: Addressee, text: string) {
      // One he cannot reach by now leaves its line, and the work it replaces must not go out behind it.
      countdowns.stop(id);
      const move = foremanPasses(to, text, village());
      if (move.does === "pass") return passOn(id, said, move);
      drop(id);
      add({ who: "foreman", move, to: said });
      if (move.does === "what") setDraft(`${said} `);
    },
    open: (id: number, said: string, what: Work, project?: string) => work(id, said, foremanWorks(what, project, village())),
    askWhere: (id: number, what: Work) => change(id, { move: asksWhere(what, village()) }),
    say(text: string, channel?: Channel) {
      const said = text.trim();
      if (said === "" || !ready) return;
      const move = foremanHears(said, channel, village());
      const id = add({ who: "you", text: said }, { who: "foreman", move, to: said });
      clearTimeout(going.current);
      if (move.does === "go") going.current = setTimeout(() => latest.current.onGo(move.channel), GO_MS);
      if (move.does === "pass") passOn(id, said, move);
      if (move.does === "what") setDraft(`${said} `);
      if (move.does === "work") work(id, said, move);
      if (move.does === "whatFor") setDraft(`${said.replace(/[\s:]+$/, "")}: `);
    },
  };
}
