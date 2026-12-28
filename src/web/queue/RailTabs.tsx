import { t, type Lang } from "../../i18n";

interface Props {
  tab: "foreman" | "terminal";
  waiting: number;
  lang: Lang;
  onForeman?(): void;
  onTerminal?(): void;
  onChannels?(): void;
  onClose(): void;
}

export function RailTabs({ tab, waiting, lang, onForeman, onTerminal, onChannels, onClose }: Props) {
  return (
    <div className="rail-tabs">
      <button className="rail-tab" aria-pressed={tab === "foreman"} onClick={onForeman}>
        {t(lang, "foreman")}
        {waiting > 0 && <b>{waiting}</b>}
      </button>
      <button className="rail-tab" aria-pressed={tab === "terminal"} disabled={tab !== "terminal" && !onTerminal} onClick={onTerminal}>
        {t(lang, "terminal")}
      </button>
      {onChannels && (
        <button className="rail-tab rail-all" onClick={onChannels}>
          {t(lang, "seeChannels")} <kbd>V</kbd>
        </button>
      )}
      <button className="close-button" onClick={onClose} aria-label={t(lang, "closePanel")}>
        ✕
      </button>
    </div>
  );
}
