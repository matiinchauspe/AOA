import type { ReactNode } from "react";
import { t, type Key, type Lang } from "../../i18n";
import type { ChecksState } from "../../model/pulls";
import type { QueueItem, SessionItem } from "../../model/queue";
import { STATE_KEY } from "../rail/words";
import { PullTalk } from "./PullTalk";
import { ReplyBox } from "./ReplyBox";
import { RunTalk } from "./RunTalk";
import { Talk } from "./Talk";
import type { Reply } from "./useReply";
import { arrivalKey, sinceWords } from "./words";

export interface Who {
  name: string;
  workshop: string;
  color?: string;
  deduced?: boolean;
}

interface Props {
  item: QueueItem;
  who: Who;
  nameOf(id: string): string;
  reply: Reply;
  now: number;
  lang: Lang;
  action?: ReactNode;
}

const WHY: Record<NonNullable<SessionItem["why"]>, Key> = { prompt: "waitsPrompt", question: "waitsQuestion", done: "waitsDone", hold: "waitsHold" };
const CHECKS: Record<ChecksState, Key> = { pass: "pullGreen", fail: "pullRed", pending: "pullRunning", none: "pullNoChecks" };

export const statusOf = (item: QueueItem): Key[] => {
  if (item.kind === "pull") return [CHECKS[item.pull.checks]];
  if (item.kind === "run") return [item.parked ? "runParked" : "runEnded"];
  const { why, sent, permission, question } = item;
  const waits = permission ? "waitsPermission" : question ? "waitsQuestion" : why && WHY[why];
  if (waits) return sent?.state === "returned" ? [arrivalKey(item, sent), waits] : [waits];
  if (sent?.state === "sent") return ["alreadyAnswered"];
  return [sent ? arrivalKey(item, sent) : STATE_KEY[item.state]];
};

export function OpenThread({ item, who, nameOf, reply, now, lang, action }: Props) {
  const session = item.kind === "session" ? item : undefined;
  const sent = session?.why === undefined ? session?.sent : undefined;
  const sentAt = sent?.state === "sent" || sent?.state === "queued" ? sent.at : undefined;
  const since = sinceWords(lang, sentAt === undefined ? item.since : new Date(sentAt).toISOString(), now);
  const question = session?.why !== undefined && !session.question && session.talk?.ok ? session.talk.question : undefined;
  const helper = session?.waitingHelper;
  return (
    <>
      <header className="queue-head">
        <h2>
          <i style={{ background: who.color }} aria-hidden="true" />
          {who.name}
          <small>{who.workshop}</small>
        </h2>
        <p data-state={item.state}>
          <span className="queue-dot" aria-hidden="true" />
          {[...statusOf(item).map((key) => t(lang, key)), since, item.state !== "waiting" && sent === undefined && t(lang, "notWaiting"), helper !== undefined && t(lang, "waitsHelper", { name: nameOf(helper) })].filter(Boolean).join(" · ")}
          {who.deduced && <span title={t(lang, "deducedHint")}> · {t(lang, "deduced")}</span>}
        </p>
        {action}
      </header>
      {item.kind === "pull" ? (
        <PullTalk key={item.id} pull={item.pull} name={who.name} now={now} lang={lang} />
      ) : item.kind === "run" ? (
        <RunTalk key={item.id} item={item} name={who.name} lang={lang} />
      ) : (
        <Talk key={item.id} agent={item.id} name={who.name} question={question} asks={session} now={now} lang={lang} />
      )}
      <ReplyBox item={item} reply={reply} lang={lang} />
    </>
  );
}
