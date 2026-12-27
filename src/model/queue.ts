import type { Board, BoardSession } from "./board";
import { sessionState, type SessionState } from "./sessionstate";
import type { Say, Talk } from "./talk";

export interface QueueItem {
  id: string;
  /** Per wait, not per session, so an agent left for later comes back when it waits again. */
  key: string;
  project: string;
  state: Exclude<SessionState, "ended">;
  /** `prompt` is a permission or a question with options on the agent's screen. */
  why?: "prompt" | "question" | "done";
  asks: boolean;
  since?: string;
  helpers: string[];
  waitingHelper?: string;
  talk?: ItemTalk;
}

export type ItemTalk = { ok: true; question?: string; request?: Say; closing?: Say } | Extract<Talk, { ok: false }>;

export interface Queue {
  items: QueueItem[];
  waiting: number;
}

export interface QueueSources {
  board: Board;
  talks: ReadonlyMap<string, Talk>;
  later: readonly string[];
  now: number;
}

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
  return { ok: true, ...(question !== undefined && { question }), ...(request && { request }), ...(closing && { closing }) };
}

const startOf = (since: string | undefined) => {
  const at = Date.parse(since ?? "");
  return Number.isNaN(at) ? Number.POSITIVE_INFINITY : at;
};

function ownerOf(session: BoardSession, live: ReadonlyMap<string, BoardSession>): BoardSession {
  let owner = session;
  const seen = new Set([owner.id]);
  while (owner.parentId !== undefined && live.has(owner.parentId) && !seen.has(owner.parentId)) {
    owner = live.get(owner.parentId)!;
    seen.add(owner.id);
  }
  return owner;
}

function itemOf(session: BoardSession, helpers: readonly BoardSession[], { board, talks, now }: QueueSources): QueueItem {
  const waits = [session, ...helpers]
    .flatMap(({ id, turnWait, nativeWait }) => [
      ...(nativeWait ? [{ id, since: nativeWait.since, prompt: true }] : []),
      ...(turnWait ? [{ id, since: turnWait.since, prompt: false }] : []),
    ])
    .sort((a, b) => Number(b.prompt) - Number(a.prompt) || startOf(a.since) - startOf(b.since));
  const wait = waits[0];
  const stallMs = board.policy === undefined ? Number.POSITIVE_INFINITY : board.policy.stallMinutes * 60_000;
  const known = talks.get(session.id);
  const talk = known && itemTalk(known);
  const asked = talk?.ok === true && talk.question !== undefined;
  const why = wait && (wait.prompt ? "prompt" : asked ? "question" : "done");
  const since = wait?.since ?? session.lastEventTs ?? session.startedAt;
  return {
    id: session.id,
    key: `${session.id}@${since ?? ""}`,
    project: session.project,
    state: sessionState({ ended: false, waitingForHuman: wait !== undefined, lastEventTs: session.lastEventTs }, new Date(now), stallMs) as QueueItem["state"],
    ...(why && { why }),
    asks: why === "prompt" || why === "question",
    ...(since !== undefined && { since }),
    helpers: helpers.map((h) => h.id),
    ...(wait && wait.id !== session.id && { waitingHelper: wait.id }),
    ...(talk && { talk }),
  };
}

export function buildQueue(sources: QueueSources): Queue {
  const live = new Map(sources.board.sessions.filter((s) => s.endedAt === undefined).map((s) => [s.id, s]));
  const crews = new Map<BoardSession, BoardSession[]>();
  for (const session of live.values()) {
    const owner = ownerOf(session, live);
    const crew = crews.get(owner) ?? [];
    if (owner !== session) crew.push(session);
    crews.set(owner, crew);
  }
  const items = [...crews].map(([owner, crew]) => itemOf(owner, crew, sources));
  const queue = items
    .filter((item) => item.state === "waiting")
    .sort(
      (a, b) =>
        sources.later.indexOf(a.key) - sources.later.indexOf(b.key) ||
        Number(b.asks) - Number(a.asks) ||
        (startOf(a.since) === startOf(b.since) ? 0 : startOf(a.since) - startOf(b.since)),
    );
  return { items: [...queue, ...items.filter((item) => item.state !== "waiting")], waiting: queue.length };
}
