import { createHash } from "node:crypto";
import { appendFileSync, readFileSync, statSync } from "node:fs";
import type { BoardSession } from "../model/board";
import type { EndedRun } from "../model/memory";
import type { RunSource } from "../model/queue";
import { answerEntry, logOf, readLog } from "../model/runs";
import type { Sheet } from "../model/sheet";
import { parseFileTicket, ticketId, type FileTicket, type TicketList } from "../model/tickets";
import { sheetKey } from "../model/village";
import { artifactFolders, featuresOf, filesOf, type ArtifactPath } from "./artifacts";
import type { ActionResult, Snapshot } from "./workshop";

export interface RunsOptions {
  workspace?: string;
  folderOf(entry: { artifacts?: string } | undefined, project: string): string;
  /** The last list read for a project, since a tracker's ticket has no file to look at. */
  listOf(project: string): TicketList | undefined;
}

interface Read {
  ticket?: FileTicket;
  log: NonNullable<RunSource["log"]>;
}

const FILE_TICKET = /^([^/]+)\/D?\d+$/;

const stampOf = (text: string) => createHash("sha1").update(logOf(text)).digest("hex");

const localDay = (at: Date) => [at.getFullYear(), at.getMonth() + 1, at.getDate()].map((n) => String(n).padStart(2, "0")).join("-");

export function createRuns({ workspace, folderOf, listOf }: RunsOptions) {
  const cache = new Map<string, { mtimeMs: number; size: number; read: Read }>();

  /** The queue is read every few seconds, over hundreds of files that rarely change. */
  function read(file: ArtifactPath): Read {
    const { mtimeMs, size } = statSync(file.path);
    const hit = cache.get(file.path);
    if (hit?.mtimeMs === mtimeMs && hit.size === size) return hit.read;
    const text = readFileSync(file.path, "utf8");
    const ticket = parseFileTicket({ ...file, text });
    const fresh = { ...(ticket && { ticket }), log: { ...readLog(text), stamp: stampOf(text), fileAt: mtimeMs } };
    cache.set(file.path, { mtimeMs, size, read: fresh });
    return fresh;
  }

  /** Looked up among the names on disk, so nothing the page sends is ever joined into a path. */
  function find(folder: string, id: string): { file: ArtifactPath; ticket: FileTicket } | undefined {
    const feature = id.match(FILE_TICKET)?.[1];
    if (workspace === undefined || feature === undefined || !artifactFolders(workspace).includes(folder) || !featuresOf(workspace, folder).includes(feature)) return undefined;
    for (const file of filesOf(workspace, folder, feature)) {
      const { ticket } = read(file);
      if (ticket && ticketId(ticket) === id) return { file, ticket };
    }
    return undefined;
  }

  /** Undefined when aldea cannot tell, which must neither add a run nor drop one. */
  function isOpen(sheet: Sheet, project: string, id: string): boolean | undefined {
    if (FILE_TICKET.test(id)) {
      try {
        const folder = folderOf(sheet.get(project), project);
        if (workspace === undefined || !artifactFolders(workspace).includes(folder)) return undefined;
        return find(folder, id)?.ticket.status === "open";
      } catch {
        return undefined;
      }
    }
    const list = listOf(project);
    if (list?.items.some((ticket) => ticket.id === id)) return true;
    return list?.unavailable.length === 0 ? false : undefined;
  }

  function list({ village, board, sheet }: Snapshot, ended: readonly EndedRun[]): RunSource[] {
    const keyOf = (project: string) => sheetKey(project, sheet) ?? project;
    const placeOf = (project: string, id: string) => `${FILE_TICKET.test(id) ? `file:${folderOf(sheet.get(project), project)}` : `tracker:${project}`}/${id}`;
    const held = new Set(board.sessions.flatMap((s: BoardSession) => (s.endedAt === undefined && s.ticket !== undefined ? [placeOf(keyOf(s.project), s.ticket)] : [])));
    const over = new Map(ended.map((run) => [placeOf(run.project, run.ticket), run] as const).filter(([place]) => !held.has(place)));
    const projects = new Map([...village.workshops.map((w) => w.project), ...sheet.keys()].toReversed().map((project) => [folderOf(sheet.get(project), project), project]));

    const fromFiles = (workspace === undefined ? [] : artifactFolders(workspace)).flatMap((folder) => {
      try {
        return featuresOf(workspace!, folder)
          .flatMap((feature) => filesOf(workspace!, folder, feature))
          .flatMap((file): RunSource[] => {
            const { ticket, log } = read(file);
            if (ticket?.status !== "open") return [];
            const id = ticketId(ticket);
            const run = over.get(`file:${folder}/${id}`);
            if (!log.parked && !run) return [];
            return [{ project: run?.project ?? projects.get(folder) ?? folder, ticket: id, title: ticket.title, folder, log, ...(run && { endedAt: run.at }) }];
          });
      } catch {
        // One folder that cannot be read must not empty the queue of the others.
        return [];
      }
    });
    const fromTrackers = [...over.values()].flatMap(({ project, ticket: id, at }): RunSource[] => {
      if (FILE_TICKET.test(id) || isOpen(sheet, project, id) === false) return [];
      const ticket = listOf(project)?.items.find((listed) => listed.id === id);
      return [{ project, ticket: id, title: ticket?.title ?? "", ...(ticket?.url !== undefined && { url: ticket.url }), endedAt: at }];
    });
    return [...fromFiles, ...fromTrackers];
  }

  /** No `await` between reading the log and writing it, so nothing in aldea can slip in between. */
  function answer(folder: string, id: string, stamp: string, text: string): ActionResult {
    try {
      const found = find(folder, id);
      if (!found) return { ok: false, status: 404, error: "No such ticket" };
      const before = readFileSync(found.file.path, "utf8");
      const ticket = parseFileTicket({ ...found.file, text: before });
      if (stampOf(before) !== stamp || ticket?.status !== "open" || !readLog(before).parked) return { ok: false, status: 409, error: "changed" };
      const entry = answerEntry(before, localDay(new Date()), text);
      if (readLog(before + entry).parked) return { ok: false, status: 409, error: "The ticket's log would not show the answer" };
      appendFileSync(found.file.path, entry);
      return { ok: true };
    } catch (error) {
      return { ok: false, status: 502, error: error instanceof Error ? error.message : String(error) };
    }
  }

  return { isOpen, list, answer };
}
