import { t, type Lang } from "../../i18n";
import type { QueueItem } from "../../model/queue";
import { AgentText } from "../queue/AgentText";
import { statusOf, type Who } from "../queue/OpenThread";
import { headingOf, shortNameOf, sinceWords } from "../queue/words";
import type { Message } from "./useForeman";
import { cardsOf, foremanSays } from "./words";
import "./foreman.css";

export interface CardWays {
  items: readonly QueueItem[];
  whoOf(item: QueueItem): Who;
  lang: Lang;
  onShow(id: string): void;
  /** Not given in the channels, where the thread already opens beside its channel. */
  onSeeInChannel?(id: string): void;
}

function ThreadCard({ item, whoOf, lang, onShow, onSeeInChannel }: Omit<CardWays, "items"> & { item: QueueItem }) {
  const who = whoOf(item);
  return (
    <div className="card" data-state={item.state}>
      <button className="card-head" onClick={() => onShow(item.id)}>
        <span data-state={item.state}>
          <span className="queue-dot" aria-hidden="true" />
          <span className="thread-flag">
            <i style={{ background: who.color }} aria-hidden="true" />
            {who.workshop}
          </span>{" "}
          {[shortNameOf(item, who.name), ...statusOf(item).map((key) => t(lang, key))].join(" · ")}
          {who.deduced && <span title={t(lang, "deducedHint")}> · {t(lang, "deduced")}</span>}
        </span>
        <b>{headingOf(item, who.name, lang)}</b>
      </button>
      <span className="card-ways">
        <button onClick={() => onShow(item.id)}>{t(lang, "openThread")} →</button>
        {onSeeInChannel && <button onClick={() => onSeeInChannel(item.id)}>{t(lang, "seeInChannel", { channel: who.project ?? "general" })} ↗</button>}
      </span>
    </div>
  );
}

export function ForemanLine({ message, now, items, ...ways }: CardWays & { message: Message; now: number }) {
  const { lang } = ways;
  const yours = message.who === "you";
  const name = t(lang, yours ? "you" : "foreman");
  const cards = cardsOf(message).flatMap((id) => items.find((item) => item.id === id) ?? []);
  return (
    <article className="post said" data-who={message.who}>
      <span className="post-face" aria-hidden="true">
        {yours ? name[0] : "⚒"}
      </span>
      <div>
        <header>
          <b>{name}</b>
          <time>{sinceWords(lang, message.at, now)}</time>
        </header>
        {yours ? <p className="said-yours">{message.text}</p> : <AgentText text={foremanSays(message, lang)} />}
        {!yours && "move" in message && message.move.does === "unclear" && <blockquote>{message.to}</blockquote>}
        {cards.map((item) => (
          <ThreadCard key={item.id} item={item} {...ways} />
        ))}
      </div>
    </article>
  );
}
