import { useState } from "react";
import { t, type Lang } from "../../i18n";
import type { TerminalWindow } from "../../terminal/host";
import { refusalWords } from "../refusal";
import type { BeginWindow } from "../terminal/useTerminalPanel";

interface Props {
  project: string;
  ticket: string;
  className?: string;
  lang: Lang;
  onCreate: BeginWindow;
}

export function Delegate({ project, ticket, className = "", lang, onCreate }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const create = async () => {
    const show = onCreate(project);
    setBusy(true);
    setError(undefined);
    try {
      const response = await fetch("/api/apprentice", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ project, ticket }),
      });
      const body = (await response.json().catch(() => undefined)) as { window?: TerminalWindow; error?: string } | undefined;
      if (response.ok && body?.window) show(body.window, ticket);
      else setError(body?.error ?? String(response.status));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button className={`btn ${className}`} disabled={busy} onClick={() => void create()}>
        {t(lang, "delegate")}
      </button>
      {error && (
        <p className="wp-unavailable" role="alert">
          <b>{t(lang, "actionFailed")}</b> {refusalWords(lang, error)}
        </p>
      )}
    </>
  );
}
