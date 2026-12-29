import { useEffect, useRef, useState } from "react";
import type { Channel, HomedQueue } from "../../model/channels";
import { anyoneToTell, foremanBrief, asksFirst, asksWhere, foremanHears, foremanIsTold, foremanNotes, foremanPasses, foremanWorks, reportsOf, type Addressee, type Followed, type Kept, type Move, type Noted, type Pass, type Report, type Starting, type Village, type Working } from "../../model/foreman";
import type { TicketItem } from "../../model/backlog";
import type { Work } from "../../model/work";
import type { IdeaItem, QueueItem, SessionItem, ThreadItem } from "../../model/queue";
import type { IdeaWays } from "../queue/IdeaTalk";
import { broughtBack } from "../queue/kept";
import { useEveryTicket } from "../tickets/useEveryTicket";
import type { Outcome } from "../queue/useReply";
import { createCountdowns } from "./countdowns";
import { openWork } from "./openWork";
import { startTicket } from "./startTicket";
import { lastAsked, withOlder, type Asked } from "./titles";
import { tellIdea } from "./toldIdeas";

export type Stage = { is: "waits"; until: number } | { is: "goes" | "done" | "stopped" };

/** `older`: the agents that have a newer card, each with what it asked, where that is known. */
export type Message = { id: number; at: string; older?: Readonly<Record<string, QueueItem | undefined>> } & (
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
  front?: ThreadItem;
  full: boolean;
  closeThread(): void;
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

/** Only `left` and `blocked` end the advice: after any other failure he can say "dale" again. */
function advisedIn(messages: readonly Message[]): TicketItem | undefined {
  for (const message of messages.toReversed()) {
    if (!("move" in message)) continue;
    const { move, stage } = message;
    if (move.does === "brief") return move.start;
    if (move.does === "start" && stage?.is !== "stopped") return undefined;
    if (move.does === "unstarted" && (move.why === "left" || move.why === "blocked")) return undefined;
  }
  return undefined;
}

const isOpening = (message: Message, thread: string): message is Message & { move: Working | Starting } =>
  "move" in message && (message.move.does === "work" || message.move.does === "start") && message.move.thread === thread;

export type Foreman = ReturnType<typeof useForeman>;

export function useForeman(around: Around) {
  const { ready, whole, items, became, seen } = around;
  const [messages, setMessages] = useState<readonly Message[]>([]);
  const [draft, setDraft] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  const nextId = useRef(1);
  const read = useRef(-1);
  const asked = useRef<Asked>({});
  const askedBefore = useRef<Asked>({});
  const readItems = useRef(items);
  const greeted = useRef(false);
  const followed = useRef<Followed>(undefined);
  const passed = useRef<readonly Passed[]>([]);
  const opened = useRef<readonly { thread: string; said: string; move: Working | Starting }[]>([]);
  const thinking = useRef<ReadonlySet<string>>(new Set());
  const expecting = useRef<{ project?: string }>(undefined);
  const going = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [countdowns] = useState(createCountdowns);
  const { backlog, refresh: readTickets } = useEveryTicket(ready, seen);
  const tickets = backlog?.items;
  const latest = useRef({ ...around, tickets });
  latest.current = { ...around, tickets };
  useEffect(
    () => () => {
      clearTimeout(going.current);
      countdowns.stopAll();
    },
    [],
  );

  const village = (): Village => {
    const { items, homes, projects, nameOf, tickets } = latest.current;
    const ids = items.filter(isSession).flatMap(({ id, helpers }) => [id, ...helpers]);
    return { items, homes, projects, tickets, advised: advisedIn(messages), names: Object.fromEntries(ids.map((id) => [id, nameOf(id)])) };
  };
  const add = (more: readonly Unsaid<Message>[], before = asked.current) => {
    const at = new Date().toISOString();
    const added = more.map((message) => ({ ...message, id: nextId.current++, at }) as Message);
    setMessages((all) => withOlder([...all, ...added], before));
    return added.at(-1)!.id;
  };
  const drop = (id: number) => setMessages((all) => all.filter((message) => message.id !== id));
  const change = (id: number, more: { move?: Move; stage?: Stage }) => setMessages((all) => all.map((message) => (message.id === id ? ({ ...message, ...more } as Message) : message)));

  const giveBack = (said: string, move: Move) => {
    add([{ who: "foreman", move, to: said, back: true }]);
    setDraft((draft) => broughtBack(draft, said));
  };
  const notOpened = (said: string, { project, idea }: Working, why: Pick<Extract<Move, { does: "unopened" }>, "why" | "detail">) => {
    const move: Move = { does: "unopened", ...why, project };
    if (idea === undefined) return giveBack(said, move);
    add([{ who: "foreman", move: { ...move, idea: true } }]);
    latest.current.refresh();
  };

  const order = (id: number, move: Move, go: () => Promise<(() => void) | undefined>) => {
    change(id, { move, stage: { is: "waits", until: Date.now() + WAIT_MS } });
    countdowns.start(id, WAIT_MS, async () => {
      change(id, { stage: { is: "goes" } });
      const sayInstead = await go();
      if (sayInstead === undefined) return change(id, { stage: { is: "done" } });
      // A line added is counted as new, and he may be in a thread by now.
      drop(id);
      sayInstead();
    });
  };
  const passOn = (id: number, said: string, move: Pass) =>
    order(id, move, async () => {
      const now = foremanPasses(move, move.text, village());
      if (now.does !== "pass") return () => giveBack(said, now);
      const item = latest.current.items.filter(isSession).find((one) => one.id === move.agent)!;
      const outcome = await latest.current.pass(item, move.text);
      const why = whyNot(outcome);
      if (why !== undefined) return () => giveBack(said, { does: "keeps", agent: move.agent, name: move.name, project: move.project, why });
      if ("at" in outcome && outcome.at !== undefined) passed.current = [...passed.current, { agent: move.agent, at: outcome.at, said }];
      return undefined;
    });

  const work = (id: number, said: string, move: Working) =>
    order(id, move, async () => {
      const outcome = await openWork(move);
      if ("why" in outcome) return () => notOpened(said, move, outcome);
      const { thread } = outcome;
      opened.current = [...opened.current, { thread, said, move }];
      change(id, { move: { ...move, thread } });
      latest.current.refresh();
      return undefined;
    });

  const start = (id: number, said: string, move: Starting) =>
    order(id, move, async () => {
      const outcome = await startTicket(move.ticket);
      readTickets();
      if (outcome.does === "unstarted") return () => void add([{ who: "foreman", move: outcome }]);
      opened.current = [...opened.current, { thread: outcome.thread!, said, move: outcome }];
      change(id, { move: outcome });
      latest.current.refresh();
      return undefined;
    });

  const keep = async (id: number, said: string, move: Noted) => {
    change(id, { move });
    const { text, project } = move;
    const outcome = await tellIdea(project, { action: "note", text });
    if ("why" in outcome) {
      drop(id);
      const heard = foremanHears(said, undefined, village());
      const saysSo = heard.does === "idea" || (heard.does === "where" && heard.idea);
      // Sent again, his bare words would be heard as an order.
      return giveBack(saysSo ? said : `idea: ${text}`, { does: "unnoted", ...outcome, project });
    }
    change(id, { move: { ...move, idea: outcome.id } });
    latest.current.refresh();
  };
  const note = (id: number, said: string, text: string, project?: string) => {
    const move = foremanNotes(text, project, undefined, village());
    if (move.does === "idea") void keep(id, said, move);
    else change(id, { move });
  };
  const undo = async (id: number, { idea, project }: Noted) => {
    change(id, { stage: { is: "goes" } });
    const outcome = await tellIdea(project, { action: "undo", id: idea! });
    change(id, "why" in outcome ? { stage: { is: "done" } } : { move: { does: "undone", project } });
    if ("why" in outcome) add([{ who: "foreman", move: { does: "unnoted", ...outcome, project } }]);
    latest.current.refresh();
  };
  const ideas: IdeaWays = {
    start({ id: idea, text, project }: IdeaItem) {
      const starting = messages.some((message) => "move" in message && message.move.does === "work" && message.move.idea === idea && (message.stage?.is === "waits" || message.stage?.is === "goes"));
      if (!starting) {
        const move: Working = { does: "work", text, think: true, project, idea };
        work(add([{ who: "foreman", move, to: text }]), text, move);
      }
      const { front, full, closeThread, onGo } = latest.current;
      if (front?.id === idea) closeThread();
      if (full) onGo(undefined);
    },
    async discard({ id, project }: IdeaItem) {
      const outcome = await tellIdea(project, { action: "discard", id });
      latest.current.refresh();
      if ("why" in outcome) return outcome;
      if (latest.current.front?.id === id) latest.current.closeThread();
      add([{ who: "foreman", move: { does: "discarded", project } }]);
      return undefined;
    },
  };

  useEffect(() => {
    if (!ready || greeted.current) return;
    greeted.current = whole && tickets !== undefined;
    const move = foremanBrief(latest.current);
    setMessages(([first, ...rest]) => withOlder([{ id: 0, at: first?.at ?? new Date().toISOString(), who: "foreman", move, older: first?.older }, ...rest], asked.current));
  }, [ready, whole, items, tickets]);
  useEffect(() => {
    const settled = opened.current.filter(({ thread }) => became[thread] !== undefined);
    if (settled.length === 0) return;
    opened.current = opened.current.filter((one) => !settled.includes(one));
    for (const { thread, said, move } of settled) {
      const outcome = became[thread]!;
      if ("session" in outcome) {
        if (move.does === "work" && move.think) thinking.current = new Set([...thinking.current, outcome.session]);
        setMessages((all) => all.map((message) => (isOpening(message, thread) ? { ...message, move: { ...message.move, thread: outcome.session } } : message)));
      } else {
        setMessages((all) => all.filter((message) => !isOpening(message, thread)));
        if (move.does === "work") notOpened(said, move, { why: "closed" });
        else add([{ who: "foreman", move: { does: "unstarted", ticket: move.ticket, why: "closed" } }]);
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
    // By now `asked` holds the new question, and an older card must not take it.
    if (told.length > 0) add(told, askedBefore.current);
  }, [ready, items]);

  if (readItems.current !== items) {
    askedBefore.current = asked.current;
    readItems.current = items;
  }
  asked.current = lastAsked(asked.current, items);
  if (seen) read.current = messages.at(-1)?.id ?? -1;

  return {
    ready,
    messages,
    asked: asked.current,
    tickets,
    day: backlog?.day,
    readTickets,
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
      // Even if he cannot reach this one by now, the work it replaces must not go out.
      countdowns.stop(id);
      const move = foremanPasses(to, text, village());
      if (move.does === "pass") return passOn(id, said, move);
      drop(id);
      add([{ who: "foreman", move, to: said }]);
      if (move.does === "what") setDraft(`${said} `);
    },
    open: (id: number, said: string, what: Work, project?: string) => work(id, said, foremanWorks(what, project, village())),
    askWhere: (id: number, what: Work) => change(id, { move: asksWhere(what, village()) }),
    note,
    undo,
    ideas,
    forgetIdea: () => void (expecting.current = undefined),
    say(text: string, channel?: Channel) {
      const said = text.trim();
      if (said === "" || !ready) return;
      const told = expecting.current;
      const move = told ? foremanIsTold(said, told.project, village()) : foremanHears(said, channel, village());
      expecting.current = move.does === "tellIdea" ? { project: move.project } : undefined;
      const id = add([{ who: "you", text: said }, { who: "foreman", move, to: said }]);
      clearTimeout(going.current);
      if (move.does === "go") going.current = setTimeout(() => latest.current.onGo(move.channel), GO_MS);
      if (move.does === "pass") passOn(id, said, move);
      if (move.does === "what") setDraft(`${said} `);
      if (move.does === "work") work(id, said, move);
      if (move.does === "start") start(id, said, move);
      if (move.does === "idea") void keep(id, said, move);
      if (move.does === "whatFor") setDraft(`${said.replace(/[\s:]+$/, "")}: `);
    },
  };
}
