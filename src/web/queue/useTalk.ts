import { useCallback, useEffect, useRef, useState } from "react";
import type { NoTalk, Thread } from "../../model/talk";
import { joined, type ReadThread } from "./thread";

/** An answer holds only what is new, and the server reads only the bytes added since. */
const POLL_MS = 2_000;

export interface HeldTalk {
  thread?: ReadThread;
  /** Why the last read failed; what was read before it stays. */
  failed?: NoTalk["reason"];
}

/** For one agent only: whoever shows another one has to mount this again. */
export function useTalk(agent: string) {
  const [held, setHeld] = useState<HeldTalk>({});
  const last = useRef<number | undefined>(undefined);

  const read = useCallback(
    async (whole = false): Promise<boolean> => {
      const query = new URLSearchParams({ agent });
      if (whole) query.set("whole", "");
      else if (last.current !== undefined) query.set("after", String(last.current));
      try {
        const response = await fetch(`/api/talk?${query}`);
        if (!response.ok) return false;
        const next = (await response.json()) as Thread;
        if (next.ok) last.current = next.says.at(-1)?.pos ?? last.current;
        setHeld(({ thread }) => (next.ok ? { thread: thread ? joined(thread, next) : next } : { ...(thread && { thread }), failed: next.reason }));
        return next.ok;
      } catch {
        // aldea's own server is unreachable; the village's connecting state already says so.
        return false;
      }
    },
    [agent],
  );

  useEffect(() => {
    void read();
    const timer = setInterval(read, POLL_MS);
    return () => clearInterval(timer);
  }, [read]);

  return { ...held, readWhole: () => read(true) };
}
