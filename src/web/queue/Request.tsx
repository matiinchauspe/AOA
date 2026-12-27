import { t, type Lang } from "../../i18n";
import type { Permission } from "../../model/permission";

/** Whole and never folded: he must not approve what he did not see. */
export function Request({ permission: { tool, command, details }, lang }: { permission: Permission; lang: Lang }) {
  return (
    <section className="request">
      <h3>{t(lang, "permissionAsks", { tool })}</h3>
      {command !== undefined && <pre>{command}</pre>}
      {details.map(({ name, text }) => (
        <div key={name}>
          <small>{name}</small>
          <pre>{text}</pre>
        </div>
      ))}
    </section>
  );
}
