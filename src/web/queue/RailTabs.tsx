import { t, type Lang } from "../../i18n";

interface Props {
  tab: "conversation" | "terminal";
  waiting: number;
  lang: Lang;
  /** Each is absent on its own tab, and the terminal's also with nobody in front to have one. */
  onConversation?(): void;
  onTerminal?(): void;
  onClose(): void;
}

export function RailTabs({ tab, waiting, lang, onConversation, onTerminal, onClose }: Props) {
  return (
    <div className="rail-tabs">
      <button className="rail-tab" aria-pressed={tab === "conversation"} onClick={onConversation}>
        {t(lang, "conversation")} {waiting > 0 && <b className="queue-count">{waiting}</b>}
      </button>
      <button className="rail-tab" aria-pressed={tab === "terminal"} disabled={tab !== "terminal" && !onTerminal} onClick={onTerminal}>
        {t(lang, "terminal")}
      </button>
      <button className="close-button" onClick={onClose} aria-label={t(lang, "closePanel")}>
        ✕
      </button>
    </div>
  );
}
