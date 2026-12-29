import { readFileSync, statSync } from "node:fs";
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
import { createFolders, type Folders } from "./folders";
import { isDir, type Places } from "./places";
import { createRuns } from "./runs";
import { hasWorkshop } from "./shell";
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
  onlyListed?: boolean;
}

export interface WorkshopOptions {
  places?: Places;
  linearKey?: string;
  fetcher?: Fetcher;
  listPulls?: PullLister;
  login?(): Promise<string>;
  listIssues?: IssueLister;
  lockChecker?: LockChecker;
  pullActions?: PullActions;
  folders?: Folders;
  origin?(dir: string): Promise<string | undefined>;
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

function readBatons(yunque: string): Baton[] {
  return batonFiles(yunque).map((file) => {
    const path = join(handoffsDir(yunque), file);
    return parseBaton(file, readFileSync(path, "utf8"), statSync(path).mtimeMs);
  });
}

function readArtifacts(yunque: string, folder: string): ArtifactFile[] {
  return featuresOf(yunque, folder)
    .flatMap((feature) => filesOf(yunque, folder, feature))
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
  const { places = {}, folders = createFolders(places) } = options;
  const { yunque } = places;

  /** The project of a session outside every known place is a path, which must never be joined under the artifacts. */
  const artifactsFolder = (sheet: Sheet, project: string): string => {
    const name = projectName(project);
    return (sheet.get(project) ?? sheet.get(name))?.artifacts ?? name;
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

  async function githubRepo(snapshot: Snapshot, project: string, refresh: boolean): Promise<string | { reason: string } | undefined> {
    const named = snapshot.sheet.get(project)?.repo;
    if (named !== undefined) return named;
    const { dir, lent } = await folders.find(snapshot, project);
    // A lent worktree is no repo of its own, which is none rather than a lookup that failed.
    if (lent) return undefined;
    if ("reason" in dir) return { reason: dir.reason };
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

  const noYunque = { status: "unavailable", reason: "Yunque's home (YUN_HOME) is not there" } as const;
  const hasYunque = (home: string | undefined): home is string => home !== undefined && isDir(home);

  function efforts(snapshot: Snapshot, project: string | undefined): Source<Effort[]> {
    if (!hasYunque(yunque)) return noYunque;
    try {
      const routed = routeBatons(readBatons(yunque), snapshot.village.workshops);
      const batons = project === undefined ? routed.outskirts : (routed.byProject.get(project) ?? []);
      return { status: "ok", items: batons.map(toEffort) };
    } catch (error) {
      return unavailable(error);
    }
  }

  function artifacts(folder: string): { open: Ticket[]; next: NextTicket | undefined } | Error {
    if (!hasYunque(yunque)) return new Error(noYunque.reason);
    try {
      const { tickets, charted } = parseArtifacts(readArtifacts(yunque, folder));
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
    runs: createRuns({ yunque, folderOf: artifactsFolder, listOf: (project) => lists.get(project) }),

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

      const files = artifacts(artifactsFolder(snapshot.sheet, project));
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
          ...(hasYunque(yunque) && { artifacts: artifactsFolder(snapshot.sheet, project) }),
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
        if (action !== "fragua") await pullActions.merge(repo, number, action === "bypass");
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
            payload.pulls.status === "ok" ? payload.pulls.items.map(({ number, checks, draft, hold }) => ({ number, checks, draft, ...(hold !== undefined && { hold }) })) : [],
        };
      }
      return plates;
    },

    baton(file: string): string | undefined {
      if (yunque === undefined || !batonFiles(yunque).includes(file)) return undefined;
      return readFileSync(join(handoffsDir(yunque), file), "utf8");
    },
  };
  return service;
}
