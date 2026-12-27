import { useEffect, useState } from "react";
import { t, type Lang } from "../../i18n";
import type { Decision } from "./useReply";

const SEEN_MS = 700;

interface Props {
  busy: boolean;
  lang: Lang;
  onDecide(decision: Decision): void;
}

/** Mount it once per request. The next one takes this place at once, where a double click would approve it unread. */
export function PermissionButtons({ busy, lang, onDecide }: Props) {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSeen(true), SEEN_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <>
      <button className="btn btn-gold" disabled={busy || !seen} onClick={() => onDecide("approve")}>
        {t(lang, "approveOnce")}
      </button>
      <button className="btn" disabled={busy || !seen} onClick={() => onDecide("reject")}>
        {t(lang, "reject")}
      </button>
    </>
  );
}
