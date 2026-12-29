import { resolve } from "node:path";
import { heldBases, isUnsettled } from "../model/pulls";

const QUERY = `query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) { defaultBranchRef { target { ... on Commit { history { totalCount } } } } }
}`;

/** `gh ... --jq` prints the bare count; anything else (an error body, an empty repo's `null`) is no count. */
export function parseCommitCount(stdout: string): number | undefined {
  const text = stdout.trim();
  if (!/^\d+$/.test(text)) return undefined;
  return Number(text);
}

export type CommitCounter = (repo: string) => Promise<number | undefined>;

export const ghCommitCount: CommitCounter = async (repo) => {
  const [owner, name] = repo.split("/");
  try {
    const proc = Bun.spawn(
      ["gh", "api", "graphql", "-f", `query=${QUERY}`, "-f", `owner=${owner}`, "-f", `name=${name}`, "--jq", ".data.repository.defaultBranchRef.target.history.totalCount"],
      { stdout: "pipe", stderr: "ignore", timeout: 20_000 },
    );
    const out = await new Response(proc.stdout).text();
    return (await proc.exited) === 0 ? parseCommitCount(out) : undefined;
  } catch {
    return undefined;
  }
};

/** Reads a `{ "owner/name": count }` file on every call, so a preview can serve mixed tiers and grow one by editing it. */
export function fileCommitCount(path: string): CommitCounter {
  return async (repo) => {
    try {
      const count = JSON.parse(await Bun.file(path).text())[repo];
      return typeof count === "number" ? count : undefined;
    } catch {
      return undefined;
    }
  };
}

/** Throws a short reason on failure, so the panel can say why the PRs are unavailable. */
export type PullLister = (repo: string) => Promise<unknown>;

async function gh(args: string[], bin = "gh"): Promise<string> {
  let proc: ReturnType<typeof Bun.spawn>;
  try {
    proc = Bun.spawn([bin, ...args], { stdout: "pipe", stderr: "pipe", timeout: 20_000 });
  } catch {
    throw new Error("gh is not installed");
  }
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout as ReadableStream).text(),
    new Response(proc.stderr as ReadableStream).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(err.trim().split("\n")[0] || `gh exited ${code}`);
  return out;
}

/** Asked twice at most: the first question is what makes GitHub work the answer out. */
export const settled = (list: PullLister, waitMs = 2_000): PullLister => async (repo) => {
  const listed = await list(repo);
  if (!isUnsettled(listed)) return listed;
  await Bun.sleep(waitMs);
  return list(repo);
};

/** Whether the human may merge past every rule on a branch: GitHub's own answer for a PR leaves rulesets out. */
export type BypassChecker = (repo: string, base: string) => Promise<boolean>;

export const rulesBypass = (bin: string): BypassChecker => async (repo, base) => {
  const read = async (path: string, pick: string) => JSON.parse(await gh(["api", `repos/${repo}/${path}`, "--jq", pick], bin)) as unknown;
  const rulesets = (await read(`rules/branches/${encodeURIComponent(base)}`, "[.[].ruleset_id] | unique")) as number[];
  const answers = await Promise.all(rulesets.map((id) => read(`rulesets/${id}`, ".current_user_can_bypass | tojson")));
  return answers.length > 0 && answers.every((answer) => answer === "always" || answer === "pull_requests_only");
};

/** Asked apart from the list, and only for the branches a held PR goes to. */
export const withBypass = (list: PullLister, mayBypass: BypassChecker): PullLister => async (repo) => {
  const listed = await list(repo);
  const bases = heldBases(listed);
  if (!Array.isArray(listed) || bases.length === 0) return listed;
  const asked = await Promise.all(bases.map(async (base) => ((await mayBypass(repo, base).catch(() => false)) ? [base] : [])));
  const open = new Set(asked.flat());
  return listed.map((pull) => (open.has(pull?.baseRefName) ? { ...pull, mayBypass: true } : pull));
};

const listPulls = settled(async (repo) =>
  JSON.parse(
    await gh(["pr", "list", "--repo", repo, "--state", "open", "--limit", "50", "--json", "number,title,url,isDraft,labels,statusCheckRollup,body,createdAt,updatedAt,comments,reviews,mergeable,mergeStateStatus,reviewDecision,baseRefName"]),
  ) as unknown,
);

export const ghPulls = withBypass(listPulls, rulesBypass("gh"));

export const ghLogin = async () => (await gh(["api", "user", "--jq", ".login"])).trim();

/** Throws on anything but a clean found or not-found, so a failed check is never read as "not installed". */
export type LockChecker = (repo: string) => Promise<boolean>;

/** Injectable because Bun resolves `gh` against the PATH it started with, so a test cannot swap it. */
export const fraguaLock = (bin: string): LockChecker => async (repo) => {
  try {
    await gh(["api", `repos/${repo}/contents/.fragua/lock`], bin);
    return true;
  } catch (error) {
    if (error instanceof Error && /HTTP 404/.test(error.message)) return false;
    throw error;
  }
};

export const ghFraguaLock = fraguaLock("gh");

export type IssueLister = PullLister;

export const ghIssues: IssueLister = async (repo) =>
  JSON.parse(await gh(["issue", "list", "--repo", repo, "--state", "open", "--limit", "50", "--json", "number,title,url"])) as unknown;

/** Throws on anything but a clean none, so a git hiccup never reads as no repo. */
async function gitAnswer(dir: string, args: string[], none?: RegExp): Promise<string | undefined> {
  const proc = Bun.spawn(["git", "-C", dir, ...args], { stdout: "pipe", stderr: "pipe", timeout: 20_000 });
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  if (code === 0) return out.trim();
  if (none?.test(err) || /not a git repository/.test(err)) return undefined;
  throw new Error(err.trim().split("\n")[0] || `git exited ${code}`);
}

export const gitOrigin = (dir: string) => gitAnswer(dir, ["remote", "get-url", "origin"], /No such remote/);

export const gitRoot = (dir: string) => gitAnswer(dir, ["rev-parse", "--show-toplevel"]);

/**
 * Shared by a repo and its worktrees, never by a clone. Git answers it relative to `dir` unless told
 * `--path-format=absolute`, which needs git 2.31.
 */
export async function gitCommonDir(dir: string): Promise<string | undefined> {
  const answer = await gitAnswer(dir, ["rev-parse", "--git-common-dir"]);
  return answer === undefined ? undefined : resolve(dir, answer);
}

export interface PullActions {
  addLabel(repo: string, number: number, label: string): Promise<void>;
  merge(repo: string, number: number, bypass: boolean): Promise<void>;
  comment(repo: string, number: number, text: string): Promise<void>;
}

export const pullActions = (bin: string): PullActions => ({
  async addLabel(repo, number, label) {
    await gh(["pr", "edit", String(number), "--repo", repo, "--add-label", label], bin);
  },
  async merge(repo, number, bypass) {
    // gh refuses to merge without a method when it has no terminal to ask on.
    await gh(["pr", "merge", String(number), "--repo", repo, "--merge", ...(bypass ? ["--admin"] : [])], bin);
  },
  async comment(repo, number, text) {
    await gh(["pr", "comment", String(number), "--repo", repo, "--body", text], bin);
  },
});

export const ghPullActions = pullActions("gh");
