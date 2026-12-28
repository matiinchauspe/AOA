import { t, type Lang } from "../../i18n";
import type { Brief } from "../../model/foreman";
import type { Message } from "./useForeman";

const inProject = (lang: Lang, project: string | undefined) => (project === undefined ? "" : t(lang, "foremanIn", { project }));

function briefWords({ project, waiting, working, first }: Brief, lang: Lang): string {
  const where = inProject(lang, project);
  const waits = waiting === 0 ? t(lang, "briefNone", { where }) : waiting === 1 ? t(lang, "briefOne", { where }) : t(lang, "briefMany", { n: waiting, where });
  const works = working === 0 ? "" : working === 1 ? t(lang, "briefWorksOne") : t(lang, "briefWorksMany", { n: working });
  return `${waits}${works}.${waiting > first.length ? ` ${t(lang, "briefFirst")}` : ""}`;
}

export function foremanSays(message: Exclude<Message, { who: "you" }>, lang: Lang): string {
  if ("report" in message) {
    const { report, name, project } = message;
    if (report.does === "lost") return t(lang, "foremanLost", { name });
    return project === undefined ? t(lang, "foremanBackNoProject", { name }) : t(lang, "foremanBackIn", { project });
  }
  const { move } = message;
  if (move.does === "brief") return briefWords(move, lang);
  if (move.does === "go") return t(lang, "foremanGoes", { channel: move.channel ?? "general" });
  if (move.does === "unclear") return t(lang, "foremanUnclear");
  if (move.items.length === 0) return t(lang, "permissionsNone", { where: inProject(lang, move.project) });
  return t(lang, move.items.length === 1 ? "permissionsOne" : "permissionsMany");
}

export function cardsOf(message: Message): readonly string[] {
  if (message.who === "you") return [];
  if ("report" in message) return [message.report.item];
  const { move } = message;
  return move.does === "brief" ? move.first : move.does === "permissions" ? move.items : [];
}
