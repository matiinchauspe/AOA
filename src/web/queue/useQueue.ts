import { useCallback, useEffect, useRef, useState } from "react";
import type { Queue } from "../../model/queue";
import type { Village } from "../../model/village";
import { besides, frontOf, inQueue, type Place } from "./place";

/** The transcript can grow with no board change to announce it. */
const POLL_MS = 4_000;

export function useQueue(village: Village | undefined) {
  const [queue, setQueue] = useState<Queue | undefined>();
  const [open, setOpen] = useState(true);
  const [place, setPlace] = useState<Place>({});
  const [later, setLater] = useState<string[]>([]);
  const asked = useRef(0);
  const shown = useRef(0);
  const up = village !== undefined;
  const picked = place.picked ? place.id : undefined;

  const read = useCallback(async () => {
    const mine = ++asked.current;
    const query = new URLSearchParams(later.map((key) => ["later", key]));
    if (picked !== undefined) query.set("agent", picked);
    try {
      const response = await fetch(`/api/queue?${query}`);
      if (!response.ok) return;
      const next = (await response.json()) as Queue;
      // Answers can come back out of order, and an older one would undo what he just did.
      if (mine < shown.current) return;
      shown.current = mine;
      setQueue(next);
    } catch {
      // aldea's own server is unreachable; the village's connecting state already says so.
    }
  }, [later, picked]);

  useEffect(() => {
    if (up) void read();
  }, [village, read]);
  useEffect(() => {
    if (!up) return;
    const timer = setInterval(read, POLL_MS);
    return () => clearInterval(timer);
  }, [up, read]);

  const items = queue?.items ?? [];
  const front = frontOf(items, place);
  const move = (step: 1 | -1) => setPlace({ id: besides(items, front, step) });

  return {
    ready: queue !== undefined,
    waiting: queue?.waiting ?? 0,
    queue: inQueue(items),
    front,
    open,
    /** Without an id it opens on whoever was in front. */
    show(id?: string) {
      setOpen(true);
      if (id !== undefined) setPlace({ id, picked: true });
    },
    go: (id: string) => setPlace({ id }),
    close: () => setOpen(false),
    next: () => move(1),
    previous: () => move(-1),
    leaveForLater() {
      if (front?.state !== "waiting") return;
      const waiting = new Set(inQueue(items).map((item) => item.key));
      setLater([...later.filter((key) => key !== front.key && waiting.has(key)), front.key]);
      move(1);
    },
  };
}
