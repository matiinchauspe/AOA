import { useState } from "react";
import { t, type Key, type Lang } from "../../i18n";
import { canBypass, mergeBlock, refusal, type MergeBlock, type Pull, type PullAction } from "../../model/pulls";

interface Props {
  pull: Pull;
  hasFragua: boolean;
  busy: boolean;
  lang: Lang;
  onAct(action: PullAction): Promise<void>;
}

export const BLOCK: Record<MergeBlock, Key> = {
  draft: "blockDraft",
  fail: "pullRed",
  pending: "pullRunning",
  none: "pullNoChecks",
  conflicts: "blockConflicts",
  behind: "blockBehind",
  changes: "blockChanges",
  review: "blockReview",
  rules: "blockRules",
  checking: "blockChecking",
};

export function PullButtons({ pull, hasFragua, busy, lang, onAct }: Props) {
  const [confirming, setConfirming] = useState(false);
  const block = mergeBlock(pull);
  const way = block === undefined ? "merge" : canBypass(pull) ? "bypass" : undefined;
  const merge = async (action: PullAction) => {
    await onAct(action);
    setConfirming(false);
  };
  return (
    <>
      {hasFragua && (
        <button className="btn" disabled={busy || refusal(pull, "fragua") !== undefined} onClick={() => void onAct("fragua")}>
          {t(lang, "sendToFragua")}
        </button>
      )}
      {block !== undefined && <span className="merge-block">{t(lang, BLOCK[block])}</span>}
      {way !== undefined &&
        (confirming ? (
          <>
            <button className="btn btn-gold" disabled={busy} onClick={() => void merge(way)}>
              {t(lang, way === "merge" ? "confirmMerge" : "confirmBypass")}
            </button>
            <button className="btn" disabled={busy} onClick={() => setConfirming(false)}>
              {t(lang, "cancel")}
            </button>
          </>
        ) : (
          <button className={way === "merge" ? "btn btn-gold" : "btn"} disabled={busy} onClick={() => setConfirming(true)}>
            {t(lang, way === "merge" ? "mergePr" : "bypassPr")}
          </button>
        ))}
      <a className="btn" href={pull.url} target="_blank" rel="noreferrer">
        {t(lang, "openInGithub")} ↗
      </a>
    </>
  );
}
