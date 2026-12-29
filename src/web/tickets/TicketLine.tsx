import { useState } from "react";
import { t, type Lang } from "../../i18n";
import { ticketGroups, type Backlog } from "../../model/backlog";
import type { BeginWindow } from "../terminal/useTerminalPanel";
import { Delegate } from "./Delegate";
import { TicketMarks } from "./TicketMarks";
import "./tickets.css";
import { countOf, failedIn, SOURCE_KEY } from "./words";

interface Props {
  project: string;
  backlog: Backlog;
  current?: string;
  lang: Lang;
  onShow(id: string): void;
  onCreate: BeginWindow;
}

export function TicketLine({ project, backlog, current, lang, onShow, onCreate }: Props) {
  const [open, setOpen] = useState(false);
  const groups = ticketGroups(backlog.items, project);
  const failed = failedIn(backlog);
  if (groups.length + failed.length === 0) return null;
  const words = [groups.map(({ state, tickets }) => countOf(state, tickets.length, lang)).join(", "), ...failed.map(({ source }) => `${t(lang, SOURCE_KEY[source])}: ${t(lang, "unavailable").toLowerCase()}`)];
  return (
    <section className="tickets" aria-label={t(lang, "tickets")}>
      <button onClick={() => setOpen(!open)} aria-expanded={open}>
        <b>{t(lang, "tickets")}</b>
        <span>{words.filter(Boolean).join(" · ")}</span>
        <span aria-hidden="true">{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <div className="tickets-open">
          {failed.map(({ source, reason }) => (
            <p key={source} role="status">
              {t(lang, SOURCE_KEY[source])}: {reason}
            </p>
          ))}
          <ul>
            {groups.flatMap(({ tickets }) =>
              tickets.map((item) => (
                <li key={item.id} data-state={item.state}>
                  <span className="queue-dot" aria-hidden="true" />
                  <button className="ticket-open" aria-current={item.id === current || undefined} onClick={() => onShow(item.id)}>
                    {item.title}
                    <small>
                      <TicketMarks item={item} lang={lang} />
                      {item.waitsFor.length > 0 && <span>{t(lang, "ticketWaitsFor", { tickets: item.waitsFor.map((blocker) => blocker.title ?? blocker.ticket).join(", ") })}</span>}
                    </small>
                  </button>
                  {item.state === "ready" && <Delegate project={item.project} ticket={item.ticket} lang={lang} onCreate={onCreate} />}
                </li>
              )),
            )}
          </ul>
        </div>
      )}
    </section>
  );
}
