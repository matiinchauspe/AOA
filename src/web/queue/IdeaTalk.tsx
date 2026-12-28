import { useState } from "react";
import { t, type Lang } from "../../i18n";
import type { IdeaItem } from "../../model/queue";
import type { IdeaRefusal } from "../foreman/toldIdeas";
import { Paper } from "./Paper";
import { Message } from "./Talk";
import { ageOf } from "./words";

export interface IdeaWays {
  start(item: IdeaItem): void;
  /** Gives why it could not. */
  discard(item: IdeaItem): Promise<IdeaRefusal | undefined>;
}

export const IdeaTalk = ({ item, now, lang }: { item: IdeaItem; now: number; lang: Lang }) => (
  <Paper label={t(lang, "idea")} turned={false}>
    <Message who="you" name={t(lang, "you")} when={ageOf(item, now, lang)} text={item.text} />
  </Paper>
);

export function IdeaButtons({ item, ways, lang }: { item: IdeaItem; ways: IdeaWays; lang: Lang }) {
  const [discarding, setDiscarding] = useState<"now" | IdeaRefusal>();
  const discard = async () => {
    setDiscarding("now");
    setDiscarding(await ways.discard(item));
  };
  return (
    <div className="reply">
      <div className="reply-quick">
        <button className="btn btn-gold" disabled={discarding === "now"} onClick={() => ways.start(item)}>
          {t(lang, "ideaStart")}
        </button>
        <button className="btn" disabled={discarding === "now"} onClick={() => void discard()}>
          {t(lang, "ideaDiscard")}
        </button>
      </div>
      <small role="status" data-failed={typeof discarding === "object" || undefined}>
        {typeof discarding === "object" ? t(lang, discarding.why === "changed" ? "ideaChanged" : "ideaNotDiscarded", { detail: discarding.detail ?? "" }) : t(lang, "ideaHint")}
      </small>
    </div>
  );
}
