export const STEP_KINDS = ["edited", "ran", "read", "searched", "delegated", "other"] as const;

export type Steps = Partial<Record<(typeof STEP_KINDS)[number], number>>;

export interface Say {
  /** Grows from one message to the next and never changes, so a reader can ask for what follows it. */
  pos: number;
  who: "you" | "agent";
  text: string;
  at?: string;
  steps?: Steps;
}

export type NoTalk = { ok: false; reason: "missing" | "unreadable" };

interface Said {
  ok: true;
  says: readonly Say[];
  doing?: Steps;
  /** What he wrote while the agent worked and it has not taken yet. */
  queued?: readonly string[];
}

export type Talk = Said | NoTalk;

export type Thread = (Said & { older: boolean }) | NoTalk;
