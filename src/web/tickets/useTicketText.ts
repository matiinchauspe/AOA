import { useEffect, useRef, useState } from "react";
import type { TicketItem } from "../../model/backlog";
import type { TicketText } from "../../model/runs";

/** Each poll brings a new `item`, and a note of his changes the stamp the next one needs. */
export function useTicketText(item: TicketItem, sending: boolean) {
  const { folder, ticket } = item;
  const [text, setText] = useState<TicketText>();
  const [failed, setFailed] = useState(false);
  const asked = useRef(0);
  useEffect(() => {
    if (folder === undefined || sending) return;
    const mine = ++asked.current;
    void (async () => {
      try {
        const response = await fetch(`/api/ticket?${new URLSearchParams({ folder, ticket })}`);
        const read = response.ok ? ((await response.json()) as TicketText) : undefined;
        if (mine !== asked.current) return;
        setFailed(!read);
        if (read) setText(read);
      } catch {
        if (mine === asked.current) setFailed(true);
      }
    })();
  }, [item, sending]);
  return { text, failed };
}
