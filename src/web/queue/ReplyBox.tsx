import { t, type Key, type Lang } from "../../i18n";
import type { QueueItem, SessionItem } from "../../model/queue";
import { PullButtons } from "../pulls/PullButtons";
import { takesText, type Reply } from "./useReply";

const QUICK: readonly Key[] = ["quickGoOn", "quickStop", "quickAdvice"];
const SAID = { sent: "replySent", failed: "replyFailed", gone: "replyGone" } as const;
const ELSEWHERE: Record<SessionItem["runs"], Key> = { here: "answerInTerminal", outside: "answerOutside", unknown: "answerUnknown" };

export function ReplyBox({ item, reply, lang }: { item: QueueItem; reply: Reply; lang: Lang }) {
  if (item.kind === "session" && !takesText(item)) return <p className="reply reply-elsewhere">{t(lang, ELSEWHERE[item.runs])}</p>;
  const text = reply.draftOf(item.id);
  const sending = reply.sendingOf(item.id);
  const busy = sending === "sending";
  const refused = typeof sending === "object" ? sending.reason : undefined;
  const returned = sending === undefined && item.kind === "session" && item.sent?.state === "returned";
  const kept = text.trim() !== "" && t(lang, "textKept");
  const hint = item.kind === "pull" ? "commentHint" : "replyHint";
  return (
    <div className="reply">
      <div className="reply-quick">
        {item.kind === "pull" ? (
          <PullButtons key={item.id} pull={item.pull} hasFragua={item.hasFragua} busy={busy} lang={lang} onAct={(action) => reply.act(item, action)} />
        ) : (
          QUICK.map((key) => (
            <button key={key} className="btn" disabled={busy} onClick={() => void reply.send(item, t(lang, key))}>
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
          placeholder={t(lang, item.kind === "pull" ? "commentPlaceholder" : "replyPlaceholder")}
          aria-label={t(lang, "yourReply")}
          onChange={(event) => reply.write(item.id, event.target.value)}
          onKeyDown={(event) => {
            // Enter and Escape belong to the keyboard's own menu of accents or characters here.
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape") event.currentTarget.blur();
            if (event.key !== "Enter" || event.shiftKey) return;
            event.preventDefault();
            void reply.send(item, text);
          }}
        />
        <button className="btn btn-gold" disabled={busy || text.trim() === ""} onClick={() => void reply.send(item, text)}>
          {t(lang, "sendReply")}
        </button>
      </div>
      <small role="status" data-failed={sending === "failed" || sending === "gone" || refused !== undefined || returned || undefined}>
        {typeof sending === "object"
          ? [t(lang, "actionFailed"), refused, kept].filter(Boolean).join(" ")
          : returned
            ? [t(lang, "notArrived"), kept].filter(Boolean).join(" ")
            : t(lang, sending === undefined || sending === "sending" ? hint : SAID[sending])}
      </small>
    </div>
  );
}
