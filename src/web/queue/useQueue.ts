import { useCallback, useEffect, useRef, useState } from "react";
import type { Home } from "../../model/home";
import type { QueueItem, SessionItem, ThreadItem } from "../../model/queue";
import type { Channel, HomedQueue } from "../../model/channels";
import type { Village } from "../../model/village";
import { homeOfTicket } from "../../model/backlog";
import { useBacklog } from "../tickets/useBacklog";
import { besides, frontOf, inQueue, type Place } from "./place";

const NONE: HomedQueue["became"] = {};

/** The transcript can grow with no board change to announce it. */
const POLL_MS = 4_000;

/** The server learns the pull requests only from the plates, so `pullsRead` says when a read can hold them. */
export function useQueue(village: Village | undefined, pullsRead: boolean) {
  const [queue, setQueue] = useState<HomedQueue & { whole: boolean }>();
  const [open, setOpen] = useState(true);
  const [full, setFull] = useState(false);
  const [channel, setChannel] = useState<Channel>();
  const [place, setPlace] = useState<Place>({});
  const [aside, setAside] = useState<{ item: QueueItem; home?: Home }>();
  const asked = useRef(0);
  const shown = useRef(0);
  const up = village !== undefined;
  const picked = place.picked ? (place.owner ?? place.id) : undefined;
  const ticketHome = picked === undefined ? undefined : homeOfTicket(picked);
  const channels = open && full;
  const backlogs = useBacklog(village, [channels ? channel : undefined, ticketHome].filter((home) => home !== undefined));

  const read = useCallback(async () => {
    const mine = ++asked.current;
    const wanted = [picked !== undefined && ticketHome === undefined && `agent=${encodeURIComponent(picked)}`, channels && "talks"].filter(Boolean).join("&");
    try {
      const response = await fetch(`/api/queue${wanted && `?${wanted}`}`);
      if (!response.ok) return;
      const next = (await response.json()) as HomedQueue;
      // Answers can come back out of order, and an older one would undo what he just did.
      if (mine < shown.current) return;
      shown.current = mine;
      setQueue({ ...next, whole: pullsRead });
      setPlace((place) => {
        const turned = place.id === undefined ? undefined : next.became[place.id];
        return turned && "session" in turned ? { ...place, id: turned.session } : place;
      });
    } catch {
      // aldea's own server is unreachable; the village's connecting state already says so.
    }
  }, [picked, ticketHome, channels, pullsRead]);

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
  const homes: Record<string, Home> = { ...queue?.homes, ...(kept?.home && { [kept.item.id]: kept.home }), ...(ticketHome !== undefined && { [picked!]: { project: ticketHome } }) };
  const ticket = ticketHome === undefined ? undefined : backlogs[ticketHome]?.items.find(({ id }) => id === picked);
  const front: ThreadItem | undefined = kept?.item ?? ticket ?? frontOf(items, place);
  const absent = front === undefined ? picked : undefined;
  const followed = items
    .filter((item): item is SessionItem => item.kind === "session" && item.sent !== undefined)
    .toSorted((a, b) => b.sent!.at - a.sent!.at)[0];
  const left = queue !== undefined && place.id !== undefined && !place.picked && front === undefined;
  useEffect(() => {
    // Or whoever stops next would take the foreman's place.
    if (left) setPlace({});
  }, [left]);
  const move = (step: 1 | -1) => setPlace({ id: besides(items, front, step) });
  const step = (by: 1 | -1) => {
    if (inQueue(items).length === 0) setChannel(undefined);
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
  };
  const after = items.find(({ id }) => id === besides(items, front, 1));

  return {
    ready: queue !== undefined,
    whole: queue?.whole ?? false,
    waiting: inQueue(items).length,
    items,
    /** With the pull request that left the queue at his comment, whose post would vanish beside its open thread. */
    threads: kept ? [...items, { ...kept.item, wrote: true as const }] : items,
    projects: queue?.projects ?? [],
    homes,
    became: queue?.became ?? NONE,
    queue: inQueue(items),
    forgotten: items.filter((item) => item.forgotten),
    front,
    /** The one he picked, when it is not among the items: it has not loaded, or it is gone. */
    absent,
    /** Its project's tickets were read and it is not among them. */
    ticketLeft: absent !== undefined && ticketHome !== undefined && backlogs[ticketHome] !== undefined,
    after: after?.id === front?.id ? undefined : after,
    followed,
    /** For a subagent this is not the item in front. */
    picked: place.picked ? place.id : undefined,
    open,
    full: channels,
    channel,
    backlog: channel === undefined ? undefined : backlogs[channel],
    openFull(id?: ThreadItem["id"]) {
      const shown = id ?? (open ? (front?.id ?? absent) : undefined);
      setChannel(shown === undefined ? undefined : homes[shown]?.project);
      if (id !== undefined) setPlace({ id, picked: true });
      else if (shown === undefined) setPlace({});
      else hold();
      setOpen(true);
      setFull(true);
    },
    openChannel(channel: Channel) {
      setChannel(channel);
      setOpen(true);
      setFull(true);
    },
    closeThread: () => setPlace({}),
    closeFull,
    show(id?: string, owner?: string) {
      setOpen(true);
      if (id !== undefined) setPlace({ id, picked: true, owner });
    },
    close() {
      closeFull();
      setOpen(false);
    },
    next: () => step(1),
    previous: () => step(-1),
    refresh: () => void read(),
    stay(item: ThreadItem) {
      if (front?.id === item.id && !place.picked) setPlace({ id: item.id, picked: true });
    },
    answered(item: ThreadItem, goesOn: boolean) {
      if (front?.id === item.id) {
        if (goesOn) move(1);
        else setPlace({ id: item.id, picked: true });
        if (!goesOn && item.kind === "pull") setAside({ item: { ...item, state: "working" }, home: homes[item.id] });
      }
      void read();
    },
  };
}
