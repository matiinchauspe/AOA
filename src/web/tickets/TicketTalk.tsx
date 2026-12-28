import { useRef } from "react";
import { t, type Key, type Lang } from "../../i18n";
import type { TicketItem } from "../../model/backlog";
import type { LogEntry } from "../../model/runs";
import { Paper } from "../queue/Paper";
import { ReplyBox } from "../queue/ReplyBox";
import { Message } from "../queue/Talk";
import type { Reply } from "../queue/useReply";
import type { BeginWindow } from "../terminal/useTerminalPanel";
import { Delegate } from "./Delegate";
import "./tickets.css";
import { useTicketText } from "./useTicketText";
import { SOURCE_KEY } from "./words";

const ENTRY: Record<NonNullable<LogEntry["kind"]>, { who: "you" | "agent"; name: Key }> = {
  parked: { who: "agent", name: "ticketParked" },
  answered: { who: "you", name: "ticketAnswered" },
  note: { who: "you", name: "ticketNote" },
};

interface Props {
  item: TicketItem;
  reply: Reply;
  onCreate: BeginWindow;
  lang: Lang;
}

export function TicketTalk({ item, reply, lang, onCreate }: Props) {
  const { text, failed } = useTicketText(item, reply.sendingOf(item.id) === "sending");
  const notes = text?.log.filter(({ kind }) => kind === "note").length;
  const opened = useRef<number>(undefined);
  opened.current ??= notes;
  const delegate = item.state === "ready" && <Delegate project={item.project} ticket={item.ticket} className="btn-gold" lang={lang} onCreate={onCreate} />;
  if (item.folder === undefined)
    return (
      <>
        <Paper label={item.title} turned={false}>
          <p className="talk-note">{t(lang, "ticketElsewhere", { source: t(lang, SOURCE_KEY[item.source]) })}</p>
        </Paper>
        <div className="reply">
          <div className="reply-quick">
            {delegate}
            {item.url !== undefined && (
              <a className="btn" href={item.url} target="_blank" rel="noreferrer">
                {t(lang, "ticketOpenIn", { source: t(lang, SOURCE_KEY[item.source]) })} ↗
              </a>
            )}
          </div>
        </div>
      </>
    );
  if (!text)
    return (
      <>
        <p className="ticket-unread" role="status">
          {t(lang, failed ? "ticketUnreadable" : "loading")}
        </p>
        <div className="reply">
          <div className="reply-quick">{delegate}</div>
        </div>
      </>
    );
  const { folder } = item;
  return (
    <>
      <Paper label={item.title} turned={false} sent={notes === opened.current ? undefined : notes}>
        {text.text !== "" && (
          <div data-pos={0}>
            <Message who="agent" name={t(lang, "ticketRequest")} text={text.text} />
          </div>
        )}
        {text.log.map(({ kind, day, text: said }, at) => {
          const { who, name } = kind ? ENTRY[kind] : { who: "agent" as const, name: "ticketEntry" as const };
          return (
            <div key={at} data-pos={at + 1}>
              <Message who={who} name={t(lang, name)} when={day} text={said} />
            </div>
          );
        })}
        {text.text === "" && text.log.length === 0 && <p className="talk-note">{t(lang, "ticketSilent")}</p>}
      </Paper>
      <ReplyBox item={{ ...item, folder, stamp: text.stamp }} reply={reply} lang={lang} quick={delegate} />
    </>
  );
}
