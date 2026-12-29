import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildVillage, NO_SOURCES } from "../model/village";
import { placesIn } from "./fixtures";
import { createFolders } from "./folders";

const cleanup: (() => void)[] = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
});

test("a submodule, a worktree of a bare repo and one whose clone is gone open where they are", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "aldea-folders-")));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, "app");
  for (const common of ["parent/.git/modules/app", "app.git"]) mkdirSync(join(root, common), { recursive: true });
  mkdirSync(dir);
  const board = { sessions: [{ id: "s", project: "app", dir }] };
  const snapshot = { board, sheet: new Map(), village: buildVillage(board, NO_SOURCES) };
  for (const common of ["parent/.git/modules/app", "app.git", "gone/.git"]) {
    const folders = createFolders(placesIn(root), { gitRoot: async (at) => at, commonDir: async () => join(root, common) });
    expect(await folders.find(snapshot, "app")).toEqual({ dir: { cwd: dir, from: "session" }, lent: false });
  }
});
