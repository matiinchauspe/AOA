import { placeAt, textFrom, wordsIn, wordsOf } from "./said";

export interface SaidIdea {
  /** Empty when he only says that he has one. */
  text: string;
  project?: string;
}

const ASKS = "podes|podrias|puedes|me|can you|could you|would you|will you";
const LEAD = `(?:(?:${ASKS}|y|ah|a ver|che|hola|buenas|bueno|dale|ok|listo|si|capataz|por favor|mira|escucha|ahora|tambien|quiero|quiero que|necesito que|and|so|hi|hey|hello|yes|foreman|please|look|listen|now|also|lets|i want to|i want you to) )*`;
const KIND = "(?:(?:buena|gran|nueva|linda|loca|great|good|new|crazy|cool|big|small|little) )?";
const AN_IDEA = `(?:(?:una|otra|esta|la|mi|an|another|this|the|my|a) )?${KIND}idea(?: (?:nueva|mas|loca))?`;
const HAVE = "(?:tengo|tenemos|hay|traigo|te cuento|te tiro|te dejo|se me ocurre|se me ocurrio|i have|ive|ive got|i got|i had|ive had|i just had|heres|here is|theres|there is) (?:una |otra |an |another |a )";
const KEEP = "guarda|guardas|guardame|guardar|agrega|agregas|agregame|agregar|suma|sumas|sumame|agenda|agendame|save|keep|add";
const NOTE = "anota|anotas|anotame|anotala|anotalo|anotar|anotes|anotamela|anotamelo|apunta|apuntas|apuntame|apuntala|apuntalo|apuntar|apuntes|note down|note|jot down|write down";
const OPENERS = [
  { words: `${HAVE}${KIND}idea(?: (?:nueva|mas|loca))?` },
  { words: `(?:${KEEP}) ${AN_IDEA}`, note: true },
  { words: `(?:${NOTE})(?: ${AN_IDEA}| esto| this)?`, note: true },
  { words: "(?:una |otra |an |another )?idea", bare: true },
];
const LINK = /^(?:que|that)$/;

/** Has to be asked before a piece of work: "write down" and "agregá" start one too. */
export function ideaIn(said: string, projects: readonly string[]): SaidIdea | undefined {
  const words = wordsIn(said);
  const from = (at: number) => `${words.slice(at).map(({ word }) => word).join(" ")} `;
  const gapAfter = (at: number) => said.slice(words[at - 1]?.end ?? 0, words[at]?.start ?? said.length);
  const names = projects.map(wordsOf).filter((name) => name !== "").toSorted((a, b) => b.length - a.length);
  const inFront = names.length === 0 ? "" : `(?:(?:para|en|for|in) (?:el proyecto |the project )?(${names.join("|")}) )?`;
  for (const { words: opener, note, bare } of OPENERS) {
    const opened = new RegExp(`^(${LEAD})${inFront}(?:${LEAD})(?:${opener}) `).exec(from(0));
    if (!opened) continue;
    let at = opened[0].trim().split(" ").length;
    let project = names.length === 0 || opened[2] === undefined ? undefined : projects.find((one) => wordsOf(one) === opened[2]);
    const place = project === undefined ? placeAt(said, words, at, /^(?:para|en|de|for|in|on)$/, projects) : undefined;
    if (place) ({ project, end: at } = place);
    const gap = gapAfter(at);
    if (bare && at < words.length && !/[:,.\n—–-]/.test(gap)) continue;
    const asks = new RegExp(`(?:^| )(?:${ASKS}) `).test(opened[1]!);
    if (/^\s*¿/.test(said) && !asks) return undefined;
    if (note && !gap.includes(":") && LINK.test(words[at]?.word ?? "")) at++;
    const text = textFrom(said, words[at - 1]!.end).replace(/^[.!-]+\s*(?=\S)/, "").trim();
    const told = asks ? text.replace(/\s*\?$/, "") : text;
    if (/^[?\s]+$/.test(told) && !asks) return undefined;
    return { text: /[\p{L}\p{N}\p{S}]/u.test(told) ? told : "", ...(project !== undefined && { project }) };
  }
  return undefined;
}
