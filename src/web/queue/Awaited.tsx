import { t, type Lang } from "../../i18n";
import type { Who } from "./OpenThread";

/** `left` is for a pull request or a run. */
export interface Absent {
  who: Who;
  why: "loading" | "ended" | "left";
}

const WHY = { loading: "loading", ended: "agentEnded", left: "leftQueue" } as const;

export function Awaited({ who, why, lang }: Absent & { lang: Lang }) {
  return (
    <header className="queue-head">
      <div>
        <span className="thread-flag">
          <i style={{ background: who.color }} aria-hidden="true" />
          {who.workshop}
        </span>
      </div>
      <h2>{who.name}</h2>
      <p role="status">{t(lang, WHY[why])}</p>
    </header>
  );
}
