import { afterEach, describe, expect, test } from "bun:test";
import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fraguaLock, gitCommonDir, gitOrigin, gitRoot, pullActions, parseCommitCount, rulesBypass, settled, withBypass } from "./github";

test("reads the bare count gh prints, and nothing else", () => {
  expect(parseCommitCount("1234\n")).toBe(1234);
  expect(parseCommitCount("null\n")).toBeUndefined();
  expect(parseCommitCount("")).toBeUndefined();
  expect(parseCommitCount('{"message":"Not Found"}')).toBeUndefined();
});

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

function fakeGh(exit: number, stderr = "") {
  const dir = mkdtempSync(join(tmpdir(), "aldea-gh-"));
  dirs.push(dir);
  const log = join(dir, "calls");
  const bin = join(dir, "gh");
  writeFileSync(bin, `#!/bin/sh\necho "$@" >> '${log}'\necho '${stderr}' >&2\nexit ${exit}\n`);
  chmodSync(bin, 0o755);
  return { bin, calls: () => readFileSync(log, "utf8").trim().split("\n") };
}

test("the label, the merge and the comment go to the PR of the named repo, and nothing else", async () => {
  const { bin, calls } = fakeGh(0);
  const actions = pullActions(bin);
  await actions.addLabel("me/yunque", 7, "agent:review");
  await actions.merge("me/yunque", 7, false);
  await actions.merge("me/yunque", 8, true);
  await actions.comment("me/yunque", 7, "--looks good");
  expect(calls()).toEqual([
    "pr edit 7 --repo me/yunque --add-label agent:review",
    "pr merge 7 --repo me/yunque --merge",
    "pr merge 8 --repo me/yunque --merge --admin",
    "pr comment 7 --repo me/yunque --body --looks good",
  ]);
});

test("a failing gh throws its first stderr line", async () => {
  const { bin } = fakeGh(1, "GraphQL: not allowed\nsecond line");
  await expect(pullActions(bin).merge("me/yunque", 7, false)).rejects.toThrow("GraphQL: not allowed");
});

test("the lock is read from the default branch's contents, found or not", async () => {
  const found = fakeGh(0);
  expect(await fraguaLock(found.bin)("me/yunque")).toBe(true);
  expect(found.calls()).toEqual(["api repos/me/yunque/contents/.fragua/lock"]);
  expect(await fraguaLock(fakeGh(1, "gh: Not Found (HTTP 404)").bin)("me/other")).toBe(false);
});

test("a lock check that fails for another reason throws instead of reading as not installed", async () => {
  await expect(fraguaLock(fakeGh(1, "gh: Bad credentials (HTTP 401)").bin)("me/yunque")).rejects.toThrow("HTTP 401");
});

test("the rules of a branch are his to skip only when every ruleset on it lets him", async () => {
  const may = (...answers: string[]) => {
    const { bin } = fakeGh(0);
    const cases = answers.map((answer, id) => `*rulesets/${id}*) echo '"${answer}"';;`).join("\n");
    writeFileSync(bin, `#!/bin/sh\ncase "$*" in\n*rules/branches/main*) echo '[${answers.map((_, id) => id)}]';;\n${cases}\nesac\n`);
    return rulesBypass(bin)("me/app", "main");
  };
  expect(await may("pull_requests_only", "always")).toBe(true);
  expect(await may("pull_requests_only", "never")).toBe(false);
  expect(await may()).toBe(false);
});

describe("the list of pull requests", () => {
  const listing = (...states: string[]) => {
    let asked = 0;
    const list = settled(async () => [{ number: 1, mergeStateStatus: states[asked++] }], 0);
    return { list, asked: () => asked };
  };

  test("is read again, once, while GitHub is working out a merge", async () => {
    const soon = listing("UNKNOWN", "CLEAN");
    expect(await soon.list("me/app")).toEqual([{ number: 1, mergeStateStatus: "CLEAN" }]);
    const slow = listing("UNKNOWN", "UNKNOWN", "CLEAN");
    expect(await slow.list("me/app")).toEqual([{ number: 1, mergeStateStatus: "UNKNOWN" }]);
    expect(slow.asked()).toBe(2);
  });

  test("says which held ones he may merge anyway, and asks only about their branches", async () => {
    const asked: string[] = [];
    const may = async (repo: string, base: string) => (asked.push(`${repo} ${base}`), base === "main");
    const held = [1, 2, 3].map((number) => ({ number, mergeStateStatus: "BLOCKED", baseRefName: number === 3 ? "release" : "main" }));
    const [one, two, three] = held;
    expect(await withBypass(async () => held, may)("me/app")).toEqual([{ ...one, mayBypass: true }, { ...two, mayBypass: true }, three]);
    const free = [{ number: 2, mergeStateStatus: "CLEAN", baseRefName: "main" }];
    expect(await withBypass(async () => free, may)("me/free")).toEqual(free);
    expect(asked).toEqual(["me/app main", "me/app release"]);
    expect(await withBypass(async () => held, () => Promise.reject(new Error("HTTP 502")))("me/app")).toEqual(held);
  });

  test("is read once when every answer is in", async () => {
    const known = listing("BLOCKED");
    await known.list("me/app");
    expect(known.asked()).toBe(1);
  });
});

describe("reading a checkout", () => {
  const git = (dir: string, ...args: string[]) =>
    Bun.spawnSync(["git", "-C", dir, "-c", "user.email=t@t", "-c", "user.name=t", ...args]);
  function checkout() {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "aldea-git-")));
    dirs.push(dir);
    git(dir, "init", "-q");
    git(dir, "commit", "--allow-empty", "-q", "-m", "init");
    return dir;
  }

  test("an origin is its url, and a repo without one or a folder that is no repo is cleanly none", async () => {
    const dir = checkout();
    expect(await gitOrigin(dir)).toBeUndefined();
    git(dir, "remote", "add", "origin", "git@example.com:me/app.git");
    expect(await gitOrigin(dir)).toBe("git@example.com:me/app.git");
    const plain = mkdtempSync(join(tmpdir(), "aldea-plain-"));
    dirs.push(plain);
    expect(await gitOrigin(plain)).toBeUndefined();
  });

  test("a worktree shares its repo's common dir, and a clone has its own", async () => {
    const dir = checkout();
    const worktree = join(realpathSync(mkdtempSync(join(tmpdir(), "aldea-wt-"))), "wt");
    dirs.push(join(worktree, ".."));
    git(dir, "worktree", "add", "-q", "-b", "wt", worktree);
    const clone = join(realpathSync(mkdtempSync(join(tmpdir(), "aldea-clone-"))), "c");
    dirs.push(join(clone, ".."));
    Bun.spawnSync(["git", "clone", "-q", dir, clone]);
    expect(await gitCommonDir(worktree)).toBe(await gitCommonDir(dir));
    expect(await gitCommonDir(clone)).not.toBe(await gitCommonDir(dir));
    const plain = mkdtempSync(join(tmpdir(), "aldea-plain-"));
    dirs.push(plain);
    expect(await gitCommonDir(plain)).toBeUndefined();
  });

  test("a common dir is absolute, asked from the repo or from deep inside it", async () => {
    const dir = checkout();
    mkdirSync(join(dir, "src", "deep"), { recursive: true });
    expect(await gitCommonDir(dir)).toBe(join(dir, ".git"));
    expect(await gitCommonDir(join(dir, "src", "deep"))).toBe(join(dir, ".git"));
  });

  test("a root is the checkout's top, none outside a repo, and a git failure throws", async () => {
    const dir = checkout();
    mkdirSync(join(dir, "src"));
    expect(await gitRoot(join(dir, "src"))).toBe(dir);
    const plain = mkdtempSync(join(tmpdir(), "aldea-plain-"));
    dirs.push(plain);
    expect(await gitRoot(plain)).toBeUndefined();
    appendFileSync(join(dir, ".git", "config"), "[[[broken\n");
    await expect(gitRoot(dir)).rejects.toThrow("bad config");
  });
});
