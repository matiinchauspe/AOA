import type { ReactNode } from "react";
import { t, type Lang } from "../../i18n";
import type { Channel } from "../../model/channels";
import type { QueueItem, SessionItem } from "../../model/queue";
import { Answered } from "./Answered";
import { Awaited, type Absent } from "./Awaited";
import type { IdeaWays } from "./IdeaTalk";
import { OpenThread, type Who } from "./OpenThread";
import type { Reply } from "./useReply";
import "./queue.css";

interface Props {
  foreman: ReactNode;
  fresh: number;
  onForeman(): void;
  front?: QueueItem;
  absent?: Absent;
  followed?: SessionItem;
  whoOf(item: QueueItem): Who;
  nameOf(id: string): string;
  reply: Reply;
  ideas?: IdeaWays;
  now: number;
  lang: Lang;
  onShow(id: string): void;
  channel: Channel;
  onChannel(): void;
}

export function Conversation({ foreman, fresh, onForeman, front, absent, followed, whoOf, nameOf, reply, ideas, now, lang, onShow, channel, onChannel }: Props) {
  const answered = followed && followed.id !== front?.id && <Answered item={followed} who={whoOf(followed)} lang={lang} onShow={onShow} />;
  if (!absent && !front)
    return (
      <section className="queue" aria-label={t(lang, "foreman")}>
        {answered}
        {foreman}
      </section>
    );
  return (
    <section className="queue" aria-label={t(lang, "conversation")}>
      {answered}
      <div className="queue-bar">
        <button onClick={onForeman}>
          ← {t(lang, "foremanBack")}
          {fresh > 0 && <b>{fresh === 1 ? t(lang, "foremanNewOne") : t(lang, "foremanNewMany", { n: fresh })}</b>}
        </button>
        {front && <button onClick={onChannel}>{t(lang, "seeInChannel", { channel: channel ?? "general" })} ↗</button>}
      </div>
      {front ? <OpenThread item={front} who={whoOf(front)} nameOf={nameOf} reply={reply} ideas={ideas} now={now} lang={lang} /> : <Awaited {...absent!} lang={lang} />}
    </section>
  );
}
