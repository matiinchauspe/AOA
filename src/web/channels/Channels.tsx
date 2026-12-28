import { useLayoutEffect, useRef } from "react";
import { t, type Lang } from "../../i18n";
import { messagesIn, postsOf, type Channel, type HomedQueue } from "../../model/channels";
import type { QueueItem, SessionItem } from "../../model/queue";
import { Answered } from "../queue/Answered";
import { Awaited, type Absent } from "../queue/Awaited";
import { OpenThread, statusOf, type Who } from "../queue/OpenThread";
import type { Reply } from "../queue/useReply";
import { plain, shortNameOf, sinceWords, titleOf } from "../queue/words";
import { ChannelList } from "./ChannelList";
import "../queue/queue.css";
import "./channels.css";

interface Props extends Pick<HomedQueue, "items" | "homes" | "projects"> {
  ready: boolean;
  channel: Channel;
  waiting: number;
  front?: QueueItem;
  absent?: Absent;
  after?: QueueItem;
  followed?: SessionItem;
  whoOf(item: QueueItem): Who;
  nameOf(id: string): string;
  colorOf(project: string): string | undefined;
  reply: Reply;
  now: number;
  lang: Lang;
  onChannel(channel: Channel): void;
  onShow(id: string): void;
  onNext(): void;
  onCloseThread(): void;
  onVillage(): void;
  onBack(): void;
}

function subjectOf(item: QueueItem, name: string, lang: Lang): string | undefined {
  if (item.kind === "run") return item.parked ? plain(item.parked.question) : item.title;
  const title = titleOf(item, name, lang);
  if (item.kind === "pull" || title !== name) return title;
  return item.talk?.ok && item.talk.count === 0 ? t(lang, "freshSession") : undefined;
}

function countWords(item: QueueItem, lang: Lang): string | undefined {
  const messages = messagesIn(item);
  if (!messages) return undefined;
  const { count: n, partial } = messages;
  if (partial) return t(lang, "messagesPartial", { n });
  return n === 1 ? t(lang, "messagesOne") : t(lang, "messagesMany", { n });
}

export function Channels(props: Props) {
  const { ready, items, homes, channel, front, absent, after, followed, whoOf, nameOf, reply, now, lang, onShow, onNext, onCloseThread, onVillage } = props;
  const stream = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const posts = postsOf(items, homes, channel);
  useLayoutEffect(() => {
    atEnd.current = true;
  }, [channel]);
  useLayoutEffect(() => {
    const box = stream.current!;
    if (atEnd.current) box.scrollTop = box.scrollHeight;
  }, [channel, posts.length]);
  useLayoutEffect(() => {
    stream.current!.querySelector("[aria-current]")?.closest(".post")!.scrollIntoView({ block: "nearest" });
  }, [channel, front?.id]);

  const post = (item: QueueItem) => {
    const who = whoOf(item);
    const name = shortNameOf(item, who.name);
    const subject = subjectOf(item, who.name, lang);
    const count = countWords(item, lang);
    return (
      <article key={item.id} className="post">
        <span className="post-face" style={{ background: who.color }} aria-hidden="true">
          {[...name][0]}
        </span>
        <div>
          <header>
            <b>{name}</b>
            <span className="thread-flag">
              <i style={{ background: who.color }} aria-hidden="true" />
              {who.workshop}
            </span>
            {who.deduced && <small title={t(lang, "deducedHint")}>{t(lang, "deduced")}</small>}
            <time>{sinceWords(lang, item.opened, now)}</time>
            {item.forgotten && <small title={t(lang, "forgottenHint")}>{t(lang, "forgotten")}</small>}
          </header>
          <button data-state={item.state} data-forgotten={item.forgotten} aria-current={item.id === front?.id || undefined} onClick={() => onShow(item.id)}>
            {subject && <b>{subject}</b>}
            <span data-state={item.state}>
              <span className="queue-dot" aria-hidden="true" />
              {statusOf(item).map((key) => t(lang, key)).join(" · ")}
              {count && <u>{count}</u>}
            </span>
          </button>
        </div>
      </article>
    );
  };

  const jump = (
    <button className="channels-jump" onClick={onVillage}>
      {t(lang, "seeInVillage")} →
    </button>
  );
  const beside = absent !== undefined || front !== undefined;

  return (
    <section className="channels" aria-label={t(lang, "channels")} data-thread={beside || undefined}>
      <ChannelList {...props} />
      <div className="channel">
        <header className="channel-head">
          <h2># {channel ?? "general"}</h2>
          <p>{channel === undefined ? t(lang, "channelGeneral") : t(lang, "channelOf", { project: channel })}</p>
        </header>
        <div
          className="channel-stream"
          ref={stream}
          onScroll={({ currentTarget: box }) => {
            atEnd.current = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
          }}
        >
          {ready && posts.length === 0 && <p className="channel-empty">{t(lang, "channelEmpty")}</p>}
          {posts.map(post)}
        </div>
      </div>
      {beside && (
        <div className="channel-thread queue">
          {followed && followed.id !== front?.id && <Answered item={followed} who={whoOf(followed)} lang={lang} onShow={onShow} />}
          {absent ? (
            <Awaited {...absent} lang={lang} action={jump} onClose={onCloseThread} />
          ) : (
            front && <OpenThread item={front} who={whoOf(front)} nameOf={nameOf} reply={reply} now={now} lang={lang} action={jump} onClose={onCloseThread} />
          )}
          {after && (
            <button className="channels-next" onClick={onNext}>
              {t(lang, "nextIs", { name: shortNameOf(after, whoOf(after).name), project: whoOf(after).workshop })} →
            </button>
          )}
        </div>
      )}
    </section>
  );
}
