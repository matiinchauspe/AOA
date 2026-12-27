export interface Say {
  who: "you" | "agent";
  text: string;
  at?: string;
}

/** `missing` is a session with no transcript to be found; `unreadable` has one this reader cannot make sense of. */
export type Talk = { ok: true; says: Say[] } | { ok: false; reason: "missing" | "unreadable" };
