import { t, type Key, type Lang } from "../../i18n";
import type { Backlog, TicketItem } from "../../model/backlog";
import type { TicketSource } from "../../model/tickets";

export const SOURCE_KEY: Record<TicketSource, Key> = { artifacts: "sourceArtifacts", linear: "sourceLinear", github: "sourceGithub" };

export const TICKET_STATE: Record<TicketItem["state"], Key> = { ready: "ticketReady", blocked: "ticketBlocked" };

const COUNTS: Record<TicketItem["state"], { one: Key; many: Key }> = {
  ready: { one: "ticketsReadyOne", many: "ticketsReadyMany" },
  blocked: { one: "ticketsBlockedOne", many: "ticketsBlockedMany" },
};

export const countOf = (state: TicketItem["state"], n: number, lang: Lang) => (n === 1 ? t(lang, COUNTS[state].one) : t(lang, COUNTS[state].many, { n }));

/** A project with no repo has no GitHub tickets, which is no failure. */
export const failedIn = ({ unavailable }: Backlog) => unavailable.filter(({ reason }) => reason !== "no-repo");
