import type { TicketItem } from "./backlog";
import type { Board, BoardSession, Hold } from "./board";
import { lastMoves, type OpenPull } from "./pulls";
import { sessionState, type SessionState } from "./sessionstate";
import { permissionOf, type Asked, type Permission } from "./permission";
import { questionOf, type Question } from "./question";
import { movedAt, type Parked, type TicketLog } from "./runs";
import type { Call, Say, Talk } from "./talk";
import type { TerminalWindow } from "../terminal/host";
import { whereabouts, type Whereabouts } from "./whereabouts";

interface Waiter {
  id: string;
  project: string;
  state: Exclude<SessionState, "ended">;
  asks: boolean;
  since?: string;
  opened?: string;
  forgotten?: true;
  wrote?: true;
}

export interface SessionItem extends Waiter {
  kind: "session";
  /** `prompt` is a permission or a question with options on the agent's screen. */
  why?: "hold" | "prompt" | "question" | "done";
  hold?: Pick<Hold, "id"> & Asked & { detailsUnknown?: true };
  permission?: Permission & { answerable: boolean };
  question?: Question & { answerable: boolean };
  sent?: { at: number; state: Arrival };
  runs: Whereabouts["runs"];
  helpers: string[];
  /** Claude Code may ask him something here before it has a session. */
  starting?: TerminalWindow;
  waitingHelper?: string;
  talk?: ItemTalk;
}

/**
 * `queued` is Claude Code's own queue, for a working agent. A `stopped` agent does nothing until he writes to it.
 * `typed` is a command that started no turn: Tenaza hears nothing of it, so only the terminal shows what it did.
 */
export type Arrival = "sent" | "taken" | "returned" | "queued" | "stopped" | "typed";

export interface PromptAnswer {
  call: Call["id"];
  did: "answered" | "rejected" | "told";
}

interface AnsweredWait {
  wait: string;
  prompt?: PromptAnswer;
  command?: true;
  /** Seen to leave the board, so a reminder that comes later is of another turn. */
  gone?: true;
}

export type Sent = { at: number } & (AnsweredWait | { place: number; taken?: true } | { hold: Hold["id"] });

/** With neither, aldea cannot tell what the screen shows. */
export interface ScreenRead {
  call?: Call;
  clear?: boolean;
}

export interface PullItem extends Waiter {
  kind: "pull";
  pull: OpenPull;
  hasFragua: boolean;
}

export interface RunItem extends Waiter {
  kind: "run";
  ticket: string;
  title: string;
  url?: string;
  folder?: string;
  stamp?: string;
  parked?: Parked;
  last?: TicketLog["last"];
}

export interface IdeaItem extends Waiter {
  kind: "idea";
  text: string;
  /** A day with no hour, `YYYY-MM-DD`. */
  at?: string;
}

export type QueueItem = SessionItem | PullItem | RunItem | IdeaItem;

export type ThreadItem = QueueItem | TicketItem;

export type ItemTalk = { ok: true; count: number; partial?: true; question?: string; request?: Say; closing?: Say } | Extract<Talk, { ok: false }>;

export interface Queue {
  items: QueueItem[];
  waiting: number;
}

export interface PullSource {
  project: string;
  hasFragua: boolean;
  pull: OpenPull;
  actedAt?: number;
}

export interface RunSource {
  project: string;
  ticket: string;
  title: string;
  url?: string;
  folder?: string;
  log?: TicketLog & { stamp: string; fileAt: number };
  endedAt?: number;
}

export interface QueueSources {
  board: Board;
  talks: ReadonlyMap<string, Talk>;
  pulls: readonly PullSource[];
  runs: readonly RunSource[];
  windows: readonly TerminalWindow[];
  sent: ReadonlyMap<SessionItem["id"], Sent>;
  screens?: ReadonlyMap<SessionItem["id"], ScreenRead>;
  now: number;
}

export const FORGOTTEN_MS = 3 * 24 * 60 * 60_000;
const ARRIVAL_MS = 15_000;
/** Claude Code reminds after 62 to 69 seconds, so a later reminder is of a turn aldea did not see. */
const REMINDER_MS = 90_000;

const LIST_ITEM = /^\s*([-*•]|\d+[.)])\s+/;
const ASKS = /\?[\s*_`)"'”»]*$/;

/** An agent often lists the options under its question, so list items are looked past. */
export function questionIn(text: string): string | undefined {
  const lines = text.split("\n").filter((line) => line.trim() !== "");
  while (lines.length > 0 && LIST_ITEM.test(lines.at(-1)!) && !ASKS.test(lines.at(-1)!)) lines.pop();
  const last = lines.at(-1);
  return last !== undefined && ASKS.test(last) ? last.replace(LIST_ITEM, "").trim() : undefined;
}

function itemTalk(talk: Talk): ItemTalk {
  if (!talk.ok) return talk;
  const asked = talk.says.findLastIndex((say) => say.who === "you");
  const request = talk.says[asked];
  const closing = talk.says.slice(asked + 1).at(-1);
  const question = closing && questionIn(closing.text);
  return { ok: true, count: talk.says.length, ...(talk.partial && { partial: true }), ...(question !== undefined && { question }), ...(request && { request }), ...(closing && { closing }) };
}

const startOf = (since: string | undefined) => {
  const at = Date.parse(since ?? "");
  return Number.isNaN(at) ? Number.POSITIVE_INFINITY : at;
};

export function ownerOf<T extends Pick<BoardSession, "id" | "parentId">>(session: T, live: ReadonlyMap<string, T>): T {
  let owner = session;
  const seen = new Set([owner.id]);
  while (owner.parentId !== undefined && live.has(owner.parentId) && !seen.has(owner.parentId)) {
    owner = live.get(owner.parentId)!;
    seen.add(owner.id);
  }
  return owner;
}

export function movedOn(sent: Sent, id: SessionItem["id"], { sessions }: Board): boolean {
  const live = new Map(sessions.map((session) => [session.id, session]));
  const session = live.get(id);
  if (!("wait" in sent) || !session || session.turnWait?.idle) return false;
  const crew = sessions.filter((other) => ownerOf(other, live).id === id);
  return !crew.some(({ turnWait, nativeWait }) => turnWait?.since === sent.wait || nativeWait?.since === sent.wait);
}

const isReturned = (item: QueueItem) => item.kind === "session" && item.sent?.state === "returned";

const forgottenAt = (moved: number | undefined, now: number) => moved !== undefined && now - moved >= FORGOTTEN_MS && { forgotten: true as const };

interface Wait {
  id: string;
  since: string;
  prompt: boolean;
  hold?: Hold;
}

export const isCommand = (text: string) => text.startsWith("/");

const sinceOf = ({ since, idle }: NonNullable<BoardSession["turnWait"]>, sent: Sent | undefined) =>
  idle && sent && "wait" in sent && !sent.gone && Date.parse(since) - sent.at < REMINDER_MS ? sent.wait : since;

/** Tenaza drops a prompt only at the agent's next event, which a long command puts off until it ends. */
const promptLeft = ({ call }: PromptAnswer, screen: ScreenRead | undefined) =>
  screen?.clear === true || (screen?.call !== undefined && screen.call.id !== call);

function arrivalOf(sent: Sent, waits: readonly Wait[], holds: readonly Hold[], talk: Talk | undefined, screen: ScreenRead | undefined, now: number): Arrival | undefined {
  if ("hold" in sent) {
    const held = holds.find(({ id }) => id === sent.hold);
    if (!held) return "taken";
    if (now > held.until) return undefined;
    return now - sent.at < ARRIVAL_MS ? "sent" : "returned";
  }
  if ("wait" in sent) {
    const { prompt } = sent;
    const standing = waits.find(({ since }) => since === sent.wait);
    if (!standing) return prompt?.did === "rejected" ? undefined : "taken";
    if (prompt && prompt.did !== "told" && (!standing.prompt || promptLeft(prompt, screen))) return prompt.did === "rejected" && screen?.call === undefined ? "stopped" : "taken";
    if (now - sent.at < ARRIVAL_MS) return "sent";
    return sent.command ? "typed" : "returned";
  }
  if (sent.taken) return "taken";
  const queued = talk?.ok === true && talk.queued !== undefined;
  if (queued) return "queued";
  if (talk?.ok && talk.says.some(({ who, pos }) => who === "you" && pos >= sent.place)) return "taken";
  // An agent empties its queue before it stops, so he took the message back in the terminal.
  return waits.some(({ since }) => Date.parse(since) > sent.at) ? undefined : "queued";
}

function heldOf({ id, tool, command, sessionId }: Hold, session: string, talk: Talk | undefined): SessionItem["hold"] {
  if (command !== undefined) return { id, tool, command, details: [] };
  // Tenaza gives no more than the tool's name, and with two calls to it nothing tells which one it holds.
  const calls = sessionId === session && talk?.ok ? (talk.pending ?? []).filter((call) => call.tool === tool) : [];
  const details = calls.length === 1 ? permissionOf(calls[0]!)?.details : undefined;
  return { id, tool, details: details ?? [], ...(!details && { detailsUnknown: true }) };
}

function itemOf(session: BoardSession, helpers: readonly BoardSession[], { board, talks, windows, sent, screens, now }: QueueSources): SessionItem {
  const known = talks.get(session.id);
  const record = sent.get(session.id);
  const screen = screens?.get(session.id);
  const crew = [session, ...helpers];
  const holds = (board.holds ?? []).filter(({ sessionId }) => crew.some(({ id }) => id === sessionId));
  const all = crew.flatMap(({ id, turnWait, nativeWait }): Wait[] => [
    ...holds.filter((hold) => hold.sessionId === id && now <= hold.until).map((hold) => ({ id, since: hold.since, prompt: false, hold })),
    ...(nativeWait ? [{ id, since: nativeWait.since, prompt: true }] : []),
    ...(turnWait ? [{ id, since: id === session.id ? sinceOf(turnWait, record) : turnWait.since, prompt: false }] : []),
  ]);
  // A held agent is still in its turn.
  const stops = all.filter(({ hold }) => !hold);
  const arrival = record && arrivalOf(record, stops, holds, known, screen, now);
  const answered = record && "wait" in record ? record : undefined;
  const isBack = arrival === "returned" || arrival === "stopped" || arrival === "typed";
  // Tenaza keeps showing the wait for a while after he answers it.
  const isAnswered = ({ since, hold }: Wait) =>
    hold ? record !== undefined && "hold" in record && record.hold === hold.id : since === answered?.wait && (screen?.call === undefined || screen.call.id === answered.prompt?.call);
  const isOver = (wait: Wait) => !isBack && isAnswered(wait);
  const waits = all
    .filter((wait) => !isOver(wait))
    .flatMap((wait) => {
      if (!wait.prompt || wait.id !== session.id || !screen?.clear) return [wait];
      return isBack && wait.since === answered?.wait ? [{ ...wait, prompt: false }] : [];
    })
    .sort((a, b) => Number(b.hold !== undefined) - Number(a.hold !== undefined) || Number(b.prompt) - Number(a.prompt) || startOf(a.since) - startOf(b.since));
  const wait = waits[0];
  const stallMs = board.policy === undefined ? Number.POSITIVE_INFINITY : board.policy.stallMinutes * 60_000;
  const talk = known && itemTalk(known);
  // What its talk said last came before the permission he rejected.
  const asked = talk?.ok === true && talk.question !== undefined && arrival !== "stopped";
  const since = wait?.since ?? session.lastEventTs ?? session.startedAt;
  const waiting = wait !== undefined;
  const hold = wait?.hold && heldOf(wait.hold, session.id, known);
  const why = waiting ? (hold ? "hold" : wait.prompt ? "prompt" : asked ? "question" : "done") : undefined;
  const pending = screen?.call ?? (known?.ok ? known.pending?.[0] : undefined);
  const asking = wait?.prompt && wait.id === session.id ? pending : undefined;
  const permission = asking && permissionOf(asking);
  const question = asking && questionOf(asking);
  const answerable = screen?.call !== undefined;
  const hidden = all.some(isOver);
  const lastEventTs = hidden && !(Date.parse(session.lastEventTs ?? "") > record!.at) ? new Date(record!.at).toISOString() : session.lastEventTs;
  const moved = [...waits.map((w) => Date.parse(w.since)), ...(isBack ? [record!.at] : [])].filter((at) => !Number.isNaN(at));
  return {
    kind: "session",
    id: session.id,
    project: session.project,
    state: sessionState({ ended: false, waitingForHuman: waiting, lastEventTs }, new Date(now), stallMs) as SessionItem["state"],
    ...(waiting && moved.length > 0 && arrival !== "returned" && forgottenAt(Math.max(...moved), now)),
    ...(why && { why }),
    ...(hold && { hold }),
    ...(permission && { permission: { ...permission, answerable } }),
    ...(question && { question: { ...question, answerable } }),
    asks: why === "hold" || why === "prompt" || why === "question",
    ...(since !== undefined && { since }),
    ...(session.startedAt !== undefined && { opened: session.startedAt }),
    ...(record && { wrote: true }),
    ...(record && arrival && { sent: { at: record.at, state: arrival } }),
    runs: whereabouts(session, windows).runs,
    helpers: helpers.map((h) => h.id),
    ...(waiting && wait.id !== session.id && { waitingHelper: wait.id }),
    ...(talk && { talk }),
  };
}

function pullItems({ pulls, now }: QueueSources): PullItem[] {
  // Two workshops can share a repo.
  const once = [...new Map(pulls.toReversed().map((source) => [source.pull.url, source])).values()].toReversed();
  return once.flatMap(({ project, hasFragua, pull, actedAt }) => {
    const { moved, his } = lastMoves(pull, actedAt);
    if (pull.draft || (!pull.running && his !== undefined && (moved === undefined || his >= moved))) return [];
    const id = `pull:${project}#${pull.number}`;
    const since = moved === undefined ? undefined : new Date(moved).toISOString();
    const opened = pull.openedAt === undefined ? undefined : new Date(pull.openedAt).toISOString();
    return [{ kind: "pull", id, project, state: pull.running ? "working" : "waiting", asks: false, ...(since !== undefined && { since }), ...(opened !== undefined && { opened }), ...(!pull.running && forgottenAt(moved, now)), pull, hasFragua }];
  });
}

function runItems({ runs, now }: QueueSources): RunItem[] {
  return runs.flatMap(({ project, ticket, title, url, folder, log, endedAt }): RunItem[] => {
    const parked = log?.parked;
    // An answered run waits for whoever walks the plan, not for him.
    if (!parked && (endedAt === undefined || log?.answered)) return [];
    const moved = parked ? movedAt(log!.last?.day, log!.fileAt, now) : endedAt!;
    const id = `run:${folder ?? project}/${ticket}`;
    return [
      {
        kind: "run",
        id,
        project,
        state: "waiting",
        asks: parked !== undefined,
        since: new Date(moved).toISOString(),
        opened: new Date(endedAt ?? moved).toISOString(),
        ...forgottenAt(moved, now),
        ticket,
        title,
        ...(url !== undefined && { url }),
        ...(folder !== undefined && { folder }),
        ...(log && { stamp: log.stamp }),
        ...(parked && { parked }),
        ...(log?.last && { last: log.last }),
      },
    ];
  });
}

export const isQueued = (item: QueueItem) => item.state === "waiting" && !item.forgotten;

/** Tenaza's own state takes an agent it holds for a working one, so the count comes from the items. */
export const agentsWorking = (items: readonly QueueItem[]) => items.filter((item): item is SessionItem => item.kind === "session" && item.state === "working");

export function buildQueue(sources: QueueSources): Queue {
  const live = new Map(sources.board.sessions.filter((s) => s.endedAt === undefined).map((s) => [s.id, s]));
  const crews = new Map<BoardSession, BoardSession[]>();
  for (const session of live.values()) {
    const owner = ownerOf(session, live);
    const crew = crews.get(owner) ?? [];
    if (owner !== session) crew.push(session);
    crews.set(owner, crew);
  }
  const items: QueueItem[] = [...[...crews].map(([owner, crew]) => itemOf(owner, crew, sources)), ...pullItems(sources), ...runItems(sources)];
  const waiting = items
    .filter((item) => item.state === "waiting")
    .sort(
      (a, b) =>
        Number(isReturned(b)) - Number(isReturned(a)) ||
        Number(b.asks) - Number(a.asks) ||
        (startOf(a.since) === startOf(b.since) ? 0 : startOf(a.since) - startOf(b.since)),
    );
  const queue = waiting.filter((item) => !item.forgotten);
  return { items: [...queue, ...waiting.filter((item) => item.forgotten), ...items.filter((item) => item.state !== "waiting")], waiting: queue.length };
}
