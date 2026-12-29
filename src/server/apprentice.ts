import { join } from "node:path";
import { CommandTooLong, plainText, type OpenWindow, type TerminalHost, type TerminalWindow } from "../terminal/host";
import type { Spawn } from "../model/village";
import { gitRoot } from "./github";
import { batonFiles, handoffsDir } from "./handoffs";
import { isDir, type Places } from "./places";

export interface ApprenticeOptions {
  places?: Places;
  /** Tests and previews pass an absolute path to a stub. */
  claude?: string;
}

export type CreateResult =
  | { ok: true; window: TerminalWindow; spawn: Spawn }
  | { ok: false; status: 400 | 404 | 409 | 413 | 502 | 503; error: string };

/** Asked before any press, so the button can say why it is off rather than fail when used. */
export type Readiness = { ready: true } | { ready: false; reason: "tmux" };

/** One word, because `tenaza label` takes whitespace as the end of a value. */
const WORD = /^[\w@.:/+~-]+$/;

/**
 * `project` is the label the workshop recognises, a git root path for an unlabelled session's workshop;
 * the harness files that workshop's work under `folder`.
 */
export interface Where {
  project: string;
  folder: string;
  /** The project's own folder, so claude loads its rules; absent when it was not found. */
  cwd?: string;
}

/** Paths are absolute, since the agent opens in its project and not beside Yunque's home. */
const harness = (folder: string, yunque: string | undefined) => `In the harness this is project ${folder}${yunque === undefined ? "" : `, whose artifacts are in ${join(yunque, "artifacts", folder)}/`}.`;

/** No ticket text and no instruction to wait or go: the ticket's own HITL/AFK axis decides. */
export function apprenticePrompt({ project, folder }: Where, ticket: string, yunque?: string): string {
  return `Your first shell command must be exactly: tenaza label project=${project} ticket=${ticket}. ${harness(folder, yunque)} Then read ticket ${ticket} of project ${folder} through the harness.`;
}

export function freePrompt({ project, folder }: Where, yunque?: string): string {
  return `Your first shell command must be exactly: tenaza label project=${project}. ${harness(folder, yunque)} Then wait for instructions: do nothing else until you are told what to do.`;
}

/** A baton can be stale, so the agent reports against git and waits rather than run its next step. */
export function resumePrompt({ project, folder }: Where, file: string, yunque: string): string {
  return `Your first shell command must be exactly: tenaza label project=${project}. ${harness(folder, yunque)} Then read the baton ${join(handoffsDir(yunque), file)}, the saved state of an unfinished session (it is not a ticket). Check its world-state against git, report where the work was left, and wait for instructions: do not start its next step until you are told to.`;
}

export interface Work {
  text: string;
  where?: Where;
  think?: boolean;
}

const LABEL_FIRST = "Your first shell command must be exactly: tenaza label project=";
const NO_LABEL = "This belongs to no project yet, so do not label this session with one.";
const HIS_WORDS = "Answer in the language of the message.\n\n";

export function workPrompt({ text, where, think }: Work, yunque?: string): string {
  const label = where
    ? `${LABEL_FIRST}${where.project}. ${harness(where.folder, yunque)}`
    : NO_LABEL;
  const how = think
    ? "The message below is something big or new. Think it through with the human first: ask one question at a time, starting now with the most important one, and build nothing until they tell you to."
    : "The message below is the work the human wants done. Act on it now: do not wait for more instructions, and take no ticket.";
  return `${label} ${how} ${HIS_WORDS}${plainText(text)}`;
}

export function askedIn(prompt: string): string | undefined {
  const at = prompt.indexOf(HIS_WORDS);
  const ours = (prompt.startsWith(LABEL_FIRST) || prompt.startsWith(NO_LABEL)) && !prompt.slice(0, at).includes("\n");
  return at !== -1 && ours ? prompt.slice(at + HIS_WORDS.length) : undefined;
}

function quote(word: string): string {
  return `'${word.replaceAll("'", `'\\''`)}'`;
}

/** tmux hands the command to a shell, so the prompt is quoted whole. */
export function launchCommand(claude: string, prompt: string): string {
  return `${quote(claude)} ${quote(prompt)}`;
}

export function createApprentices(terminals: TerminalHost, options: ApprenticeOptions) {
  const { places: { yunque, projects } = {}, claude = "claude" } = options;

  async function open(cwd: string | undefined, project: string, ticket: string | undefined, command: OpenWindow["command"], liveIds: string[]): Promise<CreateResult> {
    if (cwd === undefined) return { ok: false, status: 409, error: "no-repo" };
    try {
      const dir = (await gitRoot(cwd).catch(() => undefined)) ?? cwd;
      const window = await terminals.open({ name: ticket ?? project, cwd, command });
      return { ok: true, window, spawn: { dir, project, ...(ticket !== undefined && { ticket }), before: liveIds, ...(window.tmux && { tmux: window.tmux }) } };
    } catch (error) {
      if (error instanceof CommandTooLong) return { ok: false, status: 413, error: "long" };
      return { ok: false, status: 502, error: error instanceof Error ? error.message : String(error) };
    }
  }

  return {
    async readiness(): Promise<Readiness> {
      if (terminals.available && !(await terminals.available())) return { ready: false, reason: "tmux" };
      return { ready: true };
    },

    async create(where: Where, ticket: string | undefined, liveIds: string[]): Promise<CreateResult> {
      if (!WORD.test(where.project) || (ticket !== undefined && !WORD.test(ticket))) {
        return { ok: false, status: 400, error: "The project and ticket must each be one word, with no spaces or quotes" };
      }
      const prompt = ticket === undefined ? freePrompt(where, yunque) : apprenticePrompt(where, ticket, yunque);
      return open(where.cwd, where.project, ticket, launchCommand(claude, prompt), liveIds);
    },

    async work(work: Work, liveIds: string[] = []): Promise<CreateResult> {
      const { where } = work;
      if (where && !WORD.test(where.project)) return { ok: false, status: 400, error: "The project must be one word, with no spaces or quotes" };
      if (where) return open(where.cwd, where.project, undefined, [claude, workPrompt(work, yunque)], liveIds);
      if (projects === undefined || !isDir(projects)) return { ok: false, status: 503, error: "projects" };
      return open(projects, projects, undefined, [claude, workPrompt(work, yunque)], liveIds);
    },

    async resume(where: Where, file: string, liveIds: string[]): Promise<CreateResult> {
      if (!WORD.test(where.project)) return { ok: false, status: 400, error: "The project must be one word, with no spaces or quotes" };
      if (yunque === undefined || !batonFiles(yunque).includes(file)) return { ok: false, status: 404, error: "No such baton" };
      return open(where.cwd, where.project, undefined, launchCommand(claude, resumePrompt(where, file, yunque)), liveIds);
    },
  };
}
