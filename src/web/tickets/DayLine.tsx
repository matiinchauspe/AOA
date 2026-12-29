import { useState } from "react";
import { t, type Lang } from "../../i18n";
import type { DayEntry } from "../../model/backlog";
import { sinceWords } from "../queue/words";
import "./tickets.css";

interface Props {
  day: readonly DayEntry[];
  colorOf(project: string): string | undefined;
  now: number;
  lang: Lang;
}

export function DayLine({ day, colorOf, now, lang }: Props) {
  const [open, setOpen] = useState(false);
  if (day.length === 0) return null;
  const closed = day.filter((entry) => entry.closed).length;
  const moved = day.length - closed;
  const words = [
    closed > 0 && (closed === 1 ? t(lang, "dayClosedOne") : t(lang, "dayClosedMany", { n: closed })),
    moved > 0 && (moved === 1 ? t(lang, "dayMovedOne") : t(lang, "dayMovedMany", { n: moved })),
  ];
  return (
    <section className="tickets day" aria-label={t(lang, "day")}>
      <button onClick={() => setOpen(!open)} aria-expanded={open}>
        <b>{t(lang, "day")}</b>
        <span>{words.filter(Boolean).join(", ")}</span>
        <span aria-hidden="true">{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <ul className="tickets-open">
          {day.map(({ id, home, ticket, title, closed, at, runs }) => (
            <li key={id}>
              <span role="img" aria-label={t(lang, closed ? "dayClosed" : "dayMoved")}>
                {closed ? "✓" : "…"}
              </span>
              <span className="thread-flag" title={home}>
                <i style={{ background: colorOf(home) }} aria-hidden="true" />
                {home}
              </span>
              <span title={title || ticket}>{title || ticket}</span>
              <small>{[runs > 0 && (runs === 1 ? t(lang, "dayRunsOne") : t(lang, "dayRunsMany", { n: runs })), sinceWords(lang, new Date(at).toISOString(), now)].filter(Boolean).join(" · ")}</small>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
