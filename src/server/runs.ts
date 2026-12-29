import { createHash } from "node:crypto";
import { appendFileSync, readFileSync, statSync } from "node:fs";
import type { BoardSession } from "../model/board";
import type { EndedRun } from "../model/memory";
import type { RunSource } from "../model/queue";
import type { FiledTicket } from "../model/backlog";
import { answerEntry, logOf, noteEntry, readLog, ticketText, type TicketText } from "../model/runs";
import type { Sheet } from "../model/sheet";
import { FILE_TICKET, parseFileTicket, ticketId, type FileTicket, type TicketList } from "../model/tickets";
import { artifactFolders, featuresOf, filesOf, type ArtifactPath } from "./artifacts";
import type { ActionResult, Snapshot } from "./workshop";

export interface RunsOptions {
  yunque?: string;
  folderOf(sheet: Sheet, project: string): string;
  listOf(project: string): TicketList | undefined;
}

interface Read {
  ticket?: FileTicket;
  log: NonNullable<RunSource["log"]>;
}

const stampOf = (text: string) => createHash("sha1").update(logOf(text)).digest("hex");

const localDay = (at: Date) => [at.getFullYear(), at.getMonth() + 1, at.getDate()].map((n) => String(n).padStart(2, "0")).join("-");

export function createRuns({ yunque, folderOf, listOf }: RunsOptions) {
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
    if (yunque === undefined || feature === undefined || !artifactFolders(yunque).includes(folder) || !featuresOf(yunque, folder).includes(feature)) return undefined;
    for (const file of filesOf(yunque, folder, feature)) {
      const { ticket } = read(file);
      if (ticket && ticketId(ticket) === id) return { file, ticket };
    }
    return undefined;
  }

  function filed(folder: string): FiledTicket[] {
    if (yunque === undefined) return [];
    return featuresOf(yunque, folder)
      .flatMap((feature) => filesOf(yunque, folder, feature))
      .flatMap((file) => {
        const { ticket, log } = read(file);
        return ticket ? [{ ticket, ...(log.last && { last: log.last }), fileAt: log.fileAt }] : [];
      });
  }

  /** Two projects can share a folder, and a ticket in it is the same one for both. */
  const placeOf = (sheet: Sheet, project: string, id: string) => `${FILE_TICKET.test(id) ? `file:${folderOf(sheet, project)}` : `tracker:${project}`}/${id}`;

  function isOpen(sheet: Sheet, project: string, id: string): boolean | undefined {
    if (FILE_TICKET.test(id)) {
      try {
        const folder = folderOf(sheet, project);
        if (yunque === undefined || !artifactFolders(yunque).includes(folder)) return undefined;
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
    const held = new Set(board.sessions.flatMap((s: BoardSession) => (s.endedAt === undefined && s.ticket !== undefined ? [placeOf(sheet, s.project, s.ticket)] : [])));
    const over = new Map(ended.map((run) => [placeOf(sheet, run.project, run.ticket), run] as const).filter(([place]) => !held.has(place)));
    const projects = new Map([...village.workshops.map((w) => w.project), ...sheet.keys()].toReversed().map((project) => [folderOf(sheet, project), project]));

    const fromFiles = (yunque === undefined ? [] : artifactFolders(yunque)).flatMap((folder) => {
      try {
        return featuresOf(yunque!, folder)
          .flatMap((feature) => filesOf(yunque!, folder, feature))
          .flatMap((file): RunSource[] => {
            const { ticket, log } = read(file);
            if (ticket?.status !== "open") return [];
            const id = ticketId(ticket);
            const run = over.get(`file:${folder}/${id}`);
            if (!log.parked && !run) return [];
            return [{ project: run?.project ?? projects.get(folder) ?? folder, ticket: id, title: ticket.title, folder, log, ...(run && { endedAt: run.at }) }];
          });
      } catch {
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
  function append(folder: string, id: string, stamp: string, entryFor: (before: string) => string | { error: string }): ActionResult {
    try {
      const found = find(folder, id);
      if (!found) return { ok: false, status: 404, error: "No such ticket" };
      const before = readFileSync(found.file.path, "utf8");
      const ticket = parseFileTicket({ ...found.file, text: before });
      if (stampOf(before) !== stamp || ticket?.status !== "open") return { ok: false, status: 409, error: "changed" };
      const entry = entryFor(before);
      if (typeof entry !== "string") return { ok: false, status: 409, ...entry };
      appendFileSync(found.file.path, entry);
      return { ok: true };
    } catch (error) {
      return { ok: false, status: 502, error: error instanceof Error ? error.message : String(error) };
    }
  }

  const answer = (folder: string, id: string, stamp: string, text: string) =>
    append(folder, id, stamp, (before) => {
      if (!readLog(before).parked) return { error: "changed" };
      const entry = answerEntry(before, localDay(new Date()), text);
      return readLog(before + entry).parked ? { error: "The ticket's log would not show the answer" } : entry;
    });

  const note = (folder: string, id: string, stamp: string, text: string) =>
    append(folder, id, stamp, (before) => {
      const entry = noteEntry(before, localDay(new Date()), text);
      const asked = (log: string) => JSON.stringify([readLog(log).parked, readLog(log).answered]);
      return asked(before + entry) === asked(before) ? entry : { error: "The note reads as a question or an answer in the ticket's log" };
    });

  function open(folder: string, id: string): TicketText | undefined {
    const found = find(folder, id);
    if (!found) return undefined;
    const text = readFileSync(found.file.path, "utf8");
    return { ...ticketText(text), stamp: stampOf(text) };
  }

  return { isOpen, list, answer, note, open, filed, placeOf };
}
