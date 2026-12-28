import { useEffect, useState } from "react";
import { t, type Lang } from "../../i18n";
import type { Move } from "../../model/foreman";
import type { QueueItem } from "../../model/queue";
import { AgentText } from "../queue/AgentText";
import { statusOf, type Who } from "../queue/OpenThread";
import { headingOf, shortNameOf, sinceWords } from "../queue/words";
import type { Foreman, Message, Stage } from "./useForeman";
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

function ThreadWays({ item, whoOf, lang, onShow, onSeeInChannel }: Omit<CardWays, "items"> & { item: QueueItem }) {
  return (
    <span className="card-ways">
      <button onClick={() => onShow(item.id)}>{t(lang, "openThread")} →</button>
      {onSeeInChannel && <button onClick={() => onSeeInChannel(item.id)}>{t(lang, "seeInChannel", { channel: whoOf(item).project ?? "general" })} ↗</button>}
    </span>
  );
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
      <ThreadWays item={item} whoOf={whoOf} lang={lang} onShow={onShow} onSeeInChannel={onSeeInChannel} />
    </div>
  );
}

function SecondsLeft({ until }: { until: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(timer);
  }, []);
  return Math.max(0, Math.ceil((until - now) / 1000));
}

type Hands = Pick<Foreman, "hurry" | "stop" | "pick">;

/** What waits before it goes: `text` in sight, and the ways to stop it or not wait. */
function OnItsWay({ id, text, stage, foreman, lang }: { id: number; text: string; stage: Stage; foreman: Hands; lang: Lang }) {
  return (
    <div className="order">
      <blockquote>{text}</blockquote>
      {stage.is === "waits" && (
        <div className="order-ways">
          <button className="btn btn-gold" onClick={() => foreman.stop(id)}>
            {t(lang, "passStop")} · <SecondsLeft until={stage.until} />
          </button>
          <button className="btn" onClick={() => foreman.hurry(id)}>
            {t(lang, "passNow")}
          </button>
        </div>
      )}
    </div>
  );
}

function WhichAgent({ id, to, move, foreman, items, whoOf }: { id: number; to: string; move: Extract<Move, { does: "which" }>; foreman: Hands } & Pick<CardWays, "items" | "whoOf">) {
  return (
    <div className="said-choices">
      {move.agents.map((one) => {
        const item = items.find((item) => item.id === one.agent);
        return (
          <button key={one.agent} className="said-choice" onClick={() => foreman.pick(id, to, one, move.text)}>
            <i style={{ background: item && whoOf(item).color }} aria-hidden="true" />
            {[one.name, one.project].filter(Boolean).join(" · ")}
          </button>
        );
      })}
    </div>
  );
}

export function ForemanLine({ message, foreman, now, items, ...ways }: CardWays & { message: Message; foreman: Hands; now: number }) {
  const { lang } = ways;
  const yours = message.who === "you";
  const name = t(lang, yours ? "you" : "foreman");
  const cards = cardsOf(message).flatMap((id) => items.find((item) => item.id === id) ?? []);
  const { move, stage, to = "" } = "move" in message ? message : {};
  const passed = move?.does === "pass" && stage?.is === "done" ? items.find(({ id }) => id === move.agent) : undefined;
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
        {move?.does === "unclear" && <blockquote>{to}</blockquote>}
        {move?.does === "pass" && (stage?.is === "waits" || stage?.is === "goes") && <OnItsWay id={message.id} text={move.text} stage={stage} foreman={foreman} lang={lang} />}
        {move?.does === "which" && <WhichAgent id={message.id} to={to} move={move} foreman={foreman} items={items} whoOf={ways.whoOf} />}
        {passed && <ThreadWays item={passed} {...ways} />}
        {cards.map((item) => (
          <ThreadCard key={item.id} item={item} {...ways} />
        ))}
      </div>
    </article>
  );
}
