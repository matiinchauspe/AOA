import { useCallback, useEffect, useRef, useState } from "react";
import { isQueued, type Queue, type QueueItem, type SessionItem } from "../../model/queue";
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
  const followed = items
    .filter((item): item is SessionItem => item.kind === "session" && item.sent !== undefined)
    .toSorted((a, b) => b.sent!.at - a.sent!.at)[0];
  const move = (step: 1 | -1) => setPlace({ id: besides(items, front, step) });

  return {
    ready: queue !== undefined,
    waiting: queue?.waiting ?? 0,
    items,
    queue: inQueue(items),
    forgotten: items.filter((item) => item.forgotten),
    front,
    followed,
    /** For a subagent this is not the item in front. */
    picked,
    open,
    show(id?: string) {
      setOpen(true);
      if (id !== undefined) setPlace({ id, picked: true });
    },
    go: (id: string) => setPlace({ id }),
    close() {
      setOpen(false);
      // Whoever starts waiting meanwhile may sort first, and reopening must not land on them.
      if (front) setPlace({ ...place, id: front.id });
    },
    next() {
      if (open) move(1);
      else setOpen(true);
    },
    previous: () => move(-1),
    refresh: () => void read(),
    answered(item: QueueItem) {
      if (later.includes(item.key)) setLater(later.filter((key) => key !== item.key));
      if (item.state === "waiting" && front?.id === item.id) {
        const isLast = inQueue(items).every(({ id }) => id === item.id);
        if (isLast && item.kind === "session") setPlace({ id: item.id, picked: true });
        else move(1);
      }
      void read();
    },
    leaveForLater() {
      if (!front || !isQueued(front)) return;
      const waiting = new Set(inQueue(items).map((item) => item.key));
      setLater([...later.filter((key) => key !== front.key && waiting.has(key)), front.key]);
      move(1);
    },
  };
}
