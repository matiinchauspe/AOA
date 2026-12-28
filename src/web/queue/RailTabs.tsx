import { t, type Lang } from "../../i18n";

interface Props {
  tab: "conversation" | "terminal";
  waiting: number;
  lang: Lang;
  onConversation?(): void;
  onTerminal?(): void;
  onChannels?(): void;
  onClose(): void;
}

export function RailTabs({ tab, waiting, lang, onConversation, onTerminal, onChannels, onClose }: Props) {
  return (
    <div className="rail-tabs">
      <button className="rail-tab" aria-pressed={tab === "conversation"} onClick={onConversation}>
        {t(lang, "conversation")}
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
