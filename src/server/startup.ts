import type { Places } from "./places";

export function startupNotes(env: Record<string, string | undefined>, { yunque, projects }: Places, isDir: (path: string) => boolean): string[] {
  const notes: string[] = [];
  if (env.ALDEA_WORKSPACE) notes.push("ALDEA_WORKSPACE is no longer read: set ALDEA_PROJECTS to the folder with your clones, and YUN_HOME if Yunque's home is not ~/.yun.");
  if (projects === undefined || !isDir(projects))
    notes.push(`${projects === undefined ? "ALDEA_PROJECTS is not set" : `ALDEA_PROJECTS names ${projects}, which is not there`}: a project needs its \`path\` in workshops.toml to have a terminal, its GitHub or a new agent.`);
  if (yunque === undefined || !isDir(yunque)) notes.push(`Yunque's home is not at ${yunque} (YUN_HOME): there are no artifact tickets, batons or ideas.`);
  return notes;
}
