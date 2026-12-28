import { useCallback, useEffect, useRef, useState } from "react";
import { isQueued, type QueueItem, type SessionItem } from "../../model/queue";
import { inProject, threadGroups, type Chosen, type HomedQueue } from "../../model/threads";
import type { Village } from "../../model/village";
import { besides, frontOf, inQueue, type Place } from "./place";

/** The transcript can grow with no board change to announce it. */
const POLL_MS = 4_000;

export function useQueue(village: Village | undefined) {
  const [queue, setQueue] = useState<HomedQueue | undefined>();
  const [open, setOpen] = useState(true);
  const [full, setFull] = useState(false);
  const [chosen, setChosen] = useState<Chosen>();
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
      const next = (await response.json()) as HomedQueue;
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
  const homes = queue?.homes ?? {};
  const shownItems = inProject(items, homes, chosen);
  const front = frontOf(shownItems, place) ?? (chosen && shownItems[0]);
  const followed = items
    .filter((item): item is SessionItem => item.kind === "session" && item.sent !== undefined)
    .toSorted((a, b) => b.sent!.at - a.sent!.at)[0];
  const move = (step: 1 | -1) => {
    const stays = inQueue(shownItems).some(({ id }) => id !== front?.id);
    if (!stays) setChosen(undefined);
    setPlace({ id: besides(stays ? shownItems : items, front, step) });
  };
  /** Whoever starts waiting meanwhile may sort first, and coming back must not land on them. */
  const hold = () => {
    if (front) setPlace({ ...place, id: front.id });
  };
  const closeFull = () => {
    hold();
    setFull(false);
    setChosen(undefined);
  };

  return {
    ready: queue !== undefined,
    waiting: queue?.waiting ?? 0,
    items,
    projects: queue?.projects ?? [],
    homes,
    queue: inQueue(items),
    forgotten: items.filter((item) => item.forgotten),
    front,
    followed,
    /** For a subagent this is not the item in front. */
    picked,
    open,
    full: open && full,
    chosen,
    openFull() {
      hold();
      setOpen(true);
      setFull(true);
    },
    closeFull,
    choose(next: Chosen | undefined) {
      setChosen(next);
      const threads = threadGroups(items, homes, next);
      const first = threads.flatMap((group) => group.threads)[0] ?? threads[0]?.forgotten[0];
      if (first && !(front && inProject([front], homes, next).length > 0)) setPlace({ id: first.id, picked: true });
    },
    show(id?: string) {
      setOpen(true);
      if (id !== undefined && !shownItems.some((item) => item.id === id)) setChosen(undefined);
      if (id !== undefined) setPlace({ id, picked: true });
    },
    go: (id: string) => setPlace({ id }),
    close() {
      closeFull();
      setOpen(false);
    },
    next() {
      if (open) move(1);
      else setOpen(true);
    },
    previous: () => move(-1),
    refresh: () => void read(),
    /** Keeps the item in front there once it stops waiting. */
    stay(item: QueueItem) {
      if (front?.id === item.id && !place.picked) setPlace({ id: item.id, picked: true });
    },
    answered(item: QueueItem) {
      if (later.includes(item.key)) setLater(later.filter((key) => key !== item.key));
      if (item.state === "waiting" && front?.id === item.id) {
        const isLast = inQueue(shownItems).every(({ id }) => id === item.id);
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
