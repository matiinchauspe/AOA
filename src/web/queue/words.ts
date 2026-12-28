import { t, type Key, type Lang } from "../../i18n";
import type { QueueItem, SessionItem, ThreadItem } from "../../model/queue";
import { STATE_KEY } from "../rail/words";
import type { SentText } from "./kept";

const ARRIVAL = { sent: "answerSent", queued: "answerQueued", returned: "answerReturned", stopped: "answerStopped" } as const;

export function arrivalKey({ state }: SessionItem, sent: NonNullable<SessionItem["sent"]>): Key {
  if (sent.state !== "taken") return ARRIVAL[sent.state];
  if (state === "working") return "answerTaken";
  return state === "waiting" ? "answerTakenWaits" : STATE_KEY[state];
}

/** Its arrival is news only until the agent speaks again, unless it did not arrive. */
export function besideSent(lang: Lang, sent: SentText, item: SessionItem | undefined, followed: boolean, now: number): string | undefined {
  if (sent.at === undefined) return t(lang, "answerSending");
  const arrival = item?.sent?.at === sent.at ? item.sent : undefined;
  if (followed && arrival?.state !== "returned") return sinceWords(lang, new Date(sent.from).toISOString(), now);
  return t(lang, item && arrival ? arrivalKey(item, arrival) : "answerSent");
}

export function sinceWords(lang: Lang, since: string | undefined, now: number): string | undefined {
  const minutes = Math.max(0, Math.floor((now - Date.parse(since ?? "")) / 60_000));
  if (Number.isNaN(minutes)) return undefined;
  if (minutes < 1) return t(lang, "agoNow");
  if (minutes < 60) return t(lang, "agoMinutes", { n: minutes });
  if (minutes < 24 * 60) return t(lang, "agoHours", { n: Math.floor(minutes / 60) });
  return t(lang, "agoDays", { n: Math.floor(minutes / (24 * 60)) });
}

/** An idea has the day it was noted and no hour. */
export function ageOf(item: QueueItem, now: number, lang: Lang): string | undefined {
  if (item.kind !== "idea" || item.at === undefined) return sinceWords(lang, item.opened, now);
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - Date.parse(`${item.at}T00:00:00`)) / (24 * 60 * 60_000));
  return days < 1 ? t(lang, "agoToday") : t(lang, "agoDays", { n: days });
}

export const plain = (text: string) => text.replace(/[*`#]/g, "").slice(0, 200);

/** A pull request's or a run's full name is its title. */
export const shortNameOf = (item: QueueItem, name: string) => (item.kind === "pull" ? "GitHub" : item.kind === "run" ? item.ticket : name);

export function titleOf(item: ThreadItem, name: string, lang: Lang): string {
  if (item.kind === "idea") return plain(item.text.split("\n")[0]!) || name;
  if (item.kind !== "session") return name;
  const { hold, permission, question, talk, why } = item;
  const asked = hold ?? permission;
  if (asked) return asked.command === undefined ? t(lang, hold ? "holdAsks" : "permissionAsks", { tool: asked.tool }) : t(lang, "permissionRuns", { command: asked.command.slice(0, 200) });
  if (question) return plain(question.parts[0]!.question);
  if (!talk?.ok) return name;
  return plain((why && talk.question) ?? talk.request?.text.trim().split("\n")[0] ?? "") || name;
}

export function subjectOf(item: QueueItem, name: string, lang: Lang): string | undefined {
  if (item.kind === "run") return item.parked ? plain(item.parked.question) : item.title;
  const title = titleOf(item, name, lang);
  if (item.kind !== "session" || title !== name) return title;
  return item.talk?.ok && item.talk.count === 0 ? t(lang, "freshSession") : undefined;
}

export const commandOf = (item: ThreadItem) => (item.kind === "session" ? (item.hold ?? item.permission)?.command : undefined);

export const headingOf = (item: QueueItem, name: string, lang: Lang) => commandOf(item) ?? subjectOf(item, name, lang) ?? name;
