import { useLayoutEffect } from "react";
import { t, type Lang } from "../../i18n";
import { messagesIn, postsOf, type Channel, type HomedQueue } from "../../model/channels";
import type { Backlog } from "../../model/backlog";
import type { QueueItem, SessionItem, ThreadItem } from "../../model/queue";
import { ForemanBox } from "../foreman/ForemanBox";
import { ForemanLine } from "../foreman/ForemanLine";
import type { Foreman } from "../foreman/useForeman";
import { useStream } from "../foreman/useStream";
import { Answered } from "../queue/Answered";
import { Awaited, type Absent } from "../queue/Awaited";
import { OpenThread, statusOf, type Who } from "../queue/OpenThread";
import type { Reply } from "../queue/useReply";
import { ageOf, shortNameOf, subjectOf } from "../queue/words";
import { DayLine } from "../tickets/DayLine";
import { TicketLine } from "../tickets/TicketLine";
import type { BeginWindow } from "../terminal/useTerminalPanel";
import { ChannelList } from "./ChannelList";
import "../queue/queue.css";
import "./channels.css";

interface Props extends Pick<HomedQueue, "items" | "homes" | "projects"> {
  ready: boolean;
  foreman: Foreman;
  example?: string;
  channel: Channel;
  backlog?: Backlog;
  waiting: number;
  front?: ThreadItem;
  absent?: Absent;
  after?: QueueItem;
  followed?: SessionItem;
  whoOf(item: ThreadItem): Who;
  nameOf(id: string): string;
  colorOf(project: string): string | undefined;
  reply: Reply;
  now: number;
  lang: Lang;
  onChannel(channel: Channel): void;
  onShow(id: string): void;
  onSeeIdea(id: string): void;
  onCreate: BeginWindow;
  onNext(): void;
  onCloseThread(): void;
  onVillage(): void;
  onBack(): void;
}

function countWords(item: QueueItem, lang: Lang): string | undefined {
  const messages = messagesIn(item);
  if (!messages) return undefined;
  const { count: n, partial } = messages;
  if (partial) return t(lang, "messagesPartial", { n });
  return n === 1 ? t(lang, "messagesOne") : t(lang, "messagesMany", { n });
}

export function Channels(props: Props) {
  const { ready, foreman, example, items, homes, channel, backlog, front, absent, after, followed, whoOf, nameOf, reply, now, lang, onShow, onNext, onChannel, onCloseThread, onVillage } = props;
  const posts = postsOf(items, homes, channel);
  const messages = channel === undefined ? foreman.messages : [];
  const stream = useStream(channel, posts.length + messages.length, foreman.messages);
  useLayoutEffect(() => {
    stream.ref.current!.querySelector("[aria-current]")?.closest(".post")!.scrollIntoView({ block: "nearest" });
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
            <time>{ageOf(item, now, lang)}</time>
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

  const lines = [
    // One with no opening time was here before he spoke.
    ...posts.map((item) => ({ at: item.opened ?? messages[0]?.at, line: post(item) })),
    ...messages.map((message) => ({ at: message.at, line: <ForemanLine key={message.id} foreman={foreman} message={message} now={now} items={items} whoOf={whoOf} colorOf={props.colorOf} lang={lang} onShow={onShow} onSeeIdea={props.onSeeIdea} onCreate={props.onCreate} /> })),
  ];
  if (messages.length > 0) lines.sort((a, b) => Date.parse(a.at!) - Date.parse(b.at!));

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
        {channel !== undefined && backlog && <TicketLine key={channel} project={channel} backlog={backlog} current={front?.id} lang={lang} onShow={onShow} onCreate={props.onCreate} />}
        {channel === undefined && foreman.day && <DayLine day={foreman.day} colorOf={props.colorOf} now={now} lang={lang} />}
        <div className="channel-stream" {...stream}>
          {ready && lines.length === 0 && <p className="channel-empty">{t(lang, "channelEmpty")}</p>}
          {lines.map(({ line }) => line)}
        </div>
        <ForemanBox
          foreman={foreman}
          channel={channel}
          example={example}
          lang={lang}
          onSay={(text) => {
            onChannel(undefined);
            foreman.say(text, channel);
          }}
        />
      </div>
      {beside && (
        <div className="channel-thread queue">
          {followed && followed.id !== front?.id && <Answered item={followed} who={whoOf(followed)} lang={lang} onShow={onShow} />}
          {absent ? (
            <Awaited {...absent} lang={lang} action={jump} onClose={onCloseThread} />
          ) : (
            front && <OpenThread item={front} who={whoOf(front)} nameOf={nameOf} reply={reply} ideas={foreman.ideas} now={now} lang={lang} action={jump} onShow={onShow} onCreate={props.onCreate} onClose={onCloseThread} />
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
