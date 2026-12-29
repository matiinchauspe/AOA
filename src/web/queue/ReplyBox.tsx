import { useState, type ReactNode } from "react";
import { t, type Key, type Lang } from "../../i18n";
import type { IdeaItem, SessionItem } from "../../model/queue";
import { PullButtons } from "../pulls/PullButtons";
import { OptionButtons } from "./OptionButtons";
import { PermissionButtons } from "./PermissionButtons";
import { useSeen } from "./useSeen";
import { askedOf, heldOf, posedOf, takesText, type Repliable, type Reply } from "./useReply";

const QUICK: readonly Key[] = ["quickGoOn", "quickStop", "quickAdvice"];
const SAID = { sent: "replySent", failed: "replyFailed", gone: "replyGone", prompt: "replyPrompt", changed: "replyChanged", untold: "replyUntold", unfinished: "replyUnfinished" } as const;
const ELSEWHERE: Record<SessionItem["runs"], Key> = { here: "answerInTerminal", outside: "answerOutside", unknown: "answerUnknown" };

const WORDS = {
  pull: ["commentPlaceholder", "sendReply", "commentHint"],
  permission: ["rejectPlaceholder", "rejectSend", "permissionHint"],
  hold: ["rejectPlaceholder", "rejectSend", "holdHint"],
  question: ["answerPlaceholder", "sendReply", "answerHint"],
  choices: ["answerPlaceholder", "sendReply", "answerManyHint"],
  run: ["replyPlaceholder", "sendReply", "runHint"],
  ticket: ["notePlaceholder", "sendReply", "noteHint"],
  session: ["replyPlaceholder", "sendReply", "replyHint"],
} as const;

export function ReplyBox({ item, reply, lang, quick }: { item: Exclude<Repliable, IdeaItem>; reply: Reply; lang: Lang; quick?: ReactNode }) {
  const [ticked, setTicked] = useState<{ call?: string; picks: readonly number[] }>({ picks: [] });
  const hold = heldOf(item);
  const asked = askedOf(item);
  const posed = posedOf(item);
  const seen = useSeen(`${hold?.id ?? asked?.call ?? posed?.call ?? item.id}@${reply.sentOf(item.id)?.from ?? ""}`);
  const last = reply.sendingOf(item.id);
  const over = typeof last === "object" && "over" in last;
  const sending = over && hold && hold.id !== last.over ? undefined : last;
  if (item.kind === "session" && !takesText(item))
    return (
      <p className="reply reply-elsewhere">
        {t(lang, item.starting ? "startingHint" : item.runs === "here" && item.question ? "questionInTerminal" : ELSEWHERE[item.runs])}
        {over && (
          <small role="status" data-failed>
            {t(lang, "replyOver")}
          </small>
        )}
      </p>
    );
  if (item.kind === "run" && !takesText(item)) return <p className="reply reply-elsewhere">{t(lang, "runCloses")}</p>;
  const text = reply.draftOf(item.id);
  const busy = sending === "sending";
  const held = busy || !seen;
  const arrival = sending === undefined && item.kind === "session" ? item.sent?.state : undefined;
  const returned = arrival === "returned";
  const kept = text.trim() !== "" && t(lang, "textKept");
  const part = posed?.parts[0];
  const picks = posed && ticked.call === posed.call ? ticked.picks : [];
  const [placeholder, send, hint] = WORDS[item.kind !== "session" ? item.kind : hold ? "hold" : asked ? "permission" : part ? (part.many ? "choices" : "question") : "session"];
  const failed = sending !== undefined && sending !== "sending" && sending !== "sent";
  return (
    <div className="reply">
      <div className="reply-quick">
        {item.kind === "run" || item.kind === "ticket" ? quick : item.kind === "pull" ? (
          <PullButtons key={item.id} pull={item.pull} hasFragua={item.hasFragua} busy={held} lang={lang} onAct={(action) => reply.act(item, action)} />
        ) : hold || asked ? (
          <PermissionButtons key={hold?.id ?? asked?.call} busy={held} lang={lang} onDecide={(decision) => void reply.decide(item, decision)} />
        ) : posed && part ? (
          <OptionButtons
            key={posed.call}
            part={part}
            picks={picks}
            busy={held}
            lang={lang}
            onPick={(next) => setTicked({ call: posed.call, picks: next })}
            onSend={(chosen) => void reply.pick(item, chosen)}
          />
        ) : (
          QUICK.map((key) => (
            <button key={key} className="btn" disabled={held} onClick={() => void reply.send(item, t(lang, key))}>
              {t(lang, key)}
            </button>
          ))
        )}
      </div>
      <div className="reply-box">
        <textarea
          ref={reply.box}
          rows={2}
          value={text}
          placeholder={t(lang, placeholder)}
          aria-label={t(lang, hold || asked || posed || item.kind === "ticket" ? placeholder : "yourReply")}
          onChange={(event) => reply.write(item, event.target.value)}
          onKeyDown={(event) => {
            // Enter and Escape belong to the keyboard's own menu of accents or characters here.
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape") event.currentTarget.blur();
            if (event.key !== "Enter" || event.shiftKey) return;
            event.preventDefault();
            void reply.send(item, text, picks);
          }}
        />
        <button className="btn btn-gold" disabled={busy || text.trim() === ""} onClick={() => void reply.send(item, text, picks)}>
          {t(lang, send)}
        </button>
      </div>
      <small role="status" data-failed={failed || returned || undefined}>
        {typeof sending === "object"
          ? ("over" in sending ? [t(lang, "replyOver"), kept] : [t(lang, "actionFailed"), sending.reason, kept]).filter(Boolean).join(" ")
          : returned
            ? [t(lang, "notArrived"), kept].filter(Boolean).join(" ")
            : sending === undefined || sending === "sending"
              ? t(lang, arrival === "typed" ? "lookAtTerminal" : hint)
              : [t(lang, item.kind === "ticket" && sending === "changed" ? "noteChanged" : SAID[sending]), failed && kept].filter(Boolean).join(" ")}
      </small>
    </div>
  );
}
