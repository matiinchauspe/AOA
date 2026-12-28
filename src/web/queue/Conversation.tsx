import { t, type Lang } from "../../i18n";
import type { Channel } from "../../model/channels";
import type { QueueItem, SessionItem } from "../../model/queue";
import { Answered } from "./Answered";
import { Awaited, type Absent } from "./Awaited";
import { OpenThread, type Who } from "./OpenThread";
import type { Reply } from "./useReply";
import "./queue.css";

interface Props {
  /** False until the first answer, when an empty queue would say nobody waits before anyone looked. */
  ready: boolean;
  front?: QueueItem;
  absent?: Absent;
  followed?: SessionItem;
  whoOf(item: QueueItem): Who;
  nameOf(id: string): string;
  reply: Reply;
  now: number;
  lang: Lang;
  onShow(id: string): void;
  channel: Channel;
  onChannel(): void;
}

export function Conversation({ ready, front, absent, followed, whoOf, nameOf, reply, now, lang, onShow, channel, onChannel }: Props) {
  const answered = followed && followed.id !== front?.id && <Answered item={followed} who={whoOf(followed)} lang={lang} onShow={onShow} />;
  if (absent)
    return (
      <section className="queue" aria-label={t(lang, "conversation")}>
        {answered}
        <Awaited {...absent} lang={lang} />
      </section>
    );
  if (!front)
    return ready ? (
      <div className="queue-free">
        {answered}
        <h2>{t(lang, "queueEmpty")}</h2>
        <p>{t(lang, "queueEmptyHint")}</p>
      </div>
    ) : null;
  return (
    <section className="queue" aria-label={t(lang, "conversation")}>
      {answered}
      <button className="queue-channel" onClick={onChannel}>
        {t(lang, "seeInChannel", { channel: channel ?? "general" })} ↗
      </button>
      <OpenThread item={front} who={whoOf(front)} nameOf={nameOf} reply={reply} now={now} lang={lang} />
    </section>
  );
}
