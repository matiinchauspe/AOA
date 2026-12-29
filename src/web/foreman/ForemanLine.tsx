import { useEffect, useState } from "react";
import { t, type Lang } from "../../i18n";
import type { TicketItem } from "../../model/backlog";
import type { Addressee, Move, Noted } from "../../model/foreman";
import type { QueueItem } from "../../model/queue";
import { AgentText } from "../queue/AgentText";
import { statusOf, type Who } from "../queue/OpenThread";
import type { BeginWindow } from "../terminal/useTerminalPanel";
import { Delegate } from "../tickets/Delegate";
import { TicketMarks } from "../tickets/TicketMarks";
import { headingOf, shortNameOf, sinceWords } from "../queue/words";
import type { Foreman, Message, Stage } from "./useForeman";
import { cardsOf, foremanSays } from "./words";
import "./foreman.css";

export interface CardWays {
  items: readonly QueueItem[];
  whoOf(item: QueueItem): Who;
  colorOf(project: string): string | undefined;
  lang: Lang;
  onShow(id: string): void;
  /** Not given in the channels, where the thread already opens beside its channel. */
  onSeeInChannel?(id: string): void;
  onSeeIdea(id: string): void;
  onCreate: BeginWindow;
}

type Ways = Omit<CardWays, "items" | "colorOf" | "onSeeIdea" | "onCreate">;

function ThreadWays({ item, whoOf, lang, onShow, onSeeInChannel }: Ways & { item: QueueItem }) {
  return (
    <span className="card-ways">
      <button onClick={() => onShow(item.id)}>{t(lang, "openThread")} →</button>
      {onSeeInChannel && <button onClick={() => onSeeInChannel(item.id)}>{t(lang, "seeInChannel", { channel: whoOf(item).project ?? "general" })} ↗</button>}
    </span>
  );
}

function CardHead({ item, asked, whoOf, lang }: Pick<Ways, "whoOf" | "lang"> & { item: QueueItem; asked: QueueItem }) {
  const who = whoOf(item);
  return (
    <>
      <span data-state={item.state}>
        <span className="queue-dot" aria-hidden="true" />
        <span className="thread-flag">
          <i style={{ background: who.color }} aria-hidden="true" />
          {who.workshop}
        </span>{" "}
        {[shortNameOf(item, who.name), ...statusOf(item).map((key) => t(lang, key))].join(" · ")}
        {who.deduced && <span title={t(lang, "deducedHint")}> · {t(lang, "deduced")}</span>}
      </span>
      <b>{headingOf(asked, who.name, lang)}</b>
    </>
  );
}

const OlderCard = ({ item, ...ways }: Pick<Ways, "whoOf" | "lang"> & { item: QueueItem }) => (
  <div className="card card-older">
    <div className="card-head">
      <CardHead item={item} asked={item} {...ways} />
    </div>
  </div>
);

function ThreadCard({ item, asked = item, whoOf, lang, onShow, onSeeInChannel }: Ways & { item: QueueItem; asked?: QueueItem }) {
  return (
    <div className="card" data-state={item.state}>
      <button className="card-head" onClick={() => onShow(item.id)}>
        <CardHead item={item} asked={asked} whoOf={whoOf} lang={lang} />
      </button>
      <ThreadWays item={item} whoOf={whoOf} lang={lang} onShow={onShow} onSeeInChannel={onSeeInChannel} />
    </div>
  );
}

function TicketCard({ ticket, foreman, colorOf, lang, onShow, onCreate }: { ticket: TicketItem; foreman: Hands } & Pick<CardWays, "colorOf" | "lang" | "onShow" | "onCreate">) {
  const free = foreman.tickets?.some(({ id, state }) => id === ticket.id && state === "ready");
  const begin: BeginWindow = (project) => {
    const show = onCreate(project);
    return (...window) => {
      show(...window);
      foreman.readTickets();
    };
  };
  return (
    <div className="card card-ticket">
      <button className="card-head" onClick={() => onShow(ticket.id)}>
        <span data-state={ticket.state}>
          <span className="queue-dot" aria-hidden="true" />
          <span className="thread-flag">
            <i style={{ background: colorOf(ticket.home) }} aria-hidden="true" />
            {ticket.home}
          </span>{" "}
          {t(lang, "cardAlone")} <TicketMarks item={ticket} lang={lang} />
        </span>
        <b>{ticket.title}</b>
      </button>
      {free && <Delegate project={ticket.project} ticket={ticket.ticket} className="btn-gold" lang={lang} onCreate={begin} />}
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

type Hands = Pick<Foreman, "hurry" | "stop" | "pick" | "open" | "askWhere" | "note" | "undo" | "ideas" | "asked" | "tickets" | "readTickets">;

interface Order {
  id: number;
  said: string;
  foreman: Hands;
  lang: Lang;
}

function OnItsWay({ id, said, text, near, stage, foreman, lang }: Order & { text: string; near?: Addressee; stage: Stage }) {
  return (
    <div className="order order-going">
      <blockquote>{text}</blockquote>
      {stage.is === "waits" && (
        <div className="order-ways">
          <button className="btn btn-gold" onClick={() => foreman.stop(id)}>
            {t(lang, "passStop")} · <SecondsLeft key={stage.until} until={stage.until} />
          </button>
          <button className="btn" onClick={() => foreman.hurry(id)}>
            {t(lang, "passNow")}
          </button>
          {near && (
            <button className="btn" onClick={() => foreman.pick(id, said, near, text)}>
              {t(lang, "workRather", { name: near.name })}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function NotClear({ id, said, project, foreman, lang }: Order & { project?: string }) {
  const open = (think: boolean) => () => {
    const what = { text: said, think };
    if (project === undefined) foreman.askWhere(id, what);
    else foreman.open(id, said, what, project);
  };
  return (
    <div className="order">
      <blockquote>{said}</blockquote>
      <div className="order-ways">
        <button className="btn btn-gold" onClick={open(false)}>
          {t(lang, "workOpen")}
        </button>
        <button className="btn" onClick={() => foreman.note(id, said, said, project)}>
          {t(lang, "ideaNote")}
        </button>
        <button className="btn" onClick={open(true)}>
          {t(lang, "workThink")}
        </button>
      </div>
    </div>
  );
}

function WhichProject({ id, said, move, colorOf, foreman, lang }: Order & { move: Extract<Move, { does: "where" }> } & Pick<CardWays, "colorOf">) {
  const { projects, idea, ...what } = move;
  const choose = (project: string) => (idea ? foreman.note(id, said, move.text, project) : foreman.open(id, said, what, project));
  return (
    <div className="said-choices">
      {!idea && (move.think || projects.length === 0) && (
        <button className="said-choice" onClick={() => foreman.open(id, said, what)}>
          <i aria-hidden="true" />
          {t(lang, "somethingNew")}
        </button>
      )}
      {projects.map((project) => (
        <button key={project} className="said-choice" onClick={() => choose(project)}>
          <i style={{ background: colorOf(project) }} aria-hidden="true" />
          {project}
        </button>
      ))}
    </div>
  );
}

function IdeaCard({ id, move, stage, foreman, items, colorOf, lang, onSeeIdea }: { id: number; move: Noted; stage?: Stage; foreman: Hands } & Pick<CardWays, "items" | "colorOf" | "lang" | "onSeeIdea">) {
  const open = items.find((item) => item.id === move.idea);
  return (
    <div className="order order-idea">
      <span className="thread-flag">
        <i style={{ background: colorOf(move.project) }} aria-hidden="true" />
        {move.project}
      </span>
      <blockquote>{move.text}</blockquote>
      {open?.kind === "idea" && (
        <div className="order-ways">
          <button className="btn" disabled={stage?.is === "goes"} onClick={() => foreman.ideas.start(open)}>
            {t(lang, "ideaStart")}
          </button>
          <button className="btn" onClick={() => onSeeIdea(open.id)}>
            {t(lang, "ideaSee", { project: move.project })}
          </button>
          <button className="btn" disabled={stage?.is === "goes"} onClick={() => void foreman.undo(id, move)}>
            {t(lang, "ideaUndo")}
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

export function ForemanLine({ message, foreman, now, items, onSeeIdea, onCreate, ...ways }: CardWays & { message: Message; foreman: Hands; now: number }) {
  const { lang } = ways;
  const yours = message.who === "you";
  const name = t(lang, yours ? "you" : "foreman");
  const cards = cardsOf(message).flatMap((id) => items.find((item) => item.id === id) ?? []);
  const { move, stage, to = "" } = "move" in message ? message : {};
  const took = move?.does === "pass" ? move.agent : move?.does === "work" || move?.does === "start" ? move.thread : undefined;
  const taken = stage?.is === "done" ? items.find(({ id }) => id === took) : undefined;
  const order = { id: message.id, said: to, foreman, lang };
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
        {move?.does === "unclear" && <NotClear {...order} project={move.project} />}
        {move?.does === "where" && <WhichProject {...order} move={move} colorOf={ways.colorOf} />}
        {(move?.does === "pass" || move?.does === "work" || move?.does === "start") && (stage?.is === "waits" || stage?.is === "goes") && (
          <OnItsWay {...order} text={move.does === "start" ? move.ticket.title : move.text} near={move.does === "work" ? move.near : undefined} stage={stage} />
        )}
        {move?.does === "idea" && <IdeaCard id={message.id} move={move} stage={stage} foreman={foreman} items={items} colorOf={ways.colorOf} lang={lang} onSeeIdea={onSeeIdea} />}
        {move?.does === "which" && <WhichAgent id={message.id} to={to} move={move} foreman={foreman} items={items} whoOf={ways.whoOf} />}
        {taken && <ThreadWays item={taken} {...ways} />}
        {cards.map((item) =>
          message.older && item.id in message.older ? (
            <OlderCard key={item.id} item={message.older[item.id] ?? item} whoOf={ways.whoOf} lang={lang} />
          ) : (
            <ThreadCard key={item.id} item={item} asked={foreman.asked[item.id]} {...ways} />
          ),
        )}
        {move?.does === "brief" && move.start && <TicketCard ticket={move.start} foreman={foreman} colorOf={ways.colorOf} lang={lang} onShow={ways.onShow} onCreate={onCreate} />}
      </div>
    </article>
  );
}
