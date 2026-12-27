import { useState } from "react";
import { t, type Lang } from "../../i18n";
import { refusal, type Pull, type PullAction } from "../../model/pulls";

interface Props {
  pull: Pull;
  hasFragua: boolean;
  busy: boolean;
  lang: Lang;
  onAct(action: PullAction): Promise<void>;
}

export function PullButtons({ pull, hasFragua, busy, lang, onAct }: Props) {
  const [confirming, setConfirming] = useState(false);
  const merge = async () => {
    await onAct("merge");
    setConfirming(false);
  };
  return (
    <>
      {hasFragua && (
        <button className="btn" disabled={busy || refusal(pull, "fragua") !== undefined} onClick={() => void onAct("fragua")}>
          {t(lang, "sendToFragua")}
        </button>
      )}
      {confirming ? (
        <>
          <button className="btn btn-gold" disabled={busy} onClick={() => void merge()}>
            {t(lang, "confirmMerge")}
          </button>
          <button className="btn" disabled={busy} onClick={() => setConfirming(false)}>
            {t(lang, "cancel")}
          </button>
        </>
      ) : (
        <button
          className={refusal(pull, "merge") === undefined ? "btn btn-gold" : "btn"}
          disabled={busy || refusal(pull, "merge") !== undefined}
          onClick={() => setConfirming(true)}
        >
          {t(lang, "mergePr")}
        </button>
      )}
      <a className="btn" href={pull.url} target="_blank" rel="noreferrer">
        {t(lang, "openInGithub")} ↗
      </a>
    </>
  );
}
