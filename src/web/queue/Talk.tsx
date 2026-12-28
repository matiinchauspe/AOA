import { memo, useRef, useState } from "react";
import { t, type Key, type Lang } from "../../i18n";
import type { SessionItem } from "../../model/queue";
import { STEP_KINDS, type Steps } from "../../model/talk";
import { AgentText, inline } from "./AgentText";
import { Paper } from "./Paper";
import { Posed } from "./Posed";
import { Request } from "./Request";
import { openingOf, type Opening } from "./thread";
import { useTalk } from "./useTalk";
import { sinceWords } from "./words";

interface Props {
  agent: string;
  name: string;
  /** Lifted out because it often closes a long message. */
  question?: string;
  asks?: Pick<SessionItem, "hold" | "permission" | "question">;
  now: number;
  lang: Lang;
}

const UNSHOWN = { missing: "talkMissing", unreadable: "talkUnreadable" } as const;

const REQUEST_SHOWN = 260;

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

const Asked = ({ question }: { question: string }) => <p className="talk-question">{inline(question)}</p>;

/** Takes only words, so a poll that brings the same message again does not draw it again. */
export const Message = memo(function Message({ who, name, when, text }: { who: "you" | "agent"; name?: string; when?: string; text: string }) {
  if (name === undefined) return <AgentText text={text} />;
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

export function Talk({ agent, name, question, asks, now, lang }: Props) {
  const { thread, failed, readWhole } = useTalk(agent);
  const [expanded, setExpanded] = useState(false);
  const [reading, setReading] = useState(false);
  const opened = useRef<Opening>(undefined);
  if (thread && !opened.current) opened.current = openingOf(thread.says);
  const { from, request } = opened.current ?? { from: 0 };

  const says = thread?.says ?? [];
  const shown = expanded ? says : says.filter((say) => say.pos >= from);
  const hidden = thread !== undefined && (thread.older || (says[0] !== undefined && says[0].pos < from));
  const quoted = expanded ? undefined : request;
  // Beside a new message the question belongs to that message, not to the one the talk opened on.
  const leads = question !== undefined && !expanded && shown.length < 2;

  const asked = asks?.hold ?? asks?.permission;
  const prompt = asked ? <Request asked={asked} held={asks?.hold !== undefined} lang={lang} /> : asks?.question && <Posed question={asks.question} />;
  const work = prompt ? thread?.done : thread?.doing;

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
    <Paper label={t(lang, "talkWith", { name })} turned={expanded}>
      {hidden && (
        <button className="talk-older" aria-expanded={expanded} disabled={reading} onClick={toggle}>
          {t(lang, expanded ? "talkHide" : "talkOlder")}
        </button>
      )}
      {!expanded && prompt}
      {leads && <Asked question={question} />}
      {quoted && (
        <blockquote>
          <b>{t(lang, "youAsked")}</b> {quoted.text.length > REQUEST_SHOWN ? `${quoted.text.slice(0, REQUEST_SHOWN)}…` : quoted.text}
        </blockquote>
      )}
      {shown.map((say, i) => {
        const before = says[says.length - shown.length + i - 1];
        // Steps are counted from the message before, so without that message they would read as all the work.
        const steps = i > 0 || expanded || before === undefined || before.pos === quoted?.pos ? say.steps : undefined;
        const bare = !expanded && say.pos === from;
        return (
          <div key={say.pos} data-pos={say.pos}>
            {steps && <StepLine steps={steps} lang={lang} />}
            {!leads && question !== undefined && say === says.at(-1) && <Asked question={question} />}
            <Message who={say.who} text={say.text} {...(!bare && { name: say.who === "you" ? t(lang, "you") : name, when: sinceWords(lang, say.at, now) })} />
          </div>
        );
      })}
      {thread && shown.length === 0 && <p className="talk-note">{t(lang, "talkSilent")}</p>}
      {work && <StepLine steps={work} lang={lang} />}
      {thread?.queued?.map((text, i) => (
        <div key={i} data-queued>
          <Message who="you" name={t(lang, "you")} when={t(lang, "answerQueued")} text={text} />
        </div>
      ))}
      {expanded && prompt}
      {failed && (
        <p className="talk-note" role="status">
          {t(lang, UNSHOWN[failed])}
        </p>
      )}
    </Paper>
  );
}
