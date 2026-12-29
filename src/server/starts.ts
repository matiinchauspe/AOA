import type { Board } from "../model/board";
import { outcomeOf, startingItem, type Outcome, type Start } from "../model/starts";
import { folderOf } from "../model/village";
import type { IdeaItem, SessionItem } from "../model/queue";
import type { TerminalWindow } from "../terminal/host";

const KEPT_MS = 24 * 60 * 60_000;

export function createStarts(onIdeaTaken: (idea: IdeaItem["id"]) => void, now = Date.now) {
  let starts: Start[] = [];
  const became = new Map<Start["thread"], Outcome>();

  return {
    add: (start: Start) => void starts.push(start),
    find: (thread: string) => starts.find((start) => start.thread === thread && !became.has(thread)),

    /** A window opened while the windows were being listed would read as closed, so the starts are taken before. */
    pending(): (board: Board, windows: readonly TerminalWindow[]) => Board {
      for (const { thread } of starts.filter(({ at }) => now() - at > KEPT_MS)) became.delete(thread);
      starts = starts.filter(({ at }) => now() - at <= KEPT_MS);
      const known = starts;
      return (board, windows) => {
        const live = board.sessions.filter(({ endedAt }) => endedAt === undefined);
        for (const start of known) {
          const outcome = became.has(start.thread) ? undefined : outcomeOf(start, live, windows);
          if (!outcome) continue;
          became.set(start.thread, outcome);
          if (start.idea !== undefined && "session" in outcome) onIdeaTaken(start.idea);
        }
        // Until it labels itself, an agent reports the folder it opened in.
        const projects = new Map(known.flatMap(({ thread, project, dir }) => {
          const outcome = became.get(thread);
          return project !== undefined && outcome && "session" in outcome ? [[outcome.session, { project, dir }] as const] : [];
        }));
        return { ...board, sessions: board.sessions.map((session) => (projects.get(session.id)?.dir === folderOf(session) ? { ...session, project: projects.get(session.id)!.project } : session)) };
      };
    },

    hasIdea: (idea: IdeaItem["id"]) => starts.some((start) => start.idea === idea && !became.has(start.thread)),
    items: (): SessionItem[] => starts.filter(({ thread }) => !became.has(thread)).map(startingItem),
    became: (): Record<Start["thread"], Outcome> => Object.fromEntries(became),
    began: (session: string) => [...became.values()].some((outcome) => "session" in outcome && outcome.session === session),
  };
}
