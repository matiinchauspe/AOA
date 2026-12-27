import { useState } from "react";
import { t, type Lang } from "../../i18n";
import type { QueueItem } from "../../model/queue";
import type { Who } from "./Conversation";
import { sinceWords } from "./words";

interface Props {
  items: readonly QueueItem[];
  current?: string;
  whoOf(item: QueueItem): Who;
  now: number;
  lang: Lang;
  onShow(id: string): void;
}

export function Forgotten({ items, current, whoOf, now, lang, onShow }: Props) {
  const [open, setOpen] = useState(false);
  if (items.length === 0) return null;
  return (
    <div className="queue-forgotten">
      <button aria-expanded={open} onClick={() => setOpen(!open)}>
        {t(lang, "forgotten")} <b>{items.length}</b>
      </button>
      {open && (
        <ul>
          {items.map((item) => {
            const { name, workshop, color } = whoOf(item);
            return (
              <li key={item.id}>
                <button aria-current={item.id === current || undefined} onClick={() => onShow(item.id)}>
                  <i style={{ background: color }} aria-hidden="true" />
                  <span>{name}</span>
                  <small>{[workshop, sinceWords(lang, item.since, now)].filter(Boolean).join(" · ")}</small>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
