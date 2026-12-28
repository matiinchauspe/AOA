import { readFileSync, realpathSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  lastActivity,
  parseBaton,
  routeBatons,
  toEffort,
  type Baton,
  type Effort,
  type LastActivity,
  type NextTicket,
} from "../model/notebook";
import { harnessFolder } from "../model/shell";
import { featuresOf, filesOf } from "./artifacts";
import { batonFiles, handoffsDir } from "./handoffs";
import { FRAGUA_LABEL, hasReviews, parsePulls, refusal, type OpenPull, type Pull, type PullAction } from "../model/pulls";
import type { Source } from "../model/source";
import {
  markAgents,
  nextTakeable,
  openTickets,
  parseArtifacts,
  type ArtifactFile,
  type Ticket,
  type TicketList,
  type TicketSource,
} from "../model/tickets";
import type { Board } from "../model/board";
import type { Sheet } from "../model/sheet";
import type { PullSource } from "../model/queue";
import type { PlateFacts } from "../model/plates";
import type { WorkshopSources } from "../model/urgency";
import { projectName, type Village } from "../model/village";
import { parseIssues, parseOrigin } from "../model/issues";
import { gitCommonDir, gitOrigin, type IssueLister, type LockChecker, type PullActions, type PullLister } from "./github";
import { createRuns } from "./runs";
import { hasWorkshop, repoDir } from "./shell";
import { fetchOpenIssues, type Fetcher } from "./linear";

export interface WorkshopPayload {
  /** Absent for the Outskirts, which hold batons and nothing else. */
  project?: string;
  name: string;
  notebook: { efforts: Source<Effort[]>; next: Source<NextTicket | undefined>; lastActivity?: LastActivity };
  tickets: TicketList;
  pulls: Source<Pull[]>;
  /** Gates the Fragua button; false when the check was skipped, or failed with no earlier answer. */
  fragua: boolean;
  repo?: string;
  sources?: WorkshopSources;
}

export interface Snapshot {
  village: Village;
  board: Board;
  sheet: Sheet;
}

export interface WorkshopOptions {
  /** The Yunque workspace root, which holds `.yun/`. Without it batons and artifact tickets are unavailable. */
  workspace?: string;
  linearKey?: string;
  fetcher?: Fetcher;
  listPulls?: PullLister;
  login?(): Promise<string>;
  listIssues?: IssueLister;
  lockChecker?: LockChecker;
  pullActions?: PullActions;
  gitRoot?(dir: string): Promise<string | undefined>;
  origin?(dir: string): Promise<string | undefined>;
  commonDir?(dir: string): Promise<string | undefined>;
  /** How long a Linear, `gh` or `git origin` answer is reused, and a failed lock check; the manual refresh skips it. */
  ttlMs?: number;
  /** The lock rarely changes, so a found or missing lock is cached far longer than `ttlMs`. */
  lockTtlMs?: number;
}

const LOGIN_TTL_MS = 24 * 60 * 60_000;

export type ActionResult = { ok: true } | { ok: false; status: 404 | 409 | 502 | 503; error: string };

const unavailable = (error: unknown): { status: "unavailable"; reason: string } => ({
  status: "unavailable",
  reason: error instanceof Error ? error.message : String(error),
});

function readBatons(workspace: string): Baton[] {
  return batonFiles(workspace).map((file) => {
    const path = join(handoffsDir(workspace), file);
    return parseBaton(file, readFileSync(path, "utf8"), statSync(path).mtimeMs);
  });
}

function readArtifacts(workspace: string, folder: string): ArtifactFile[] {
  return featuresOf(workspace, folder)
    .flatMap((feature) => filesOf(workspace, folder, feature))
    .map(({ path, ...file }) => ({ ...file, text: readFileSync(path, "utf8") }));
}

function unite(parts: { source: TicketSource; list: Source<Ticket[]> }[]): TicketList {
  const united: TicketList = { items: [], unavailable: [] };
  for (const { source, list } of parts) {
    if (list.status === "ok") united.items.push(...list.items);
    else if (list.status === "unavailable") united.unavailable.push({ source, reason: list.reason });
  }
  return united;
}

export function createWorkshopService(options: WorkshopOptions) {
  const { workspace } = options;

  /** An unlabelled session's project is its git root path, which must never reach `.yun/artifacts/` or the panel's sources. */
  const artifactsFolder = (entry: { artifacts?: string } | undefined, project: string): string => {
    if (entry?.artifacts !== undefined) return entry.artifacts;
    if (!project.startsWith("/") || workspace === undefined) return projectName(project);
    return harnessFolder(project, [...new Set([workspace, real(workspace)])]);
  };
  const fetcher: Fetcher = options.fetcher ?? ((url, init) => fetch(url, init));
  const ttl = options.ttlMs ?? 60_000;
  const lockTtl = options.lockTtlMs ?? 10 * 60_000;
  const cache = new Map<string, { until: number; value: Source<unknown> }>();

  /** A failed reload of a `lasting` answer keeps the last ok one, so a gh hiccup never reads as an absence. */
  async function cached<T>(key: string, refresh: boolean, load: () => Promise<T>, lasting?: number): Promise<Source<T>> {
    const hit = cache.get(key);
    if (!refresh && hit && Date.now() < hit.until) return hit.value as Source<T>;
    let value: Source<T>;
    try {
      value = { status: "ok", items: await load() };
      cache.set(key, { until: Date.now() + (lasting ?? ttl), value });
    } catch (error) {
      value = lasting !== undefined && hit?.value.status === "ok" ? (hit.value as Source<T>) : unavailable(error);
      cache.set(key, { until: Date.now() + ttl, value });
    }
    return value;
  }

  const origins = new Map<string, { at: number; url: string | undefined }>();
  async function origin(dir: string, refresh: boolean): Promise<string | undefined> {
    const hit = origins.get(dir);
    if (!refresh && hit && Date.now() - hit.at < ttl) return hit.url;
    const url = await (options.origin ?? gitOrigin)(dir);
    origins.set(dir, { at: Date.now(), url });
    return url;
  }

  const real = (path: string) => {
    try {
      return realpathSync(path);
    } catch {
      return path;
    }
  };

  const commonDir = options.commonDir ?? gitCommonDir;
  function remembered<T>(promise: Promise<T>, forget: () => void): Promise<T> {
    promise.catch(forget);
    return promise;
  }
  let wrapperCommon: Promise<string | undefined> | undefined;
  const verdicts = new Map<string, Promise<boolean>>();

  /** A worktree shares the wrapper's `origin`, so deducing it would show the wrapper's issues and PRs as its own. */
  function wrapperWorktree(dir: string): Promise<boolean> {
    if (workspace === undefined || real(dir) === real(workspace)) return Promise.resolve(false);
    const known = verdicts.get(dir);
    if (known) return known;
    wrapperCommon ??= remembered(commonDir(workspace), () => (wrapperCommon = undefined));
    const verdict = Promise.all([commonDir(dir), wrapperCommon]).then(
      ([own, wrapper]) => own !== undefined && wrapper !== undefined && real(own) === real(wrapper),
    );
    verdicts.set(dir, remembered(verdict, () => verdicts.delete(dir)));
    return verdict;
  }

  async function githubRepo(snapshot: Snapshot, project: string, refresh: boolean): Promise<string | { reason: string } | undefined> {
    const named = snapshot.sheet.get(project)?.repo;
    if (named !== undefined) return named;
    let skipped = false;
    // Only session roots are skipped: a sheet's `path` is chosen, a session root is just where an agent ran.
    const skipRoot = async (root: string) => {
      const wrapped = await wrapperWorktree(root);
      skipped ||= wrapped;
      return wrapped;
    };
    const dir = await repoDir(snapshot, project, { workspace, gitRoot: options.gitRoot, skipRoot });
    // A wrapper worktree is no repo of its own, which is none rather than a lookup that failed.
    if ("reason" in dir) return skipped ? undefined : { reason: dir.reason };
    return parseOrigin((await origin(dir.cwd, refresh)) ?? "");
  }

  function fromRepo<T>(
    repo: string | { reason: string } | undefined,
    key: string,
    refresh: boolean,
    load: (repo: string) => Promise<T>,
  ): Promise<Source<T>> | Source<T> {
    if (repo === undefined) return { status: "none" };
    if (typeof repo !== "string") return { status: "unavailable", reason: repo.reason };
    return cached(`${key}:${repo}`, refresh, () => load(repo));
  }

  const known = new Map<string, { repo: string; pulls: OpenPull[]; hasFragua: boolean }>();
  const acted = new Map<string, number>();
  const actedKey = (repo: string, number: number) => `${repo}#${number}`;

  /** A failed list keeps the last one, or a hiccup of `gh` would empty the queue of PRs. */
  function remember(project: string, repo: unknown, pulls: Source<OpenPull[]>, hasFragua: boolean) {
    if (typeof repo === "string" && pulls.status === "ok") known.set(project, { repo, pulls: pulls.items, hasFragua });
    else if (pulls.status === "none" || (typeof repo === "string" && known.get(project)?.repo !== repo)) known.delete(project);
  }

  async function actionRepo(snapshot: Snapshot, project: string): Promise<{ repo: string } | Extract<ActionResult, { ok: false }>> {
    try {
      const repo = hasWorkshop(snapshot, project) ? await githubRepo(snapshot, project, false) : undefined;
      return typeof repo === "string" ? { repo } : { ok: false, status: 404, error: "no GitHub repo for this project" };
    } catch (error) {
      return { ok: false, status: 502, error: unavailable(error).reason };
    }
  }

  const noWorkspace = { status: "unavailable", reason: "ALDEA_WORKSPACE is not set" } as const;

  function efforts(snapshot: Snapshot, project: string | undefined): Source<Effort[]> {
    if (workspace === undefined) return noWorkspace;
    try {
      const routed = routeBatons(readBatons(workspace), snapshot.village.workshops);
      const batons = project === undefined ? routed.outskirts : (routed.byProject.get(project) ?? []);
      return { status: "ok", items: batons.map(toEffort) };
    } catch (error) {
      return unavailable(error);
    }
  }

  function artifacts(folder: string): { open: Ticket[]; next: NextTicket | undefined } | Error {
    if (workspace === undefined) return new Error(noWorkspace.reason);
    try {
      const { tickets, charted } = parseArtifacts(readArtifacts(workspace, folder));
      return { open: openTickets(tickets), next: nextTakeable(tickets, charted) };
    } catch (error) {
      return error instanceof Error ? error : new Error(String(error));
    }
  }

  const lists = new Map<string, TicketList>();

  async function trackers(snapshot: Snapshot, project: string, refresh: boolean) {
    const repo = await githubRepo(snapshot, project, refresh).catch((error: unknown) => ({ reason: unavailable(error).reason }));
    const team = snapshot.sheet.get(project)?.linear;
    const linear = {
      source: "linear" as const,
      list: team === undefined ? { status: "none" as const } : await cached(`linear:${team}`, refresh, () => fetchOpenIssues(team, options.linearKey, fetcher)),
    };
    const github = {
      source: "github" as const,
      list: await fromRepo(repo, "issues", refresh, async (repo) => {
        if (!options.listIssues) throw new Error("gh is not available");
        return parseIssues(await options.listIssues(repo));
      }),
    };
    lists.set(project, unite([linear, github]));
    return { repo, team, linear, github };
  }

  const service = {
    folder: artifactsFolder,
    runs: createRuns({ workspace, folderOf: artifactsFolder, listOf: (project) => lists.get(project) }),

    async workshop(
      snapshot: Snapshot,
      project: string | undefined,
      refresh: boolean,
    ): Promise<WorkshopPayload | undefined> {
      if (project === undefined) {
        return {
          name: "",
          notebook: { efforts: efforts(snapshot, undefined), next: { status: "none" } },
          tickets: { items: [], unavailable: [] },
          pulls: { status: "none" },
          fragua: false,
        };
      }
      const workshop = snapshot.village.workshops.find((w) => w.project === project);
      if (!workshop) return undefined;
      const entry = snapshot.sheet.get(project);

      const files = artifacts(artifactsFolder(entry, project));
      const next: Source<NextTicket | undefined> =
        files instanceof Error ? unavailable(files) : { status: "ok", items: files.next };

      const { repo, team, linear, github } = await trackers(snapshot, project, refresh);
      const filed = { source: "artifacts" as const, list: files instanceof Error ? unavailable(files) : { status: "ok" as const, items: files.open } };
      const tickets = markAgents(unite([linear, filed, github]), snapshot.board.sessions, project);

      const pulls = await fromRepo(repo, "pulls", refresh, async (repo) => {
        if (!options.listPulls) throw new Error("gh is not available");
        const listed = await options.listPulls(repo);
        const login = options.login && hasReviews(listed) ? await cached("login", false, options.login, LOGIN_TTL_MS) : undefined;
        return parsePulls(listed, login?.status === "ok" ? login.items : undefined);
      });

      // Skipped with no open PRs: without one there is no button to show, so the call would be spent for nothing.
      let fragua = false;
      if (typeof repo === "string" && pulls.status === "ok" && pulls.items.length > 0 && options.lockChecker) {
        const check = options.lockChecker;
        const lock = await cached(`lock:${repo}`, refresh, () => check(repo), lockTtl);
        fragua = lock.status === "ok" && lock.items;
      }
      remember(project, repo, pulls, fragua);

      return {
        project,
        name: workshop.name,
        notebook: {
          efforts: efforts(snapshot, project),
          next,
          lastActivity: lastActivity(snapshot.board, snapshot.sheet, project),
        },
        tickets,
        pulls,
        fragua,
        ...(typeof repo === "string" && { repo }),
        sources: {
          ...(workspace !== undefined && { artifacts: artifactsFolder(entry, project) }),
          ...(typeof repo === "string" && { github: repo }),
          ...(team !== undefined && { linear: team }),
        },
      };
    },

    async tracked(snapshot: Snapshot, project: string, refresh: boolean): Promise<TicketList> {
      const { linear, github } = await trackers(snapshot, project, refresh);
      return unite([linear, github]);
    },

    async repo(snapshot: Snapshot, project: string): Promise<string | undefined> {
      const repo = await githubRepo(snapshot, project, false);
      return typeof repo === "string" ? repo : undefined;
    },

    /**
     * Re-read: the panel's copy can be a minute old, and a merge must not rest on it.
     * The repo is resolved here, never taken from the client.
     */
    async actOnPull(snapshot: Snapshot, project: string, number: number, action: PullAction): Promise<ActionResult> {
      const found = await actionRepo(snapshot, project);
      if (!("repo" in found)) return found;
      const { repo } = found;
      const { listPulls, pullActions, lockChecker } = options;
      if (!listPulls || !pullActions || (action === "fragua" && !lockChecker)) return { ok: false, status: 503, error: "gh is not available" };
      try {
        const pull = parsePulls(await listPulls(repo)).find((p) => p.number === number);
        if (!pull) return { ok: false, status: 404, error: `#${number} is not an open PR` };
        const why = refusal(pull, action);
        if (why) return { ok: false, status: 409, error: why };
        if (action === "fragua" && !(await lockChecker!(repo))) {
          cache.delete(`lock:${repo}`);
          return { ok: false, status: 409, error: `Fragua is not installed on ${repo}: no .fragua/lock` };
        }
        if (action === "merge") await pullActions.merge(repo, number);
        else await pullActions.addLabel(repo, number, FRAGUA_LABEL);
        acted.set(actedKey(repo, number), Date.now());
        return { ok: true };
      } catch (error) {
        return { ok: false, status: 502, error: unavailable(error).reason };
      } finally {
        cache.delete(`pulls:${repo}`);
      }
    },

    async commentOnPull(snapshot: Snapshot, project: string, number: number, text: string): Promise<ActionResult> {
      const found = await actionRepo(snapshot, project);
      if (!("repo" in found)) return found;
      if (!options.pullActions) return { ok: false, status: 503, error: "gh is not available" };
      try {
        await options.pullActions.comment(found.repo, number, text);
        acted.set(actedKey(found.repo, number), Date.now());
        return { ok: true };
      } catch (error) {
        return { ok: false, status: 502, error: unavailable(error).reason };
      }
    },

    /** Never asks GitHub: the page reads the queue every few seconds, so it gets what the plates last read. */
    knownPulls(snapshot: Snapshot): PullSource[] {
      const projects = new Set(snapshot.village.workshops.map((w) => w.project));
      for (const project of known.keys()) if (!projects.has(project)) known.delete(project);
      return [...known].flatMap(([project, { repo, pulls, hasFragua }]) =>
        pulls.map((pull) => {
          const actedAt = acted.get(actedKey(repo, pull.number));
          return { project, hasFragua, pull, ...(actedAt !== undefined && { actedAt }) };
        }),
      );
    },

    /** Reads the panels' cached answers, so the plates and the top bar cost no extra `gh` or Linear calls. */
    async plates(snapshot: Snapshot): Promise<Record<string, PlateFacts>> {
      const payloads = await Promise.all(snapshot.village.workshops.map((w) => service.workshop(snapshot, w.project, false)));
      const plates: Record<string, PlateFacts> = {};
      for (const payload of payloads) {
        if (!payload?.project) continue;
        plates[payload.project] = {
          board: payload.tickets.items.map((t) => t.afk === true),
          pulls:
            payload.pulls.status === "ok" ? payload.pulls.items.map(({ number, checks, draft }) => ({ number, checks, draft })) : [],
        };
      }
      return plates;
    },

    baton(file: string): string | undefined {
      if (workspace === undefined || !batonFiles(workspace).includes(file)) return undefined;
      return readFileSync(join(handoffsDir(workspace), file), "utf8");
    },
  };
  return service;
}
