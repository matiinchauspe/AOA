import { t, type Lang } from "../../i18n";
import { agentsOf, projectRows, type Channel, type HomedQueue } from "../../model/channels";
import type { ThreadItem } from "../../model/queue";
import type { Who } from "../queue/OpenThread";

interface Props extends Pick<HomedQueue, "items" | "homes" | "projects"> {
  channel: Channel;
  waiting: number;
  front?: ThreadItem;
  whoOf(item: ThreadItem): Who;
  colorOf(project: string): string | undefined;
  lang: Lang;
  onChannel(channel: Channel): void;
  onShow(id: string): void;
  onBack(): void;
}

export function ChannelList({ items, homes, projects, channel, waiting, front, whoOf, colorOf, lang, onChannel, onShow, onBack }: Props) {
  return (
    <nav className="channel-list" aria-label={t(lang, "channels")}>
      <button className="channels-back" onClick={onBack}>
        <span>← {t(lang, "backToVillage")}</span>
        <small>Esc</small>
      </button>
      <button aria-current={channel === undefined || undefined} onClick={() => onChannel(undefined)}>
        <span># general</span>
        {waiting > 0 && <b>{waiting}</b>}
      </button>
      <h4>{t(lang, "projects")}</h4>
      {projectRows(items, homes, projects).map(({ project, waiting, threads }) => (
        <button key={project} aria-current={channel === project || undefined} data-quiet={threads === 0 || undefined} onClick={() => onChannel(project)}>
          <i style={{ background: colorOf(project) }} aria-hidden="true" />
          <span># {project}</span>
          {waiting > 0 && <b>{waiting}</b>}
        </button>
      ))}
      <h4>{t(lang, "channelAgents")}</h4>
      {agentsOf(items).map((item) => {
        const { name, workshop, deduced } = whoOf(item);
        return (
          <button key={item.id} aria-current={item.id === front?.id || undefined} onClick={() => onShow(item.id)}>
            <span data-state={item.state}>
              <span className="queue-dot" aria-hidden="true" />
              {name}
            </span>
            <small title={deduced ? t(lang, "deducedHint") : undefined}>{workshop}</small>
          </button>
        );
      })}
    </nav>
  );
}
