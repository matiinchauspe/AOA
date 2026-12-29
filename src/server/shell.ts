import { shellName, type ShellDir } from "../model/shell";
import type { TerminalHost, TerminalWindow } from "../terminal/host";
import type { Folders } from "./folders";
import type { Snapshot } from "./workshop";

export type OpenShell =
  | { ok: true; window: TerminalWindow }
  | { ok: false; status: 404; error: string }
  | { ok: false; status: 409; reason: "no-repo" }
  | { ok: false; status: 502; error: string };

export const hasWorkshop = ({ village }: Snapshot, project: string) => village.workshops.some((w) => w.project === project);

export function createShells(terminals: TerminalHost, folders: Folders) {
  const resolve = async (snapshot: Snapshot, project: string): Promise<ShellDir | undefined> => (hasWorkshop(snapshot, project) ? (await folders.find(snapshot, project)).dir : undefined);

  return {
    resolve,

    /** Resolved again here, never taken from the client, so a shell only ever opens where the village can place it. */
    async open(snapshot: Snapshot, project: string): Promise<OpenShell> {
      try {
        const dir = await resolve(snapshot, project);
        if (dir === undefined) return { ok: false, status: 404, error: "No such workshop" };
        if ("reason" in dir) return { ok: false, status: 409, reason: dir.reason };
        return { ok: true, window: await terminals.open({ name: shellName(project), cwd: dir.cwd, reuse: true }) };
      } catch (error) {
        return { ok: false, status: 502, error: error instanceof Error ? error.message : String(error) };
      }
    },
  };
}
