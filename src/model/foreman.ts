import type { Backlog, TicketItem } from "./backlog";
import { projectRows, type Channel, type HomedQueue } from "./channels";
import { isQueued, type IdeaItem, type QueueItem, type SessionItem } from "./queue";
import { ideaIn } from "./idea";
import { addressOf, wordsOf } from "./said";
import { workIn, type Work } from "./work";

export type Village = Pick<HomedQueue, "items" | "homes" | "projects"> & {
  names: Readonly<Record<QueueItem["id"], string>>;
  tickets?: readonly TicketItem[];
  /** The one he recommended last, while it stands. */
  advised?: TicketItem;
};

export interface Brief {
  does: "brief";
  project?: string;
  waiting: number;
  working: number;
  first: QueueItem["id"][];
  /** The whole ticket, since his line outlives it in the tickets. */
  start?: TicketItem;
}

export interface Addressee {
  agent: QueueItem["id"];
  name: string;
  project?: string;
}

/** `asks`: a text would reject or answer what is on its screen. */
export type Obstacle = "asks" | "outside" | "unknown" | "helper" | "gone";

export type Pass = Addressee & { does: "pass"; text: string };

/** `failed` comes only from the page, when a send went wrong. */
export type Kept = Addressee & { does: "keeps"; why: Obstacle | "failed" };

export type What = Addressee & { does: "what" };

/** `near`: one already there who could take it instead. */
export type Working = Work & { does: "work"; project?: string; near?: Addressee; thread?: QueueItem["id"]; idea?: IdeaItem["id"] };

export type Starting = { does: "start"; ticket: TicketItem; thread?: QueueItem["id"] };

/** `left`: someone took it, or it closed. The page alone finds out that it `failed`. */
export type Unstarted = { does: "unstarted"; ticket: TicketItem; why: "left" | "blocked" | "unread" | "closed" | "failed"; detail?: string };

/** The page only finds these out from the server. */
export type NotOpened = "long" | "workspace" | "closed" | "failed" | "changed";

/** `idea` comes once it is in the file. */
export interface Noted {
  does: "idea";
  text: string;
  project: string;
  idea?: IdeaItem["id"];
}

export type Move =
  | Brief
  | Pass
  | Kept
  | { does: "which"; name: string; agents: Addressee[]; text: string }
  | { does: "nobody"; name: string; project?: string }
  | What
  | { does: "permissions"; project?: string; items: QueueItem["id"][] }
  | { does: "go"; channel?: Channel }
  | Working
  | Starting
  | Unstarted
  | { does: "unadvised" }
  | (Work & { does: "where"; projects: string[]; idea?: true })
  | Noted
  | { does: "tellIdea"; project?: string }
  | { does: "undone" | "discarded"; project: string }
  | { does: "unnoted"; why: "changed" | "workspace" | "failed"; detail?: string; project?: string }
  | { does: "whatFor"; project?: string }
  | { does: "unopened"; why: NotOpened; detail?: string; project?: string; idea?: true }
  | { does: "unclear"; project?: string };

const FIRST = 3;

const LEAD = String.raw`(?:(?:y|e|a ver|che|hola|buenas|bueno|dale|ok|listo|si|capataz|por favor|podes|podrias|me|decime|contame|mostrame|fijate|mira|check|dame|haceme|un|una|el|and|so|hi|hey|hello|yes|foreman|please|can you|could you|tell me|show me|give me|a|the) )*`;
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

const PICKED = "(?:lo|la|el|ese|este|the|that|your)?(?: ?(?:ticket|one))?";
const START = whole(
  [
    "dale",
    `(?:arranca|arranque|empeza|empieza|hace|delega|lanza)(?:lo|la)?(?: con)?(?: (?:ese|este|eso))?(?: ticket)?`,
    `(?:arranca|arranque|empeza|empieza|hace|delega|lanza)(?: con)? ${PICKED}(?: ?(?:que|what))?(?: (?:me|vos))* ?recom\\S*(?: vos)?`,
    "go ahead|go for it|(?:start|do|delegate|launch|begin)(?: with)? (?:it|that|this)(?: one| ticket)?",
    `(?:start|do|delegate|launch|begin|go)(?: with)? (?:what|${PICKED})(?: (?:that|you|me))* ?recom\\S*`,
  ].join("|"),
);
const BARE_YES = whole("dale");

/** The longest name goes first, since it can hold another project's. */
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

const canStart = ({ state, afk }: TicketItem) => state === "ready" && afk === true;

function toStart(tickets: readonly TicketItem[], project: string | undefined): TicketItem | undefined {
  return tickets.filter((ticket) => canStart(ticket) && (project === undefined || ticket.home === project)).toSorted((a, b) => b.unblocks - a.unblocks)[0];
}

export function foremanBrief({ items, homes, tickets = [] }: Pick<Village, "items" | "homes" | "tickets">, project?: string): Brief {
  const mine = items.filter(({ id }) => project === undefined || homes[id]?.project === project);
  const queue = mine.filter(isQueued);
  const working = mine.filter(({ kind, state }) => kind === "session" && state === "working").length;
  const start = toStart(tickets, project);
  return { does: "brief", ...(project !== undefined && { project }), waiting: queue.length, working, first: queue.slice(0, FIRST).map(({ id }) => id), ...(start && { start }) };
}

/** An agent's prompt that aldea cannot read may be a permission, so it counts as one. */
const isPermission = (item: QueueItem) => isQueued(item) && item.kind === "session" && (item.why === "hold" || (item.why === "prompt" && !item.question));

function obstacleTo(agent: QueueItem["id"], { items }: Village): Obstacle | undefined {
  const item = items.find(({ id }) => id === agent);
  if (item?.kind !== "session") return items.some((one) => one.kind === "session" && one.helpers.includes(agent)) ? "helper" : "gone";
  if (item.runs !== "here") return item.runs;
  return item.why === "hold" || item.why === "prompt" ? "asks" : undefined;
}

/** Asked again when the wait ends, since the agent may have stopped at something meanwhile. */
export function foremanPasses({ agent, name, project }: Addressee, text: string, village: Village): Pass | Kept | What {
  const to = { agent, name, ...(project !== undefined && { project }) };
  const why = obstacleTo(agent, village);
  if (why !== undefined) return { does: "keeps", ...to, why };
  return text === "" ? { does: "what", ...to } : { does: "pass", ...to, text };
}

function passOn(said: string, village: Village): Move | undefined {
  const { names, homes } = village;
  const address = addressOf(said, { names, projects: projectsOf(village) });
  if (address === undefined) return undefined;
  if (address === "several") return { does: "unclear" };
  const { name, project, text } = address;
  const agents = address.named
    .map((agent): Addressee => ({ agent, name: names[agent]!, ...(homes[agent]?.project !== undefined && { project: homes[agent].project }) }))
    .filter((one) => project === undefined || one.project === project);
  const [only] = agents;
  if (only === undefined) return { does: "nobody", name, ...(project !== undefined && { project }) };
  return agents.length > 1 ? { does: "which", name, agents, text } : foremanPasses(only, text, village);
}

export function foremanStarts(ticket: TicketItem, { items, unavailable }: Backlog): Starting | Unstarted {
  const now = items.find(({ id }) => id === ticket.id);
  if (now) return now.state === "ready" ? { does: "start", ticket: now } : { does: "unstarted", ticket: now, why: "blocked" };
  const unread = unavailable.find(({ home, source }) => home === ticket.home && source === ticket.source);
  return unread ? { does: "unstarted", ticket, why: "unread", detail: unread.reason } : { does: "unstarted", ticket, why: "left" };
}

const GOES_BY_NAME = /^\p{L}+( · .*)?$/u;

export function anyoneToTell(channel: Channel, village: Village): string | undefined {
  const { items, homes, names } = village;
  const order = (id: QueueItem["id"]) => Number(!GOES_BY_NAME.test(names[id]!)) * 2 + Number(channel !== undefined && homes[id]?.project !== channel);
  const agents = items.filter(({ kind, id }) => kind === "session" && names[id] !== undefined).toSorted((a, b) => order(a.id) - order(b.id));
  const one = agents.find(({ id }) => {
    const move = passOn(`tell ${names[id]}: ok`, village);
    return move?.does === "pass" && move.agent === id;
  });
  return one && names[one.id];
}

export function foremanWorks({ text, think }: Work, project: string | undefined, village: Village): Working {
  const { items, homes, names } = village;
  const reached = items.flatMap(({ kind, id }) => {
    if (think || project === undefined || kind !== "session" || homes[id]?.project !== project || !GOES_BY_NAME.test(names[id] ?? "")) return [];
    const near = { agent: id, name: names[id]!, project };
    return foremanPasses(near, text, village).does === "pass" ? [near] : [];
  });
  return { does: "work", text, think, ...(project !== undefined && { project }), ...(reached[0] && { near: reached[0] }) };
}

export const asksWhere = ({ text, think }: Work, village: Village, among = projectsOf(village)): Move => ({ does: "where", text, think, projects: among });

export const asksIdeaWhere = (text: string, village: Village, among = projectsOf(village)): Move => ({ does: "where", text, think: false, projects: among, idea: true });

export function foremanNotes(text: string, project: string | undefined, channel: Channel, village: Village): Move {
  if (project !== undefined) return { does: "idea", text, project };
  const { names } = named(wordsOf(text), projectsOf(village));
  if (names.length > 1) return asksIdeaWhere(text, village, names.toSorted());
  const its = names[0] ?? channel;
  return its === undefined ? asksIdeaWhere(text, village) : { does: "idea", text, project: its };
}

/** After "dale, contámela": what he says is the idea, whatever it looks like. */
export function foremanIsTold(said: string, project: string | undefined, village: Village): Move {
  const idea = ideaIn(said, projectsOf(village));
  if (BARE_YES.test(wordsOf(said))) return { does: "tellIdea", ...(project !== undefined && { project }) };
  if (idea?.text === "") return { does: "tellIdea", ...((idea.project ?? project) !== undefined && { project: idea.project ?? project }) };
  return foremanNotes(idea?.text ?? said, idea?.project ?? project, undefined, village);
}

export function foremanHears(said: string, channel: Channel, village: Village): Move {
  const passed = passOn(said, village);
  if (passed) return passed;
  const projects = projectsOf(village);
  const { names, rest } = named(wordsOf(said), projects);
  const project = names[0] ?? channel;
  const its = project !== undefined && { project };
  const idea = ideaIn(said, projects);
  if (idea?.text === "") return { does: "tellIdea", ...((idea.project ?? channel) !== undefined && { project: idea.project ?? channel }) };
  if (idea) return foremanNotes(idea.text, idea.project, channel, village);
  const work = workIn(said, rest, projects);
  if (names.length > 1) return typeof work === "object" ? asksWhere(work, village, names.toSorted()) : { does: "unclear" };
  if (HOW.test(rest)) return foremanBrief(village, project);
  if (START.test(rest)) {
    const { advised } = village;
    if (names[0] !== undefined && advised?.home !== names[0]) return foremanBrief(village, names[0]);
    return advised ? { does: "start", ticket: advised } : { does: "unadvised" };
  }
  if (DECIDE.test(rest)) {
    const items = village.items.filter((item) => isPermission(item) && (project === undefined || village.homes[item.id]?.project === project));
    return { does: "permissions", ...its, items: items.map(({ id }) => id) };
  }
  if (names[0] !== undefined && GO.test(rest)) return { does: "go", channel: names[0] };
  if (names.length === 0 && / general$/.test(rest) && GO.test(rest.replace(/ general$/, ""))) return { does: "go" };
  if (work === "nothing") return { does: "whatFor", ...its };
  if (work) return project === undefined && !work.anew ? asksWhere(work, village) : foremanWorks(work, project, village);
  return { does: "unclear", ...its };
}

/** A permission it stops at on the way is not its first question. */
export const asksFirst = ({ state, why, question }: SessionItem) => state === "waiting" && (why === "question" || why === "done" || (why === "prompt" && question !== undefined));

export interface Report {
  /** `asks` comes only from the page, for an agent that thinks something big through. */
  does: "back" | "lost" | "asks";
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
