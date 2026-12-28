import { useCallback, useEffect, useRef, useState } from "react";
import type { Home } from "../../model/home";
import type { QueueItem, SessionItem } from "../../model/queue";
import type { HomedQueue } from "../../model/channels";
import { inProject, threadGroups, type Chosen } from "../../model/threads";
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
  const [aside, setAside] = useState<{ item: QueueItem; home?: Home }>();
  const asked = useRef(0);
  const shown = useRef(0);
  const up = village !== undefined;
  const picked = place.picked ? (place.owner ?? place.id) : undefined;

  const read = useCallback(async () => {
    const mine = ++asked.current;
    try {
      const response = await fetch(`/api/queue${picked === undefined ? "" : `?agent=${encodeURIComponent(picked)}`}`);
      if (!response.ok) return;
      const next = (await response.json()) as HomedQueue;
      // Answers can come back out of order, and an older one would undo what he just did.
      if (mine < shown.current) return;
      shown.current = mine;
      setQueue(next);
    } catch {
      // aldea's own server is unreachable; the village's connecting state already says so.
    }
  }, [picked]);

  useEffect(() => {
    if (up) void read();
  }, [village, read]);
  useEffect(() => {
    if (!up) return;
    const timer = setInterval(read, POLL_MS);
    return () => clearInterval(timer);
  }, [up, read]);

  const items = queue?.items ?? [];
  // GitHub's list drops a pull request once his word is the last, and he is still reading it.
  const kept = aside && picked === aside.item.id && !items.some(({ id }) => id === picked) ? aside : undefined;
  const homes = { ...queue?.homes, ...(kept?.home && { [kept.item.id]: kept.home }) };
  const shownItems = inProject(items, homes, chosen);
  const absent = !kept && frontOf(items, place) === undefined ? picked : undefined;
  const front = (kept && inProject([kept.item], homes, chosen)[0]) ?? frontOf(shownItems, place) ?? (absent === undefined && chosen ? shownItems[0] : undefined);
  const followed = items
    .filter((item): item is SessionItem => item.kind === "session" && item.sent !== undefined)
    .toSorted((a, b) => b.sent!.at - a.sent!.at)[0];
  const move = (step: 1 | -1) => {
    const stays = inQueue(shownItems).some(({ id }) => id !== front?.id);
    if (!stays) setChosen(undefined);
    setPlace({ id: besides(stays ? shownItems : items, front, step) });
  };
  const step = (by: 1 | -1) => {
    if (open) return move(by);
    setPlace({ id: besides(items, undefined, by) });
    setOpen(true);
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
    waiting: inQueue(items).length,
    items,
    projects: queue?.projects ?? [],
    homes,
    queue: inQueue(items),
    forgotten: items.filter((item) => item.forgotten),
    front,
    /** The one he picked, when it is not among the items: it has not loaded, or it is gone. */
    absent,
    followed,
    /** For a subagent this is not the item in front. */
    picked: place.picked ? place.id : undefined,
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
    show(id?: string, owner?: string) {
      setOpen(true);
      if (id !== undefined && !shownItems.some((item) => item.id === (owner ?? id))) setChosen(undefined);
      if (id !== undefined) setPlace({ id, picked: true, owner });
    },
    close() {
      closeFull();
      setOpen(false);
    },
    next: () => step(1),
    previous: () => step(-1),
    refresh: () => void read(),
    stay(item: QueueItem) {
      if (front?.id === item.id && !place.picked) setPlace({ id: item.id, picked: true });
    },
    answered(item: QueueItem, goesOn: boolean) {
      if (front?.id === item.id) {
        if (goesOn) move(1);
        else setPlace({ id: item.id, picked: true });
        if (!goesOn && item.kind === "pull") setAside({ item: { ...item, state: "working" }, home: homes[item.id] });
      }
      void read();
    },
  };
}
