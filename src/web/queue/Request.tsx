import { t, type Lang } from "../../i18n";
import type { Asked } from "../../model/permission";

/** Whole and never folded: he must not approve what he did not see. */
export function Request({ asked: { tool, command, details, detailsUnknown }, held, lang }: { asked: Asked & { detailsUnknown?: true }; held?: boolean; lang: Lang }) {
  return (
    <section className="request">
      <h3>{t(lang, held ? "holdAsks" : "permissionAsks", { tool })}</h3>
      {command !== undefined && <pre>{command}</pre>}
      {details.map(({ name, text }) => (
        <div key={name}>
          <small>{name}</small>
          <pre>{text}</pre>
        </div>
      ))}
      {detailsUnknown && <p>{t(lang, "holdUnseen")}</p>}
    </section>
  );
}
