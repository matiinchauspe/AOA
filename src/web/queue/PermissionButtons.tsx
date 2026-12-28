import { t, type Lang } from "../../i18n";
import type { Decision } from "./useReply";
import { useSeen } from "./useSeen";

interface Props {
  busy: boolean;
  lang: Lang;
  onDecide(decision: Decision): void;
}

export function PermissionButtons({ busy, lang, onDecide }: Props) {
  const seen = useSeen();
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
