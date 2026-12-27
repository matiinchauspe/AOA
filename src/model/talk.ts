export interface Say {
  who: "you" | "agent";
  text: string;
  at?: string;
}

export type Talk = { ok: true; says: Say[] } | { ok: false; reason: "missing" | "unreadable" };
