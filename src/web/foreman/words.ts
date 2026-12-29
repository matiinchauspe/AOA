import { t, type Key, type Lang } from "../../i18n";
import type { Brief, Kept, Move, NotOpened, Unstarted, Working } from "../../model/foreman";
import { refusalWords } from "../refusal";
import type { Message, Stage } from "./useForeman";

const inProject = (lang: Lang, project: string | undefined) => (project === undefined ? "" : t(lang, "foremanIn", { project }));

function briefWords({ project, waiting, working, first, start }: Brief, lang: Lang): string {
  const where = inProject(lang, project);
  const waits = waiting === 0 ? t(lang, "briefNone", { where }) : waiting === 1 ? t(lang, "briefOne", { where }) : t(lang, "briefMany", { n: waiting, where });
  const works = working === 0 ? "" : working === 1 ? t(lang, "briefWorksOne") : t(lang, "briefWorksMany", { n: working });
  return `${waits}${works}.${waiting > first.length ? ` ${t(lang, "briefFirst")}` : ""}${start ? `\n\n${t(lang, "briefStart", { title: start.title })}` : ""}`;
}

const KEEPS: Record<Kept["why"], Key> = { asks: "keepsAsks", outside: "keepsOutside", unknown: "keepsUnknown", helper: "keepsHelper", gone: "keepsGone", failed: "keepsFailed" };

const UNOPENED: Record<NotOpened, Key> = { long: "unopenedLong", projects: "unopenedProjects", "no-repo": "unopenedNoRepo", closed: "unopenedClosed", failed: "unopenedFailed", changed: "unopenedChanged" };

const UNSTARTED: Record<Unstarted["why"], Key> = { left: "startLeft", blocked: "startBlocked", unread: "startUnread", closed: "startClosed", failed: "startFailed" };

const UNNOTED = { changed: "ideaChanged", yunque: "ideaYunque", failed: "ideaFailed" } as const;

function workWords({ think, project }: Working, stage: Stage | undefined, lang: Lang): string {
  const done = stage?.is === "done";
  return t(lang, think ? (done ? "bigDone" : "bigGoes") : done ? "workDone" : "workGoes", { project: project ?? t(lang, "somethingNew") });
}

function moveWords(move: Move, stage: Stage | undefined, lang: Lang): string {
  if (stage?.is === "stopped") return t(lang, "foremanStopped");
  switch (move.does) {
    case "brief":
      return briefWords(move, lang);
    case "go":
      return t(lang, "foremanGoes", { channel: move.channel ?? "general" });
    case "unclear":
      return t(lang, "foremanUnclear");
    case "permissions":
      if (move.items.length === 0) return t(lang, "permissionsNone", { where: inProject(lang, move.project) });
      return t(lang, move.items.length === 1 ? "permissionsOne" : "permissionsMany");
    case "pass":
      if (stage?.is === "done") return t(lang, "passDone", { name: move.name });
      return move.project === undefined ? t(lang, "passGoes", { name: move.name }) : t(lang, "passGoesIn", { name: move.name, project: move.project });
    case "keeps":
      return t(lang, KEEPS[move.why], { name: move.name });
    case "which":
      return t(lang, "passWhich", { name: move.name });
    case "nobody":
      return t(lang, "passNobody", { name: move.name, where: inProject(lang, move.project) });
    case "what":
      return t(lang, "passWhat", { name: move.name });
    case "work":
      return workWords(move, stage, lang);
    case "start":
      return stage?.is === "done" ? t(lang, "startDone", { title: move.ticket.title }) : t(lang, "startGoes", { project: move.ticket.home });
    case "unstarted":
      return t(lang, UNSTARTED[move.why], { title: move.ticket.title, detail: move.detail === undefined ? "" : `: ${refusalWords(lang, move.detail)}` });
    case "unadvised":
      return t(lang, "startNone");
    case "where":
      return t(lang, "workWhere");
    case "whatFor":
      return t(lang, "workWhat", { where: inProject(lang, move.project) });
    case "idea":
      return t(lang, move.idea === undefined ? "ideaNoting" : "ideaNoted", { project: move.project });
    case "tellIdea":
      return t(lang, "ideaTell");
    case "undone":
      return t(lang, "ideaUndone", { project: move.project });
    case "discarded":
      return t(lang, "ideaDiscarded", { project: move.project });
    case "unnoted":
      return t(lang, UNNOTED[move.why], { detail: move.detail ?? "" });
    case "unopened": {
      const words = t(lang, UNOPENED[move.why], { where: inProject(lang, move.project), detail: move.detail === undefined ? "" : `: ${move.detail}` });
      return move.idea && move.why !== "changed" ? `${words} ${t(lang, "ideaStays")}` : words;
    }
  }
}

function reportWords({ report, name, project }: Extract<Message, { report: unknown }>, lang: Lang): string {
  if (report.does === "asks") return t(lang, "bigAsks");
  if (report.does === "lost") return t(lang, "foremanLost", { name });
  return project === undefined ? t(lang, "foremanBackNoProject", { name }) : t(lang, "foremanBackIn", { project });
}

export function foremanSays(message: Exclude<Message, { who: "you" }>, lang: Lang): string {
  const words = "report" in message ? reportWords(message, lang) : moveWords(message.move, message.stage, lang);
  return message.back ? `${words} ${t(lang, "foremanTextBack")}` : words;
}

export function cardsOf(message: Message): readonly string[] {
  if (message.who === "you") return [];
  if ("report" in message) return [message.report.item];
  const { move } = message;
  if (move.does === "keeps") return move.why === "asks" ? [move.agent] : [];
  return move.does === "brief" ? move.first : move.does === "permissions" ? move.items : [];
}
