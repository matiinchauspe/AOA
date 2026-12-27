import { t, type Lang } from "../../i18n";
import type { SessionItem } from "../../model/queue";
import type { Who } from "./Conversation";
import { arrivalKey } from "./words";

interface Props {
  item: SessionItem;
  who: Who;
  lang: Lang;
  onShow(id: string): void;
}

export function Answered({ item, who, lang, onShow }: Props) {
  if (!item.sent) return null;
  return (
    <p className="queue-answered" data-arrival={item.sent.state} aria-live="polite">
      <i style={{ background: who.color }} aria-hidden="true" />
      <span>
        <b>{who.name}</b> · {t(lang, arrivalKey(item, item.sent))}
      </span>{" "}
      <button onClick={() => onShow(item.id)}>{t(lang, "answerSee")}</button>
    </p>
  );
}
