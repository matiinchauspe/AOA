import { useCallback, useRef, useState } from "react";
import type { Apprentice } from "../../model/village";
import type { TerminalWindow } from "../../terminal/host";
import { linkFor, type TerminalLink } from "../../terminal/link";

/** `project` is the workshop it was opened for, absent for an agent that is in none. */
export type OpenTerminal = TerminalLink & { title: string; project?: string; apprenticeId?: string };
export type ShowWindow = (window: TerminalWindow, title: string) => void;
/** Called when the human asks for a window still to be made, so a later choice wins over it. */
export type BeginWindow = (project?: string) => ShowWindow;

/** A miss opens the panel with the reason, so a touch never looks ignored. */
export function useTerminalPanel() {
  const [open, setOpen] = useState<OpenTerminal | undefined>();
  const asked = useRef(0);
  /** Whatever was asked for and has not answered will not open. */
  const cancel = useCallback(() => void asked.current++, []);
  const close = useCallback(() => {
    cancel();
    setOpen(undefined);
  }, [cancel]);
  const select = useCallback(async (apprentice: Apprentice, title: string, village: Apprentice[]) => {
    const mine = ++asked.current;
    try {
      const [own, elsewhere] = await Promise.all(
        ["/api/terminals", "/api/terminals/elsewhere"].map(async (path) => {
          const response = await fetch(path);
          if (!response.ok) throw new Error(path);
          return (await response.json()) as TerminalWindow[];
        }),
      );
      // Answers can come back out of order, and an older one would put the keys in another agent's terminal.
      if (mine !== asked.current) return;
      const others = village.flatMap(({ id, tmux }) => (tmux && id !== apprentice.id ? [tmux] : []));
      const link = linkFor(apprentice.dir ?? apprentice.project, own!, elsewhere!, apprentice, others);
      setOpen({ ...link, title, project: apprentice.place === "workshop" ? apprentice.project : undefined, apprenticeId: apprentice.id });
    } catch {
      // aldea's own server is unreachable; the village's connecting state already says so.
    }
  }, []);
  const begin = useCallback<BeginWindow>((project) => {
    const mine = ++asked.current;
    return (window, title) => {
      if (mine === asked.current) setOpen({ window, title, project });
    };
  }, []);
  const show = useCallback((next: OpenTerminal) => {
    cancel();
    setOpen(next);
  }, [cancel]);
  return { open, select, show, begin, cancel, close };
}
