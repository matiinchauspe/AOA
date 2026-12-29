import type { Board } from "../model/board";
import { buildQueue, isCommand, movedOn, type PromptAnswer, type Queue, type QueueSources, type ScreenRead, type Sent, type SessionItem } from "../model/queue";
import { whereabouts } from "../model/whereabouts";
import { HOST_TOO_OLD, parsePane, parseResize, parseScroll } from "../terminal/protocol";
import { AgentGone, HostTooOld, plainText, type AgentKey, type TerminalHost, type TerminalViewer } from "../terminal/host";
import { firstSay } from "../model/starts";
import { projectRows } from "../model/channels";
import { ideaRef } from "../model/ideas";
import { createApprentices, type ApprenticeOptions, type Where } from "./apprentice";
import { readBacklog } from "./backlog";
import { homed } from "./homes";
import { canHoldIdeas, createIdeas } from "./ideas";
import { createStarts } from "./starts";
import { isDir, type Places } from "./places";
import { createFolders } from "./folders";
import { createShells, hasWorkshop } from "./shell";
import { freeEntryOpen, hasInputBox, hasPrompt, onSubmit, shows, ticked } from "./talks/screen";
import { createTalks } from "./talks/transcript";
import { answerHold, watchBoard } from "./tenaza";
import { createWorkshopService, type Snapshot, type WorkshopOptions } from "./workshop";
import { batchOutput, type BatchedOutput } from "./terminal/batch";
import { createWorld, type VillageMessage, type WorldOptions } from "./world";

export type { VillageMessage };

export interface ServerOptions {
  port: number;
  tenazaUrl: string;
  /** With no fallback here, a test that forgets it cannot send his real token. */
  tenazaHome?: string;
  page: Bun.Serve.Routes<TerminalSocket, "/">["/"];
  /** Without one the terminal routes answer 404. */
  terminals?: TerminalHost;
  development?: boolean;
  retryMs?: number;
  heartbeatMs?: number;
  /** The village's other sources; without them the village is Tenaza's board alone. */
  world?: Pick<WorldOptions, "home" | "commitCount" | "commitTtlMs" | "pollMs">;
  /** Without them no artifact, baton, idea or project folder is read. */
  places?: Places;
  workshop?: Omit<WorkshopOptions, "places">;
  /** Needs `terminals`; without them the create route answers 404. */
  apprentice?: Omit<ApprenticeOptions, "places">;
  talks?: string;
}

interface TerminalSocket {
  windowId: string;
  pane?: string;
  /** A promise so keystrokes that arrive while tmux is still attaching queue in order instead of being dropped. */
  viewer?: Promise<TerminalViewer>;
  output?: BatchedOutput;
}

const HEARTBEAT_MS = 15_000;
/** Far more than a prompt takes to close; after it, another one is up. */
const SCREEN_MS = 3_000;

async function untilScreen(terminals: TerminalHost, window: string, pane: string, ready: (screen: string) => boolean): Promise<void> {
  for (const end = Date.now() + SCREEN_MS; !ready(await terminals.screen(window, pane)); await Bun.sleep(100))
    if (Date.now() > end) throw new Error("the agent's screen did not follow");
}

/** A browser page on another origin could otherwise read the village through DNS rebinding. */
function foreignOrigin(request: Request, port: number): boolean {
  const origin = request.headers.get("origin");
  if (origin === null) return false;
  return origin !== `http://127.0.0.1:${port}` && origin !== `http://localhost:${port}`;
}

export function startServer(options: ServerOptions) {
  const encoder = new TextEncoder();
  const clients = new Map<ReadableStreamDefaultController<Uint8Array>, ReturnType<typeof setInterval>>();
  let latest: string | undefined;

  const publish = (message: VillageMessage) => {
    const json = JSON.stringify(message);
    if (json === latest) return;
    latest = json;
    const frame = encoder.encode(`data: ${json}\n\n`);
    for (const client of clients.keys()) client.enqueue(frame);
  };

  const sent = new Map<string, Sent>();
  function heard(message: VillageMessage) {
    const board = world.snapshot()?.board;
    for (const [id, record] of sent) if (board && "wait" in record && movedOn(record, id, board)) record.gone = true;
    publish(message);
  }

  const { places = {} } = options;
  const folders = createFolders(places);
  const workshops = createWorkshopService({ ...options.workshop, places, folders });
  const apprentices = options.terminals && createApprentices(options.terminals, { ...options.apprentice, places });
  const shells = options.terminals && createShells(options.terminals, folders);
  const talks = createTalks(options.talks);
  const stop = new AbortController();
  const world = createWorld({ ...options.world, places, resolveRepo: workshops.repo, ticketOpen: workshops.runs.isOpen, onChange: heard });

  const ideas = places.yunque !== undefined && isDir(places.yunque) ? createIdeas(places.yunque) : undefined;
  const starts = createStarts((idea) => {
    try {
      ideas?.mark(idea, "taken");
    } catch (error) {
      console.error("aldea: could not mark the idea taken", error);
    }
  });
  const orders = new Map<string, Promise<{ status: number; body: object }>>();

  async function withScreens(sources: QueueSources, only?: string): Promise<QueueSources> {
    const talksRead = new Map(sources.talks);
    const screens = new Map<string, ScreenRead>();
    const depends = buildQueue(sources).items.filter((item) => {
      const record = sent.get(item.id);
      return item.kind === "session" && (only === undefined || item.id === only) && (item.why === "prompt" || (record !== undefined && "wait" in record && record.prompt !== undefined));
    });
    await Promise.all(
      depends.map(async ({ id }) => {
        const place = whereabouts(sources.board.sessions.find((session) => session.id === id)!, sources.windows);
        const text = place.runs === "here" ? await options.terminals?.screen(place.window, place.pane).catch(() => undefined) : undefined;
        const talk = talks.read(id);
        talksRead.set(id, talk);
        if (text === undefined) return;
        const call = talk.ok ? talk.pending?.find((pending) => shows(text, pending)) : undefined;
        screens.set(id, { ...(call && { call }), clear: hasInputBox(text) });
      }),
    );
    return { ...sources, talks: talksRead, screens };
  }

  async function queueOf(snapshot: Snapshot, agent: string | null, everyTalk: boolean): Promise<Queue> {
    const settle = starts.pending();
    const windows = (await options.terminals?.windows()) ?? [];
    const board = settle(snapshot.board, windows);
    const pulls = workshops.knownPulls(snapshot);
    const sources = await withScreens({ board, talks: new Map(), pulls, runs: workshops.runs.list(snapshot, world.endedRuns()), windows, sent, now: Date.now() });
    const isAsked = (item: SessionItem) => agent !== null && (item.id === agent || item.helpers.includes(agent));
    // A working agent's file changes all the time and can be large.
    const wanted = buildQueue(sources).items.filter((item) => item.kind === "session" && (everyTalk || item.state === "waiting" || item.sent?.state === "queued" || isAsked(item)));
    const queue = buildQueue({ ...sources, talks: new Map([...wanted.map(({ id }) => [id, talks.read(id)] as const), ...sources.talks]) });
    for (const item of queue.items) {
      const record = sent.get(item.id);
      if (record && "place" in record && item.kind === "session" && item.sent?.state === "taken") record.taken = true;
      if (item.kind === "session" && starts.began(item.id)) item.wrote = true;
    }
    return { ...queue, items: [...queue.items, ...starts.items(), ...(ideas?.items() ?? []).filter(({ id }) => !starts.hasIdea(id))] };
  }

  const homedOf = async (snapshot: Snapshot, agent: string | null, everyTalk: boolean) => homed(await queueOf(snapshot, agent, everyTalk), starts.became(), places, snapshot, talks.touched);

  async function whereOf(snapshot: Snapshot, project: string): Promise<Where> {
    const { dir } = await folders.find(snapshot, project);
    return { project, folder: workshops.folder(snapshot.sheet, project), ...("cwd" in dir && { cwd: dir.cwd }) };
  }

  /** Each project's channel, with the label its agents carry. */
  async function channelsOf(snapshot: Snapshot) {
    const { items, homes, projects } = await homedOf(snapshot, null, false);
    const { workshops } = snapshot.village;
    const labelOf = (channel: string) => workshops.find(({ project, name }) => project === channel || name === channel)?.project ?? channel;
    return { items, channels: projectRows(items, homes, projects).map(({ project: name }) => ({ name, label: labelOf(name) })) };
  }

  async function hasChannel(snapshot: Snapshot, project: string): Promise<boolean> {
    return (await channelsOf(snapshot)).channels.some(({ name }) => name === project);
  }

  async function backlog(snapshot: Snapshot, only: string | null, fresh: boolean) {
    const { items, channels } = await channelsOf(snapshot);
    return readBacklog(snapshot, channels.filter(({ name }) => only === null || name === only), workshops, world.waitingSpawns(), items.filter((item) => item.kind === "run"), { fresh, day: only === null });
  }

  async function startWork(snapshot: Snapshot, thread: string, project: string | undefined, text: string, think: boolean, idea?: string): Promise<{ status: number; body: object }> {
    const label = project === undefined ? undefined : (await channelsOf(snapshot)).channels.find(({ name }) => name === project)?.label;
    if (project !== undefined && label === undefined) return { status: 404, body: { error: "No such project" } };
    let where: Where | undefined;
    try {
      where = label === undefined ? undefined : await whereOf(snapshot, label);
    } catch (error) {
      return { status: 502, body: { error: error instanceof Error ? error.message : String(error) } };
    }
    return serial(async () => {
      if (idea !== undefined && (starts.hasIdea(idea) || !ideas?.items().some(({ id, project: of }) => id === idea && of === project))) return { status: 409, body: { error: "changed" } };
      const created = await apprentices!.work({ text, think, ...(where && { where }) }, world.liveIds());
      if (!created.ok) return { status: created.status, body: { error: created.error } };
      const { spawn, window } = created;
      if (where) world.addSpawn(spawn);
      starts.add({ thread, at: Date.now(), text, dir: spawn.dir, window, before: spawn.before, ...(label !== undefined && { project: label }), ...(idea !== undefined && { idea }) });
      return { status: 200, body: { thread } };
    });
  }

  const isOrder = (order: unknown): order is string => typeof order === "string" && /^[\w-]{1,64}$/.test(order);

  const startTicket = (thread: string, where: Where, ticket: string) =>
    serial(async () => {
      const created = await apprentices!.create(where, ticket, world.liveIds());
      if (!created.ok) return { status: created.status, body: { error: created.error } };
      const { spawn, window } = created;
      world.addSpawn(spawn);
      starts.add({ thread, at: Date.now(), text: ticket, project: where.project, dir: spawn.dir, window, before: spawn.before });
      return { status: 200, body: { thread } };
    });

  const refuse = (error: string, status = 409) => Response.json({ error }, { status });

  async function toLog(request: Request, write: typeof workshops.runs.answer): Promise<Response> {
    const { folder, ticket, stamp, text } = ((await request.json().catch(() => undefined)) ?? {}) as Record<string, unknown>;
    if (typeof folder !== "string" || typeof ticket !== "string" || typeof stamp !== "string" || typeof text !== "string" || text.trim() === "")
      return refuse("Expected a ticket, the log he read and a text", 400);
    const result = write(folder, ticket, stamp, text.trim());
    return result.ok ? Response.json({ ok: true }) : refuse(result.error, result.status);
  }

  const typingFailed = (error: unknown) =>
    error instanceof AgentGone ? refuse("gone") : refuse(error instanceof Error ? error.message : String(error), 502);

  interface Asked {
    item: SessionItem;
    window: string;
    pane: string;
  }

  function restorer(id: string) {
    const before = sent.get(id);
    return () => {
      if (before) sent.set(id, before);
      else sent.delete(id);
    };
  }

  /** No `await` before the answer is recorded, or two answers reach two prompts. */
  function recorder({ id, since }: SessionItem, call: string) {
    return {
      record(did: PromptAnswer["did"], command = false) {
        const at = Date.now();
        sent.set(id, { at, wait: since!, prompt: { call, did }, ...(command && { command }) });
        return at;
      },
      undo: restorer(id),
    };
  }

  async function answerPermission(terminals: TerminalHost, { item, window, pane }: Asked, call: string, answer: "approve" | "reject", text: string): Promise<Response> {
    if (!item.permission?.answerable || item.permission.call !== call) return refuse("changed");
    const { record, undo } = recorder(item, call);
    const at = record(answer === "approve" ? "answered" : "rejected");
    try {
      await terminals.press(window, pane, answer === "approve" ? "1" : "Escape");
    } catch (error) {
      undo();
      return typingFailed(error);
    }
    if (text === "") return Response.json({ ok: true, at });
    // Enter on another prompt would approve it, and one can come up at once when the agent had a message queued.
    try {
      await untilScreen(terminals, window, pane, hasInputBox);
      await terminals.send(window, pane, text);
    } catch {
      return refuse("untold");
    }
    return Response.json({ ok: true, at: record("told", isCommand(text)) });
  }

  async function answerQuestion(terminals: TerminalHost, { item, window, pane }: Asked, call: string, picks: readonly number[], text: string): Promise<Response> {
    const { question } = item;
    if (!question?.answerable || question.call !== call) return refuse("changed");
    const { many, options: offered } = question.parts[0]!;
    if (picks.some((n) => n > offered.length) || (!many && picks.length + Number(text !== "") !== 1)) return refuse("Expected what the question offers", 400);
    const { record, undo } = recorder(item, call);
    const at = record("answered");
    const free = offered.length + 1;
    let begun = false;
    const press = async (key: number | "Tab" | "Enter") => {
      await terminals.press(window, pane, String(key) as AgentKey);
      begun = true;
    };
    const until = (ready: (screen: string) => boolean) => untilScreen(terminals, window, pane, ready);
    try {
      if (many) {
        const before = ticked(await terminals.screen(window, pane));
        for (const n of offered.map((_, i) => i + 1)) if (picks.includes(n) !== before.includes(n)) await press(n);
        await until((screen) => ticked(screen).join() === picks.toSorted().join());
        await press(text === "" ? "Tab" : free);
        if (text !== "") {
          await until((screen) => ticked(screen).includes(free));
          await terminals.send(window, pane, text);
        }
        await until(onSubmit);
        await press("Enter");
      } else {
        await press(picks[0] ?? free);
        if (text !== "") {
          await until(freeEntryOpen);
          await terminals.send(window, pane, text);
        }
      }
    } catch (error) {
      undo();
      return begun && !(error instanceof AgentGone) ? refuse("unfinished") : typingFailed(error);
    }
    return Response.json({ ok: true, at });
  }

  /** The panel's own list, so the agent takes the ticket the human sees first. */
  async function firstFreeTicket(snapshot: Snapshot, project: string): Promise<string | undefined> {
    const payload = await workshops.workshop(snapshot, project, false);
    if (!payload) return undefined;
    const held = world.ticketsHeld();
    return payload.tickets.items.find((ticket) => !held.has(ticket.id))?.id;
  }
  // Choosing a ticket and recording its spawn must not interleave, or two presses take the same ticket.
  let training: Promise<unknown> = Promise.resolve();
  function serial<T>(job: () => Promise<T>): Promise<T> {
    const run = training.then(job);
    training = run.catch(() => {});
    return run;
  }
  void watchBoard(
    options.tenazaUrl,
    {
      onBoard: (board) => world.setBoard(board),
      onDown: () => {
        world.setDown();
        publish({ status: "down" });
      },
    },
    stop.signal,
    options.retryMs,
  );

  const server = Bun.serve<TerminalSocket, "/" | "/api/terminals" | "/api/terminals/elsewhere" | "/api/terminal" | "/api/apprentice" | "/api/work" | "/api/idea" | "/api/shell" | "/api/village" | "/api/workshop" | "/api/plates" | "/api/hold" | "/api/baton" | "/api/pull" | "/api/run" | "/api/tickets" | "/api/ticket" | "/api/queue" | "/api/talk" | "/api/answer">({
    hostname: "127.0.0.1",
    port: options.port,
    development: options.development,
    // An event stream is silent between board changes; the default idle timeout would cut it.
    idleTimeout: 0,
    routes: {
      "/": options.page,
      "/api/terminals": async (request) => {
        const terminals = options.terminals;
        if (!terminals) return new Response("Not found", { status: 404 });
        if (foreignOrigin(request, server.port ?? options.port)) return new Response("Forbidden", { status: 403 });
        return Response.json(await terminals.windows());
      },
      "/api/terminals/elsewhere": async (request) => {
        const terminals = options.terminals;
        if (!terminals) return new Response("Not found", { status: 404 });
        if (foreignOrigin(request, server.port ?? options.port)) return new Response("Forbidden", { status: 403 });
        return Response.json(await terminals.elsewhere());
      },
      "/api/terminal": (request) => {
        if (!options.terminals) return new Response("Not found", { status: 404 });
        if (foreignOrigin(request, server.port ?? options.port)) return new Response("Forbidden", { status: 403 });
        const asked = new URL(request.url).searchParams;
        const windowId = asked.get("window");
        const pane = asked.get("pane") ?? undefined;
        if (!windowId) return new Response("Missing window", { status: 400 });
        if (!server.upgrade(request, { data: { windowId, pane } })) return new Response("Expected a websocket", { status: 426 });
      },
      "/api/apprentice": async (request) => {
        if (request.method === "GET") {
          if (foreignOrigin(request, server.port ?? options.port)) return new Response("Forbidden", { status: 403 });
          return Response.json(apprentices ? await apprentices.readiness() : { ready: false, reason: "tmux" });
        }
        if (!apprentices) return new Response("Not found", { status: 404 });
        if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
        if (foreignOrigin(request, server.port ?? options.port)) return new Response("Forbidden", { status: 403 });
        const snapshot = world.snapshot();
        if (!snapshot) return Response.json({ error: "Tenaza is down" }, { status: 503 });
        const body = (await request.json().catch(() => undefined)) as Record<string, unknown> | undefined;
        const { project, ticket, baton, order } = body ?? {};
        if (
          typeof project !== "string" ||
          (ticket !== undefined && typeof ticket !== "string") ||
          (baton !== undefined && (typeof baton !== "string" || ticket !== undefined)) ||
          (order !== undefined && (!isOrder(order) || ticket === undefined))
        )
          return Response.json({ error: "Expected a project, and a ticket, a baton or neither" }, { status: 400 });
        if (!hasWorkshop(snapshot, project) && !(ticket !== undefined && (await hasChannel(snapshot, project))))
          return Response.json({ error: "No such workshop" }, { status: 404 });
        let where: Where;
        try {
          where = await whereOf(snapshot, project);
        } catch (error) {
          return refuse(error instanceof Error ? error.message : String(error), 502);
        }
        if (isOrder(order) && ticket !== undefined) {
          const starting = orders.get(order) ?? startTicket(`new:${order}`, where, ticket);
          orders.set(order, starting);
          const { status, body } = await starting;
          return Response.json(body, { status });
        }
        if (baton !== undefined) {
          const created = await serial(async () => {
            const created = await apprentices.resume(where, baton, world.liveIds());
            if (created.ok) world.addSpawn(created.spawn);
            return created;
          });
          return created.ok ? Response.json({ window: created.window }) : Response.json({ error: created.error }, { status: created.status });
        }
        const { created, chosen } = await serial(async () => {
          const chosen = ticket ?? (await firstFreeTicket(snapshot, project));
          const created = await apprentices.create(where, chosen, world.liveIds());
          if (created.ok) world.addSpawn(created.spawn);
          return { created, chosen };
        });
        if (!created.ok) return Response.json({ error: created.error }, { status: created.status });
        return Response.json({ window: created.window, ...(chosen !== undefined && { ticket: chosen }) });
      },
      "/api/work": async (request) => {
        if (!apprentices) return new Response("Not found", { status: 404 });
        if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
        if (foreignOrigin(request, server.port ?? options.port)) return new Response("Forbidden", { status: 403 });
        const snapshot = world.snapshot();
        if (!snapshot) return refuse("tenaza", 503);
        const { order, project, text, think = false, idea } = ((await request.json().catch(() => undefined)) ?? {}) as Record<string, unknown>;
        if (!isOrder(order) || typeof text !== "string" || text.trim() === "" || (project !== undefined && typeof project !== "string") || typeof think !== "boolean" || (idea !== undefined && typeof idea !== "string"))
          return refuse("Expected an order, a text and, if it has one, a project", 400);
        const opening = orders.get(order) ?? startWork(snapshot, `new:${order}`, project, text.trim(), think, idea);
        orders.set(order, opening);
        const { status, body } = await opening;
        return Response.json(body, { status });
      },
      "/api/idea": async (request) => {
        if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
        if (foreignOrigin(request, server.port ?? options.port)) return new Response("Forbidden", { status: 403 });
        const snapshot = world.snapshot();
        if (!snapshot) return refuse("tenaza", 503);
        const { action, project, text, id } = ((await request.json().catch(() => undefined)) ?? {}) as Record<string, unknown>;
        const said = typeof text === "string" ? plainText(text).trim() : "";
        if (typeof project !== "string" || !(action === "note" ? said !== "" : (action === "undo" || action === "discard") && typeof id === "string"))
          return refuse("Expected a project, and a text to note or the id of an idea to undo or discard", 400);
        if (!canHoldIdeas(project) || !(await hasChannel(snapshot, project))) return refuse("No such project", 404);
        if (!ideas) return refuse("yunque", 503);
        try {
          if (action === "note") return Response.json({ id: ideas.note(project, said) });
          const done = ideaRef.parse(id as string).project === project && (action === "undo" ? ideas.undo(id as string) : ideas.mark(id as string, "discarded"));
          return done ? Response.json({ id }) : refuse("changed");
        } catch (error) {
          return refuse(error instanceof Error ? error.message : String(error), 502);
        }
      },
      "/api/shell": async (request) => {
        if (!shells) return new Response("Not found", { status: 404 });
        if (request.method !== "GET" && request.method !== "POST") return new Response("Method not allowed", { status: 405 });
        if (foreignOrigin(request, server.port ?? options.port)) return new Response("Forbidden", { status: 403 });
        const snapshot = world.snapshot();
        if (!snapshot) return Response.json({ error: "Tenaza is down" }, { status: 503 });
        if (request.method === "GET") {
          try {
            const dir = await shells.resolve(snapshot, new URL(request.url).searchParams.get("project") ?? "");
            return dir ? Response.json(dir) : Response.json({ error: "No such workshop" }, { status: 404 });
          } catch (error) {
            return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 502 });
          }
        }
        const body = (await request.json().catch(() => undefined)) as Record<string, unknown> | undefined;
        if (typeof body?.project !== "string") return Response.json({ error: "Expected a project" }, { status: 400 });
        const opened = await shells.open(snapshot, body.project);
        if (opened.ok) return Response.json({ window: opened.window });
        const { ok: _, status, ...reply } = opened;
        return Response.json(reply, { status });
      },
      "/api/workshop": async (request) => {
        if (foreignOrigin(request, server.port ?? options.port)) return new Response("Forbidden", { status: 403 });
        const snapshot = world.snapshot();
        if (!snapshot) return new Response("Tenaza is down", { status: 503 });
        const params = new URL(request.url).searchParams;
        const payload = await workshops.workshop(snapshot, params.get("project") ?? undefined, params.has("refresh"));
        return payload ? Response.json(payload) : new Response("No such workshop", { status: 404 });
      },
      "/api/queue": async (request) => {
        if (foreignOrigin(request, server.port ?? options.port)) return new Response("Forbidden", { status: 403 });
        const snapshot = world.snapshot();
        if (!snapshot) return new Response("Tenaza is down", { status: 503 });
        const params = new URL(request.url).searchParams;
        return Response.json(await homedOf(snapshot, params.get("agent"), params.has("talks")));
      },
      "/api/talk": (request) => {
        if (foreignOrigin(request, server.port ?? options.port)) return new Response("Forbidden", { status: 403 });
        const snapshot = world.snapshot();
        if (!snapshot) return new Response("Tenaza is down", { status: 503 });
        const params = new URL(request.url).searchParams;
        const start = starts.find(params.get("agent") ?? "");
        if (start) return Response.json({ ok: true, older: false, says: [firstSay(start)] });
        const agent = snapshot.board.sessions.find(({ id }) => id === params.get("agent"));
        if (!agent) return new Response("No such agent", { status: 404 });
        const after = params.get("after") ?? undefined;
        if (after !== undefined && !/^\d{1,15}$/.test(after)) return new Response("No such place", { status: 400 });
        return Response.json(talks.thread(agent.id, { whole: params.has("whole"), ...(after !== undefined && { after: Number(after) }) }));
      },
      "/api/answer": async (request) => {
        const terminals = options.terminals;
        if (!terminals) return new Response("Not found", { status: 404 });
        if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
        if (foreignOrigin(request, server.port ?? options.port)) return new Response("Forbidden", { status: 403 });
        const body = (await request.json().catch(() => undefined)) as Record<string, unknown> | undefined;
        const text = typeof body?.text === "string" ? body.text.trim() : "";
        const { agent, call, answer, picks = [] } = body ?? {};
        const chosen = Array.isArray(picks) && picks.every((n) => Number.isInteger(n) && n > 0) && new Set(picks).size === picks.length ? (picks as number[]) : undefined;
        if (chosen === undefined || (chosen.length > 0 && (typeof call !== "string" || answer !== undefined))) return refuse("Expected the options he chose, and the call that offers them", 400);
        if (answer === undefined ? text === "" && chosen.length === 0 : typeof call !== "string" || (answer !== "reject" && (answer !== "approve" || body?.text !== undefined)))
          return refuse("Expected a text, or a call to approve or reject, with a text only to reject", 400);
        const windows = await terminals.windows();
        const board = world.snapshot()?.board;
        if (!board) return refuse("Tenaza is down", 503);
        const session = board.sessions.find(({ id }) => id === agent);
        const place = session && whereabouts(session, windows);
        const sources = await withScreens({ board, talks: new Map(), pulls: [], runs: [], windows, sent, now: Date.now() }, session?.id);
        const { items } = buildQueue({ ...sources, now: Date.now() });
        const item = items.find(({ id }) => id === agent);
        if (item?.kind !== "session" || !place) return refuse("No such agent", 404);
        if (item.hold) return refuse("changed");
        if (place.runs !== "here") return refuse(place.runs);
        if (typeof call === "string" && (answer === "approve" || answer === "reject")) return answerPermission(terminals, { ...place, item }, call, answer, text);
        if (typeof call === "string") return answerQuestion(terminals, { ...place, item }, call, chosen, text);
        // Tenaza hears of a prompt seconds after it is up, and Enter would pick one of its options.
        if (item.why === "prompt" || hasPrompt(await terminals.screen(place.window, place.pane).catch(() => ""))) return refuse("prompt");
        const before = sent.get(item.id);
        const talkEnd = talks.end(item.id);
        try {
          await terminals.send(place.window, place.pane, text);
        } catch (error) {
          return typingFailed(error);
        }
        const at = Date.now();
        for (const id of sent.keys()) if (!items.some((other) => other.id === id)) sent.delete(id);
        const command = isCommand(text) || undefined;
        if (item.state === "waiting") sent.set(item.id, { at, wait: item.since!, command });
        else if (before && "wait" in before && item.sent?.state === "sent") sent.set(item.id, { ...before, at, command });
        else sent.set(item.id, { at, place: talkEnd });
        return Response.json({ ok: true, at });
      },
      "/api/hold": async (request) => {
        if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
        if (foreignOrigin(request, server.port ?? options.port)) return new Response("Forbidden", { status: 403 });
        const body = ((await request.json().catch(() => undefined)) ?? {}) as Record<string, unknown>;
        const { hold, answer } = body;
        const message = typeof body.text === "string" ? body.text.trim() : "";
        if (typeof hold !== "string" || (answer !== "reject" && (answer !== "approve" || body.text !== undefined)))
          return refuse("Expected a hold to approve or reject, with a text only to reject", 400);
        const board = world.snapshot()?.board;
        if (!board) return refuse("Tenaza is down", 503);
        const at = Date.now();
        const held = board.holds?.find(({ id, until }) => id === hold && at <= until);
        const item = buildQueue({ board, talks: new Map(), pulls: [], runs: [], windows: [], sent, now: at }).items.find(
          (other): other is SessionItem => other.kind === "session" && held !== undefined && (other.id === held.sessionId || other.helpers.includes(held.sessionId)),
        );
        const record = item && sent.get(item.id);
        const isAnswered = record !== undefined && "hold" in record && record.hold === hold && item?.sent?.state !== "returned";
        if (!item || isAnswered) return refuse("over");
        const undo = restorer(item.id);
        sent.set(item.id, { at, hold });
        const outcome = options.tenazaHome === undefined ? "failed" : await answerHold(options.tenazaUrl, options.tenazaHome, hold, { answer, ...(message !== "" && { message }) });
        if (outcome === "ok") return Response.json({ ok: true, at });
        undo();
        return outcome === "over" ? refuse("over") : refuse("Tenaza did not take the answer", 502);
      },
      "/api/plates": async (request) => {
        if (foreignOrigin(request, server.port ?? options.port)) return new Response("Forbidden", { status: 403 });
        const snapshot = world.snapshot();
        if (!snapshot) return new Response("Tenaza is down", { status: 503 });
        return Response.json(await workshops.plates(snapshot));
      },
      "/api/pull": async (request) => {
        if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
        if (foreignOrigin(request, server.port ?? options.port)) return new Response("Forbidden", { status: 403 });
        const snapshot = world.snapshot();
        if (!snapshot) return Response.json({ error: "Tenaza is down" }, { status: 503 });
        const body = (await request.json().catch(() => undefined)) as Record<string, unknown> | undefined;
        const { project, number, action } = body ?? {};
        const text = typeof body?.text === "string" ? body.text.trim() : "";
        if (typeof project !== "string" || !Number.isInteger(number) || (action !== "fragua" && action !== "merge" && action !== "bypass" && action !== "comment"))
          return Response.json({ error: "Expected project, number and action" }, { status: 400 });
        if (action === "comment" && text === "") return Response.json({ error: "Expected a text" }, { status: 400 });
        const result =
          action === "comment"
            ? await workshops.commentOnPull(snapshot, project, number as number, text)
            : await workshops.actOnPull(snapshot, project, number as number, action);
        return result.ok ? Response.json({ ok: true }) : Response.json({ error: result.error }, { status: result.status });
      },
      "/api/run": async (request) => {
        if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
        if (foreignOrigin(request, server.port ?? options.port)) return new Response("Forbidden", { status: 403 });
        return toLog(request, workshops.runs.answer);
      },
      "/api/tickets": async (request) => {
        if (foreignOrigin(request, server.port ?? options.port)) return new Response("Forbidden", { status: 403 });
        const snapshot = world.snapshot();
        if (!snapshot) return new Response("Tenaza is down", { status: 503 });
        const asked = new URL(request.url).searchParams;
        return Response.json(await backlog(snapshot, asked.get("project"), asked.has("fresh")));
      },
      "/api/ticket": async (request) => {
        if (foreignOrigin(request, server.port ?? options.port)) return new Response("Forbidden", { status: 403 });
        if (request.method === "GET") {
          const params = new URL(request.url).searchParams;
          try {
            const ticket = workshops.runs.open(params.get("folder") ?? "", params.get("ticket") ?? "");
            return ticket ? Response.json(ticket) : refuse("No such ticket", 404);
          } catch (error) {
            return refuse(error instanceof Error ? error.message : String(error), 502);
          }
        }
        if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
        return toLog(request, workshops.runs.note);
      },
      "/api/baton": (request) => {
        if (foreignOrigin(request, server.port ?? options.port)) return new Response("Forbidden", { status: 403 });
        const text = workshops.baton(new URL(request.url).searchParams.get("file") ?? "");
        return text === undefined ? new Response("No such baton", { status: 404 }) : new Response(text, { headers: { "content-type": "text/plain; charset=utf-8" } });
      },
      "/api/village": (request) => {
        if (foreignOrigin(request, server.port ?? options.port)) return new Response("Forbidden", { status: 403 });
        let self: ReadableStreamDefaultController<Uint8Array>;
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            self = controller;
            if (latest !== undefined) controller.enqueue(encoder.encode(`data: ${latest}\n\n`));
            const beat = setInterval(() => controller.enqueue(encoder.encode(": keep-alive\n\n")), options.heartbeatMs ?? HEARTBEAT_MS);
            clients.set(controller, beat);
          },
          cancel() {
            clearInterval(clients.get(self));
            clients.delete(self);
          },
        });
        return new Response(body, {
          headers: { "content-type": "text/event-stream", "cache-control": "no-cache" },
        });
      },
    },
    fetch: () => new Response("Not found", { status: 404 }),
    websocket: {
      open(ws) {
        const output = batchOutput((bytes) => ws.send(bytes));
        ws.data.output = output;
        const viewer = options.terminals!.attach(ws.data.windowId, {
          onData: (bytes) => output.push(bytes),
          onExit: () => {
            output.flush();
            output.stop();
            ws.close();
          },
        }, ws.data.pane);
        ws.data.viewer = viewer;
        viewer.catch((error) => (error instanceof HostTooOld ? ws.close(HOST_TOO_OLD) : ws.close(1011, "no such window")));
      },
      message(ws, message) {
        const resize = typeof message === "string" ? parseResize(message) : undefined;
        const scroll = typeof message === "string" ? parseScroll(message) : undefined;
        const pane = typeof message === "string" ? parsePane(message) : undefined;
        void ws.data.viewer?.then(
          (viewer) => {
            if (resize) viewer.resize(resize.cols, resize.rows);
            else if (scroll !== undefined) viewer.scroll(scroll);
            else if (pane !== undefined) viewer.choosePane(pane);
            else viewer.write(message);
          },
          () => {},
        );
      },
      close(ws) {
        ws.data.output?.stop();
        void ws.data.viewer?.then((viewer) => viewer.close(), () => {});
      },
    },
  });

  return {
    server,
    stop() {
      stop.abort();
      world.stop();
      for (const [client, beat] of clients) {
        clearInterval(beat);
        client.close();
      }
      clients.clear();
      void server.stop(true);
    },
  };
}
