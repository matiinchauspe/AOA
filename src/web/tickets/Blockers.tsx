import { t, type Lang } from "../../i18n";
import type { Blocker } from "../../model/backlog";
import "./tickets.css";

export function Blockers({ waitsFor, lang, onShow }: { waitsFor: readonly Blocker[]; lang: Lang; onShow(id: string): void }) {
  return waitsFor.map(({ ticket, title, opens }) => {
    const words = t(lang, "ticketWaits", { ticket: title ?? ticket });
    return opens === undefined ? (
      <p key={ticket}>{words}</p>
    ) : (
      <button key={ticket} className="ticket-blocker" onClick={() => onShow(opens)}>
        {words} →
      </button>
    );
  });
}
