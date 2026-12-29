import { useState } from "react";
import { t, type Key, type Lang } from "../../i18n";
import { mergeBlock, refusal, type MergeBlock, type Pull, type PullAction } from "../../model/pulls";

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
      {block !== undefined ? (
        <span className="merge-block">{t(lang, BLOCK[block])}</span>
      ) : confirming ? (
        <>
          <button className="btn btn-gold" disabled={busy} onClick={() => void merge()}>
            {t(lang, "confirmMerge")}
          </button>
          <button className="btn" disabled={busy} onClick={() => setConfirming(false)}>
            {t(lang, "cancel")}
          </button>
        </>
      ) : (
        <button className="btn btn-gold" disabled={busy} onClick={() => setConfirming(true)}>
          {t(lang, "mergePr")}
        </button>
      )}
      <a className="btn" href={pull.url} target="_blank" rel="noreferrer">
        {t(lang, "openInGithub")} ↗
      </a>
    </>
  );
}
