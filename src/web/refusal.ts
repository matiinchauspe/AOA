import { t, type Lang } from "../i18n";

/** `no-repo` is the one reason the server sends as a code, so it reads in the viewer's language. */
export const refusalWords = (lang: Lang, reason: string) => (reason === "no-repo" ? t(lang, "shellNoRepo") : reason);
