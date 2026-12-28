import { t, type Lang } from "../../i18n";
import type { Part } from "../../model/question";
import { inline } from "./AgentText";
import { useSeen } from "./useSeen";

interface Props {
  part: Part;
  picks: readonly number[];
  busy: boolean;
  lang: Lang;
  onPick(picks: readonly number[]): void;
  onSend(picks: readonly number[]): void;
}

export function OptionButtons({ part: { many, options }, picks, busy, lang, onPick, onSend }: Props) {
  const seen = useSeen();
  const toggled = (n: number) => (picks.includes(n) ? picks.filter((pick) => pick !== n) : [...picks, n]);
  return (
    <>
      <div className="reply-options">
        {options.map(({ label, description }, i) => (
          <button
            key={i}
            className={!many || picks.includes(i + 1) ? "btn btn-gold" : "btn"}
            disabled={busy || !seen}
            {...(many && { "aria-pressed": picks.includes(i + 1) })}
            onClick={() => (many ? onPick(toggled(i + 1)) : onSend([i + 1]))}
          >
            <b>
              {i + 1}. {inline(label)}
            </b>
            {description !== undefined && <span>{inline(description)}</span>}
          </button>
        ))}
      </div>
      {many && (
        <button className="btn btn-gold" disabled={busy || !seen || picks.length === 0} onClick={() => onSend(picks)}>
          {t(lang, "sendPicks")}
        </button>
      )}
    </>
  );
}
