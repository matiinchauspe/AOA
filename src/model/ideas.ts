import type { IdeaItem } from "./queue";

export type IdeaState = "open" | "taken" | "discarded";

export interface Idea {
  id: string;
  /** The day it was noted. One written by hand may have none. */
  at?: string;
  state: IdeaState;
  text: string;
}

const STATES: Record<string, IdeaState> = {
  open: "open",
  taken: "taken",
  discarded: "discarded",
  abierta: "open",
  tomada: "taken",
  descartada: "discarded",
};
const STATE = Object.keys(STATES).join("|");
const BETWEEN = String.raw`(?:\s*[·:]\s*|\s+[-–—|]\s+)`;
const ENTRY = new RegExp(String.raw`^([-*+]\s+)(?:(\d{4}-\d{2}-\d{2})(${BETWEEN})(?:(${STATE})(${BETWEEN}))?|(${STATE})(\s*·\s*))?(.*)$`, "i");
const INDENTED = /^(?: {2}|\t)\s*\S/;
/** Markdown takes a line wrapped by hand, with no indent, as part of the entry above. */
const WRAPPED = /^(?!\s*(?:$|[-*+#>|<`]|\d+[.)]\s))/;

interface Entry extends Idea {
  from: number;
  to: number;
}

const linesOf = (file: string) => file.split("\n");
const bare = (line: string) => line.replace(/\r$/, "");

function hashOf(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(36);
}

function entriesOf(lines: readonly string[]): Entry[] {
  const entries: Entry[] = [];
  const seen = new Map<string, number>();
  for (let from = 0; from < lines.length; from++) {
    const [, , at, , dated, , undated, , first] = ENTRY.exec(bare(lines[from]!)) ?? [];
    if (first === undefined) continue;
    const text = [first];
    let to = from + 1;
    for (let next = to; next < lines.length; next++) {
      const line = bare(lines[next]!);
      if (line.trim() === "") continue;
      if (!INDENTED.test(line) && !(next === to && WRAPPED.test(line))) break;
      text.push(...Array<string>(next - to).fill(""), line.replace(/^(?: {1,2}|\t)/, ""));
      to = next + 1;
    }
    const said = text.join("\n").trim();
    if (said !== "") {
      const key = hashOf(`${at ?? ""} ${said}`);
      const nth = (seen.get(key) ?? 0) + 1;
      seen.set(key, nth);
      const state = STATES[(dated ?? undated ?? "open").toLowerCase()]!;
      entries.push({ id: nth === 1 ? key : `${key}-${nth}`, ...(at !== undefined && { at }), state, text: said, from, to });
    }
    from = to - 1;
  }
  return entries;
}

export const ideasIn = (file: string): Idea[] => entriesOf(linesOf(file)).map(({ from, to, ...idea }) => idea);

export function withIdea(file: string, project: string, text: string, at: string): { file: string; id: string } {
  const said = text.replace(/\r\n?/g, "\n").replace(/^[^\S\n]+$/gm, "").trim();
  const entry = `- ${at} · open · ${said}`.replace(/\n(?=[^\n])/g, "\n  ").split("\n").map((line) => (file.includes("\r\n") ? `${line}\r` : line));
  const lines = linesOf(file.trim() === "" ? `# Ideas: ${project}\n\n` : file);
  if (lines.at(-1) !== "") lines.push("");
  const last = entriesOf(lines).at(-1);
  if (last === undefined && lines.at(-2)?.trim()) lines.splice(-1, 0, "");
  const from = last?.to ?? lines.length - 1;
  const next = lines.toSpliced(from, 0, ...entry);
  return { file: next.join("\n"), id: entriesOf(next).find((one) => one.from === from)!.id };
}

export function withoutIdea(file: string, id: string): string | undefined {
  const lines = linesOf(file);
  const entry = entriesOf(lines).find((one) => one.id === id);
  return entry && lines.toSpliced(entry.from, entry.to - entry.from).join("\n");
}

export function withState(file: string, id: string, state: IdeaState): string | undefined {
  const lines = linesOf(file);
  const entry = entriesOf(lines).find((one) => one.id === id);
  if (!entry) return undefined;
  const marked = lines[entry.from]!.replace(new RegExp(ENTRY.source.replace("(.*)$", ""), "i"), (_, bullet, at = "", gap = "", _dated, dated, _undated, undated) => `${bullet}${at}${gap}${state}${dated ?? undated ?? " · "}`);
  return lines.with(entry.from, marked).join("\n");
}

/** Across the page, where two projects can hold the same idea. */
export const ideaRef = {
  of: (project: string, id: Idea["id"]) => `idea:${project}/${id}`,
  parse(ref: string): { project: string; id: Idea["id"] } {
    const cut = ref.lastIndexOf("/");
    return { project: ref.slice("idea:".length, cut), id: ref.slice(cut + 1) };
  },
};

export function ideaItem(project: string, { id, at, text }: Idea, place: number): IdeaItem {
  // The file holds no hour, so its place in the file orders the ideas of one day.
  const opened = at === undefined ? Number.NaN : new Date(`${at}T00:00:00`).getTime() + place;
  return {
    kind: "idea",
    id: ideaRef.of(project, id),
    project,
    state: "stalled",
    asks: false,
    ...(!Number.isNaN(opened) && { opened: new Date(opened).toISOString(), at }),
    text,
  };
}
