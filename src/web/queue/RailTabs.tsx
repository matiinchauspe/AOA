import { t, type Lang } from "../../i18n";

interface Props {
  tab: "conversation" | "terminal";
  lang: Lang;
  onConversation?(): void;
  onTerminal?(): void;
  onClose(): void;
}

export function RailTabs({ tab, lang, onConversation, onTerminal, onClose }: Props) {
  return (
    <div className="rail-tabs">
      <button className="rail-tab" aria-pressed={tab === "conversation"} onClick={onConversation}>
        {t(lang, "conversation")}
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
