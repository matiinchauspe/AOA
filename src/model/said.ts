export interface Word {
  word: string;
  start: number;
  end: number;
}

const fold = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f'’]/g, "");

export function wordsIn(text: string): Word[] {
  return [...text.matchAll(/[\p{L}\p{N}\p{M}'’]+/gu)].flatMap(({ 0: raw, index }) => {
    const word = fold(raw);
    return word === "" ? [] : [{ word, start: index, end: index + raw.length }];
  });
}

export const wordsOf = (text: string) =>
  wordsIn(text)
    .map(({ word }) => word)
    .join(" ");

export const textFrom = (said: string, end: number) =>
  said
    .slice(end)
    .replace(/^[^\S\n]*[:,—–]?/, "")
    .replace(/^(?:[^\S\n]*\n)+|^[^\S\n]+/, "");

const saysSomething = (text: string) => /[\p{L}\p{N}\p{S}\p{P}]/u.test(text);

export const textAfter = (said: string, count: number) => textFrom(said, wordsIn(said)[count - 1]!.end);

interface Opening {
  before: string;
  after?: string;
  /** Said with a name nobody has, it is still an order to pass something on. */
  sure?: true;
}

const POLITE = "podes|podrias|puedes|can you|could you|would you";
const LEAD = `(?:(?:${POLITE}|y|a ver|che|hola|buenas|bueno|dale|ok|listo|si|capataz|por favor|quiero que|necesito que|and|so|hi|hey|hello|yes|foreman|please|i want you to) )*`;
const TELL = "decile|dile|decirle|avisale|avisarle|preguntale|preguntarle|contale|cuentale|contarle|pedile|pidele|pedirle|comentale|comentarle|recordale|recuerdale|recordarle|respondele|responderle|contestale|contestarle|le (?:digas|avises|preguntes|cuentes|pidas|recuerdes)";
const SEND = "pasale|pasarle|mandale|mandarle|enviale|enviarle|escribile|escribele|escribirle";
const OPENINGS: readonly Opening[] = [
  { before: `(?:${TELL}) al?`, sure: true },
  { before: "(?:tell|ask)", sure: true },
  { before: `(?:${SEND})(?: (?:(?:un|el|este) )?(?:mensaje|aviso|texto)| esto| eso)? al?` },
  { before: "(?:un )?mensaje (?:al?|para)" },
  { before: "al?", after: `(?:${TELL}|${SEND})` },
  { before: "let", after: "know" },
  { before: "(?:send|give)", after: "(?:a|the|this) (?:message|note)" },
  { before: "(?:send|pass|give) (?:this|(?:(?:a|the|this) )?(?:message|note|word))(?: on)? to" },
  { before: "(?:a )?message (?:to|for)" },
  { before: "(?:message|ping|text|remind|warn|answer|reply to|write to|say to)" },
];
const NOT_A_NAME = /^(?:me|us|him|her|them|it|the|a|an|my|your|this|that|what|who|how|if|el|la|los|las|ella|ellos|ellas|vos|mi)$/;
const ASKS = /^pregunt/;

const leads = (words: string, start: string) => words === start || words.startsWith(`${start} `);

/** "Tell Lola in aldea the test fails" is part of the message, so a project counts only where the phrase ends. */
export function placeAt(said: string, words: readonly Word[], at: number, link: RegExp, projects: readonly string[]): { project: string; end: number } | undefined {
  if (!link.test(words[at]?.word ?? "")) return undefined;
  const rest = words
    .slice(at + 1)
    .map(({ word }) => word)
    .join(" ");
  const skipped = /^(?:(?:el |the )?(?:proyecto|project) )?/.exec(rest)![0];
  const place = projects
    .filter((name) => wordsOf(name) !== "" && leads(rest.slice(skipped.length), wordsOf(name)))
    .toSorted((a, b) => wordsOf(b).length - wordsOf(a).length)[0];
  if (place === undefined) return undefined;
  const end = at + 1 + `${skipped}${wordsOf(place)}`.split(" ").length;
  const closed = end === words.length || /[:,.;\n—–]/.test(said.slice(words[end - 1]!.end, words[end]!.start)) || /^(?:que|to|that)$/.test(words[end]!.word);
  return closed ? { project: place, end } : undefined;
}

export interface Address {
  name: string;
  named: string[];
  project?: string;
  text: string;
}

export interface Known {
  names: Readonly<Record<string, string>>;
  projects: readonly string[];
}

export function addressOf(said: string, { names, projects }: Known): Address | "several" | undefined {
  const words = wordsIn(said);
  const from = (at: number) =>
    words
      .slice(at)
      .map(({ word }) => word)
      .join(" ");
  const gapAfter = (at: number) => said.slice(words[at - 1]?.end ?? 0, words[at]?.start ?? said.length);
  const calls = Object.values(names).flatMap((name) => [wordsOf(name), wordsOf(name.split(" · ")[0]!)]);
  const longestAt = (at: number, among: readonly string[]) => among.filter((name) => name !== "" && leads(from(at), name)).toSorted((a, b) => b.length - a.length)[0];
  const past = (at: number, matched: string) => at + matched.trim().split(" ").length;

  for (const { before, after, sure } of OPENINGS) {
    const opened = new RegExp(`^${LEAD}(${before}) `).exec(`${from(0)} `);
    if (!opened) continue;
    const nameAt = past(0, opened[0]);
    const call = longestAt(nameAt, calls);
    if (call === undefined && (!sure || words[nameAt] === undefined || NOT_A_NAME.test(words[nameAt].word))) continue;
    let at = call === undefined ? nameAt + 1 : past(nameAt, call);
    if (call === undefined) {
      const stop = words.slice(nameAt, nameAt + 3).findIndex((_, i) => /[:,\n]/.test(gapAfter(nameAt + i + 1)) || /^(?:que|to|that)$/.test(words[nameAt + i + 1]?.word ?? ""));
      if (stop > 0) at = nameAt + stop + 1;
    }
    const name = said.slice(words[nameAt]!.start, words[at - 1]!.end);
    if (after !== undefined) {
      const closed = new RegExp(`^${after} `).exec(`${from(at)} `);
      if (!closed) continue;
      at = past(at, closed[0]);
    }

    const other = /^(?:(y|e|o|and|or) )?(?:al? )?/.exec(from(at))!;
    const otherAt = other[0] === "" ? at : past(at, other[0]);
    const otherCall = longestAt(otherAt, calls);
    if (otherCall !== undefined && (other[1] !== undefined || (gapAfter(at).includes(",") && /^(?:y|e|o|and|or|que|to)$/.test(words[past(otherAt, otherCall)]?.word ?? "")))) return "several";

    const place = placeAt(said, words, at, /^(?:de|en|from|in|at)$/, projects);
    const project = place?.project;
    if (place) at = place.end;

    const colon = gapAfter(at).includes(":");
    const link = words[at];
    if (!colon && link && /^(?:que|to|that)$/.test(said.slice(link.start, link.end).toLowerCase()) && !(link.word === "que" && ASKS.test(opened[1]!))) at++;
    let text = textFrom(said, words[at - 1]!.end);
    if (!colon && new RegExp(`(?:^| )(?:${POLITE}) `).test(opened[0])) text = text.replace(/\s*\?$/, "");
    const named = call === undefined ? [] : Object.keys(names).filter((id) => wordsOf(names[id]!) === call || wordsOf(names[id]!.split(" · ")[0]!) === call);
    return { name, named, ...(project !== undefined && { project }), text: saysSomething(text) ? text : "" };
  }
  return undefined;
}
