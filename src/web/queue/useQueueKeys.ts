import { useEffect, useRef } from "react";
import { typing } from "../skin/canvas";

export interface QueueMoves {
  next(): void;
  previous(): void;
  leaveForLater(): void;
  reply(): void;
  toggleFull(): void;
}

/** The shortcut sheet is the page's help rather than the village's, so its key stays awake. */
const AWAKE = "?";

/** Listens before the village does, whose own listeners sit on the same window and would otherwise answer too. */
export function useQueueKeys(open: boolean, moves: QueueMoves) {
  const latest = useRef(moves);
  latest.current = moves;
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || typing(event.target)) return;
      if (event.key.length !== 1 || event.key === AWAKE) return;
      event.stopImmediatePropagation();
      const key = event.key.toLowerCase();
      if (key === "j" || key === "n") latest.current.next();
      if (key === "k") latest.current.previous();
      if (key === "s" && !event.repeat) latest.current.leaveForLater();
      if (key === "v" && !event.repeat) latest.current.toggleFull();
      if (key === "r") {
        // Or the box, focused by now, would take the letter too.
        event.preventDefault();
        latest.current.reply();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);
}
