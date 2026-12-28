import { t, type Lang } from "../../i18n";
import { isQueued, type QueueItem, type SessionItem } from "../../model/queue";
import { Answered } from "./Answered";
import { Forgotten } from "./Forgotten";
import { OpenThread, type Who } from "./OpenThread";
import { takesText, type Reply } from "./useReply";
import "./queue.css";

interface Props {
  /** False until the first answer, when an empty queue would say nobody waits before anyone looked. */
  ready: boolean;
  queue: readonly QueueItem[];
  forgotten: readonly QueueItem[];
  front?: QueueItem;
  followed?: SessionItem;
  whoOf(item: QueueItem): Who;
  nameOf(id: string): string;
  reply: Reply;
  now: number;
  lang: Lang;
  onGo(id: string): void;
  onShow(id: string): void;
  onLater(): void;
}

export function Conversation({ ready, queue, forgotten, front, followed, whoOf, nameOf, reply, now, lang, onGo, onShow, onLater }: Props) {
  const old = <Forgotten items={forgotten} current={front?.id} whoOf={whoOf} now={now} lang={lang} onShow={onShow} />;
  const answered = followed && followed.id !== front?.id && <Answered item={followed} who={whoOf(followed)} lang={lang} onShow={onShow} />;
  if (!front)
    return ready ? (
      <div className="queue-free">
        {answered}
        <h2>{t(lang, "queueEmpty")}</h2>
        <p>{t(lang, "queueEmptyHint")}</p>
        {old}
      </div>
    ) : null;
  return (
    <section className="queue" aria-label={t(lang, "conversation")}>
      {answered}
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
      <OpenThread item={front} who={whoOf(front)} nameOf={nameOf} reply={reply} now={now} lang={lang} />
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
