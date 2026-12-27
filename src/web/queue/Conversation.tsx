import { t, type Key, type Lang } from "../../i18n";
import type { ChecksState } from "../../model/pulls";
import type { QueueItem, SessionItem } from "../../model/queue";
import { STATE_KEY } from "../rail/words";
import { Forgotten } from "./Forgotten";
import { isQueued } from "./place";
import { PullTalk } from "./PullTalk";
import { ReplyBox } from "./ReplyBox";
import { Talk } from "./Talk";
import { takesText, type Reply } from "./useReply";
import { sinceWords } from "./words";
import "./queue.css";

export interface Who {
  name: string;
  workshop: string;
  color?: string;
}

interface Props {
  /** False until the first answer, when an empty queue would say nobody waits before anyone looked. */
  ready: boolean;
  queue: readonly QueueItem[];
  forgotten: readonly QueueItem[];
  front?: QueueItem;
  whoOf(item: QueueItem): Who;
  nameOf(id: string): string;
  reply: Reply;
  now: number;
  lang: Lang;
  onGo(id: string): void;
  onShow(id: string): void;
  onLater(): void;
}

const WHY: Record<NonNullable<SessionItem["why"]>, Key> = { prompt: "waitsPrompt", question: "waitsQuestion", done: "waitsDone" };
const CHECKS: Record<ChecksState, Key> = { pass: "pullGreen", fail: "pullRed", pending: "pullRunning", none: "pullNoChecks" };

const statusOf = (item: QueueItem): Key => {
  if (item.kind === "pull") return CHECKS[item.pull.checks];
  if (item.sent?.state === "sent") return "alreadyAnswered";
  return item.why ? WHY[item.why] : STATE_KEY[item.state];
};

export function Conversation({ ready, queue, forgotten, front, whoOf, nameOf, reply, now, lang, onGo, onShow, onLater }: Props) {
  const old = <Forgotten items={forgotten} current={front?.id} whoOf={whoOf} now={now} lang={lang} onShow={onShow} />;
  if (!front)
    return ready ? (
      <div className="queue-free">
        <h2>{t(lang, "queueEmpty")}</h2>
        <p>{t(lang, "queueEmptyHint")}</p>
        {old}
      </div>
    ) : null;
  const who = whoOf(front);
  const session = front.kind === "session" ? front : undefined;
  const sentAt = session?.sent?.state === "sent" ? session.sent.at : undefined;
  const since = sinceWords(lang, sentAt === undefined ? front.since : new Date(sentAt).toISOString(), now);
  const question = session?.why !== undefined && session.talk?.ok ? session.talk.question : undefined;
  const helper = session?.waitingHelper;
  return (
    <section className="queue" aria-label={t(lang, "conversation")}>
      {queue.length > 0 && (
        <nav className="queue-steps" aria-label={t(lang, "queue")}>
          {queue.map((item, i) => {
            const { name, workshop, color } = whoOf(item);
            return (
              <button key={item.id} aria-current={item.id === front.id || undefined} title={`${name} · ${workshop}`} style={{ background: color }} onClick={() => onGo(item.id)}>
                {i + 1}
              </button>
            );
          })}
        </nav>
      )}
      {old}
      <header className="queue-head">
        <h2>
          <i style={{ background: who.color }} aria-hidden="true" />
          {who.name}
          <small>{who.workshop}</small>
        </h2>
        <p data-state={front.state}>
          <span className="queue-dot" aria-hidden="true" />
          {[t(lang, statusOf(front)), since, front.state !== "waiting" && sentAt === undefined && t(lang, "notWaiting"), helper !== undefined && t(lang, "waitsHelper", { name: nameOf(helper) })].filter(Boolean).join(" · ")}
        </p>
      </header>
      {front.kind === "pull" ? (
        <PullTalk key={front.id} pull={front.pull} name={who.name} now={now} lang={lang} />
      ) : (
        <Talk key={front.id} agent={front.id} name={who.name} question={question} now={now} lang={lang} />
      )}
      <ReplyBox item={front} reply={reply} lang={lang} />
      <footer className="queue-foot">
        <button className="btn" disabled={!isQueued(front)} onClick={onLater}>
          {t(lang, "queueLater")} <kbd>S</kbd>
        </button>
        <span>
          {takesText(front) && (
            <>
              <kbd>R</kbd> {t(lang, "queueReply")} ·{" "}
            </>
          )}
          <kbd>J</kbd> <kbd>K</kbd> {t(lang, "queueMove")}
        </span>
      </footer>
    </section>
  );
}
