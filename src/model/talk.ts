export const STEP_KINDS = ["edited", "ran", "read", "searched", "delegated", "other"] as const;

/** Files are counted once each, however many times the agent went back to them. */
export type Steps = Partial<Record<(typeof STEP_KINDS)[number], number>>;

export interface Say {
  /** Its place in the talk: it grows from one message to the next and never changes. */
  pos: number;
  who: "you" | "agent";
  text: string;
  at?: string;
  /** What the agent did between the message before this one and this one. */
  steps?: Steps;
}

export type NoTalk = { ok: false; reason: "missing" | "unreadable" };

interface Said {
  ok: true;
  says: readonly Say[];
  /** What the agent did since its last message. */
  doing?: Steps;
}

export type Talk = Said | NoTalk;

/** A talk from some message to its end. `older` says whether there is anything before it. */
export type Thread = (Said & { older: boolean }) | NoTalk;
