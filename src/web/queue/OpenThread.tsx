import type { ReactNode } from "react";
import { t, type Key, type Lang } from "../../i18n";
import type { ChecksState } from "../../model/pulls";
import type { SessionItem, ThreadItem } from "../../model/queue";
import { BLOCK } from "../pulls/PullButtons";
import { STATE_KEY } from "../rail/words";
import type { BeginWindow } from "../terminal/useTerminalPanel";
import { Blockers } from "../tickets/Blockers";
import { TicketMarks } from "../tickets/TicketMarks";
import { TicketTalk } from "../tickets/TicketTalk";
import { TICKET_STATE } from "../tickets/words";
import { IdeaButtons, IdeaTalk, type IdeaWays } from "./IdeaTalk";
import { PullTalk } from "./PullTalk";
import { ReplyBox } from "./ReplyBox";
import { RunTalk } from "./RunTalk";
import { Talk } from "./Talk";
import type { Reply } from "./useReply";
import { ageOf, arrivalKey, commandOf, sinceWords, titleOf } from "./words";

export interface Who {
  name: string;
  workshop: string;
  project?: string;
  color?: string;
  deduced?: boolean;
}

interface Props {
  item: ThreadItem;
  who: Who;
  nameOf(id: string): string;
  reply: Reply;
  ideas: IdeaWays;
  now: number;
  lang: Lang;
  action?: ReactNode;
  onShow(id: string): void;
  onCreate: BeginWindow;
  onClose?(): void;
}

const WHY: Record<NonNullable<SessionItem["why"]>, Key> = { prompt: "waitsPrompt", question: "waitsQuestion", done: "waitsDone", hold: "waitsHold" };
const CHECKS: Record<ChecksState, Key> = { pass: "pullGreen", fail: "pullRed", pending: "pullRunning", none: "pullNoChecks" };

export const statusOf = (item: ThreadItem): Key[] => {
  if (item.kind === "ticket") return [TICKET_STATE[item.state]];
  if (item.kind === "pull") return [CHECKS[item.pull.checks], ...(item.pull.hold ? [BLOCK[item.pull.hold]] : [])];
  if (item.kind === "run") return [item.parked ? "runParked" : "runEnded"];
  if (item.kind === "idea") return ["ideaOpen"];
  if (item.starting) return ["stateStarting"];
  const { why, sent, permission, question } = item;
  const waits = permission ? "waitsPermission" : question ? "waitsQuestion" : why && WHY[why];
  if (sent?.state === "stopped" && why === "done") return [arrivalKey(item, sent)];
  if (waits) return sent?.state === "returned" || sent?.state === "typed" ? [arrivalKey(item, sent), waits] : [waits];
  if (sent?.state === "sent") return ["alreadyAnswered"];
  return [sent ? arrivalKey(item, sent) : STATE_KEY[item.state]];
};

export const CloseThread = ({ lang, onClose }: { lang: Lang; onClose(): void }) => (
  <button className="close-button" onClick={onClose} aria-label={t(lang, "closeThread")}>
    ✕
  </button>
);

export function OpenThread({ item, who, nameOf, reply, ideas, now, lang, action, onShow, onCreate, onClose }: Props) {
  const session = item.kind === "session" ? item : undefined;
  const sent = session?.why === undefined ? session?.sent : undefined;
  const sentAt = sent?.state === "sent" || sent?.state === "queued" ? sent.at : undefined;
  const ticket = item.kind === "ticket" ? item : undefined;
  const since = item.kind === "ticket" ? undefined : item.kind === "idea" ? ageOf(item, now, lang) : sinceWords(lang, sentAt === undefined ? item.since : new Date(sentAt).toISOString(), now);
  const helper = session?.waitingHelper;
  const title = commandOf(item) ?? titleOf(item, who.name, lang);
  return (
    <>
      <header className="queue-head">
        <div>
          <span className="thread-flag">
            <i style={{ background: who.color }} aria-hidden="true" />
            {who.workshop}
          </span>
          {title !== who.name && <small>{who.name}</small>}
          {ticket && <TicketMarks item={ticket} lang={lang} />}
          {onClose && <CloseThread lang={lang} onClose={onClose} />}
        </div>
        <h2>{title}</h2>
        <p data-state={item.state}>
          <span className="queue-dot" aria-hidden="true" />
          {[...statusOf(item).map((key) => t(lang, key)), since, item.kind !== "idea" && item.kind !== "ticket" && item.state !== "waiting" && sent === undefined && !session?.starting && t(lang, "notWaiting"), helper !== undefined && t(lang, "waitsHelper", { name: nameOf(helper) })].filter(Boolean).join(" · ")}
          {who.deduced && <span title={t(lang, "deducedHint")}> · {t(lang, "deduced")}</span>}
        </p>
        {ticket && <Blockers waitsFor={ticket.waitsFor} lang={lang} onShow={onShow} />}
        {action}
      </header>
      {item.kind === "pull" ? (
        <PullTalk key={item.id} pull={item.pull} sent={reply.sentOf(item.id)} name={who.name} now={now} lang={lang} />
      ) : item.kind === "run" ? (
        <RunTalk key={item.id} item={item} name={who.name} lang={lang} />
      ) : item.kind === "idea" ? (
        <IdeaTalk key={item.id} item={item} now={now} lang={lang} />
      ) : item.kind === "ticket" ? (
        <TicketTalk key={item.id} item={item} reply={reply} lang={lang} onCreate={onCreate} />
      ) : (
        <Talk key={item.id} agent={item.id} name={who.name} item={session} sent={reply.sentOf(item.id)} now={now} lang={lang} />
      )}
      {item.kind === "idea" ? <IdeaButtons key={`${item.id} ways`} item={item} ways={ideas} lang={lang} /> : item.kind === "ticket" ? null : <ReplyBox item={item} reply={reply} lang={lang} />}
    </>
  );
}
