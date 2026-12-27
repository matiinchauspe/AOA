import { t, type Key, type Lang } from "../../i18n";
import type { SessionItem } from "../../model/queue";
import { STATE_KEY } from "../rail/words";

const ARRIVAL = { sent: "answerSent", queued: "answerQueued", returned: "answerReturned", stopped: "answerStopped" } as const;

export function arrivalKey({ state }: SessionItem, sent: NonNullable<SessionItem["sent"]>): Key {
  if (sent.state !== "taken") return ARRIVAL[sent.state];
  if (state === "working") return "answerTaken";
  return state === "waiting" ? "answerTakenWaits" : STATE_KEY[state];
}

export function sinceWords(lang: Lang, since: string | undefined, now: number): string | undefined {
  const minutes = Math.max(0, Math.floor((now - Date.parse(since ?? "")) / 60_000));
  if (Number.isNaN(minutes)) return undefined;
  if (minutes < 1) return t(lang, "agoNow");
  if (minutes < 60) return t(lang, "agoMinutes", { n: minutes });
  if (minutes < 24 * 60) return t(lang, "agoHours", { n: Math.floor(minutes / 60) });
  return t(lang, "agoDays", { n: Math.floor(minutes / (24 * 60)) });
}
