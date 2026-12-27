import type { TmuxPane } from "../model/board";
import { isShell as shellNamed } from "../model/shell";
import type { TerminalWindow } from "./host";

/** Why an apprentice has no terminal to show: each reason is a different thing for the human to do. */
export type NoTerminal = "ambiguous" | "elsewhere" | "outside-tmux";

/** `pane` is the apprentice's own, for a window split between several. */
export type TerminalLink = { window: TerminalWindow; pane?: string } | { reason: NoTerminal };

const isShell = (window: TerminalWindow) => shellNamed(window.name);

const inside = (project: string, windows: TerminalWindow[]) =>
  windows.filter((w) => !isShell(w) && (w.path === project || w.path.startsWith(`${project}/`)));

/**
 * A reported pane is exact: a miss is in another session. When Tenaza cannot tell where the agent runs, its directory
 * decides, among the panes no other agent reports (`others`), and two candidates are no answer.
 */
export function linkFor(project: string, own: TerminalWindow[], elsewhere: TerminalWindow[], { tmux, outsideTmux }: { tmux?: TmuxPane; outsideTmux?: boolean } = {}, others: TmuxPane[] = []): TerminalLink {
  if (tmux) {
    const window = own.find((w) => !isShell(w) && w.tmux?.socket === tmux.socket && w.tmux.panes.includes(tmux.pane));
    return window ? { window, pane: tmux.pane } : { reason: "elsewhere" };
  }
  if (outsideTmux) return { reason: "outside-tmux" };
  const taken = ({ tmux }: TerminalWindow) => tmux !== undefined && tmux.panes.every((pane) => others.some((o) => o.pane === pane && o.socket === tmux.socket));
  const free = (windows: TerminalWindow[]) => inside(project, windows).filter((w) => !taken(w));
  const here = free(own);
  if (here.length === 1 && (here[0]!.tmux?.panes.length ?? 1) === 1) return { window: here[0]! };
  if (here.length > 0) return { reason: "ambiguous" };
  return { reason: free(elsewhere).length > 0 ? "elsewhere" : "outside-tmux" };
}
