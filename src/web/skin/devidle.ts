import type { Village } from "../../model/village";
import { WEEK_MS } from "../../model/weeds";

const DAY_MS = 86_400_000;

export interface DevIdle {
  idle: Record<string, number>;
  recede: Record<string, number>;
}

function pairs(raw: string | null): Record<string, number> {
  const out: Record<string, number> = {};
  for (const pair of raw?.split(",") ?? []) {
    const [project, amount] = pair.split(":");
    const n = amount === undefined || amount.trim() === "" ? NaN : Number(amount);
    if (project && Number.isFinite(n) && n >= 0) out[project.trim()] = n;
  }
  return out;
}

/** `?idle=alpha:3,beta:4`, `?recede=alpha:1`; `*` = every workshop. */
export function parseIdle(search: string): DevIdle | undefined {
  const params = new URLSearchParams(search);
  const idle = pairs(params.get("idle"));
  const recede = pairs(params.get("recede"));
  return Object.keys(idle).length + Object.keys(recede).length === 0 ? undefined : { idle, recede };
}

export function withIdle(village: Village, dev: DevIdle | undefined, now: number): Village {
  if (dev === undefined) return village;
  const lastActive = { ...village.memory?.lastActive };
  const receding = { ...village.memory?.receding };
  for (const { project } of village.workshops) {
    const weeks = dev.idle[project] ?? dev.idle["*"];
    const days = dev.recede[project] ?? dev.recede["*"];
    if (days !== undefined) {
      const at = now - days * DAY_MS;
      lastActive[project] = at;
      receding[project] = { from: 1, at };
    } else if (weeks !== undefined) {
      lastActive[project] = now - weeks * WEEK_MS;
      delete receding[project];
    }
  }
  return { ...village, memory: { wear: village.memory?.wear ?? {}, lastActive, receding } };
}
