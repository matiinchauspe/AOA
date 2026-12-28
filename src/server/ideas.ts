import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ideaItem, ideaRef, ideasIn, withIdea, withoutIdea, withState, type Idea, type IdeaState } from "../model/ideas";
import type { IdeaItem } from "../model/queue";

/** Refuses what is not UTF-8: writing it back would lose what he wrote. */
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

const today = () => new Date().toLocaleDateString("sv");

/** The name comes from outside and ends up in a path. */
export const canHoldIdeas = (project: string) => !/^\.|[/\\\0]/.test(project);

export function createIdeas(workspace: string) {
  const folder = join(workspace, ".yun", "ideas");
  const pathOf = (project: string) => join(folder, `${project}.md`);
  const read = (path: string) => (existsSync(path) ? decoder.decode(readFileSync(path)) : "");

  /** He edits these files too, so what he saves while this writes is read again, not written over. */
  function rewrite(project: string, change: (file: string) => string | undefined): boolean {
    mkdirSync(folder, { recursive: true });
    const path = pathOf(project);
    const target = existsSync(path) ? realpathSync(path) : path;
    const temporary = join(dirname(target), `.${project}.${crypto.randomUUID()}.tmp`);
    try {
      for (;;) {
        const file = read(target);
        const next = change(file);
        if (next === undefined) return false;
        writeFileSync(temporary, next);
        if (read(target) !== file) continue;
        renameSync(temporary, target);
        return true;
      }
    } finally {
      rmSync(temporary, { force: true });
    }
  }

  const openIn = (file: string, id: string): Idea | undefined => ideasIn(file).find((idea) => idea.id === id && idea.state === "open");

  function changeOpen(ref: string, change: (file: string, id: string) => string | undefined): boolean {
    const { project, id } = ideaRef.parse(ref);
    return canHoldIdeas(project) && existsSync(pathOf(project)) && rewrite(project, (file) => (openIn(file, id) ? change(file, id) : undefined));
  }

  return {
    note(project: string, text: string): IdeaItem["id"] {
      let id = "";
      rewrite(project, (file) => {
        const noted = withIdea(file, project, text, today());
        id = noted.id;
        return noted.file;
      });
      return ideaRef.of(project, id);
    },
    undo: (ref: string) => changeOpen(ref, withoutIdea),
    mark: (ref: string, state: IdeaState) => changeOpen(ref, (file, id) => withState(file, id, state)),
    items(): IdeaItem[] {
      if (!existsSync(folder)) return [];
      return readdirSync(folder)
        .filter((name) => name.endsWith(".md") && !name.startsWith("."))
        .toSorted()
        .flatMap((name) => {
          const project = name.slice(0, -".md".length);
          try {
            return ideasIn(read(join(folder, name))).flatMap((idea, place) => (idea.state === "open" ? [ideaItem(project, idea, place)] : []));
          } catch {
            return [];
          }
        });
    },
  };
}
