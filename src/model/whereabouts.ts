import type { TerminalWindow } from "../terminal/host";
import type { BoardSession } from "./board";

export type Whereabouts = { runs: "here"; window: string; pane: string } | { runs: "outside" | "unknown" };

/** Never guesses by directory, unlike `linkFor`: a wrong guess here would type his answer into another agent. */
export function whereabouts({ tmux, outsideTmux }: Pick<BoardSession, "tmux" | "outsideTmux">, windows: readonly TerminalWindow[]): Whereabouts {
  if (!tmux) return { runs: outsideTmux ? "outside" : "unknown" };
  const window = windows.find((w) => w.tmux?.socket === tmux.socket && w.tmux.panes.includes(tmux.pane));
  return window ? { runs: "here", window: window.id, pane: tmux.pane } : { runs: "outside" };
}
