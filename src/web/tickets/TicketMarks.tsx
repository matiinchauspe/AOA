import { t, type Lang } from "../../i18n";
import type { TicketItem } from "../../model/backlog";
import "./tickets.css";

export function TicketMarks({ item: { ticket, state, unblocks }, lang }: { item: TicketItem; lang: Lang }) {
  return (
    <>
      <span className="ticket-id">{ticket}</span>{" "}
      {state === "ready" && unblocks > 0 && <span className="ticket-unblocks">{t(lang, "ticketUnblocks", { n: unblocks })}</span>}
    </>
  );
}
