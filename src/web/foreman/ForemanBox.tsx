import { t, type Lang } from "../../i18n";
import type { Channel } from "../../model/channels";
import type { Foreman } from "./useForeman";

interface Props {
  foreman: Foreman;
  channel?: Channel;
  example?: string;
  lang: Lang;
  onSay(text: string): void;
}

export function ForemanBox({ foreman, channel, example, lang, onSay }: Props) {
  const { box, draft, ready, write } = foreman;
  const project = channel ?? example;
  const name = foreman.anyone(channel);
  const label = channel === undefined ? t(lang, "foremanPlaceholder") : t(lang, "foremanPlaceholderIn", { project: channel });
  const send = () => {
    if (!ready || draft.trim() === "") return;
    write("");
    onSay(draft);
  };
  const fill = (text: string) => {
    write(text);
    box.current?.focus();
  };
  return (
    <div className="reply foreman-box">
      <div className="reply-quick">
        {project !== undefined &&
          (["askIdea", "askFix"] as const).map((key) => (
            <button key={key} className="btn" onClick={() => fill(t(lang, `${key}Text`, { project }))}>
              {t(lang, key)}
            </button>
          ))}
        <button className="btn" onClick={() => fill(t(lang, "askBigText"))}>
          {t(lang, "askBig")}
        </button>
        {name !== undefined && (
          <button className="btn" onClick={() => fill(t(lang, "askTellText", { name }))}>
            {t(lang, "askTell", { name })}
          </button>
        )}
        <button
          className="btn"
          disabled={!ready}
          onClick={() => {
            foreman.forgetIdea();
            onSay(t(lang, "askWaiting"));
          }}
        >
          {t(lang, "askWaiting")}
        </button>
        {project !== undefined &&
          (["askProject", "askGo"] as const).map((key) => (
            <button key={key} className="btn" onClick={() => fill(t(lang, key, { project }))}>
              {t(lang, key, { project })}
            </button>
          ))}
      </div>
      <div className="reply-box">
        <textarea
          ref={box}
          rows={2}
          value={draft}
          placeholder={label}
          aria-label={label}
          onChange={(event) => write(event.target.value)}
          onKeyDown={(event) => {
            // Enter and Escape belong to the keyboard's own menu of accents or characters here.
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape") event.currentTarget.blur();
            if (event.key !== "Enter" || event.shiftKey) return;
            event.preventDefault();
            send();
          }}
        />
        <button className="btn btn-gold" disabled={!ready || draft.trim() === ""} onClick={send}>
          {t(lang, "sendReply")}
        </button>
      </div>
      <small>{t(lang, "foremanHint")}</small>
    </div>
  );
}
