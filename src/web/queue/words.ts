import { t, type Lang } from "../../i18n";

export function sinceWords(lang: Lang, since: string | undefined, now: number): string | undefined {
  const minutes = Math.max(0, Math.floor((now - Date.parse(since ?? "")) / 60_000));
  if (Number.isNaN(minutes)) return undefined;
  if (minutes < 1) return t(lang, "agoNow");
  if (minutes < 60) return t(lang, "agoMinutes", { n: minutes });
  if (minutes < 24 * 60) return t(lang, "agoHours", { n: Math.floor(minutes / 60) });
  return t(lang, "agoDays", { n: Math.floor(minutes / (24 * 60)) });
}
