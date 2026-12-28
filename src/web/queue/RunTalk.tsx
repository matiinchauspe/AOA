import { t, type Lang } from "../../i18n";
import type { RunItem } from "../../model/queue";
import { AgentText } from "./AgentText";
import { Paper } from "./Paper";
import { Message } from "./Talk";

export function RunTalk({ item: { parked, last, url }, name, lang }: { item: RunItem; name: string; lang: Lang }) {
  const silent = parked ? parked.question === "" : !last?.text;
  return (
    <Paper label={t(lang, "talkWith", { name })} turned={false}>
      {parked && !silent && (
        <section className="posed">
          <AgentText text={parked.question} />
        </section>
      )}
      {parked?.recommendation && <Message who="agent" name={t(lang, "runRecommends")} text={parked.recommendation} />}
      {parked?.before && <Message who="agent" name={t(lang, "runBefore")} when={parked.day} text={parked.before} />}
      {!parked && last?.text && <Message who="agent" name={t(lang, "runLastEntry")} when={last.day} text={last.text} />}
      {silent && <p className="talk-note">{t(lang, "runSilent")}</p>}
      {url !== undefined && (
        <p className="talk-note">
          <a href={url} target="_blank" rel="noreferrer">
            {t(lang, "runTicket")}
          </a>
        </p>
      )}
    </Paper>
  );
}
