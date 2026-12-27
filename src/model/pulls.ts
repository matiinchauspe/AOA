export type ChecksState = "pass" | "fail" | "pending" | "none";

export interface Pull {
  number: number;
  title: string;
  url: string;
  draft: boolean;
  checks: ChecksState;
  fragua: ChecksState;
  labels: string[];
}

export interface Remark {
  by: string;
  mine: boolean;
  text: string;
  at: number;
}

export interface OpenPull extends Pull {
  /** `checks` already says `fail` at the first failure, while others still run. */
  running: boolean;
  body: string;
  remarks: Remark[];
  openedAt?: number;
  updatedAt?: number;
  checkedAt?: number;
}

/** Adding this label is what starts a Fragua run. */
export const FRAGUA_LABEL = "agent:review";

const FAILED = new Set(["FAILURE", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE", "STALE", "ERROR"]);
const PASSED = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);
/** Fragua's workflow is `agent-review`; the check's own name varies with the repo's job label. */
const FRAGUA = /agent[- ]review|fragua/i;

type Entry = Record<string, unknown>;

function entryState(entry: Entry): Exclude<ChecksState, "none"> {
  // A CheckRun reports status and conclusion; a plain commit status reports only state.
  const conclusion = typeof entry.conclusion === "string" ? entry.conclusion : "";
  const state = typeof entry.state === "string" ? entry.state : "";
  const status = typeof entry.status === "string" ? entry.status : state ? "COMPLETED" : "";
  if (status !== "COMPLETED") return "pending";
  const verdict = conclusion || state;
  if (FAILED.has(verdict)) return "fail";
  if (PASSED.has(verdict)) return "pass";
  return "pending";
}

export function summarizeChecks(rollup: unknown): ChecksState {
  if (!Array.isArray(rollup) || rollup.length === 0) return "none";
  const states = rollup.filter((e): e is Entry => typeof e === "object" && e !== null).map(entryState);
  if (states.includes("fail")) return "fail";
  if (states.includes("pending")) return "pending";
  return states.length > 0 ? "pass" : "none";
}

function isFragua(entry: unknown): boolean {
  if (typeof entry !== "object" || entry === null) return false;
  const e = entry as Entry;
  return [e.workflowName, e.name, e.context].some((v) => typeof v === "string" && FRAGUA.test(v));
}

const entries = (list: unknown): Entry[] => (Array.isArray(list) ? list.filter((e): e is Entry => typeof e === "object" && e !== null) : []);

const time = (value: unknown): number | undefined => {
  const at = typeof value === "string" ? Date.parse(value) : Number.NaN;
  // gh writes year 1 for a check that has not finished.
  return at > 0 ? at : undefined;
};

const latest = (times: readonly (number | undefined)[]): number | undefined => {
  const known = times.filter((at) => at !== undefined);
  return known.length > 0 ? Math.max(...known) : undefined;
};

/** Templates and bots leave notes that GitHub hides. */
const shownText = (value: unknown) => (typeof value === "string" ? value.replace(/<!--[\s\S]*?-->/g, "").trim() : "");

/** Only comments come with `viewerDidAuthor`; a review is known as his by his login alone. */
function remarksOf(raw: Entry, login: string | undefined): Remark[] {
  return [...entries(raw.comments), ...entries(raw.reviews)]
    .flatMap((entry) => {
      const at = time(entry.createdAt ?? entry.submittedAt);
      if (at === undefined) return [];
      const by = String((entry.author as Entry | null | undefined)?.login ?? "");
      return [{ by, mine: entry.viewerDidAuthor === true || (by !== "" && by === login), text: shownText(entry.body), at }];
    })
    .sort((a, b) => a.at - b.at);
}

export const hasReviews = (json: unknown) => entries(json).some((raw) => entries(raw.reviews).length > 0);

export function parsePulls(json: unknown, login?: string): OpenPull[] {
  if (!Array.isArray(json)) return [];
  const pulls: OpenPull[] = [];
  for (const raw of json) {
    if (typeof raw !== "object" || raw === null) continue;
    const r = raw as Record<string, unknown>;
    if (typeof r.number !== "number" || typeof r.url !== "string") continue;
    const rollup = Array.isArray(r.statusCheckRollup) ? r.statusCheckRollup : [];
    const labels = Array.isArray(r.labels)
      ? r.labels.flatMap((l) =>
          typeof l === "object" && l !== null && typeof (l as Entry).name === "string"
            ? [(l as Entry).name as string]
            : [],
        )
      : [];
    pulls.push({
      number: r.number,
      title: typeof r.title === "string" ? r.title : "",
      url: r.url,
      draft: r.isDraft === true,
      checks: summarizeChecks(rollup),
      fragua: summarizeChecks(rollup.filter(isFragua)),
      labels,
      running: entries(rollup).some((check) => entryState(check) === "pending"),
      body: shownText(r.body),
      remarks: remarksOf(r, login),
      openedAt: time(r.createdAt),
      updatedAt: time(r.updatedAt),
      checkedAt: latest(entries(rollup).flatMap((check) => [time(check.startedAt), time(check.completedAt)])),
    });
  }
  return pulls.sort((a, b) => b.number - a.number);
}

const OWN_TRACE_MS = 60_000;

/** `actedAt` is when he last acted on it from the village, which GitHub's list may not show yet. */
export function lastMoves(pull: OpenPull, actedAt?: number): { moved?: number; his?: number } {
  const his = latest([actedAt, ...pull.remarks.filter((r) => r.mine).map((r) => r.at)]);
  // GitHub moves `updatedAt` for a push, which it reports nowhere else here, but for his own comment or label too.
  const updated = his !== undefined && pull.updatedAt !== undefined && pull.updatedAt <= his + OWN_TRACE_MS ? undefined : pull.updatedAt;
  const moved = latest([updated, pull.openedAt, pull.checkedAt, ...pull.remarks.filter((r) => !r.mine).map((r) => r.at)]);
  return { ...(moved !== undefined && { moved }), ...(his !== undefined && { his }) };
}

export type PullAction = "fragua" | "merge";

function mergeRefusal(pull: Pick<Pull, "draft" | "checks">): string | undefined {
  if (pull.draft) return "the PR is a draft";
  if (pull.checks !== "pass") return `checks are ${pull.checks}`;
  return undefined;
}

export function isReady(pull: Pick<Pull, "draft" | "checks">): boolean {
  return mergeRefusal(pull) === undefined;
}

export function refusal(pull: Pull, action: PullAction): string | undefined {
  if (action === "merge") return mergeRefusal(pull);
  // GitHub fires no event for a label that is already there, so adding it again would silently do nothing.
  return pull.labels.includes(FRAGUA_LABEL) ? `${FRAGUA_LABEL} is already on the PR` : undefined;
}
