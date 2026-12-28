import type { TerminalWindow } from "../terminal/host";
import type { BoardSession } from "./board";
import type { IdeaItem, SessionItem } from "./queue";
import type { Say } from "./talk";
import { isInPane } from "./village";

export interface Start {
  thread: SessionItem["id"];
  at: number;
  text: string;
  /** Without one it works at the workspace's root. */
  project?: string;
  /** It is taken only once the agent has a session. */
  idea?: IdeaItem["id"];
  dir: string;
  window: TerminalWindow;
  /** tmux gives a pane's number again once its server starts over. */
  before: readonly string[];
}

export type Outcome = { session: BoardSession["id"] } | { closed: true };

export function outcomeOf({ window: { tmux }, before }: Start, live: readonly BoardSession[], windows: readonly TerminalWindow[]): Outcome | undefined {
  const session = live.find((s) => isInPane({ tmux }, s) && s.parentId === undefined && !before.includes(s.id));
  if (session) return { session: session.id };
  const stands = tmux === undefined || windows.some((w) => w.tmux?.socket === tmux.socket && w.tmux.panes.some((pane) => tmux.panes.includes(pane)));
  return stands ? undefined : { closed: true };
}

export const firstSay = ({ at, text }: Start): Say => ({ pos: 0, who: "you", text, at: new Date(at).toISOString() });

export function startingItem(start: Start): SessionItem {
  const { thread, at, project, dir, window } = start;
  const since = new Date(at).toISOString();
  return {
    kind: "session",
    id: thread,
    project: project ?? dir,
    state: "stalled",
    asks: false,
    since,
    opened: since,
    wrote: true,
    starting: window,
    runs: "unknown",
    helpers: [],
    talk: { ok: true, count: 1, request: firstSay(start) },
  };
}
