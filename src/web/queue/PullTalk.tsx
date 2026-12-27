import { t, type Lang } from "../../i18n";
import type { OpenPull } from "../../model/pulls";
import { Paper } from "./Paper";
import { Message } from "./Talk";
import { sinceWords } from "./words";

const iso = (at: number | undefined) => (at === undefined ? undefined : new Date(at).toISOString());

export function PullTalk({ pull, name, now, lang }: { pull: OpenPull; name: string; now: number; lang: Lang }) {
  const word = pull.remarks.findLast((remark) => !remark.mine && remark.text !== "");
  return (
    <Paper label={t(lang, "talkWith", { name })} turned={false}>
      <Message who="agent" name={t(lang, "pullRequest")} when={sinceWords(lang, iso(pull.openedAt), now)} text={pull.body || t(lang, "pullNoBody")} />
      {word && <Message who="agent" name={word.by} when={sinceWords(lang, iso(word.at), now)} text={word.text} />}
    </Paper>
  );
}
