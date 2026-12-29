import { useEffect, useRef, useState } from "react";
import { t, type Lang } from "../../i18n";
import type { QueueItem } from "../../model/queue";
import { statusOf, type Who } from "./OpenThread";
import "./queue.css";

interface Props {
  queue: readonly QueueItem[];
  forgotten: readonly QueueItem[];
  current?: string;
  whoOf(item: QueueItem): Who;
  lang: Lang;
  onOpen(id: string): void;
  onForgotten(id: string): void;
}

export function Numbers({ queue, forgotten, current, whoOf, lang, onOpen, onForgotten }: Props) {
  const [unfolded, setUnfolded] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  const place = queue.findIndex(({ id }) => id === current);
  useEffect(() => {
    row.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
  }, [place]);

  const button = (item: QueueItem, label: string, open: (id: string) => void) => {
    const { name, workshop, color } = whoOf(item);
    const title = [name, workshop, ...statusOf(item).map((key) => t(lang, key))].join(" · ");
    return (
      <button key={item.id} aria-current={item.id === current || undefined} title={title} style={{ background: color }} onClick={() => open(item.id)}>
        {label}
      </button>
    );
  };

  return (
    <nav className="numbers" aria-label={t(lang, "queue")}>
      <span>{t(lang, queue.length === 0 ? "queueEmpty" : "numbersWait")}</span>
      <div className="numbers-row" ref={row}>
        {queue.map((item, i) => button(item, `${i + 1}`, onOpen))}
      </div>
      {forgotten.length > 0 && (
        <button aria-expanded={unfolded} title={t(lang, "forgottenHint")} onClick={() => setUnfolded(!unfolded)}>
          {forgotten.length === 1 ? t(lang, "forgottenOne") : t(lang, "forgottenMany", { n: forgotten.length })} <span aria-hidden="true">{unfolded ? "▴" : "▾"}</span>
        </button>
      )}
      {unfolded && forgotten.length > 0 && <div className="numbers-old">{forgotten.map((item) => button(item, "·", onForgotten))}</div>}
    </nav>
  );
}
