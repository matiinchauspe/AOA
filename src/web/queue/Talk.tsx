import { Fragment, memo, useRef, useState } from "react";
import { t, type Key, type Lang } from "../../i18n";
import type { SessionItem } from "../../model/queue";
import { STEP_KINDS, type Say, type Steps } from "../../model/talk";
import { AgentText } from "./AgentText";
import type { SentText } from "./kept";
import { Paper } from "./Paper";
import { Posed } from "./Posed";
import { Request } from "./Request";
import { openingOf, placeOf } from "./thread";
import { useTalk } from "./useTalk";
import { besideSent, sinceWords } from "./words";

interface Props {
  agent: string;
  name: string;
  item?: SessionItem;
  sent?: SentText;
  now: number;
  lang: Lang;
}

const UNSHOWN = { missing: "talkMissing", unreadable: "talkUnreadable" } as const;

const STEP_KEY: Record<(typeof STEP_KINDS)[number], [one: Key, many: Key]> = {
  edited: ["stepEdited", "stepsEdited"],
  ran: ["stepRan", "stepsRan"],
  read: ["stepRead", "stepsRead"],
  searched: ["stepSearched", "stepsSearched"],
  delegated: ["stepDelegated", "stepsDelegated"],
  other: ["stepOther", "stepsOther"],
};

export function stepWords(lang: Lang, steps: Steps): string {
  return STEP_KINDS.flatMap((kind) => {
    const n = steps[kind] ?? 0;
    return n === 0 ? [] : [t(lang, STEP_KEY[kind][n === 1 ? 0 : 1], { n })];
  }).join(" · ");
}

const StepLine = ({ steps, lang }: { steps: Steps; lang: Lang }) => <p className="talk-steps">{stepWords(lang, steps)}</p>;

/** Takes only words, so a poll that brings the same message again does not draw it again. */
export const Message = memo(function Message({ who, name, when, text }: { who: "you" | "agent"; name: string; when?: string; text: string }) {
  return (
    <article className="say" data-who={who}>
      <header>
        <b>{name}</b>
        {when !== undefined && <time>{when}</time>}
      </header>
      <AgentText text={text} />
    </article>
  );
});

export function Talk({ agent, name, item, sent, now, lang }: Props) {
  const { thread, failed, readWhole } = useTalk(agent);
  const [expanded, setExpanded] = useState(false);
  const [reading, setReading] = useState(false);
  const opened = useRef<number>(undefined);
  if (thread) opened.current ??= openingOf(thread.says);
  const from = opened.current ?? 0;

  const says = thread?.says ?? [];
  const shown = expanded ? says : says.filter((say) => say.pos >= from);
  const hidden = thread !== undefined && (thread.older || (says[0] !== undefined && says[0].pos < from));

  const place = sent && placeOf(sent, shown, thread?.queued);
  const own = place && "own" in place ? place.own : undefined;
  const before = place && "before" in place ? place.before : undefined;
  // It belongs to what is hidden when he asked for something else after it.
  const mine = sent && before !== undefined && (expanded || before > 0 || shown[0]?.who !== "you") && (
    <div data-sent>
      <Message who="you" name={t(lang, "you")} when={besideSent(lang, sent, item, before < shown.length, now)} text={sent.said} />
    </div>
  );
  const whenOf = (say: Say) =>
    sent && say.pos === own ? besideSent(lang, sent, item, shown.some((next) => next.who === "agent" && next.pos > say.pos), now) : sinceWords(lang, say.at, now);

  const asked = item?.hold ?? item?.permission;
  const prompt = asked ? <Request asked={asked} held={item?.hold !== undefined} when={sinceWords(lang, item?.since, now)} lang={lang} /> : item?.question && <Posed question={item.question} />;
  const work = prompt ? thread?.done : thread?.doing;
  const atEnd = before === shown.length;
  const askedAfter = sent !== undefined && Date.parse(item?.since ?? "") > sent.from;

  const toggle = async () => {
    if (!expanded && thread?.older) {
      setReading(true);
      const read = await readWhole();
      setReading(false);
      if (!read) return;
    }
    setExpanded(!expanded);
  };

  return (
    <Paper label={t(lang, "talkWith", { name })} turned={expanded} sent={sent?.from}>
      {hidden && (
        <button className="talk-older" aria-expanded={expanded} disabled={reading} onClick={toggle}>
          {t(lang, expanded ? "talkHide" : "talkOlder")}
        </button>
      )}
      {shown.map((say, i) => {
        // Steps are counted from the message before, so without that message they would read as all the work.
        const steps = i > 0 || expanded || !hidden ? say.steps : undefined;
        return (
          <Fragment key={say.pos}>
            {i === before && mine}
            <div data-pos={say.pos}>
              {steps && <StepLine steps={steps} lang={lang} />}
              <Message who={say.who} name={say.who === "you" ? t(lang, "you") : name} when={whenOf(say)} text={say.text} />
            </div>
          </Fragment>
        );
      })}
      {!thread && !failed && (
        <p className="talk-note talk-loading" role="status">
          {t(lang, "loading")}
        </p>
      )}
      {thread && !place && !shown.some((say) => say.who === "agent") && <p className="talk-note">{t(lang, "talkSilent")}</p>}
      {work && <StepLine steps={work} lang={lang} />}
      {atEnd && askedAfter && mine}
      {prompt && <div data-pos={thread && Infinity}>{prompt}</div>}
      {atEnd && !askedAfter && mine}
      {thread?.queued?.map((text, i) => (
        <div key={i} data-queued>
          <Message who="you" name={t(lang, "you")} when={t(lang, "answerQueued")} text={text} />
        </div>
      ))}
      {failed && (
        <p className="talk-note" role="status">
          {t(lang, UNSHOWN[failed])}
        </p>
      )}
    </Paper>
  );
}
