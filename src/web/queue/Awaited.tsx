import type { ReactNode } from "react";
import { t, type Lang } from "../../i18n";
import { CloseThread, type Who } from "./OpenThread";

/** `left` is for a pull request or a run. */
export interface Absent {
  who: Who;
  why: "loading" | "ended" | "left";
}

const WHY = { loading: "loading", ended: "agentEnded", left: "leftQueue" } as const;

interface Props extends Absent {
  lang: Lang;
  action?: ReactNode;
  onClose?(): void;
}

export function Awaited({ who, why, lang, action, onClose }: Props) {
  return (
    <header className="queue-head">
      <div>
        <span className="thread-flag">
          <i style={{ background: who.color }} aria-hidden="true" />
          {who.workshop}
        </span>
        {onClose && <CloseThread lang={lang} onClose={onClose} />}
      </div>
      <h2>{who.name}</h2>
      <p role="status">{t(lang, WHY[why])}</p>
      {action}
    </header>
  );
}
