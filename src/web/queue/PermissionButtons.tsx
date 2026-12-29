import { t, type Lang } from "../../i18n";
import type { Decision } from "./useReply";

interface Props {
  busy: boolean;
  lang: Lang;
  onDecide(decision: Decision): void;
}

export function PermissionButtons({ busy, lang, onDecide }: Props) {
  return (
    <>
      <button className="btn btn-gold" disabled={busy} onClick={() => onDecide("approve")}>
        {t(lang, "approveOnce")}
      </button>
      <button className="btn" disabled={busy} onClick={() => onDecide("reject")}>
        {t(lang, "reject")}
      </button>
    </>
  );
}
