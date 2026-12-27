import { t, type Key, type Lang } from "../../i18n";
import type { QueueItem } from "../../model/queue";
import { takesText, type Reply } from "./useReply";

const QUICK: readonly Key[] = ["quickGoOn", "quickStop", "quickAdvice"];
const SAID = { sent: "replySent", failed: "replyFailed", gone: "replyGone" } as const;
const ELSEWHERE: Record<QueueItem["runs"], Key> = { here: "answerInTerminal", outside: "answerOutside", unknown: "answerUnknown" };

export function ReplyBox({ item, reply, lang }: { item: QueueItem; reply: Reply; lang: Lang }) {
  if (!takesText(item)) return <p className="reply reply-elsewhere">{t(lang, ELSEWHERE[item.runs])}</p>;
  const text = reply.draftOf(item.id);
  const sending = reply.sendingOf(item.id);
  const busy = sending === "sending";
  return (
    <div className="reply">
      <div className="reply-quick">
        {QUICK.map((key) => (
          <button key={key} className="btn" disabled={busy} onClick={() => void reply.send(item, t(lang, key))}>
            {t(lang, key)}
          </button>
        ))}
      </div>
      <div className="reply-box">
        <textarea
          ref={reply.box}
          rows={2}
          value={text}
          placeholder={t(lang, "replyPlaceholder")}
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
      <small role="status" data-failed={sending === "failed" || sending === "gone" || undefined}>
        {t(lang, sending === undefined || sending === "sending" ? "replyHint" : SAID[sending])}
      </small>
    </div>
  );
}
