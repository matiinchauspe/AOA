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

export interface Call {
  id: string;
  tool: string;
  input: Record<string, unknown>;
}

export type NoTalk = { ok: false; reason: "missing" | "unreadable" };

interface Said {
  ok: true;
  says: readonly Say[];
  doing?: Steps;
  /** `doing` without the pending calls. */
  done?: Steps;
  queued?: readonly string[];
}

/** `pending` holds calls that neither started nor ended: whether one waits for a permission, only the agent's screen tells. */
export type Talk = (Said & { pending?: readonly Call[] }) | NoTalk;

export type Thread = (Said & { older: boolean }) | NoTalk;
