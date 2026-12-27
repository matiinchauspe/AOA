import { t, type Key, type Lang } from "../../i18n";
import type { ItemTalk, QueueItem } from "../../model/queue";
import { STATE_KEY } from "../rail/words";
import { AgentText, inline } from "./AgentText";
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
  front?: QueueItem;
  whoOf(item: QueueItem): Who;
  /** A subagent's own name. */
  nameOf(id: string): string;
  now: number;
  lang: Lang;
  onGo(id: string): void;
  onLater(): void;
}

const WHY: Record<NonNullable<QueueItem["why"]>, Key> = { prompt: "waitsPrompt", question: "waitsQuestion", done: "waitsDone" };

const UNSHOWN = { missing: "talkMissing", unreadable: "talkUnreadable" } as const;

const REQUEST_SHOWN = 260;

export function sinceWords(lang: Lang, since: string | undefined, now: number): string | undefined {
  const minutes = Math.max(0, Math.floor((now - Date.parse(since ?? "")) / 60_000));
  if (Number.isNaN(minutes)) return undefined;
  if (minutes < 1) return t(lang, "agoNow");
  if (minutes < 60) return t(lang, "agoMinutes", { n: minutes });
  if (minutes < 24 * 60) return t(lang, "agoHours", { n: Math.floor(minutes / 60) });
  return t(lang, "agoDays", { n: Math.floor(minutes / (24 * 60)) });
}

function Talk({ talk, lang }: { talk: ItemTalk | undefined; lang: Lang }) {
  if (talk === undefined) return null;
  if (!talk.ok) return <p className="talk-note" role="status">{t(lang, UNSHOWN[talk.reason])}</p>;
  const { question, request, closing } = talk;
  return (
    <>
      {question !== undefined && <p className="talk-question">{inline(question)}</p>}
      {request && (
        <blockquote>
          <b>{t(lang, "youAsked")}</b> {request.text.length > REQUEST_SHOWN ? `${request.text.slice(0, REQUEST_SHOWN)}…` : request.text}
        </blockquote>
      )}
      {closing ? <AgentText text={closing.text} /> : <p className="talk-note">{t(lang, "talkSilent")}</p>}
    </>
  );
}

export function Conversation({ ready, queue, front, whoOf, nameOf, now, lang, onGo, onLater }: Props) {
  if (!front)
    return ready ? (
      <div className="queue-free">
        <h2>{t(lang, "queueEmpty")}</h2>
        <p>{t(lang, "queueEmptyHint")}</p>
      </div>
    ) : null;
  const who = whoOf(front);
  const since = sinceWords(lang, front.since, now);
  const status = t(lang, front.why ? WHY[front.why] : STATE_KEY[front.state]);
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
          <span>{t(lang, queue.length === 1 ? "queueOne" : "queueMany", { n: queue.length })}</span>
        </nav>
      )}
      <header className="queue-head">
        <h2>
          <i style={{ background: who.color }} aria-hidden="true" />
          {who.name}
          <small>{who.workshop}</small>
        </h2>
        <p data-state={front.state}>
          <span className="queue-dot" aria-hidden="true" />
          {[status, since, front.waitingHelper !== undefined && t(lang, "waitsHelper", { name: nameOf(front.waitingHelper) })].filter(Boolean).join(" · ")}
        </p>
      </header>
      <div className="queue-paper" key={front.id} tabIndex={0}>
        <Talk talk={front.talk} lang={lang} />
      </div>
      <footer className="queue-foot">
        <button className="btn" disabled={front.state !== "waiting"} onClick={onLater}>
          {t(lang, "queueLater")} <kbd>S</kbd>
        </button>
        <span>
          <kbd>J</kbd> <kbd>K</kbd> {t(lang, "queueMove")}
        </span>
      </footer>
    </section>
  );
}
