import { useEffect, useRef, useState, type ReactNode } from "react";
import { t, type Key, type Lang } from "../../i18n";
import type { QueueItem, SessionItem } from "../../model/queue";
import { projectRows, threadGroups, type Chosen, type HomedQueue, type ThreadGroup } from "../../model/threads";
import { Answered } from "../queue/Answered";
import { OpenThread, statusOf, type Who } from "../queue/OpenThread";
import type { Reply } from "../queue/useReply";
import { sinceWords } from "../queue/words";
import "../queue/queue.css";
import "./threads.css";

interface Props extends Pick<HomedQueue, "items" | "homes" | "projects"> {
  chosen?: Chosen;
  front?: QueueItem;
  followed?: SessionItem;
  whoOf(item: QueueItem): Who;
  nameOf(id: string): string;
  colorOf(project: string): string | undefined;
  reply: Reply;
  now: number;
  lang: Lang;
  onChoose(chosen: Chosen | undefined): void;
  onShow(id: string): void;
  onBack(): void;
}

const GROUP: Record<ThreadGroup["state"], { label: Key; dot: QueueItem["state"] }> = {
  needs: { label: "threadsNeeds", dot: "waiting" },
  running: { label: "threadsRunning", dot: "working" },
};

const plain = (text: string) => text.replace(/[*`#]/g, "").slice(0, 200);

function titleOf(item: QueueItem, name: string, lang: Lang): string {
  if (item.kind !== "session") return name;
  const { hold, permission, question, talk, why } = item;
  const asked = hold ?? permission;
  if (asked) return asked.command === undefined ? t(lang, hold ? "holdAsks" : "permissionAsks", { tool: asked.tool }) : t(lang, "permissionRuns", { command: asked.command.slice(0, 200) });
  if (question) return plain(question.parts[0]!.question);
  if (!talk?.ok) return name;
  return plain((why && talk.question) ?? talk.request?.text.trim().split("\n")[0] ?? "") || name;
}

function snippetOf(item: QueueItem, name: string, title: string, lang: Lang): string {
  const status = statusOf(item).map((key) => t(lang, key)).join(" · ");
  if (item.kind === "run") return item.parked ? plain(item.parked.question) : status;
  if (item.kind === "pull") return status;
  const said = item.talk?.ok && item.talk.closing ? plain(item.talk.closing.text) : status;
  return title === name ? said : `${name}: ${said}`;
}

export function AllThreads({ items, homes, projects, chosen, front, followed, whoOf, nameOf, colorOf, reply, now, lang, onChoose, onShow, onBack }: Props) {
  const [unfolded, setUnfolded] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
  }, [front?.id, chosen]);
  const rows = projectRows(items, homes, projects);
  const groups = threadGroups(items, homes, chosen);
  const needs = rows.reduce((sum, row) => sum + row.needs, 0);

  const row = (item: QueueItem): ReactNode => {
    const who = whoOf(item);
    const title = titleOf(item, who.name, lang);
    return (
      <button key={item.id} className="threads-item" aria-current={item.id === front?.id || undefined} onClick={() => onShow(item.id)}>
        <span className="threads-top">
          {chosen === undefined && (
            <span className="threads-flag">
              <i style={{ background: who.color }} aria-hidden="true" />
              {who.workshop}
            </span>
          )}
          {who.deduced && <small title={t(lang, "deducedHint")}>{t(lang, "deduced")}</small>}
          <time>{sinceWords(lang, item.since, now)}</time>
        </span>
        <b>{title}</b>
        <span className="threads-snippet">{snippetOf(item, who.name, title, lang)}</span>
      </button>
    );
  };

  return (
    <section className="threads" aria-label={t(lang, "allThreads")}>
      <nav className="threads-projects" aria-label={t(lang, "projects")}>
        <button className="threads-back" onClick={onBack}>
          <span>← {t(lang, "backToVillage")}</span>
          <kbd>Esc</kbd>
        </button>
        <button aria-current={chosen === undefined || undefined} onClick={() => onChoose(undefined)}>
          <span>{t(lang, "allProjects")}</span>
          {needs > 0 && <b>{needs}</b>}
        </button>
        {rows.map(({ project, needs, threads }) => (
          <button
            key={project ?? ""}
            aria-current={(chosen !== undefined && chosen.project === project) || undefined}
            data-quiet={threads === 0 || undefined}
            onClick={() => onChoose(project === undefined ? {} : { project })}
          >
            <i style={{ background: project && colorOf(project) }} aria-hidden="true" />
            <span>{project ?? t(lang, "noProject")}</span>
            {needs > 0 ? <b>{needs}</b> : threads > 0 && <small>{threads}</small>}
          </button>
        ))}
      </nav>
      <div className="threads-list" ref={list}>
        {groups.map(({ state, threads, forgotten }) => {
          const open = unfolded || forgotten.some(({ id }) => id === front?.id);
          return (
            <section key={state} aria-label={t(lang, GROUP[state].label)}>
              <h3 data-state={GROUP[state].dot}>
                <span className="queue-dot" aria-hidden="true" />
                {t(lang, GROUP[state].label)}
              </h3>
              {threads.map(row)}
              {forgotten.length > 0 && (
                <div className="queue-forgotten">
                  <button aria-expanded={open} onClick={() => setUnfolded(!open)}>
                    {t(lang, "forgotten")} <b>{forgotten.length}</b>
                  </button>
                </div>
              )}
              {open && forgotten.map(row)}
            </section>
          );
        })}
        {groups.length === 0 && <p className="threads-none">{chosen === undefined ? t(lang, "queueEmptyHint") : t(lang, "nothingOpen", { project: chosen.project ?? t(lang, "noProject") })}</p>}
      </div>
      <div className="threads-open queue">
        {followed && followed.id !== front?.id && <Answered item={followed} who={whoOf(followed)} lang={lang} onShow={onShow} />}
        {front ? (
          <OpenThread
            item={front}
            who={whoOf(front)}
            nameOf={nameOf}
            reply={reply}
            now={now}
            lang={lang}
            action={
              <button className="threads-jump" onClick={onBack}>
                {t(lang, "seeInVillage")} →
              </button>
            }
          />
        ) : (
          chosen === undefined && (
            <div className="queue-free">
              <h2>{t(lang, "queueEmpty")}</h2>
              <p>{t(lang, "queueEmptyHint")}</p>
            </div>
          )
        )}
      </div>
    </section>
  );
}
