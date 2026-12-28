import { useCallback, useEffect, useRef, useState } from "react";
import type { Backlog } from "../../model/backlog";
import { TICKETS_POLL_MS } from "./useBacklog";

/** The backlog of every channel. Reading it can cost calls to each project's tracker, so out of sight it is read only until the first answer. */
export function useEveryTicket(up: boolean, seen: boolean) {
  const [backlog, setBacklog] = useState<Backlog>();
  const asked = useRef(0);
  const shown = useRef(0);
  const wanted = up && (seen || backlog === undefined);

  const read = useCallback(async () => {
    const mine = ++asked.current;
    try {
      const response = await fetch("/api/tickets");
      if (!response.ok) return;
      const next = (await response.json()) as Backlog;
      // Answers can come back out of order.
      if (mine < shown.current) return;
      shown.current = mine;
      setBacklog(next);
    } catch {
      // aldea's own server is unreachable; the village's connecting state already says so.
    }
  }, []);

  useEffect(() => {
    if (!wanted) return;
    void read();
    const timer = setInterval(read, TICKETS_POLL_MS);
    return () => clearInterval(timer);
  }, [wanted]);

  return { backlog, refresh: () => void read() };
}
