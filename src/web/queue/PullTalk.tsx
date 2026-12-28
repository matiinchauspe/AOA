import { t, type Lang } from "../../i18n";
import type { OpenPull } from "../../model/pulls";
import type { SentText } from "./kept";
import { Paper } from "./Paper";
import { Message } from "./Talk";
import { besideSent, sinceWords } from "./words";

const iso = (at: number | undefined) => (at === undefined ? undefined : new Date(at).toISOString());

export function PullTalk({ pull, sent, name, now, lang }: { pull: OpenPull; sent?: SentText; name: string; now: number; lang: Lang }) {
  const word = pull.remarks.findLast((remark) => !remark.mine && remark.text !== "");
  const answered = sent !== undefined && word?.at !== undefined && word.at > sent.from;
  const mine = sent && <Message who="you" name={t(lang, "you")} when={besideSent(lang, sent, undefined, answered, now)} text={sent.said} />;
  return (
    <Paper label={t(lang, "talkWith", { name })} turned={false} sent={sent?.from}>
      <Message who="agent" name={t(lang, "pullRequest")} when={sinceWords(lang, iso(pull.openedAt), now)} text={pull.body || t(lang, "pullNoBody")} />
      {answered && mine}
      {word && <Message who="agent" name={word.by} when={sinceWords(lang, iso(word.at), now)} text={word.text} />}
      {!answered && mine}
    </Paper>
  );
}
