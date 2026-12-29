import { describe, expect, test } from "bun:test";
import { canBypass, isReady, lastMoves, mergeBlock, parsePulls, refusal, summarizeChecks, type MergeBlock, type Pull } from "./pulls";

const run = (status: string, conclusion: string, extra: Record<string, unknown> = {}) => ({
  __typename: "CheckRun",
  status,
  conclusion,
  ...extra,
});

describe("summarizeChecks", () => {
  test("no checks is none", () => {
    expect(summarizeChecks([])).toBe("none");
    expect(summarizeChecks(undefined)).toBe("none");
  });

  test("all green is pass, skipped and neutral included", () => {
    expect(
      summarizeChecks([run("COMPLETED", "SUCCESS"), run("COMPLETED", "SKIPPED"), run("COMPLETED", "NEUTRAL")]),
    ).toBe("pass");
  });

  test("a run still going is pending", () => {
    expect(summarizeChecks([run("COMPLETED", "SUCCESS"), run("IN_PROGRESS", "")])).toBe("pending");
    expect(summarizeChecks([run("QUEUED", "")])).toBe("pending");
  });

  test("a failure beats pending and pass", () => {
    expect(summarizeChecks([run("COMPLETED", "SUCCESS"), run("IN_PROGRESS", ""), run("COMPLETED", "FAILURE")])).toBe(
      "fail",
    );
    expect(summarizeChecks([run("COMPLETED", "CANCELLED")])).toBe("fail");
  });

  test("a legacy commit status reads by its state", () => {
    expect(summarizeChecks([{ __typename: "StatusContext", state: "SUCCESS" }])).toBe("pass");
    expect(summarizeChecks([{ __typename: "StatusContext", state: "PENDING" }])).toBe("pending");
    expect(summarizeChecks([{ __typename: "StatusContext", state: "FAILURE" }])).toBe("fail");
  });
});

describe("parsePulls", () => {
  const json = [
    {
      number: 3,
      title: "Old",
      url: "u3",
      isDraft: false,
      labels: [],
      statusCheckRollup: [run("COMPLETED", "SUCCESS", { workflowName: "ci" })],
    },
    {
      number: 7,
      title: "New",
      url: "u7",
      isDraft: true,
      labels: [{ name: "agent:review" }],
      statusCheckRollup: [
        run("COMPLETED", "SUCCESS", { workflowName: "ci" }),
        run("IN_PROGRESS", "", { workflowName: "agent-review" }),
      ],
    },
    { title: "no number" },
  ];

  test("lists newest first, with overall checks and the Fragua run apart", () => {
    const pulls = parsePulls(json);
    expect(pulls.map((p) => p.number)).toEqual([7, 3]);
    expect(pulls[0]).toMatchObject({ checks: "pending", fragua: "pending", draft: true, labels: ["agent:review"] });
    expect(pulls[1]).toMatchObject({ checks: "pass", fragua: "none" });
  });

  test("anything that is not a list is no pulls", () => {
    expect(parsePulls({ message: "Not Found" })).toEqual([]);
  });
});

describe("refusal", () => {
  const pull = (over: Partial<Pull>): Pull => ({
    number: 1,
    title: "t",
    url: "u",
    draft: false,
    checks: "pass",
    fragua: "none",
    labels: [],
    ...over,
  });

  test("a merge needs every check green and a PR that is not a draft", () => {
    expect(refusal(pull({}), "merge")).toBeUndefined();
    for (const checks of ["pending", "fail", "none"] as const) {
      expect(refusal(pull({ checks }), "merge")).toBe(`checks are ${checks}`);
    }
    expect(refusal(pull({ draft: true }), "merge")).toBe("the PR is a draft");
  });

  test("a merge GitHub would refuse is refused here, with what it lacks", () => {
    const listed = (state: object) => parsePulls([{ number: 1, url: "u", statusCheckRollup: [{ status: "COMPLETED", conclusion: "SUCCESS" }], ...state }])[0]!;
    const cases: [object, MergeBlock | undefined][] = [
      [{ mergeStateStatus: "CLEAN", mergeable: "MERGEABLE" }, undefined],
      [{ mergeStateStatus: "HAS_HOOKS" }, undefined],
      [{ mergeStateStatus: "UNSTABLE" }, undefined],
      [{ mergeStateStatus: "BLOCKED", reviewDecision: "REVIEW_REQUIRED" }, "review"],
      [{ mergeStateStatus: "BLOCKED", reviewDecision: "CHANGES_REQUESTED" }, "changes"],
      [{ mergeStateStatus: "BLOCKED", reviewDecision: "APPROVED" }, "rules"],
      [{ mergeStateStatus: "DIRTY", mergeable: "CONFLICTING", reviewDecision: "REVIEW_REQUIRED" }, "conflicts"],
      [{ mergeStateStatus: "BEHIND" }, "behind"],
      [{ mergeStateStatus: "UNKNOWN", mergeable: "UNKNOWN" }, "checking"],
    ];
    for (const [state, block] of cases) {
      expect([state, mergeBlock(listed(state))]).toEqual([state, block]);
      expect(isReady(listed(state))).toBe(block === undefined);
    }
    expect(refusal(listed({ mergeStateStatus: "BLOCKED", reviewDecision: "REVIEW_REQUIRED" }), "merge")).toBe("the PR needs an approving review");
  });

  test("only a missing approval is merged past, and only by whom GitHub lets", () => {
    const allowed = { hold: "review", bypass: true } as const;
    expect(refusal(pull(allowed), "bypass")).toBeUndefined();
    expect(refusal(pull(allowed), "merge")).toBe("the PR needs an approving review");
    expect(isReady(pull(allowed))).toBe(false);
    for (const over of [{ hold: "review" }, { ...allowed, checks: "fail" }, { ...allowed, checks: "pending" }, { ...allowed, draft: true }, { ...allowed, hold: "changes" }, { ...allowed, hold: "conflicts" }, { ...allowed, hold: "rules" }] as const) {
      expect([over, canBypass(pull(over))]).toEqual([over, false]);
      expect(refusal(pull(over), "bypass")).toBeDefined();
    }
  });

  test("sending to Fragua is refused only when the label is already there, and ignores the checks", () => {
    expect(refusal(pull({ checks: "fail" }), "fragua")).toBeUndefined();
    expect(refusal(pull({ labels: ["agent:review"] }), "fragua")).toBe("agent:review is already on the PR");
  });
});

describe("what moved a PR, and who", () => {
  const at = (minute: number) => Date.UTC(2026, 11, 27, 12, minute);
  const iso = (minute: number) => new Date(at(minute)).toISOString();
  const comment = (minute: number, mine: boolean, body = "hey") => ({ author: { login: mine ? "mati" : "ana" }, viewerDidAuthor: mine, body, createdAt: iso(minute) });
  const review = (minute: number, login: string, body = "") => ({ author: { login }, body, submittedAt: iso(minute) });
  const one = (more: object, login?: string) => parsePulls([{ number: 1, url: "u", createdAt: iso(0), updatedAt: iso(0), ...more }], login)[0]!;

  test("opening it, a push, someone else's word and a check's change are movement", () => {
    expect(lastMoves(one({})).moved).toBe(at(0));
    expect(lastMoves(one({ updatedAt: iso(9) })).moved).toBe(at(9));
    expect(lastMoves(one({ comments: [comment(5, false)] })).moved).toBe(at(5));
    expect(lastMoves(one({ reviews: [review(6, "ana")] }, "mati")).moved).toBe(at(6));
    expect(lastMoves(one({ statusCheckRollup: [run("COMPLETED", "SUCCESS", { startedAt: iso(3), completedAt: iso(7) })] })).moved).toBe(at(7));
    expect(lastMoves(one({ statusCheckRollup: [run("IN_PROGRESS", "", { startedAt: iso(3), completedAt: "0001-01-01T00:00:00Z" })] })).moved).toBe(at(3));
  });

  test("his own comment or review is not, though GitHub marks the PR as updated by it", () => {
    const commented = one({ comments: [comment(5, false), comment(20, true)], updatedAt: new Date(at(20) + 2_000).toISOString() });
    expect(lastMoves(commented)).toEqual({ moved: at(5), his: at(20) });
    expect(lastMoves(one({ reviews: [review(20, "mati", "nit")], updatedAt: iso(20) }, "mati"))).toEqual({ moved: at(0), his: at(20) });
  });

  test("nor is what he did from the village, until something else happens", () => {
    expect(lastMoves(one({ updatedAt: iso(30) }), at(30))).toEqual({ moved: at(0), his: at(30) });
    expect(lastMoves(one({ updatedAt: iso(40) }), at(30))).toEqual({ moved: at(40), his: at(30) });
  });

  test("a review he has not sent yet is nothing", () => {
    expect(lastMoves(one({ reviews: [{ author: { login: "mati" }, body: "", submittedAt: null }] }, "mati"))).toEqual({ moved: at(0) });
  });

  test("one failed check does not mean the rest have finished", () => {
    expect(one({ statusCheckRollup: [run("COMPLETED", "FAILURE"), run("IN_PROGRESS", "")] })).toMatchObject({ checks: "fail", running: true });
    expect(one({ statusCheckRollup: [run("COMPLETED", "FAILURE")] }).running).toBe(false);
  });

  test("a description reads without the hidden notes of its template", () => {
    expect(one({ body: "<!-- fill me -->\nAdds the queue.\r\n" }).body).toBe("Adds the queue.");
  });
});
