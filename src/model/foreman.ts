import { projectRows, type Channel, type HomedQueue } from "./channels";
import { isQueued, type QueueItem } from "./queue";

export type Village = Pick<HomedQueue, "items" | "homes" | "projects">;

export interface Brief {
  does: "brief";
  project?: string;
  waiting: number;
  working: number;
  first: QueueItem["id"][];
}

export type Move = Brief | { does: "permissions"; project?: string; items: QueueItem["id"][] } | { does: "go"; channel?: Channel } | { does: "unclear" };

const FIRST = 3;

const wordsOf = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .join(" ");

const LEAD = String.raw`(?:(?:y|e|a ver|che|hola|buenas|bueno|dale|ok|listo|si|capataz|por favor|podes|podrias|me|decime|contame|mostrame|dame|haceme|un|una|el|and|so|hi|hey|hello|yes|foreman|please|can you|could you|tell me|show me|give me|a|the) )*`;
const REST = String.raw`(?: (?:a|al|el|la|los|las|lo|de|del|en|con|para|por|mi|todo|todos|eso|cosa|cosas|mano|aca|hoy|ahora|ahi|proyecto|canal|favor|for|me|in|on|at|of|with|to|the|it|all|everything|everyone|things|going|doing|coming|along|project|channel|today|now|here|please))*`;
const whole = (core: string) => new RegExp(`^${LEAD}(?:${core})${REST}$`);

const HOW = whole(
  [
    "(?:que|quien|quienes|cuantos) (?:me |nos )?esperan?",
    "como (?:me )?(?:vamos|va|van|viene|vienen|anda|andan|esta|estan|sigue|siguen)",
    "que (?:hay|falta|tengo)(?: (?:de nuevo|nuevo|pendiente|esperando))?",
    "(?:alguna |hay |que |las )*novedad(?:es)?",
    "resumen|resumi|resumime|estado",
    "(?:what|who)(?:s| is| are)? (?:still )?(?:waiting|waits|new|up|left|pending)",
    "how(?:s| is| are)",
    "(?:any |the )*news|summary|status|brief(?: me)?|catch me up",
  ].join("|"),
);
const GO = whole("llevame|abrime|abri|abre|anda|vamos|ir|quiero ir|mostrame|take me|bring me|go|open|show me");
const DECIDE = new RegExp(`^${LEAD}(?:aprob|aprueb|rechaz|autoriz|approv|reject|deny)`);

/** Every project the words name, the longest name first, and the words without them. */
function named(words: string, projects: readonly string[]): { names: string[]; rest: string } {
  let rest = ` ${words} `;
  const cut = (name: string) => {
    if (name === "" || !rest.includes(` ${name} `)) return false;
    rest = rest.replaceAll(` ${name} `, " ");
    return true;
  };
  const byLength = projects.map((project) => ({ project, name: wordsOf(project) })).toSorted((a, b) => b.name.length - a.name.length);
  const names = byLength.filter(({ name }) => cut(name)).map(({ project }) => project);
  const byStart = Map.groupBy(byLength.filter(({ name }) => name.includes(" ")), ({ name }) => name.split(" ")[0]!);
  for (const [start, owners] of byStart) if (start.length > 4 && owners.length === 1 && cut(start)) names.push(owners[0]!.project);
  return { names, rest: rest.trim() };
}

const projectsOf = ({ items, homes, projects }: Village) => projectRows(items, homes, projects).map(({ project }) => project);

export function foremanBrief({ items, homes }: Village, project?: string): Brief {
  const mine = items.filter(({ id }) => project === undefined || homes[id]?.project === project);
  const queue = mine.filter(isQueued);
  const working = mine.filter(({ kind, state }) => kind === "session" && state === "working").length;
  return { does: "brief", ...(project !== undefined && { project }), waiting: queue.length, working, first: queue.slice(0, FIRST).map(({ id }) => id) };
}

/** An agent's prompt that aldea cannot read may be a permission, so it counts as one. */
const isPermission = (item: QueueItem) => isQueued(item) && item.kind === "session" && (item.why === "hold" || (item.why === "prompt" && !item.question));

export function foremanHears(said: string, channel: Channel, village: Village): Move {
  const words = wordsOf(said);
  const { names, rest } = named(words, projectsOf(village));
  if (names.length > 1) return { does: "unclear" };
  const project = names[0] ?? channel;
  if (HOW.test(rest)) return foremanBrief(village, project);
  if (DECIDE.test(rest)) {
    const items = village.items.filter((item) => isPermission(item) && (project === undefined || village.homes[item.id]?.project === project));
    return { does: "permissions", ...(project !== undefined && { project }), items: items.map(({ id }) => id) };
  }
  if (names[0] !== undefined && GO.test(rest)) return { does: "go", channel: names[0] };
  if (names.length === 0 && / general$/.test(rest) && GO.test(rest.replace(/ general$/, ""))) return { does: "go" };
  return { does: "unclear" };
}

export interface Report {
  does: "back" | "lost";
  item: QueueItem["id"];
}

export type Followed = ReadonlyMap<QueueItem["id"], { at?: number; state: "awaited" | "lost" | "told" }>;

/** With no `followed`, the first read, everything in it happened before he looked. */
export function reportsOf(followed: Followed | undefined, items: readonly QueueItem[]): { followed: Followed; reports: Report[] } {
  const next = new Map(followed);
  const reports: Report[] = [];
  for (const item of items) {
    if (item.kind !== "session" || !item.wrote) continue;
    const known = followed?.get(item.id);
    const at = item.sent?.at ?? known?.at;
    const arrival = item.sent?.state;
    const awaited = known === undefined || known.at !== at || known.state !== "told";
    if (arrival === "returned") {
      if (known?.at !== at || known?.state !== "lost") reports.push({ does: "lost", item: item.id });
      next.set(item.id, { at, state: "lost" });
    } else if (item.state === "waiting" && arrival !== "sent" && arrival !== "queued") {
      if (awaited) reports.push({ does: "back", item: item.id });
      next.set(item.id, { at, state: "told" });
    } else next.set(item.id, { at, state: awaited ? "awaited" : "told" });
  }
  return { followed: next, reports: followed ? reports : [] };
}
