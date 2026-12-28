import type { Backlog, TicketItem } from "../../model/backlog";
import { foremanStarts, type Starting, type Unstarted } from "../../model/foreman";

export async function startTicket(asked: TicketItem): Promise<Starting | Unstarted> {
  let backlog: Backlog;
  try {
    const response = await fetch(`/api/tickets?project=${encodeURIComponent(asked.home)}&fresh=1`);
    if (!response.ok) return { does: "unstarted", ticket: asked, why: "unread" };
    backlog = (await response.json()) as Backlog;
  } catch {
    return { does: "unstarted", ticket: asked, why: "unread" };
  }
  const now = foremanStarts(asked, backlog);
  if (now.does === "unstarted") return now;
  const { ticket } = now;
  try {
    const response = await fetch("/api/apprentice", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ project: ticket.project, ticket: ticket.ticket, order: crypto.randomUUID() }),
    });
    const { thread, error } = (await response.json().catch(() => ({}))) as { thread?: string; error?: string };
    return thread !== undefined ? { ...now, thread } : { does: "unstarted", ticket, why: "failed", detail: error };
  } catch {
    return { does: "unstarted", ticket, why: "failed" };
  }
}
