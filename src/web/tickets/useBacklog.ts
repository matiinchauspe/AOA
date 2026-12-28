import { useEffect, useRef, useState } from "react";
import type { Backlog } from "../../model/backlog";
import type { Village } from "../../model/village";

/** A ticket filed or closed on disk or in a tracker announces no board change. */
export const TICKETS_POLL_MS = 15_000;

/** Only what is in `wanted`, since reading a backlog can cost calls to its trackers. */
export function useBacklog(village: Village | undefined, wanted: readonly string[]): Readonly<Record<string, Backlog>> {
  const [backlogs, setBacklogs] = useState<Record<string, Backlog>>({});
  const asked = useRef(0);
  const shown = useRef<Record<string, number>>({});
  const up = village !== undefined;
  const key = JSON.stringify([...new Set(wanted)].toSorted());

  const read = useRef(() => {});
  read.current = () => {
    for (const project of JSON.parse(key) as string[]) void readOne(project);
  };
  async function readOne(project: string) {
    const mine = ++asked.current;
    try {
      const response = await fetch(`/api/tickets?project=${encodeURIComponent(project)}`);
      if (!response.ok) return;
      const backlog = (await response.json()) as Backlog;
      if (mine < (shown.current[project] ?? 0)) return;
      shown.current[project] = mine;
      setBacklogs((all) => ({ ...all, [project]: backlog }));
    } catch {
      // The backlog already on the page stays, and the next poll asks again.
    }
  }

  useEffect(() => {
    if (up) read.current();
  }, [village, key]);
  useEffect(() => {
    if (!up || key === "[]") return;
    const timer = setInterval(() => read.current(), TICKETS_POLL_MS);
    return () => clearInterval(timer);
  }, [up, key]);

  return backlogs;
}
