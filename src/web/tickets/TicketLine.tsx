import { useState } from "react";
import { t, type Lang } from "../../i18n";
import { ticketGroups, type Backlog } from "../../model/backlog";
import type { BeginWindow } from "../terminal/useTerminalPanel";
import { Delegate } from "./Delegate";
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
              tickets.map(({ id, state, title, ticket, unblocks, waitsFor, project: label }) => (
                <li key={id} data-state={state}>
                  <span className="queue-dot" aria-hidden="true" />
                  <button className="ticket-open" aria-current={id === current || undefined} onClick={() => onShow(id)}>
                    {title}
                    <small>
                      <span className="ticket-id">{ticket}</span>
                      {state === "ready" && unblocks > 0 && <span className="ticket-unblocks">{t(lang, "ticketUnblocks", { n: unblocks })}</span>}
                      {waitsFor.length > 0 && <span>{t(lang, "ticketWaitsFor", { tickets: waitsFor.map((blocker) => blocker.title ?? blocker.ticket).join(", ") })}</span>}
                    </small>
                  </button>
                  {state === "ready" && <Delegate project={label} ticket={ticket} lang={lang} onCreate={onCreate} />}
                </li>
              )),
            )}
          </ul>
        </div>
      )}
    </section>
  );
}
