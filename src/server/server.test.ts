import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import type { Board } from "../model/board";
import { board } from "../model/fixtures";
import type { Backlog } from "../model/backlog";
import type { HomedQueue } from "../model/channels";
import type { TicketText } from "../model/runs";
import type { Queue, SessionItem } from "../model/queue";
import type { TalkPage } from "../model/talk";
import type { ShellDir } from "../model/shell";
import { startServer, type ServerOptions, type VillageMessage } from "./server";
import { placesIn } from "./fixtures";
import { fileCommitCount } from "./github";
import { frameData, takeFrames } from "./tenaza";
import { AgentGone, CommandTooLong, HostTooOld, type OpenWindow, type TerminalHost, type TerminalViewer, type ViewerEvents } from "../terminal/host";
import { HOST_TOO_OLD, paneMessage, resizeMessage, scrollMessage } from "../terminal/protocol";

const cleanup: (() => void)[] = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
});

function liveTenaza(...frames: Board[]) {
  let push = (_: Board) => {};
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    idleTimeout: 0,
    fetch(request) {
      if (new URL(request.url).pathname !== "/events") return new Response("no", { status: 404 });
      const body = new ReadableStream({
        start(controller) {
          push = (frame) => controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ v: 1, ...frame })}\n\n`));
          frames.forEach(push);
        },
      });
      return new Response(body, { headers: { "content-type": "text/event-stream" } });
    },
  });
  cleanup.push(() => void server.stop(true));
  return { url: `http://127.0.0.1:${server.port}`, push: (frame: Board) => push(frame) };
}

const fakeTenaza = (frame: Board = board, ...more: Board[]) => liveTenaza(frame, ...more).url;

function aldea(tenazaUrl: string, world?: ServerOptions["world"], terminals?: TerminalHost, talks?: string) {
  const running = startServer({ port: 0, tenazaUrl, page: new Response("page"), retryMs: 20, world, terminals, talks });
  cleanup.push(running.stop);
  return running.server;
}

async function nextMessage(response: Response): Promise<VillageMessage> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) throw new Error("stream ended before a message");
    buffer += decoder.decode(value, { stream: true });
    const { frames } = takeFrames(buffer);
    const data = frames.map(frameData).find((d) => d !== undefined);
    if (data !== undefined) {
      void reader.cancel();
      return JSON.parse(data) as VillageMessage;
    }
  }
}

describe("server", () => {
  test("binds to loopback only", () => {
    const server = aldea(fakeTenaza());
    expect(server.hostname).toBe("127.0.0.1");
  });

  test("streams the village built from Tenaza's board", async () => {
    const server = aldea(fakeTenaza());
    const message = await nextMessage(await fetch(`http://127.0.0.1:${server.port}/api/village`));
    expect(message.status).toBe("up");
    if (message.status !== "up") return;
    expect(message.village.workshops.map((w) => w.name)).toEqual(["tenaza", "yunque"]);
    expect(message.village.apprentices).toHaveLength(5);
  });

  test("a reload keeps every apprentice's trade: the server holds it, not the page", async () => {
    const at = (s: number) => new Date(Date.parse("2026-12-14T10:00:00Z") + s * 1000).toISOString();
    const call = (s: number, name: string): Board => ({ sessions: [{ id: "a", project: "p", lastTool: { name, ts: at(s) } }] });
    const frames = [...Array.from({ length: 20 }, (_, i) => call(i * 3, "Read")), call(60, "Edit")];
    const server = aldea(fakeTenaza(...frames));
    let message = await village(server);
    while (message.status !== "up" || message.village.apprentices[0]?.activity !== "edit") message = await village(server);
    for (const reload of [message, await village(server)]) {
      if (reload.status !== "up") throw new Error("down");
      expect(reload.village.apprentices[0]).toMatchObject({ activity: "edit", trade: "read" });
    }
  });

  test("says Tenaza is down instead of an empty village when the daemon is unreachable", async () => {
    const server = aldea("http://127.0.0.1:1");
    const message = await nextMessage(await fetch(`http://127.0.0.1:${server.port}/api/village`));
    expect(message).toEqual({ status: "down" });
  });

  test("refuses a foreign Origin and accepts its own", async () => {
    const server = aldea(fakeTenaza());
    const url = `http://127.0.0.1:${server.port}/api/village`;
    const foreign = await fetch(url, { headers: { origin: "http://evil.example" } });
    expect(foreign.status).toBe(403);
    const own = await fetch(url, { headers: { origin: `http://127.0.0.1:${server.port}` } });
    expect(own.status).toBe(200);
    void own.body?.cancel();
  });

  test("stopping the server ends the heartbeat of a village stream still open", async () => {
    const thrown: unknown[] = [];
    const record = (error: unknown) => thrown.push(error);
    process.on("uncaughtException", record);
    cleanup.push(() => void process.off("uncaughtException", record));
    const running = startServer({ port: 0, tenazaUrl: fakeTenaza(), page: new Response("page"), retryMs: 20, heartbeatMs: 5 });
    const open = await fetch(`http://127.0.0.1:${running.server.port}/api/village`);
    void open.body!.getReader().read();
    await Bun.sleep(20);
    running.stop();
    await Bun.sleep(50);
    expect(thrown).toEqual([]);
  });
});

function tempHome() {
  const home = mkdtempSync(join(tmpdir(), "aldea-test-"));
  cleanup.push(() => rmSync(home, { recursive: true, force: true }));
  return home;
}

async function village(server: { port?: number }): Promise<VillageMessage> {
  return nextMessage(await fetch(`http://127.0.0.1:${server.port}/api/village`));
}

describe("the workshop sheet", () => {
  test("lays the village out from workshops.toml and counts commits into tiers", async () => {
    const home = tempHome();
    writeFileSync(
      join(home, "workshops.toml"),
      '[yunque]\ndistrict = "forge"\nrepo = "me/yunque"\ncolor = "#3a7bd5"\n',
    );
    const server = aldea(fakeTenaza(), { home, commitCount: async () => 1500, pollMs: 20 });
    const deadline = Date.now() + 3000;
    let yunque;
    while (Date.now() < deadline) {
      const message = await village(server);
      if (message.status === "up") yunque = message.village.workshops.find((w) => w.project === "yunque");
      if (yunque?.tier === "hall") break;
      await Bun.sleep(30);
    }
    expect(yunque).toMatchObject({ inForge: true, tier: "hall", color: "#3a7bd5" });
  });

  test("a workshop grows a tier when its commit count crosses the next step", async () => {
    const home = tempHome();
    writeFileSync(join(home, "workshops.toml"), '[yunque]\ndistrict = "forge"\nrepo = "me/yunque"\n');
    const counts = join(home, "commits.json");
    writeFileSync(counts, JSON.stringify({ "me/yunque": 50 }));
    const server = aldea(fakeTenaza(), { home, commitCount: fileCommitCount(counts), commitTtlMs: 0, pollMs: 20 });
    const tierOnce = async (want: string) => {
      const deadline = Date.now() + 3000;
      let tier;
      while (Date.now() < deadline) {
        const message = await village(server);
        if (message.status === "up") tier = message.village.workshops.find((w) => w.project === "yunque")?.tier;
        if (tier === want) break;
        await Bun.sleep(30);
      }
      return tier;
    };
    expect(await tierOnce("cabin")).toBe("cabin");
    writeFileSync(counts, JSON.stringify({ "me/yunque": 1500 }));
    expect(await tierOnce("hall")).toBe("hall");
  });

  describe("the commit counter reads the repo the workshop resolves", () => {
    const git = (dir: string, ...args: string[]) =>
      Bun.spawnSync(["git", "-C", dir, "-c", "user.email=t@t", "-c", "user.name=t", ...args]);

    function checkout(origin: string) {
      const dir = realpathSync(mkdtempSync(join(tmpdir(), "aldea-git-")));
      cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
      git(dir, "init", "-q");
      git(dir, "remote", "add", "origin", origin);
      git(dir, "commit", "--allow-empty", "-q", "-m", "init");
      return dir;
    }

    async function run(dir: string, sheet: string) {
      const home = tempHome();
      writeFileSync(join(home, "workshops.toml"), sheet);
      const asked: string[] = [];
      const running = startServer({
        port: 0,
        tenazaUrl: fakeTenaza({ sessions: [{ id: "s", project: dir, lastEventTs: "2026-12-14T10:00:00.000Z" }] }),
        page: new Response("page"),
        retryMs: 20,
        world: { home, pollMs: 20, commitCount: async (repo) => (asked.push(repo), 1500) },
      });
      cleanup.push(running.stop);
      const deadline = Date.now() + 1500;
      let tier: string | undefined;
      while (Date.now() < deadline && tier !== "hall") {
        const message = await village(running.server);
        if (message.status === "up") tier = message.village.workshops[0]?.tier;
        await Bun.sleep(30);
      }
      return { asked: [...new Set(asked)], tier };
    }

    test("a repo deduced from origin, with no sheet repo, grows the building", async () => {
      const dir = checkout("git@github.com:me/app.git");
      expect(await run(dir, "")).toEqual({ asked: ["me/app"], tier: "hall" });
    });

    test("the sheet's repo is the one counted when it is declared", async () => {
      const dir = checkout("git@github.com:me/app.git");
      expect(await run(dir, `[${dir.split("/").at(-1)}]\nrepo = "fork/app"\n`)).toEqual({ asked: ["fork/app"], tier: "hall" });
    });

    test("a worktree of yunque outside its home has no repo to count", async () => {
      const yunque = checkout("git@github.com:me/yunque.git");
      const worktree = join(realpathSync(mkdtempSync(join(tmpdir(), "aldea-orca-"))), "estudio-legal");
      cleanup.push(() => rmSync(join(worktree, ".."), { recursive: true, force: true }));
      git(yunque, "worktree", "add", "-q", "-b", "estudio-legal", worktree);
      const { asked, tier } = await run(worktree, `[yunque]\npath = "${yunque}"\n`);
      expect(asked).toEqual(["me/yunque"]);
      expect(tier).toBe("cabin");
    });
  });

  test("a malformed sheet is reported with its line, and the village still draws", async () => {
    const home = tempHome();
    writeFileSync(join(home, "workshops.toml"), '[yunque]\ncolor = "red"\n');
    const message = await village(aldea(fakeTenaza(), { home }));
    expect(message.status).toBe("up");
    if (message.status !== "up") return;
    expect(message.sheetError?.line).toBe(2);
    expect(message.village.workshops.map((w) => w.name)).toEqual(["tenaza", "yunque"]);
  });

  test("a missing sheet is no error", async () => {
    const message = await village(aldea(fakeTenaza(), { home: tempHome() }));
    expect(message.status === "up" && message.sheetError).toBeFalsy();
  });

  test("a reload keeps every plot, and a new project never moves an existing one", async () => {
    const home = tempHome();
    const first = await village(aldea(fakeTenaza(), { home }));
    if (first.status !== "up") throw new Error("down");
    const plots = JSON.parse(readFileSync(join(home, "plots.json"), "utf8"));
    expect(Object.keys(plots).sort()).toEqual(["tenaza", "yunque"]);

    const grown: Board = { sessions: [{ id: "n", project: "aaa-new" }, ...board.sessions] };
    const second = await village(aldea(fakeTenaza(grown), { home }));
    if (second.status !== "up") throw new Error("down");
    for (const w of first.village.workshops) {
      expect(second.village.workshops.find((x) => x.project === w.project)?.plot).toEqual(w.plot);
    }
  });

  test("a session in a plain folder with no repo goes to the Outskirts; a real repo root gets a workshop", async () => {
    const home = tempHome();
    const repo = join(home, "a-repo");
    mkdirSync(join(repo, ".git"), { recursive: true });
    const frame: Board = {
      sessions: [
        { id: "in", project: repo },
        { id: "out", project: join(home, "plain-folder") },
        { id: "none", project: "(sin proyecto)" },
      ],
    };
    const message = await village(aldea(fakeTenaza(frame)));
    if (message.status !== "up") throw new Error("down");
    const place = (id: string) => message.village.apprentices.find((a) => a.id === id)?.place;
    expect(place("in")).toBe("workshop");
    expect(place("out")).toBe("outskirts");
    expect(place("none")).toBe("outskirts");
    expect(message.village.workshops.map((w) => w.name)).toEqual(["a-repo"]);
  });
});

function fakeTerminals() {
  const received: (string | Uint8Array)[] = [];
  const resizes: [number, number][] = [];
  const scrolls: number[] = [];
  const chosen: string[] = [];
  let events: ViewerEvents | undefined;
  const host: TerminalHost = {
    windows: async () => [{ id: "@1", name: "w", command: "sh", path: "/p" }],
    elsewhere: async () => [{ id: "@2", name: "other", command: "zsh", path: "/q" }],
    open: async () => ({ id: "@1", name: "w", command: "sh", path: "/p" }),
    attach: async (id, e) => {
      if (id !== "@1") throw new Error("no window");
      events = e;
      const viewer: TerminalViewer = {
        write: (input) => received.push(input),
        resize: (cols, rows) => resizes.push([cols, rows]),
        scroll: (lines) => scrolls.push(lines),
        choosePane: (pane) => chosen.push(pane),
        close: () => {},
      };
      return viewer;
    },
    send: async () => {},
    press: async () => {},
    screen: async () => "",
  };
  return { host, received, resizes, scrolls, chosen, attached: () => events !== undefined, emit: (bytes: Uint8Array) => events?.onData(bytes) };
}

async function until(check: () => boolean | Promise<boolean>) {
  for (let i = 0; i < 100 && !(await check()); i++) await Bun.sleep(20);
  expect(await check()).toBe(true);
}

function connect(port: number, window: string, origin: string) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/api/terminal?window=${window}`, { headers: { origin } } as never);
  socket.binaryType = "arraybuffer";
  cleanup.push(() => socket.close());
  return socket;
}

describe("terminal websocket", () => {
  test("refuses a foreign Origin before upgrading, on both terminal routes", async () => {
    const server = aldea(fakeTenaza(), undefined, fakeTerminals().host);
    for (const path of ["/api/terminal?window=@1", "/api/terminals", "/api/terminals/elsewhere"]) {
      const response = await fetch(`http://127.0.0.1:${server.port}${path}`, { headers: { origin: "http://evil.example" } });
      expect(response.status).toBe(403);
    }
  });

  test("opens the terminal on the pane asked for, and tells a tmux too old from a window that is gone", async () => {
    const asked: unknown[] = [];
    const server = aldea(fakeTenaza(), undefined, {
      ...fakeTerminals().host,
      attach: async (id, _events, pane) => {
        asked.push([id, pane]);
        throw id === "@1" ? new HostTooOld("old") : new Error("gone");
      },
    });
    const codeOf = (query: string) =>
      new Promise((resolve) => (connect(server.port!, query, `http://127.0.0.1:${server.port}`).onclose = ({ code }) => resolve(code)));
    expect(await codeOf("@1&pane=%253")).toBe(HOST_TOO_OLD);
    expect(await codeOf("@2")).toBe(1011);
    expect(asked).toEqual([["@1", "%3"], ["@2", undefined]]);
  });

  test("carries keystrokes verbatim, output back, and resizes, scrolls and panes by their own messages", async () => {
    const terminals = fakeTerminals();
    const server = aldea(fakeTenaza(), undefined, terminals.host);
    const socket = connect(server.port!, "@1", `http://127.0.0.1:${server.port}`);
    const output: Uint8Array[] = [];
    socket.onmessage = (event) => output.push(new Uint8Array(event.data as ArrayBuffer));
    await new Promise((resolve) => (socket.onopen = resolve));

    socket.send(resizeMessage(90, 20));
    socket.send(scrollMessage(-3));
    socket.send(paneMessage("%4"));
    socket.send('\x03{"not":"json"}\x1b[A');
    terminals.emit(new Uint8Array([104, 105]));

    await until(() => terminals.received.length === 1 && output.length === 1 && terminals.scrolls.length === 1);
    expect(terminals.resizes).toEqual([[90, 20]]);
    expect(terminals.scrolls).toEqual([-3]);
    expect(terminals.chosen).toEqual(["%4"]);
    expect(terminals.received).toEqual(['\x03{"not":"json"}\x1b[A']);
    expect(Array.from(output[0]!)).toEqual([104, 105]);
  });

  test("a burst of reads reaches the page in a couple of messages, every byte in order", async () => {
    const terminals = fakeTerminals();
    const server = aldea(fakeTenaza(), undefined, terminals.host);
    const socket = connect(server.port!, "@1", `http://127.0.0.1:${server.port}`);
    const output: Uint8Array[] = [];
    socket.onmessage = (event) => output.push(new Uint8Array(event.data as ArrayBuffer));
    await new Promise((resolve) => (socket.onopen = resolve));
    await until(() => terminals.emit !== undefined);
    await Bun.sleep(20);

    const read: number[] = [];
    for (let i = 0; i < 2000; i++) {
      const chunk = new TextEncoder().encode(`${i}\n`);
      read.push(...chunk);
      terminals.emit(chunk);
    }

    await until(() => output.reduce((sum, chunk) => sum + chunk.length, 0) === read.length);
    expect(output.length).toBeLessThanOrEqual(3);
    expect(output.flatMap((chunk) => Array.from(chunk))).toEqual(read);
  });

  test("output held for the next frame still arrives when the window exits", async () => {
    let events: ViewerEvents | undefined;
    const host: TerminalHost = {
      ...fakeTerminals().host,
      attach: async (_id, e) => {
        events = e;
        return { write: () => {}, resize: () => {}, scroll: () => {}, choosePane: () => {}, close: () => {} };
      },
    };
    const server = aldea(fakeTenaza(), undefined, host);
    const socket = connect(server.port!, "@1", `http://127.0.0.1:${server.port}`);
    const output: number[] = [];
    socket.onmessage = (event) => output.push(...new Uint8Array(event.data as ArrayBuffer));
    const closed = new Promise((resolve) => (socket.onclose = resolve));
    await new Promise((resolve) => (socket.onopen = resolve));
    await until(() => events !== undefined);

    events!.onData(new Uint8Array([1]));
    events!.onData(new Uint8Array([2]));
    events!.onExit();
    await closed;
    expect(output).toEqual([1, 2]);
  });

  test("closes the socket when the window is gone", async () => {
    const server = aldea(fakeTenaza(), undefined, fakeTerminals().host);
    const socket = connect(server.port!, "@404", `http://127.0.0.1:${server.port}`);
    const closed = new Promise<number>((resolve) => (socket.onclose = (event) => resolve(event.code)));
    expect(await closed).toBe(1011);
  });

  test("is not reachable through the machine's LAN address", async () => {
    const server = aldea(fakeTenaza(), undefined, fakeTerminals().host);
    const lan = Object.values(networkInterfaces())
      .flat()
      .find((address) => address?.family === "IPv4" && !address.internal);
    if (!lan) return;
    await expect(fetch(`http://${lan.address}:${server.port}/api/terminals`)).rejects.toThrow();
  });
});

describe("create apprentice", () => {
  function withHost(clone = true) {
    const root = realpathSync(tempHome());
    if (clone) mkdirSync(join(root, "code", "yunque", ".git"), { recursive: true });
    const opened: OpenWindow[] = [];
    const host: TerminalHost = {
      ...fakeTerminals().host,
      open: async (window) => {
        opened.push(window);
        return { id: "@7", name: window.name, command: "claude", path: window.cwd };
      },
    };
    const running = startServer({
      port: 0,
      tenazaUrl: fakeTenaza(),
      page: new Response("page"),
      retryMs: 20,
      terminals: host,
      places: placesIn(root),
      apprentice: { claude: "/stubs/claude" },
    });
    cleanup.push(running.stop);
    const base = `http://127.0.0.1:${running.server.port}`;
    const ready = async () => void (await nextMessage(await fetch(`${base}/api/village`)));
    const post = (body: unknown, headers: Record<string, string> = {}) =>
      fetch(`${base}/api/apprentice`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
    return { root, opened, ready, post, base };
  }

  test("opens one window in the project's folder running claude with a prompt that names the project and ticket", async () => {
    const { root, opened, ready, post } = withHost();
    await ready();
    const response = await post({ project: "yunque", ticket: "aldea-v1/10" });
    expect(response.status).toBe(200);
    expect(((await response.json()) as { window: { id: string } }).window.id).toBe("@7");
    expect(opened).toHaveLength(1);
    expect(opened[0]).toMatchObject({ name: "aldea-v1/10", cwd: join(root, "code", "yunque") });
    expect(opened[0]!.command).toStartWith("'/stubs/claude' 'Your first shell command must be exactly: tenaza label project=yunque ticket=aldea-v1/10.");
  });

  test("answers 403 to a foreign Origin, 405 to a PUT, 404 for an unknown workshop, 400 for an unsafe word", async () => {
    const { opened, ready, post, base } = withHost();
    await ready();
    expect((await post({ project: "yunque", ticket: "1" }, { origin: "http://evil.example" })).status).toBe(403);
    expect((await fetch(`${base}/api/apprentice`, { method: "PUT" })).status).toBe(405);
    expect((await post({ project: "nowhere", ticket: "1" })).status).toBe(404);
    expect((await post({ project: "yunque", ticket: "1; rm -rf ~" })).status).toBe(400);
    expect((await post({ project: "yunque", ticket: 7 })).status).toBe(400);
    expect(opened).toEqual([]);
  });

  test("refuses when the project's folder is not found, and has no route without a terminal host", async () => {
    const { opened, ready, post } = withHost(false);
    const bare = aldea(fakeTenaza());
    expect((await fetch(`http://127.0.0.1:${bare.port}/api/apprentice`, { method: "POST" })).status).toBe(404);
    await ready();
    const response = await post({ project: "yunque", ticket: "1" });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "no-repo" });
    expect(opened).toEqual([]);
  });

  test("a git that fails while the folder is looked up answers 502 and opens nothing", async () => {
    const repo = realpathSync(tempHome());
    Bun.spawnSync(["git", "init", "-q", repo]);
    appendFileSync(join(repo, ".git", "config"), "[[[broken\n");
    const opened: OpenWindow[] = [];
    const terminals: TerminalHost = { ...fakeTerminals().host, open: async (window) => (opened.push(window), { id: "@1", name: window.name, command: "", path: window.cwd }) };
    const running = startServer({ port: 0, tenazaUrl: fakeTenaza({ sessions: [{ id: "r", project: repo }] }), page: new Response("page"), retryMs: 20, terminals, places: placesIn(tempHome()) });
    cleanup.push(running.stop);
    const base = `http://127.0.0.1:${running.server.port}`;
    await nextMessage(await fetch(`${base}/api/village`));
    const response = await fetch(`${base}/api/apprentice`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ project: repo, ticket: "1" }) });
    expect(response.status).toBe(502);
    expect(opened).toEqual([]);
  });
});

describe("train agent", () => {
  function withTickets(sessions: Board["sessions"], host?: Partial<TerminalHost>) {
    const root = realpathSync(tempHome());
    for (const name of ["yunque", "tenaza"]) mkdirSync(join(root, "code", name, ".git"), { recursive: true });
    const feature = join(root, ".yun", "artifacts", "yunque", "v1");
    mkdirSync(feature, { recursive: true });
    for (const n of ["01", "02", "03"]) writeFileSync(join(feature, `${n}-t.md`), `# ${n} — T${n}\n\n**Status:** open\n`);
    const home = tempHome();
    writeFileSync(join(home, "workshops.toml"), '[yunque]\ntickets = "artifacts:yunque"\n');
    const opened: OpenWindow[] = [];
    const terminals: TerminalHost = {
      ...fakeTerminals().host,
      open: async (window) => {
        opened.push(window);
        return { id: `@${opened.length}`, name: window.name, command: "claude", path: window.cwd };
      },
      ...host,
    };
    const running = startServer({
      port: 0,
      tenazaUrl: fakeTenaza({ sessions }),
      page: new Response("page"),
      retryMs: 20,
      terminals,
      world: { home },
      places: placesIn(root),
      apprentice: { claude: "/stubs/claude" },
    });
    cleanup.push(running.stop);
    const base = `http://127.0.0.1:${running.server.port}`;
    const ready = async () => void (await nextMessage(await fetch(`${base}/api/village`)));
    const train = async () => {
      const response = await fetch(`${base}/api/apprentice`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ project: "yunque" }) });
      return { status: response.status, body: (await response.json()) as { ticket?: string; window?: { id: string }; error?: string } };
    };
    return { opened, ready, train, base, root };
  }

  test("takes the first open ticket no live agent holds, in the panel's order", async () => {
    const { opened, ready, train } = withTickets([{ id: "a", project: "yunque", ticket: "v1/01" }]);
    await ready();
    const { status, body } = await train();
    expect(status).toBe(200);
    expect(body.ticket).toBe("v1/02");
    expect(opened[0]!.command).toContain("tenaza label project=yunque ticket=v1/02.");
  });

  test("two trainings in a row take different tickets: a window still waiting holds its own", async () => {
    const { opened, ready, train } = withTickets([{ id: "a", project: "yunque", ticket: "v1/01" }]);
    await ready();
    const [first, second] = await Promise.all([train(), train()]);
    expect([first.body.ticket, second.body.ticket].sort()).toEqual(["v1/02", "v1/03"]);
    expect(opened).toHaveLength(2);
  });

  test("with every open ticket held, the agent starts free, labelled with its project alone", async () => {
    const held = ["v1/01", "v1/02", "v1/03"].map((ticket, i) => ({ id: `s${i}`, project: "yunque", ticket }));
    const { root, opened, ready, train } = withTickets(held);
    await ready();
    const { status, body } = await train();
    expect(status).toBe(200);
    expect(body.ticket).toBeUndefined();
    expect(opened[0]).toMatchObject({ name: "yunque" });
    expect(opened[0]!.command).toContain(`tenaza label project=yunque. In the harness this is project yunque, whose artifacts are in ${root}/.yun/artifacts/yunque/. Then wait for instructions`);
    expect(opened[0]!.command).not.toContain("ticket=");
  });

  test("a project with no ticket source starts a free agent too", async () => {
    const { root, opened, ready, base } = withTickets([{ id: "a", project: "tenaza" }]);
    await ready();
    const response = await fetch(`${base}/api/apprentice`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ project: "tenaza" }) });
    expect(response.status).toBe(200);
    expect(opened[0]!.command).toContain(`tenaza label project=tenaza. In the harness this is project tenaza, whose artifacts are in ${root}/.yun/artifacts/tenaza/. Then wait`);
  });

  test("resumes a baton with an agent labelled by its project alone, and refuses a file the handoffs do not list", async () => {
    const { opened, ready, base, root } = withTickets([]);
    mkdirSync(join(root, ".yun", "handoffs"), { recursive: true });
    writeFileSync(join(root, ".yun", "handoffs", "handoff-yunque-x.md"), "# Handoff\n");
    await ready();
    const post = (body: unknown) =>
      fetch(`${base}/api/apprentice`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    expect((await post({ project: "yunque", baton: "../handoffs/handoff-yunque-x.md" })).status).toBe(404);
    expect((await post({ project: "yunque", baton: "handoff-yunque-x.md", ticket: "v1/01" })).status).toBe(400);
    expect((await post({ project: "yunque", baton: 7 })).status).toBe(400);
    expect(opened).toEqual([]);
    const response = await post({ project: "yunque", baton: "handoff-yunque-x.md" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ window: { id: "@1", name: "yunque", command: "claude", path: join(root, "code", "yunque") } });
    expect(opened[0]!.command).toContain(`tenaza label project=yunque. In the harness this is project yunque, whose artifacts are in ${root}/.yun/artifacts/yunque/. Then read the baton ${root}/.yun/handoffs/handoff-yunque-x.md`);
    expect(opened[0]!.command).not.toContain("ticket=");
  });

  test("on a path-named workshop, Delegate, Train and Resume label with its path and name the folder its tickets are read from", async () => {
    const repo = join(realpathSync(tempHome()), "estudio");
    Bun.spawnSync(["git", "init", "-q", repo]);
    const { opened, ready, base, root } = withTickets([{ id: "a", project: repo }]);
    mkdirSync(join(root, ".yun", "artifacts", "estudio", "v2"), { recursive: true });
    for (const n of ["07", "08"]) writeFileSync(join(root, ".yun", "artifacts", "estudio", "v2", `${n}-t.md`), `# ${n} — T${n}\n\n**Status:** open\n`);
    mkdirSync(join(root, ".yun", "handoffs"), { recursive: true });
    writeFileSync(join(root, ".yun", "handoffs", "handoff-estudio-x.md"), "# Handoff\n");
    await ready();
    const message = await nextMessage(await fetch(`${base}/api/village`));
    expect(message.status === "up" && message.village.workshops.map((w) => w.project)).toContain(repo);
    const post = (body: unknown) =>
      fetch(`${base}/api/apprentice`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

    expect((await post({ project: repo, ticket: "v2/07" })).status).toBe(200);
    expect(((await (await post({ project: repo })).json()) as { ticket?: string }).ticket).toBe("v2/08");
    expect((await post({ project: repo, baton: "handoff-estudio-x.md" })).status).toBe(200);

    expect(opened.map((w) => w.cwd)).toEqual([repo, repo, repo]);
    const [delegate, train, resume] = opened.map((w) => w.command);
    expect(delegate).toContain(`tenaza label project=${repo} ticket=v2/07. In the harness this is project estudio, whose artifacts are in ${root}/.yun/artifacts/estudio/. Then read ticket v2/07 of project estudio`);
    expect(train).toContain(`tenaza label project=${repo} ticket=v2/08. In the harness this is project estudio`);
    expect(resume).toContain(`tenaza label project=${repo}. In the harness this is project estudio, whose artifacts are in ${root}/.yun/artifacts/estudio/. Then read the baton`);
  });

  describe("with sessions that carry no label", () => {
    const git = (dir: string, ...args: string[]) => Bun.spawnSync(["git", "-C", dir, "-c", "user.email=t@t", "-c", "user.name=t", ...args]);
    const repo = (dir: string) => {
      Bun.spawnSync(["git", "init", "-q", dir]);
      git(dir, "commit", "--allow-empty", "-q", "-m", "init");
      return dir;
    };
    const worktreeOf = (clone: string, dir: string) => {
      git(clone, "worktree", "add", "-q", "-b", dir.split("/").slice(-2).join("-"), dir);
      return dir;
    };

    async function village(root: string, sessions: string[], sheet = "") {
      const home = tempHome();
      writeFileSync(join(home, "workshops.toml"), sheet);
      const opened: OpenWindow[] = [];
      const terminals: TerminalHost = {
        ...fakeTerminals().host,
        open: async (window) => (opened.push(window), { id: `@${opened.length}`, name: window.name, command: "claude", path: window.cwd }),
      };
      const running = startServer({
        port: 0,
        tenazaUrl: fakeTenaza({ sessions: sessions.map((project, i) => ({ id: `s${i}`, project })) }),
        page: new Response("page"),
        retryMs: 20,
        terminals,
        world: { home },
        places: placesIn(root),
        apprentice: { claude: "/stubs/claude" },
      });
      cleanup.push(running.stop);
      const base = `http://127.0.0.1:${running.server.port}`;
      const message = await nextMessage(await fetch(`${base}/api/village`));
      if (message.status !== "up") throw new Error("down");
      const post = async (path: string, body: unknown) =>
        (await fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).status;
      const queue = (await (await fetch(`${base}/api/queue`)).json()) as HomedQueue;
      return { opened, post, channels: Object.values(queue.homes).map((home) => home.project), places: message.village.apprentices.map((a) => a.place), workshops: message.village.workshops.map((w) => w.project), homes: message.village.apprentices.map((a) => a.project) };
    }

    test("each stands in its project's workshop, and Delegate, Train and the terminal open in the project's clone", async () => {
      const root = realpathSync(tempHome());
      const named = repo(join(root, "code", "old-name"));
      const estudio = repo(join(root, "code", "estudio"));
      const tool = repo(join(root, "code", "tool"));
      const worktree = worktreeOf(estudio, join(root, ".yun", "worktrees", "estudio", "aw", "v2", "03-abc"));
      const { opened, post, workshops, homes } = await village(root, [named, worktree, tool], `[yunque]\npath = "${named}"\n`);
      expect(workshops).toEqual(["estudio", "tool", "yunque"]);
      expect(homes).toEqual(["yunque", "estudio", "tool"]);
      for (const project of ["yunque", "estudio", "tool"]) {
        expect(await post("/api/apprentice", { project, ticket: "v2/03" })).toBe(200);
        expect(await post("/api/apprentice", { project })).toBe(200);
        expect(await post("/api/shell", { project })).toBe(200);
      }
      expect(opened.map((w) => w.cwd)).toEqual([named, named, named, estudio, estudio, estudio, tool, tool, tool]);
      expect(opened[3]!.command).toContain(`tenaza label project=estudio ticket=v2/03. In the harness this is project estudio, whose artifacts are in ${root}/.yun/artifacts/estudio/.`);
    });

    test("a project whose only trace is a worktree still opens in the clone the worktree was cut from", async () => {
      const root = realpathSync(tempHome());
      const clone = repo(join(root, "elsewhere", "horno"));
      const { opened, post } = await village(root, [worktreeOf(clone, join(root, ".yun", "worktrees", "horno", "fix-x"))]);
      expect(await post("/api/apprentice", { project: "horno", ticket: "v1/01" })).toBe(200);
      expect(opened.map((w) => w.cwd)).toEqual([clone]);
    });

    test("a worktree of yunque named like a project never takes that project's agents or its terminal", async () => {
      const root = realpathSync(tempHome());
      const yunque = repo(join(root, "code", "agentic"));
      const fragua = repo(join(root, "code", "fragua"));
      const lent = worktreeOf(yunque, join(root, "orca", "agentic", "fragua"));
      for (const table of ["[fragua]\n", ""]) {
        const { opened, post, homes, channels } = await village(root, [lent], `[yunque]\npath = "${yunque}"\n${table}`);
        expect([homes, channels]).toEqual([["fragua"], ["fragua"]]);
        expect(await post("/api/work", { order: "o1", project: "fragua", text: "hola" })).toBe(200);
        expect(await post("/api/shell", { project: "fragua" })).toBe(200);
        expect(new Set(opened.map((w) => w.cwd))).toEqual(new Set([fragua]));
        expect(opened[0]!.command).toContainEqual(expect.stringContaining("tenaza label project=fragua."));
      }
    });

    test("any clone's worktree named like another project is not that project's folder either", async () => {
      const root = realpathSync(tempHome());
      const lent = worktreeOf(repo(join(root, "code", "arsenal")), join(root, "orca", "arsenal", "crisol"));
      const { opened, post } = await village(root, [lent], "[crisol]\n");
      expect(await post("/api/apprentice", { project: "crisol", ticket: "v1/01" })).toBe(409);
      expect(opened).toEqual([]);
    });

    test("a worktree named like no project is a workshop of its own, and what it opens opens in it", async () => {
      const root = realpathSync(tempHome());
      const yunque = repo(join(root, "code", "yunque"));
      const lent = worktreeOf(yunque, join(root, "orca", "agentic", "marakihau"));
      const { opened, post, workshops } = await village(root, [lent]);
      expect(workshops).toEqual([lent]);
      expect(await post("/api/shell", { project: lent })).toBe(200);
      expect(await post("/api/apprentice", { project: lent, ticket: "v1/01" })).toBe(200);
      expect(opened.map((w) => w.cwd)).toEqual([lent, lent]);
    });

    test("of two clones with one name, the one right in the projects folder is where the project opens", async () => {
      const root = realpathSync(tempHome());
      const [older, clone] = [repo(join(root, "code", "group", "legal")), repo(join(root, "code", "legal"))];
      const { opened, post, homes } = await village(root, [older, clone]);
      expect(homes).toEqual(["legal", "legal"]);
      expect(await post("/api/apprentice", { project: "legal", ticket: "v1/01" })).toBe(200);
      expect(opened.map((w) => w.cwd)).toEqual([clone]);
    });

    test("an agent opened in a folder that only groups repos is of no project, though a table has the folder's name", async () => {
      const root = realpathSync(tempHome());
      repo(join(root, "code", "yunque", "yunque-plugins"));
      const { places, channels } = await village(root, [join(root, "code", "yunque")], "[yunque]\n");
      expect(places).toEqual(["outskirts"]);
      expect(channels).toEqual([undefined]);
    });

    test("a folder that holds no repo of its own is not a project's: nothing opens there", async () => {
      const root = realpathSync(tempHome());
      const plugins = repo(join(root, "code", "yunque", "yunque-plugins"));
      const { opened, post, workshops } = await village(root, [plugins], "[yunque]\n");
      expect(workshops).toEqual(["yunque", "yunque-plugins"]);
      expect(await post("/api/apprentice", { project: "yunque", ticket: "v1/01" })).toBe(409);
      expect(await post("/api/shell", { project: "yunque" })).toBe(409);
      expect(await post("/api/apprentice", { project: "yunque-plugins", ticket: "v1/01" })).toBe(200);
      expect(opened.map((w) => w.cwd)).toEqual([plugins]);
    });
  });

  test("a GET says whether training can work, and why not", async () => {
    const ok = withTickets([]);
    expect(await (await fetch(`${ok.base}/api/apprentice`)).json()).toEqual({ ready: true });
    const noTmux = withTickets([], { available: async () => false });
    expect(await (await fetch(`${noTmux.base}/api/apprentice`)).json()).toEqual({ ready: false, reason: "tmux" });
    const bare = aldea(fakeTenaza());
    expect(await (await fetch(`http://127.0.0.1:${bare.port}/api/apprentice`)).json()).toEqual({ ready: false, reason: "tmux" });
  });
});

describe("work he asks for in his own words", () => {
  const TEXT = `arreglá "los títulos" $HOME`;
  const pane = (n: number) => ({ socket: "/s", pane: `%${n}` });

  async function asking({ refuse, yunque = true, projects = true }: { refuse?: Error; yunque?: boolean; projects?: boolean } = {}) {
    const root = realpathSync(tempHome());
    for (const name of ["telar", "horno"]) Bun.spawnSync(["git", "init", "-q", join(root, "code", name)]);
    if (yunque) {
      mkdirSync(join(root, ".yun", "artifacts", "telar", "v1"), { recursive: true });
      writeFileSync(join(root, ".yun", "artifacts", "telar", "v1", "01-t.md"), "# 01 — T\n\n**Status:** open\n");
    }
    const home = tempHome();
    writeFileSync(join(home, "workshops.toml"), "[lost]\n");
    const opened: OpenWindow[] = [];
    const closed = new Set<string>();
    const windowOf = (n: number) => ({ id: `@${n}`, name: "w", command: "claude", path: root, tmux: { socket: "/s", panes: [`%${n}`] } });
    const terminals: TerminalHost = {
      ...fakeTerminals().host,
      windows: async () => opened.map((_, i) => windowOf(i + 1)).filter(({ id }) => !closed.has(id)),
      open: async (window) => {
        if (refuse) throw refuse;
        opened.push(window);
        return windowOf(opened.length);
      },
    };
    let push = (_: Board["sessions"]) => {};
    const tenaza = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      idleTimeout: 0,
      fetch: () =>
        new Response(
          new ReadableStream({
            start(controller) {
              push = (sessions) => controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ v: 1, sessions })}\n\n`));
              push([]);
            },
          }),
          { headers: { "content-type": "text/event-stream" } },
        ),
    });
    cleanup.push(() => void tenaza.stop(true));
    const running = startServer({
      port: 0,
      tenazaUrl: `http://127.0.0.1:${tenaza.port}`,
      page: new Response("page"),
      retryMs: 20,
      terminals,
      world: { home },
      places: projects ? placesIn(root) : { yunque: placesIn(root).yunque },
      apprentice: { claude: "/stubs/claude" },
    });
    cleanup.push(running.stop);
    const base = `http://127.0.0.1:${running.server.port}`;
    await nextMessage(await fetch(`${base}/api/village`));
    let orders = 0;
    const ask = async (body: Record<string, unknown>, headers: Record<string, string> = {}) => {
      const response = await fetch(`${base}/api/work`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ order: `o${++orders}`, text: TEXT, ...body }) });
      return { status: response.status, body: (await response.json().catch(() => ({}))) as { thread?: string; error?: string } };
    };
    const queue = async () => (await (await fetch(`${base}/api/queue`)).json()) as HomedQueue;
    const live = async (sessions: Board["sessions"]) => {
      push(sessions);
      for (let i = 0; i < 100 && !sessions.every(({ id }) => seen.items.some((item) => item.id === id)); i++) {
        await Bun.sleep(10);
        seen = await queue();
      }
      return seen;
    };
    let seen = await queue();
    const idea = async (body: Record<string, unknown>, headers: Record<string, string> = {}) => {
      const response = await fetch(`${base}/api/idea`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ action: "note", project: "telar", text: TEXT, ...body }) });
      return { status: response.status, body: (await response.json().catch(() => ({}))) as { id?: string; error?: string } };
    };
    const ideas = join(root, ".yun", "ideas");
    const file = (project = "telar") => readFileSync(join(ideas, `${project}.md`), "utf8");
    const byHand = (text: string, project = "telar") => {
      mkdirSync(ideas, { recursive: true });
      writeFileSync(join(ideas, `${project}.md`), text);
    };
    return { root, opened, closed, ask, queue, live, base, idea, ideas, file, byHand };
  }

  test("opens an agent with his words in a project whose workshop does not stand, and takes none of its tickets", async () => {
    const { root, opened, ask } = await asking();
    expect(await ask({ project: "telar" })).toMatchObject({ status: 200, body: { thread: "new:o1" } });
    expect(opened).toHaveLength(1);
    const { cwd, command } = opened[0]!;
    expect(cwd).toBe(join(root, "code", "telar"));
    expect(command).toHaveLength(2);
    expect(command![1]).toStartWith("Your first shell command must be exactly: tenaza label project=telar. In the harness this is project telar,");
    expect(command![1]).toEndWith(`\n\n${TEXT}`);
    expect(command![1]).not.toContain("v1/01");
  });

  test("with no project, opens in the projects folder with no label", async () => {
    const { root, opened, ask, queue } = await asking();
    expect((await ask({ think: true })).status).toBe(200);
    expect(opened[0]!.cwd).toBe(join(root, "code"));
    expect(opened[0]!.command![1]).not.toContain("project=");
    expect((await queue()).homes["new:o1"]).toEqual({});
  });

  test("refuses a project the channels do not have, a foreign origin, and an order with nothing to do", async () => {
    const { opened, ask, base } = await asking();
    for (const project of ["nowhere", "../telar", "telar; rm -rf ~", ""]) expect((await ask({ project })).status).toBe(404);
    expect((await ask({ project: "telar" }, { origin: "http://evil.example" })).status).toBe(403);
    for (const wrong of [{ text: "  " }, { text: 7 }, { project: 7 }, { order: undefined }, { order: "a b" }, { think: "yes" }]) expect((await ask({ project: "telar", ...wrong })).status).toBe(400);
    expect((await fetch(`${base}/api/work`)).status).toBe(405);
    expect(opened).toEqual([]);
  });

  test("one order opens one agent, however many times it comes", async () => {
    const { opened, ask } = await asking();
    const [first, second] = await Promise.all([ask({ project: "telar", order: "same" }), ask({ project: "telar", order: "same" })]);
    expect(first).toEqual(second);
    expect(opened).toHaveLength(1);
  });

  test("says why it could not open, and leaves no thread", async () => {
    const long = await asking({ refuse: new CommandTooLong("command too long") });
    expect(await long.ask({ project: "telar" })).toEqual({ status: 413, body: { error: "long" } });
    expect((await long.queue()).items).toEqual([]);
    expect(await (await asking({ projects: false })).ask({})).toEqual({ status: 503, body: { error: "projects" } });
    expect(await (await asking()).ask({ project: "lost" })).toEqual({ status: 409, body: { error: "no-repo" } });
  });

  test("its thread is there at once, with his words, and is starting", async () => {
    const { ask, queue, base } = await asking();
    await ask({ project: "telar" });
    const { items, homes } = await queue();
    expect(items).toMatchObject([{ kind: "session", id: "new:o1", starting: { id: "@1" }, wrote: true, state: "stalled", talk: { ok: true, count: 1, request: { who: "you", text: TEXT } } }]);
    expect(homes["new:o1"]).toEqual({ project: "telar" });
    expect(await (await fetch(`${base}/api/talk?agent=new:o1`)).json()).toMatchObject({ ok: true, older: false, says: [{ who: "you", text: TEXT }] });
  });

  test("each of two started in a row becomes its own pane's session, whichever Tenaza reports first", async () => {
    const { root, ask, live } = await asking();
    await ask({ project: "telar", text: "uno" });
    await ask({ project: "telar", text: "dos" });
    const half = await live([{ id: "second", project: join(root, "code", "telar"), tmux: pane(2) }]);
    expect(half.became).toEqual({ "new:o2": { session: "second" } });
    expect(half.items.map(({ id }) => id).sort()).toEqual(["new:o1", "second"]);
    expect(half.homes["second"]).toEqual({ project: "telar" });
    const whole = await live([
      { id: "helper", project: "telar", parentId: "first", tmux: pane(1) },
      { id: "second", project: "telar", tmux: pane(2) },
      { id: "first", project: "telar", tmux: pane(1) },
      { id: "stranger", project: join(root, "code"), tmux: pane(9) },
    ]);
    expect(whole.became).toEqual({ "new:o1": { session: "first" }, "new:o2": { session: "second" } });
    expect(whole.items.find(({ id }) => id === "first")).toMatchObject({ wrote: true });
    expect(whole.items.find(({ id }) => id === "stranger")).not.toHaveProperty("wrote");
  });

  test("two started at once in different projects each become their own, before either has labelled itself", async () => {
    const { root, ask, live } = await asking();
    await Promise.all([ask({ project: "telar", text: "uno" }), ask({ project: "horno", text: "dos" })]);
    const { became, homes, items } = await live([
      { id: "h", project: join(root, "code", "horno"), tmux: pane(2) },
      { id: "t", project: join(root, "code", "telar"), tmux: pane(1) },
    ]);
    expect(became).toEqual({ "new:o1": { session: "t" }, "new:o2": { session: "h" } });
    expect([homes["t"], homes["h"]]).toEqual([{ project: "telar" }, { project: "horno" }]);
    expect(items.map(({ id, project }) => `${id} ${project}`).sort()).toEqual(["h horno", "t telar"]);
  });

  test("one whose window closed before it had a session says so, and its thread goes", async () => {
    const { ask, closed, queue } = await asking();
    await ask({ project: "telar" });
    closed.add("@1");
    const { items, became } = await queue();
    expect(items).toEqual([]);
    expect(became).toEqual({ "new:o1": { closed: true } });
  });

  describe("ideas", () => {
    const today = new Date().toLocaleDateString("sv");
    const SHELL = 'un "timer" con \'comillas\', $(touch pwned) `touch pwned` $HOME\n\n- y una lista';

    test("one is noted in its project's file, whole, and shows in its channel outside the number", async () => {
      const { root, file, idea, queue } = await asking();
      const { status, body } = await idea({ text: `  ${SHELL}\n` });
      expect(status).toBe(200);
      expect(file()).toBe(`# Ideas: telar\n\n- ${today} · open · ${SHELL.replace("\n\n- y", "\n\n  - y")}\n`);
      const { items, homes, waiting } = await queue();
      expect(items).toMatchObject([{ kind: "idea", id: body.id, project: "telar", state: "stalled", at: today, text: SHELL }]);
      expect(homes[body.id!]).toEqual({ project: "telar" });
      expect(waiting).toBe(0);
      expect(readdirSync(root).sort()).toEqual([".yun", "code"]);
      expect(readdirSync(join(root, ".yun", "ideas"))).toEqual(["telar.md"]);
    });

    test("one written by hand is there too, and what was changed since it was read stays", async () => {
      const { byHand, file, idea, queue } = await asking();
      byHand("Mis ideas\n\n- que hable\n- 2026-12-01 · taken · ya está\n- 2026-12-02 · discarded · no va\n\nFin.\n");
      const [one] = (await queue()).items;
      expect(one).toMatchObject({ kind: "idea", text: "que hable" });
      byHand(`Otra nota\n\n${file()}`);
      expect((await idea({ action: "discard", id: one!.id })).status).toBe(200);
      expect(file()).toBe("Otra nota\n\nMis ideas\n\n- discarded · que hable\n- 2026-12-01 · taken · ya está\n- 2026-12-02 · discarded · no va\n\nFin.\n");
      expect((await queue()).items).toEqual([]);
    });

    test("undoing takes out only that one, and not once it is no longer the open one he saw", async () => {
      const { byHand, file, idea } = await asking();
      byHand("Notas.\n");
      const { id } = (await idea({})).body;
      expect((await idea({ action: "undo", id })).status).toBe(200);
      expect(file()).toBe("Notas.\n\n");
      expect(await idea({ action: "undo", id })).toEqual({ status: 409, body: { error: "changed" } });
      const again = (await idea({})).body.id;
      await idea({ action: "discard", id: again });
      expect((await idea({ action: "undo", id: again })).status).toBe(409);
      expect(file()).toContain("· discarded ·");
    });

    test("a project the channels do not have, a foreign origin and an order with nothing in it write nothing", async () => {
      const { root, idea, base } = await asking();
      for (const project of ["nowhere", "../telar", "../../telar", "telar/../horno", "telar\0", "TELAR", ".", ""]) expect((await idea({ project })).status).toBe(404);
      expect((await idea({}, { origin: "http://evil.example" })).status).toBe(403);
      for (const wrong of [{ text: " \n" }, { text: 7 }, { project: 7 }, { action: "burn" }, { action: "undo" }, { action: "discard", id: 7 }]) expect((await idea(wrong)).status).toBe(400);
      expect((await fetch(`${base}/api/idea`)).status).toBe(405);
      expect(existsSync(join(root, ".yun", "ideas"))).toBe(false);
    });

    test("without Yunque's home none is noted, and the folder is not made", async () => {
      const { root, idea } = await asking({ yunque: false });
      expect(await idea({})).toEqual({ status: 503, body: { error: "yunque" } });
      expect(existsSync(join(root, ".yun"))).toBe(false);
    });

    test("a project whose name is a path has no file", async () => {
      const { root, idea, live } = await asking();
      await live([{ id: "a", project: ".." }]);
      expect((await idea({ project: ".." })).status).toBe(404);
      expect(existsSync(join(root, ".yun", "ideas"))).toBe(false);
    });

    test("starting one takes it whole to an agent that thinks it through, and marks it once the agent has a session", async () => {
      const { root, opened, file, idea, ask, queue, live } = await asking();
      const { id } = (await idea({ text: SHELL })).body;
      expect(await ask({ project: "telar", text: SHELL, think: true, idea: id })).toMatchObject({ status: 200 });
      expect(opened[0]!.command![1]).toEndWith(`\n\n${SHELL}`);
      expect(opened[0]!.command![1]).toContain("build nothing until they tell you to");
      expect(file()).toContain("· open ·");
      expect((await queue()).items.map(({ kind }) => kind)).toEqual(["session"]);
      expect(await ask({ project: "telar", text: SHELL, think: true, idea: id })).toEqual({ status: 409, body: { error: "changed" } });
      await live([{ id: "s", project: join(root, "code", "telar"), tmux: pane(1) }]);
      expect(file()).toContain("· taken ·");
      expect(opened).toHaveLength(1);
    });

    test("one whose agent does not open stays open", async () => {
      const long = await asking({ refuse: new CommandTooLong("command too long") });
      const { id } = (await long.idea({})).body;
      expect(await long.ask({ project: "telar", think: true, idea: id })).toEqual({ status: 413, body: { error: "long" } });
      expect(long.file()).toContain("· open ·");
      const { ask, closed, idea, queue, file } = await asking();
      const other = (await idea({})).body.id;
      await ask({ project: "telar", think: true, idea: other });
      closed.add("@1");
      expect((await queue()).items).toMatchObject([{ id: other }]);
      expect(file()).toContain("· open ·");
    });

    test("one changed by hand while it waited opens no agent", async () => {
      const { opened, byHand, file, idea, ask } = await asking();
      const { id } = (await idea({ text: "un timer" })).body;
      byHand(file().replace("un timer", "dos timers"));
      expect(await ask({ project: "telar", text: "un timer", think: true, idea: id })).toEqual({ status: 409, body: { error: "changed" } });
      expect(opened).toEqual([]);
    });
  });
});

describe("a workshop's shell", () => {
  function withShells(sessions: Board["sessions"], sheet = "") {
    const root = tempHome();
    mkdirSync(join(root, "code", "tenaza", ".git"), { recursive: true });
    const home = tempHome();
    writeFileSync(join(home, "workshops.toml"), sheet);
    const opened: OpenWindow[] = [];
    const terminals: TerminalHost = {
      ...fakeTerminals().host,
      open: async (window) => {
        opened.push(window);
        return { id: "@9", name: window.name, command: "zsh", path: window.cwd };
      },
    };
    const running = startServer({
      port: 0,
      tenazaUrl: fakeTenaza({ sessions }),
      page: new Response("page"),
      retryMs: 20,
      terminals,
      world: { home },
      places: placesIn(root),
    });
    cleanup.push(running.stop);
    const base = `http://127.0.0.1:${running.server.port}`;
    const ready = async () => void (await nextMessage(await fetch(`${base}/api/village`)));
    const where = async (project: string, headers: Record<string, string> = {}) => {
      const response = await fetch(`${base}/api/shell?project=${encodeURIComponent(project)}`, { headers });
      return { status: response.status, body: response.ok ? ((await response.json()) as ShellDir) : undefined };
    };
    const open = (project: string, headers: Record<string, string> = {}) =>
      fetch(`${base}/api/shell`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ project }) });
    return { root, home, opened, ready, where, open };
  }

  test("says where each workshop's shell would open, rung by rung, and when it cannot tell", async () => {
    const repo = mkdtempSync(join(tmpdir(), "aldea-repo-"));
    cleanup.push(() => rmSync(repo, { recursive: true, force: true }));
    Bun.spawnSync(["git", "init", "-q", repo]);
    mkdirSync(join(repo, "src"));
    const sheetPath = tempHome();
    const { root, ready, where } = withShells(
      [
        { id: "t", project: "tenaza" },
        { id: "y", project: "yunque" },
        { id: "f", project: "fragua" },
        { id: "r", project: repo },
        { id: "a", project: "aldea" },
      ],
      `[aldea]\npath = "${sheetPath}"\n`,
    );
    await ready();
    expect((await where("aldea")).body).toEqual({ cwd: sheetPath, from: "path" });
    expect((await where(repo)).body).toEqual({ cwd: realpathSync(repo), from: "session" });
    expect((await where("tenaza")).body).toEqual({ cwd: join(root, "code", "tenaza"), from: "convention" });
    expect((await where("yunque")).body).toEqual({ reason: "no-repo" });
    expect((await where("fragua")).body).toEqual({ reason: "no-repo" });
    expect((await where("nowhere")).status).toBe(404);
  });

  test("a git failure resolving the directory answers 502, never a crash or a no-repo", async () => {
    const repo = mkdtempSync(join(tmpdir(), "aldea-repo-"));
    cleanup.push(() => rmSync(repo, { recursive: true, force: true }));
    Bun.spawnSync(["git", "init", "-q", repo]);
    appendFileSync(join(repo, ".git", "config"), "[[[broken\n");
    const { opened, ready, where, open } = withShells([{ id: "r", project: repo }]);
    await ready();
    expect((await where(repo)).status).toBe(502);
    expect((await open(repo)).status).toBe(502);
    expect(opened).toEqual([]);
  });

  test("opens the shell by its name in the resolved directory, reusing a window already open", async () => {
    const { root, opened, ready, open } = withShells([{ id: "t", project: "tenaza" }]);
    await ready();
    const response = await open("tenaza");
    expect(response.status).toBe(200);
    expect(((await response.json()) as { window: { id: string } }).window.id).toBe("@9");
    expect(opened).toEqual([{ name: "sh:tenaza", cwd: join(root, "code", "tenaza"), reuse: true }]);
  });

  test("never opens a shell it cannot place, and guards its routes like the others", async () => {
    const { opened, ready, open, where } = withShells([{ id: "f", project: "fragua" }]);
    await ready();
    const refused = await open("fragua");
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { reason: string }).reason).toBe("no-repo");
    expect((await open("nowhere")).status).toBe(404);
    expect((await open("fragua", { origin: "http://evil.example" })).status).toBe(403);
    expect((await where("fragua", { origin: "http://evil.example" })).status).toBe(403);
    expect(opened).toEqual([]);
    const bare = aldea(fakeTenaza());
    expect((await fetch(`http://127.0.0.1:${bare.port}/api/shell?project=yunque`)).status).toBe(404);
  });
});

describe("SSE framing", () => {
  test("keeps a partial frame in the rest and reads the data of a complete one", () => {
    const { frames, rest } = takeFrames('data: {"a":1}\n\ndata: {"b"');
    expect(frames).toEqual(['data: {"a":1}']);
    expect(rest).toBe('data: {"b"');
    expect(frameData(frames[0]!)).toBe('{"a":1}');
  });

  test("a comment-only frame carries no data", () => {
    expect(frameData(": keep-alive")).toBeUndefined();
  });
});

describe("the workshop endpoints", () => {
  function withBatons() {
    const root = tempHome();
    mkdirSync(join(root, ".yun", "handoffs"), { recursive: true });
    writeFileSync(join(root, ".yun", "handoffs", "handoff-yunque-x.md"), "# Handoff: x\n\n## Marching order\n\n1. Go\n");
    const running = startServer({ port: 0, tenazaUrl: fakeTenaza(), page: new Response("page"), retryMs: 20, places: placesIn(root) });
    cleanup.push(running.stop);
    return `http://127.0.0.1:${running.server.port}`;
  }

  async function workshop(base: string, query: string) {
    const deadline = Date.now() + 3000;
    for (;;) {
      const response = await fetch(`${base}/api/workshop${query}`);
      if (response.status !== 503 || Date.now() > deadline) return response;
      await Bun.sleep(30);
    }
  }

  test("serves a project's notebook once Tenaza's board has arrived, and 404s an unknown one", async () => {
    const base = withBatons();
    const found = await workshop(base, "?project=yunque");
    expect(found.status).toBe(200);
    const payload = (await found.json()) as { notebook: { efforts: { items: { file: string; firstStep: string }[] } } };
    expect(payload.notebook.efforts.items).toMatchObject([{ file: "handoff-yunque-x.md", firstStep: "Go" }]);
    expect((await workshop(base, "?project=nope")).status).toBe(404);
  });

  test("serves the plates once the board has arrived, and refuses a foreign Origin", async () => {
    const base = withBatons();
    const deadline = Date.now() + 3000;
    let response = await fetch(`${base}/api/plates`);
    while (response.status === 503 && Date.now() < deadline) {
      await Bun.sleep(30);
      response = await fetch(`${base}/api/plates`);
    }
    expect(response.status).toBe(200);
    expect(await response.json()).toBeObject();
    expect((await fetch(`${base}/api/plates`, { headers: { origin: "http://evil.example" } })).status).toBe(403);
  });

  test("serves a baton whole, refuses a path, and refuses a foreign Origin", async () => {
    const base = withBatons();
    expect(await (await fetch(`${base}/api/baton?file=handoff-yunque-x.md`)).text()).toContain("Marching order");
    expect((await fetch(`${base}/api/baton?file=..%2Fsecret.md`)).status).toBe(404);
    expect((await fetch(`${base}/api/baton?file=handoff-yunque-x.md`, { headers: { origin: "http://evil.example" } })).status).toBe(403);
    expect((await fetch(`${base}/api/workshop?project=yunque`, { headers: { origin: "http://evil.example" } })).status).toBe(403);
  });
});

describe("the PR action endpoint", () => {
  function withRepo(listed: unknown[], locked = true) {
    const home = tempHome();
    writeFileSync(join(home, "workshops.toml"), '[yunque]\nrepo = "me/yunque"\n');
    const calls: string[] = [];
    const running = startServer({
      port: 0,
      tenazaUrl: fakeTenaza(),
      page: new Response("page"),
      retryMs: 20,
      world: { home },
      workshop: {
        listPulls: async () => listed,
        lockChecker: async () => locked,
        pullActions: {
          addLabel: async (repo, number, label) => void calls.push(`label ${repo}#${number} ${label}`),
          merge: async (repo, number) => void calls.push(`merge ${repo}#${number}`),
          comment: async (repo, number, text) => {
            if (text === "no") throw new Error("gh: locked");
            calls.push(`comment ${repo}#${number} ${text}`);
          },
        },
      },
    });
    cleanup.push(running.stop);
    const base = `http://127.0.0.1:${running.server.port}`;
    const post = async (body: unknown, headers: Record<string, string> = {}) => {
      const deadline = Date.now() + 3000;
      for (;;) {
        const response = await fetch(`${base}/api/pull`, { method: "POST", body: JSON.stringify(body), headers });
        if (response.status !== 503 || Date.now() > deadline) return response;
        await Bun.sleep(30);
      }
    };
    return { post, calls, base };
  }

  const listing = (conclusion: string) => [
    { number: 7, title: "t", url: "u", isDraft: false, labels: [], statusCheckRollup: [{ status: "COMPLETED", conclusion }] },
  ];

  test("runs an action, refuses a red merge with its reason, and refuses a bad body", async () => {
    const ok = withRepo(listing("SUCCESS"));
    expect((await ok.post({ project: "yunque", number: 7, action: "merge" })).status).toBe(200);
    expect(ok.calls).toEqual(["merge me/yunque#7"]);
    expect((await ok.post({ project: "yunque", number: 7 })).status).toBe(400);

    const bad = withRepo(listing("FAILURE"));
    const refused = await bad.post({ project: "yunque", number: 7, action: "merge" });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: "checks are fail" });
    expect(bad.calls).toEqual([]);
  });

  test("sends to Fragua only where the repo has its lock, and says so where it has none", async () => {
    const unlocked = withRepo(listing("FAILURE"), false);
    const refused = await unlocked.post({ project: "yunque", number: 7, action: "fragua" });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: "Fragua is not installed on me/yunque: no .fragua/lock" });
    expect(unlocked.calls).toEqual([]);

    const locked = withRepo(listing("FAILURE"));
    expect((await locked.post({ project: "yunque", number: 7, action: "fragua" })).status).toBe(200);
    expect(locked.calls).toEqual(["label me/yunque#7 agent:review"]);
  });

  test("a comment takes the PR out of the queue when gh confirms it, and a refusal leaves it in with its reason", async () => {
    const { post, calls, base } = withRepo(listing("SUCCESS").map((pull) => ({ ...pull, createdAt: new Date(Date.now() - 60_000).toISOString() })));
    expect((await post({ project: "yunque", number: 7, action: "comment", text: " " })).status).toBe(400);
    const inQueue = async () => ((await (await fetch(`${base}/api/queue`)).json()) as Queue).items.some((item) => item.id === "pull:yunque#7");
    await fetch(`${base}/api/plates`);
    expect(await inQueue()).toBe(true);
    const refused = await post({ project: "yunque", number: 7, action: "comment", text: "no" });
    expect([refused.status, await refused.json()]).toEqual([502, { error: "gh: locked" }]);
    expect(await inQueue()).toBe(true);
    expect((await post({ project: "yunque", number: 7, action: "comment", text: " Dale \n" })).status).toBe(200);
    expect(calls).toEqual(["comment me/yunque#7 Dale"]);
    expect(await inQueue()).toBe(false);
  });

  test("refuses a foreign Origin and any method but POST", async () => {
    const { post, calls, base } = withRepo(listing("SUCCESS"));
    expect((await post({ project: "yunque", number: 7, action: "fragua" }, { origin: "http://evil.example" })).status).toBe(403);
    expect((await fetch(`${base}/api/pull`)).status).toBe(405);
    expect(calls).toEqual([]);
  });
});

describe("the queue", () => {
  const since = "2026-12-27T10:00:00.000Z";
  const waiting: Board = {
    sessions: [
      { id: "s-asks", project: "yunque", turnWait: { since } },
      { id: "s-no-talk", project: "yunque", turnWait: { since } },
      { id: "s-busy", project: "yunque" },
      { id: "s-helper", project: "yunque", parentId: "s-busy" },
    ],
  };

  function talksFolder() {
    const folder = mkdtempSync(join(tmpdir(), "aldea-queue-"));
    cleanup.push(() => rmSync(folder, { recursive: true, force: true }));
    mkdirSync(join(folder, "-demo-yunque"));
    const fixtures = join(import.meta.dir, "talks/fixtures");
    for (const [id, name] of [["s-asks", "question"], ["s-busy", "plain"]])
      writeFileSync(join(folder, "-demo-yunque", `${id}.jsonl`), readFileSync(join(fixtures, `${name}.jsonl`)));
    return folder;
  }

  async function queueUrl(talks?: string) {
    const server = aldea(fakeTenaza(waiting), undefined, undefined, talks);
    await nextMessage(await fetch(`http://127.0.0.1:${server.port}/api/village`));
    return `http://127.0.0.1:${server.port}/api/queue`;
  }

  test("answers who waits, in order, with the talks read from the folder it was given", async () => {
    const queue = (await (await fetch(await queueUrl(talksFolder()))).json()) as Queue;
    expect(queue.waiting).toBe(2);
    expect(queue.items[0]).toMatchObject({ id: "s-asks", why: "question", talk: { ok: true, question: "Shall I promote it to production?" } });
    expect(queue.items[1]).toMatchObject({ id: "s-no-talk", talk: { ok: false, reason: "missing" } });
  });

  test("reads the talk of an agent that is not waiting only when that agent, or its subagent, is asked for", async () => {
    const url = await queueUrl(talksFolder());
    const busy = async (query: string) => ((await (await fetch(url + query)).json()) as Queue).items.find((i) => i.id === "s-busy") as SessionItem;
    expect((await busy(""))!.talk).toBeUndefined();
    expect((await busy("?agent=s-busy"))!.talk).toMatchObject({ ok: true });
    expect((await busy("?agent=s-helper"))!.talk).toMatchObject({ ok: true });
  });

  test("reads every talk for a page that shows them all", async () => {
    const queue = (await (await fetch(`${await queueUrl(talksFolder())}?talks`)).json()) as Queue;
    expect(queue.items.find((i) => i.id === "s-busy")).toMatchObject({ state: "working", talk: { ok: true, count: expect.any(Number) } });
  });

  test("with no folder given, no talk is read", async () => {
    const queue = (await (await fetch(await queueUrl())).json()) as Queue;
    expect((queue.items[0] as SessionItem).talk).toEqual({ ok: false, reason: "missing" });
  });

  test("refuses a foreign origin", async () => {
    const response = await fetch(await queueUrl(), { headers: { origin: "http://evil.example" } });
    expect(response.status).toBe(403);
  });

  test("answers 503 while Tenaza is down", async () => {
    const server = aldea("http://127.0.0.1:1");
    expect((await fetch(`http://127.0.0.1:${server.port}/api/queue`)).status).toBe(503);
  });
});

describe("the project of each thread", () => {
  async function answer(sessions: Board["sessions"], paths: Record<string, string[]> = {}, setting = "") {
    const root = tempHome();
    const talks = tempHome();
    for (const repo of ["aldea", "horno", ".cache", "old-name"]) mkdirSync(join(root, "code", repo, ".git"), { recursive: true });
    mkdirSync(join(root, "code", "not-a-repo"));
    const home = tempHome();
    writeFileSync(join(home, "workshops.toml"), `${setting}[yunque]\npath = "${join(root, "code", "old-name")}"\n`);
    mkdirSync(join(talks, "-ws"));
    for (const [id, touched] of Object.entries(paths)) {
      const content = touched.map((path, i) => ({ type: "tool_use", id: `t${i}`, name: "Read", input: { file_path: join(root, path) } }));
      writeFileSync(join(talks, "-ws", `${id}.jsonl`), `${JSON.stringify({ type: "assistant", message: { role: "assistant", content } })}\n`);
    }
    const board = { sessions: sessions.map((session) => (session.project === "ROOT" ? { ...session, project: join(root, "code") } : session)) };
    const running = startServer({ port: 0, tenazaUrl: fakeTenaza(board), page: new Response("page"), retryMs: 20, world: { home }, places: placesIn(root), talks });
    cleanup.push(running.stop);
    const base = `http://127.0.0.1:${running.server.port}`;
    await nextMessage(await fetch(`${base}/api/village`));
    return (await (await fetch(`${base}/api/queue`)).json()) as HomedQueue;
  }

  test("every clone in the projects folder and every table of the sheet are projects, whether or not they have a thread", async () => {
    expect((await answer([{ id: "s", project: "telar" }])).projects).toEqual(["aldea", "horno", "yunque"]);
  });

  test("a session without a label is of the project its paths tell, or of none, and no path is sent for it", async () => {
    const { homes } = await answer(
      [
        { id: "labelled", project: "telar" },
        { id: "told", project: "ROOT" },
        { id: "untold", project: "ROOT" },
      ],
      { labelled: ["code/horno/a.ts"], told: ["code/horno/a.ts"], untold: [".yun/handoffs/x.md"] },
    );
    expect(homes).toEqual({ labelled: { project: "telar" }, told: { project: "horno", deduced: true }, untold: {} });
  });

  test("kept to the sheet's projects, any other thread has none, and stays in the queue", async () => {
    const { projects, homes, items } = await answer(
      [
        { id: "listed", project: "yunque" },
        { id: "waits", project: "/orca/workspaces/aldea/batfish", turnWait: { since: "2026-12-29T10:00:00.000Z" } },
        { id: "clone", project: "horno" },
      ],
      {},
      "only_listed = true\n\n",
    );
    expect(projects).toEqual(["yunque"]);
    expect(homes).toEqual({ listed: { project: "yunque" }, waits: {}, clone: {} });
    expect(items.find(({ id }) => id === "waits")).toMatchObject({ state: "waiting" });
  });
});

describe("the tickets of the channels", () => {
  const OVEN = "# 01 — Oven\n\n**Status:** open\n\nBuild it round.\n\n## Log\n\n**2026-12-27.** Clay is here.\n";

  async function start({ sessions = [], workshop = {}, terminals }: { sessions?: Board["sessions"]; workshop?: ServerOptions["workshop"]; terminals?: TerminalHost } = {}) {
    const root = tempHome();
    const put = (file: string, text: string) => {
      mkdirSync(join(root, file, ".."), { recursive: true });
      writeFileSync(join(root, file), text);
    };
    mkdirSync(join(root, "code", "horno", ".git"), { recursive: true });
    put(".yun/artifacts/horno/v1/01-oven.md", OVEN);
    put(".yun/artifacts/horno/v1/02-door.md", "# 02 — Door\n\n**Status:** open\n\n**Blocked by:** 01\n");
    put(".yun/artifacts/horno/v1/03-roof.md", "# 03 — Roof\n\n**Status:** resolved\n");
    put(".yun/artifacts/telar/v1/01-loom.md", "# 01 — Loom\n\n**Status:** open\n");
    const running = startServer({ port: 0, tenazaUrl: fakeTenaza({ sessions }), page: new Response("page"), retryMs: 20, world: { home: tempHome() }, terminals, places: placesIn(root), workshop });
    cleanup.push(running.stop);
    const base = `http://127.0.0.1:${running.server.port}`;
    await nextMessage(await fetch(`${base}/api/village`));
    const tickets = async (project = "horno") => (await (await fetch(`${base}/api/tickets?project=${project}`)).json()) as Backlog;
    return { base, put, tickets, oven: () => readFileSync(join(root, ".yun/artifacts/horno/v1/01-oven.md"), "utf8") };
  }

  test("a project whose workshop does not stand has its tickets: ready, and blocked by what", async () => {
    const { items, unavailable } = await (await start()).tickets();
    expect(items).toMatchObject([
      { id: "ticket:horno/v1/01", state: "ready", home: "horno", folder: "horno", title: "Oven", unblocks: 1 },
      { id: "ticket:horno/v1/02", state: "blocked", waitsFor: [{ ticket: "v1/01", title: "Oven", opens: "ticket:horno/v1/01" }] },
    ]);
    expect(unavailable).toEqual([]);
  });

  test("its GitHub issues are read too, and a list that fails says so beside the files", async () => {
    const origin = async (dir: string) => (dir.endsWith("/code/horno") ? "https://github.com/x/horno.git" : undefined);
    const issue = { number: 7, title: "Smoke", url: "https://github.com/x/horno/issues/7" };
    const listed = await (await start({ workshop: { origin, listIssues: async (repo) => (repo === "x/horno" ? [issue] : []) } })).tickets();
    expect(listed.items.find(({ source }) => source === "github")).toMatchObject({ id: "ticket:horno/GH-7", state: "ready", url: issue.url });
    const failed = await (await start({ workshop: { origin } })).tickets();
    expect(failed.items).toHaveLength(2);
    expect(failed.unavailable).toEqual([{ home: "horno", source: "github", reason: "gh is not available" }]);
  });

  test("a ticket an agent or a run has is not offered, and what it blocks opens that thread", async () => {
    const live = { project: "horno", ticket: "v1/01", startedAt: new Date().toISOString() };
    const held = await (await start({ sessions: [{ id: "helper", parentId: "agent", ...live }, { id: "agent", ...live }] })).tickets();
    expect(held.items).toMatchObject([{ ticket: "v1/02", state: "blocked", waitsFor: [{ ticket: "v1/01", opens: "agent" }] }]);
    const ended = await (await start({ sessions: [{ id: "agent", ...live, endedAt: new Date().toISOString() }] })).tickets();
    expect(ended.items).toMatchObject([{ ticket: "v1/02", waitsFor: [{ opens: "run:horno/v1/01" }] }]);
  });

  test("ready tickets never enter the queue, so they never count", async () => {
    const { base, tickets } = await start();
    expect((await tickets()).items.some(({ state }) => state === "ready")).toBe(true);
    expect(await (await fetch(`${base}/api/queue`)).json()).toMatchObject({ items: [], waiting: 0 });
  });

  test("without a project it reads every channel's, and another origin gets nothing", async () => {
    const { base } = await start({ sessions: [{ id: "s", project: "telar" }] });
    const { items } = (await (await fetch(`${base}/api/tickets`)).json()) as Backlog;
    expect(items.map(({ id }) => id)).toEqual(["ticket:horno/v1/01", "ticket:horno/v1/02", "ticket:telar/v1/01"]);
    for (const path of ["tickets", "ticket?folder=horno&ticket=v1/01"]) expect((await fetch(`${base}/api/${path}`, { headers: { origin: "http://evil.example" } })).status).toBe(403);
  });

  test("Delegate opens an agent in a project whose workshop does not stand, only for a ticket and a project of the channels", async () => {
    const opened: OpenWindow[] = [];
    const terminals: TerminalHost = { ...fakeTerminals().host, windows: async () => [], open: async (window) => (opened.push(window), { id: "@7", name: window.name, command: "claude", path: window.cwd }) };
    const { base, tickets } = await start({ terminals });
    const post = async (body: object) => (await fetch(`${base}/api/apprentice`, { method: "POST", body: JSON.stringify(body) })).status;
    expect(await post({ project: "horno" })).toBe(404);
    expect(await post({ project: "nadie", ticket: "v1/01" })).toBe(404);
    expect(await post({ project: "horno", ticket: "v1/01" })).toBe(200);
    expect(opened.map(({ name }) => name)).toEqual(["v1/01"]);
    expect((await tickets()).items).toMatchObject([{ ticket: "v1/02", waitsFor: [{ ticket: "v1/01", title: "Oven" }] }]);
  });

  test("asked for fresh, it reads the trackers again, so a ticket closed meanwhile is gone", async () => {
    let issues = [{ number: 7, title: "Smoke", url: "https://github.com/x/horno/issues/7" }];
    const origin = async (dir: string) => (dir.endsWith("/code/horno") ? "https://github.com/x/horno.git" : undefined);
    const { base, tickets } = await start({ workshop: { origin, listIssues: async () => issues } });
    const has = ({ items }: Backlog) => items.some(({ ticket }) => ticket === "GH-7");
    expect(has(await tickets())).toBe(true);
    issues = [];
    expect(has(await tickets())).toBe(true);
    expect(has((await (await fetch(`${base}/api/tickets?project=horno&fresh=1`)).json()) as Backlog)).toBe(false);
  });

  test("a ticket the foreman starts has a thread at once, and asking twice opens one agent", async () => {
    const opened: OpenWindow[] = [];
    const terminals: TerminalHost = { ...fakeTerminals().host, windows: async () => [], open: async (window) => (opened.push(window), { id: "@7", name: window.name, command: "claude", path: window.cwd }) };
    const { base } = await start({ terminals });
    const post = (body: object) => fetch(`${base}/api/apprentice`, { method: "POST", body: JSON.stringify(body) });
    const order = { project: "horno", ticket: "v1/01", order: "o1" };
    expect(await (await post(order)).json()).toMatchObject({ thread: "new:o1" });
    expect(await (await post(order)).json()).toMatchObject({ thread: "new:o1" });
    expect(opened).toHaveLength(1);
    const { items, homes } = (await (await fetch(`${base}/api/queue`)).json()) as HomedQueue;
    expect(items).toMatchObject([{ id: "new:o1", kind: "session", wrote: true }]);
    expect(homes["new:o1"]).toMatchObject({ project: "horno" });
    for (const bad of [{ project: "horno", order: "o2" }, { ...order, order: "a b" }, { ...order, order: 3 }]) expect((await post(bad)).status).toBe(400);
  });

  test("the last day counts what closed and what moved, with its runs, over every channel", async () => {
    const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
    const ran = (id: string, ticket: string, hours: number, project = "horno") => ({ id, project, ticket, startedAt: ago(hours + 1), endedAt: ago(hours) });
    const { base, tickets } = await start({
      sessions: [ran("a", "v1/01", 3), ran("b", "v1/01", 2), { ...ran("c", "v1/01", 2), parentId: "b" }, ran("d", "v1/01", 30), ran("e", "v1/03", 1), ran("f", "v1/99", 1)],
    });
    const { day } = (await (await fetch(`${base}/api/tickets`)).json()) as Backlog;
    expect(day!.map(({ home, ticket, closed, runs }) => [home, ticket, closed, runs])).toEqual([
      ["horno", "v1/03", true, 1],
      ["horno", "v1/01", false, 2],
    ]);
    expect((await tickets()).day).toBeUndefined();
  });

  test("a note goes dated to the end of the log, and the rest of the file stays as it was", async () => {
    const { base, oven, put } = await start();
    const read = async (ticket = "v1/01") => (await (await fetch(`${base}/api/ticket?folder=horno&ticket=${ticket}`)).json()) as TicketText;
    const post = (body: object, headers: Record<string, string> = {}) => fetch(`${base}/api/ticket`, { method: "POST", body: JSON.stringify(body), headers });
    const { text, log, stamp } = await read();
    expect(text).toBe("**Status:** open\n\nBuild it round.");
    expect(log).toEqual([{ day: "2026-12-27", text: "Clay is here." }]);
    const note = { folder: "horno", ticket: "v1/01", stamp, text: " Use the red clay. \n" };
    expect((await post(note, { origin: "http://evil.example" })).status).toBe(403);
    expect((await post({ ...note, text: " " })).status).toBe(400);
    expect((await post({ ...note, ticket: "v1/09" })).status).toBe(404);
    expect(oven()).toBe(OVEN);
    expect((await post(note)).status).toBe(200);
    expect(oven()).toStartWith(OVEN);
    expect(oven().slice(OVEN.length)).toMatch(/^\n\*\*\d{4}-\d\d-\d\d\*\* — note\n\nUse the red clay\.\n$/);
    expect((await read()).log.at(-1)).toMatchObject({ kind: "note", text: "Use the red clay." });
    expect((await post(note)).status).toBe(409);
    put(".yun/artifacts/horno/v1/01-oven.md", OVEN.replace("open", "resolved"));
    expect((await post({ ...note, stamp: (await read()).stamp })).status).toBe(409);
    expect((await fetch(`${base}/api/ticket?folder=..&ticket=v1/01`)).status).toBe(404);
  });
});

describe("a run in the queue", () => {
  const FILE = ".yun/artifacts/yunque/v1/01-oven.md";
  const TEXT = "# 01 — Oven\n\n**Status:** open\n\n## Log\n\n**2026-12-27** — parked\n\nOne oven or two?\n";

  async function start() {
    const root = tempHome();
    const put = (file: string, text: string) => {
      mkdirSync(join(root, file, ".."), { recursive: true });
      writeFileSync(join(root, file), text);
    };
    put(FILE, TEXT);
    put(".yun/artifacts/yunque/v1/02-door.md", "# 02 — Door\n\n**Status:** open\n");
    const over = { sessions: [{ id: "s", project: "yunque", ticket: "v1/02", endedAt: new Date().toISOString() }] };
    const running = startServer({ port: 0, tenazaUrl: fakeTenaza(over, { sessions: [] }), page: new Response("page"), retryMs: 20, world: { home: tempHome() }, places: placesIn(root) });
    cleanup.push(running.stop);
    const base = `http://127.0.0.1:${running.server.port}`;
    await nextMessage(await fetch(`${base}/api/village`));
    const queue = async () => ((await (await fetch(`${base}/api/queue`)).json()) as Queue).items.filter((item) => item.kind === "run");
    const post = (body: unknown, headers: Record<string, string> = {}) => fetch(`${base}/api/run`, { method: "POST", body: JSON.stringify(body), headers });
    return { base, queue, post, text: () => readFileSync(join(root, FILE), "utf8") };
  }

  test("parked or ended is there after Tenaza forgot its session, and an answer goes to the log and takes it out", async () => {
    const { queue, post, text } = await start();
    const items = await queue();
    expect(items.map(({ id, asks }) => [id, asks])).toEqual([["run:yunque/v1/01", true], ["run:yunque/v1/02", false]]);
    const { folder, ticket, stamp } = items[0]!;
    expect((await post({ folder, ticket, stamp, text: " Two. \n" })).status).toBe(200);
    expect(text()).toStartWith(TEXT);
    expect(text()).toEndWith("— answered\n\nTwo.\n");
    expect((await queue()).map(({ id }) => id)).toEqual(["run:yunque/v1/02"]);
    const again = await post({ folder, ticket, stamp, text: "One." });
    expect([again.status, await again.json()]).toEqual([409, { error: "changed" }]);
  });

  test("refuses a bad body, a foreign Origin and any method but POST", async () => {
    const { base, queue, post, text } = await start();
    const { folder, ticket, stamp } = (await queue())[0]!;
    expect((await post({ folder, ticket, stamp, text: "  " })).status).toBe(400);
    expect((await post({ folder, ticket, text: "Two" })).status).toBe(400);
    expect((await post({ folder, ticket, stamp, text: "Two" }, { origin: "http://evil.example" })).status).toBe(403);
    expect((await fetch(`${base}/api/run`)).status).toBe(405);
    expect(text()).toBe(TEXT);
  });
});

describe("answering what Tenaza holds", () => {
  const TOKEN = "made-up-token";
  const socket = "/tmp/tmux-1/aldea";
  const row = (id: string, sessionId: string, secondsAgo: number) => ({
    id,
    sessionId,
    project: "yunque",
    ts: new Date(Date.now() - secondsAgo * 1000).toISOString(),
    decision: "held",
    action: { kind: "shell", tool: "Bash", command: `run ${id}` },
  });

  async function start({ token = TOKEN as string | null, reply = () => Response.json({ ok: true }) as Response | Promise<Response>, terminal = true } = {}) {
    const posts: { path: string; cookie: string | null; body: unknown }[] = [];
    const keys: unknown[] = [];
    const frame = {
      v: 1,
      policy: { stallMinutes: 15, contextThresholdTokens: 1, waitSeconds: 180 },
      sessions: [
        { id: "s-here", project: "yunque", turnWait: { since: new Date().toISOString() }, tmux: { pane: "%1", socket } },
        { id: "s-lost", project: "/p" },
        { id: "s-lapsed", project: "yunque" },
      ],
      inbox: [row("aa01", "s-here", 5), row("bb02", "s-lost", 5), row("cc03", "s-lapsed", 200)],
    };
    const tenaza = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      idleTimeout: 0,
      async fetch(request) {
        const { pathname } = new URL(request.url);
        if (pathname !== "/events") {
          posts.push({ path: `${request.method} ${pathname}`, cookie: request.headers.get("cookie"), body: await request.json() });
          return reply();
        }
        const body = new ReadableStream({ start: (controller) => controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(frame)}\n\n`)) });
        return new Response(body, { headers: { "content-type": "text/event-stream" } });
      },
    });
    cleanup.push(() => void tenaza.stop(true));
    const tenazaHome = tempHome();
    const write = (value: string) => {
      mkdirSync(join(tenazaHome, "state"), { recursive: true });
      writeFileSync(join(tenazaHome, "state", "daemon.token"), `${value}\n`);
    };
    if (token !== null) write(token);
    const press = async (...args: unknown[]) => void keys.push(args);
    const windows = async () => [{ id: "@1", name: "w", command: "claude", path: "/p", tmux: { socket, panes: ["%1"] } }];
    const running = startServer({
      port: 0,
      tenazaUrl: `http://127.0.0.1:${tenaza.port}`,
      tenazaHome,
      page: new Response("page"),
      retryMs: 20,
      ...(terminal && { terminals: { ...fakeTerminals().host, windows, press, send: press } }),
    });
    cleanup.push(running.stop);
    const base = `http://127.0.0.1:${running.server.port}`;
    const village = JSON.stringify(await nextMessage(await fetch(`${base}/api/village`)));
    const answer = async (body: unknown, init: RequestInit = {}) => {
      const response = await fetch(`${base}/api/hold`, { method: "POST", body: JSON.stringify(body), ...init });
      const text = await response.text();
      return { status: response.status, text, error: text.startsWith("{") ? (JSON.parse(text) as { error?: string }).error : undefined };
    };
    const queue = async () => (await (await fetch(`${base}/api/queue`)).json()) as Queue;
    return { base, posts, keys, village, answer, queue, write };
  }

  test("each way out goes to Tenaza with its token, the text as the message, and nothing to the terminal", async () => {
    for (const [order, body] of [
      [{ answer: "approve" }, { answer: "approve" }],
      [{ answer: "reject" }, { answer: "reject" }],
      [{ answer: "reject", text: " Use the other branch \n" }, { answer: "reject", message: "Use the other branch" }],
    ]) {
      const { answer, posts, keys } = await start();
      expect((await answer({ hold: "aa01", ...order })).status).toBe(200);
      expect(posts).toEqual([{ path: "POST /items/aa01/answer", cookie: `tenaza_token=${TOKEN}`, body }]);
      expect(keys).toEqual([]);
    }
  });

  test("an agent out of the village's reach is answered too, and so with no terminal at all", async () => {
    for (const terminal of [true, false]) {
      const { answer, posts } = await start({ terminal });
      expect((await answer({ hold: "bb02", answer: "approve" })).status).toBe(200);
      expect(posts).toHaveLength(1);
    }
  });

  test("an answered one leaves the queue, and the same session's other wait stays as its one item", async () => {
    const { answer, queue } = await start();
    const itemsOf = async () => (await queue()).items.filter(({ id }) => id === "s-here") as SessionItem[];
    expect(await itemsOf()).toMatchObject([{ why: "hold", hold: { id: "aa01", command: "run aa01" } }]);
    await answer({ hold: "aa01", answer: "approve" });
    expect(await itemsOf()).toMatchObject([{ why: "done", sent: { state: "sent" } }]);
  });

  test("a 409 says the hold is over and records no answer", async () => {
    const { answer, queue } = await start({ reply: () => Response.json({ error: "not-live" }, { status: 409 }) });
    expect(await answer({ hold: "aa01", answer: "approve" })).toMatchObject({ status: 409, error: "over" });
    expect((await queue()).items.every((item) => item.kind !== "session" || item.sent === undefined)).toBe(true);
  });

  test("one that lapsed, or that he answered already, is over without asking Tenaza", async () => {
    const { answer, posts } = await start();
    expect(await answer({ hold: "cc03", answer: "approve" })).toMatchObject({ status: 409, error: "over" });
    const both = await Promise.all([answer({ hold: "aa01", answer: "approve" }), answer({ hold: "aa01", answer: "reject" })]);
    expect(both.map(({ status }) => status).toSorted()).toEqual([200, 409]);
    expect(posts).toHaveLength(1);
  });

  test("the token is read again for each answer, since Tenaza changes it when it starts", async () => {
    const { answer, posts, write } = await start();
    await answer({ hold: "aa01", answer: "approve" });
    write("the-next-one");
    await answer({ hold: "bb02", answer: "approve" });
    expect(posts.map(({ cookie }) => cookie)).toEqual([`tenaza_token=${TOKEN}`, "tenaza_token=the-next-one"]);
  });

  test("a refused token, a missing one or a Tenaza that fails is no answer, and leaves the hold in the queue", async () => {
    for (const options of [{ reply: () => new Response("forbidden", { status: 403 }) }, { token: null }, { reply: () => new Response("no", { status: 500 }) }]) {
      const { answer, queue } = await start(options);
      expect((await answer({ hold: "aa01", answer: "approve" })).status).toBe(502);
      expect((await queue()).items.find(({ id }) => id === "s-here")).toMatchObject({ why: "hold" });
    }
  });

  test("the token reaches no answer of aldea's server, not even when Tenaza sends it back", async () => {
    const { answer, base, village } = await start({ reply: () => new Response(TOKEN, { status: 500 }) });
    const said = [village, (await answer({ hold: "aa01", answer: "approve" })).text];
    for (const route of ["/", "/api/queue", "/api/talk?agent=s-here"]) said.push(await (await fetch(`${base}${route}`)).text());
    for (const text of said) expect(text).not.toContain(TOKEN);
  });

  test("refuses a bad body, a foreign Origin and any method but POST, and sends nothing", async () => {
    const { base, answer, posts } = await start();
    for (const body of [{}, { hold: "aa01" }, { hold: "aa01", answer: "maybe" }, { hold: 7, answer: "approve" }, { hold: "aa01", answer: "approve", text: "but" }]) expect((await answer(body)).status).toBe(400);
    expect((await answer({ hold: "aa01", answer: "approve" }, { headers: { origin: "http://evil.example" } })).status).toBe(403);
    expect((await fetch(`${base}/api/hold`)).status).toBe(405);
    expect(posts).toEqual([]);
  });

  test("a text meant for the terminal does not go there while Tenaza holds its agent", async () => {
    const { base, keys } = await start();
    const response = await fetch(`${base}/api/answer`, { method: "POST", body: JSON.stringify({ agent: "s-here", text: "hi" }) });
    expect([response.status, await response.json()]).toEqual([409, { error: "changed" }]);
    expect(keys).toEqual([]);
  });
});

describe("answering an agent", () => {
  const since = "2026-12-27T10:00:00.000Z";
  const socket = "/tmp/tmux-1/aldea";
  const waiting = { turnWait: { since } };
  const sessions: Board["sessions"] = [
    { id: "s-here", project: "yunque", ...waiting, tmux: { pane: "%1", socket } },
    { id: "s-busy", project: "yunque", tmux: { pane: "%2", socket } },
    { id: "s-prompt", project: "yunque", nativeWait: { since }, tmux: { pane: "%3", socket } },
    { id: "s-parent", project: "yunque", tmux: { pane: "%4", socket } },
    { id: "s-helper", project: "yunque", parentId: "s-parent", nativeWait: { since }, tmux: { pane: "%4", socket } },
    { id: "s-other-tmux", project: "yunque", ...waiting, tmux: { pane: "%1", socket: "/tmp/tmux-1/default" } },
    { id: "s-other-pane", project: "yunque", ...waiting, tmux: { pane: "%9", socket } },
    { id: "s-loose", project: "yunque", ...waiting, ...{ terminalReach: "app", terminalAppLabel: "Terminal" } },
    { id: "s-lost", project: "/p", ...waiting },
    { id: "s-ended", project: "yunque", endedAt: since, tmux: { pane: "%1", socket } },
  ];

  async function start(send?: TerminalHost["send"], talks?: string) {
    const sent: unknown[] = [];
    const tenaza = liveTenaza({ sessions });
    const running = aldea(tenaza.url, undefined, {
      ...fakeTerminals().host,
      windows: async () => [{ id: "@1", name: "w", command: "claude", path: "/p", tmux: { socket, panes: ["%1", "%2", "%3", "%4"] } }],
      send: send ?? (async (...args) => void sent.push(args)),
    }, talks);
    const base = `http://127.0.0.1:${running.port}`;
    await nextMessage(await fetch(`${base}/api/village`));
    const answer = async (body: unknown, init: RequestInit = {}) => {
      const response = await fetch(`${base}/api/answer`, { method: "POST", body: JSON.stringify(body), ...init });
      return { status: response.status, body: await response.json().catch(() => undefined) };
    };
    const queue = async () => (await (await fetch(`${base}/api/queue`)).json()) as Queue;
    const here = async () => (await queue()).items.find((i) => i.id === "s-here") as SessionItem;
    const shows = (more: object) => tenaza.push({ sessions: sessions.map((s) => (s.id === "s-here" ? { ...s, turnWait: undefined, ...more } : s)) });
    return { sent, answer, queue, here, shows };
  }

  test("types the text in the pane Tenaza reports for that session, waiting or working", async () => {
    const { sent, answer } = await start();
    expect(await answer({ agent: "s-here", text: " Dale,\nseguí \n" })).toEqual({ status: 200, body: { ok: true, at: expect.any(Number) } });
    expect((await answer({ agent: "s-busy", text: "Y mirá esto" })).status).toBe(200);
    expect(sent).toEqual([["@1", "%1", "Dale,\nseguí"], ["@1", "%2", "Y mirá esto"]]);
  });

  test("an answered item leaves the queue and the number, though Tenaza's board still shows it waiting", async () => {
    const { answer, queue } = await start();
    const before = await queue();
    await answer({ agent: "s-here", text: "Dale" });
    const after = await queue();
    expect(before.items.slice(0, before.waiting).map((i) => i.id)).toContain("s-here");
    expect(after.waiting).toBe(before.waiting - 1);
    expect(after.items.slice(0, after.waiting).map((i) => i.id)).not.toContain("s-here");
  });

  test("an answer with no sign in 15 seconds is back first, and is never typed again by itself", async () => {
    const { sent, answer, queue } = await start();
    try {
      const { at } = (await answer({ agent: "s-here", text: "Dale" })).body as { at: number };
      setSystemTime(at + 15_000);
      expect((await queue()).items[0]).toMatchObject({ id: "s-here", state: "waiting", sent: { at, state: "returned" } });
      expect(sent).toHaveLength(1);
      await answer({ agent: "s-here", text: "Dale" });
      expect((await queue()).items.find((i) => i.id === "s-here")).toMatchObject({ state: "working", sent: { at: at + 15_000, state: "sent" } });
      expect(sent).toHaveLength(2);
    } finally {
      setSystemTime();
    }
  });

  test("a text that starts with / and starts no turn was typed, and the next message is judged by its own text", async () => {
    const { answer, here } = await start();
    try {
      const { at } = (await answer({ agent: "s-here", text: "/context" })).body as { at: number };
      expect((await here()).sent?.state).toBe("sent");
      setSystemTime(at + 15_000);
      expect(await here()).toMatchObject({ state: "waiting", sent: { state: "typed" } });
      await answer({ agent: "s-here", text: "/cost" });
      await answer({ agent: "s-here", text: "Dale" });
      setSystemTime(at + 30_000);
      expect((await here()).sent?.state).toBe("returned");
    } finally {
      setSystemTime();
    }
  });

  test("Claude Code's reminder is of the wait he answered only when the agent took no turn", async () => {
    const reminder = (at: number) => ({ nativeWait: { kind: "idle_prompt", since: new Date(at + 62_000).toISOString() } });
    try {
      for (const [turn, state] of [[false, "typed"], [true, "taken"]] as const) {
        const { answer, here, shows } = await start();
        const { at } = (await answer({ agent: "s-here", text: "/review" })).body as { at: number };
        if (turn) {
          shows({ lastEventTs: new Date(at).toISOString() });
          await until(async () => (await here()).sent?.state === "taken");
        }
        shows(reminder(at));
        setSystemTime(at + 70_000);
        await until(async () => (await here()).state === "waiting" && (await here()).sent?.state === state);
        setSystemTime();
      }
    } finally {
      setSystemTime();
    }
  });

  test("a message to a working agent is queued until its talk shows that it took it", async () => {
    const folder = mkdtempSync(join(tmpdir(), "aldea-queued-"));
    cleanup.push(() => rmSync(folder, { recursive: true, force: true }));
    mkdirSync(join(folder, "-demo-yunque"));
    const file = join(folder, "-demo-yunque", "s-busy.jsonl");
    copyFileSync(join(import.meta.dir, "talks/fixtures/plain.jsonl"), file);
    const { answer, queue } = await start(undefined, folder);
    const arrival = async () => ((await queue()).items.find((i) => i.id === "s-busy") as SessionItem).sent?.state;
    const write = (row: object) => appendFileSync(file, `${JSON.stringify(row)}\n`);
    await answer({ agent: "s-busy", text: "Y mirá esto" });
    expect(await arrival()).toBe("queued");
    write({ type: "queue-operation", operation: "enqueue", content: "Y mirá esto" });
    expect(await arrival()).toBe("queued");
    write({ type: "queue-operation", operation: "remove", content: "Y mirá esto" });
    write({ type: "attachment", attachment: { type: "queued_command", prompt: "Y mirá esto" } });
    expect(await arrival()).toBe("taken");
  });

  test("sends nothing to a session outside aldea's tmux, or whose place is unknown, and says which", async () => {
    const { sent, answer, queue } = await start();
    const { items } = await queue();
    for (const [agent, runs] of [["s-other-tmux", "outside"], ["s-other-pane", "outside"], ["s-loose", "outside"], ["s-lost", "unknown"]]) {
      expect(await answer({ agent, text: "Dale" })).toEqual({ status: 409, body: { error: runs } });
      expect(items.find((i) => i.id === agent)).toMatchObject({ state: "waiting", runs });
    }
    expect(sent).toEqual([]);
  });

  test("sends no text while a prompt is on the agent's screen, its own or its helper's", async () => {
    const { sent, answer } = await start();
    for (const agent of ["s-prompt", "s-parent"]) expect(await answer({ agent, text: "Dale" })).toEqual({ status: 409, body: { error: "prompt" } });
    expect(sent).toEqual([]);
  });

  test("an answer that could not be typed says so, and its item stays", async () => {
    const { answer, queue } = await start(() => Promise.reject(new Error("no pane")));
    const before = await queue();
    expect((await answer({ agent: "s-here", text: "Dale" })).status).toBe(502);
    expect((await queue()).waiting).toBe(before.waiting);
  });

  test("a pane where only a shell is left answers that the agent is gone, and its item stays", async () => {
    const { answer, queue } = await start(() => Promise.reject(new AgentGone("only a shell")));
    const before = await queue();
    expect(await answer({ agent: "s-here", text: "Dale" })).toEqual({ status: 409, body: { error: "gone" } });
    expect((await queue()).waiting).toBe(before.waiting);
  });

  test("refuses a foreign origin, another method, a blank text and an agent that is not live", async () => {
    const { sent, answer } = await start();
    const good = { agent: "s-here", text: "Dale" };
    expect((await answer(good, { headers: { origin: "http://evil.example" } })).status).toBe(403);
    expect((await answer(good, { method: "PUT" })).status).toBe(405);
    for (const text of [" \n", undefined, 3]) expect((await answer({ agent: "s-here", text })).status).toBe(400);
    for (const agent of ["s-ended", "nobody", undefined]) expect((await answer({ agent, text: "Dale" })).status).toBe(404);
    expect(sent).toEqual([]);
  });
});

describe("answering a prompt", () => {
  const since = "2026-12-27T10:00:00.000Z";
  const capture = (name: string) => readFileSync(join(import.meta.dir, `talks/fixtures/screens/${name}.txt`), "utf8");
  const PROMPT = capture("bash");
  const BOX = capture("rejected");
  const approve = { agent: "s-asks", call: "t2", answer: "approve" };
  const reject = { ...approve, answer: "reject" };

  interface Start {
    prompt?: string;
    onKey?: (key: string) => string | Promise<string>;
    onText?: () => string;
    more?: object;
    questions?: object[];
  }

  async function start({ prompt = PROMPT, onKey = () => BOX, onText, more = {}, questions }: Start = {}) {
    const folder = mkdtempSync(join(tmpdir(), "aldea-permission-"));
    cleanup.push(() => rmSync(folder, { recursive: true, force: true }));
    mkdirSync(join(folder, "-demo-yunque"));
    const file = join(folder, "-demo-yunque", "s-asks.jsonl");
    copyFileSync(join(import.meta.dir, "talks/fixtures/permission.jsonl"), file);
    if (questions) {
      const content = [{ type: "tool_use", id: "t2", name: "AskUserQuestion", input: { questions } }];
      writeFileSync(file, `${JSON.stringify({ type: "assistant", uuid: "q", timestamp: since, message: { role: "assistant", content } })}\n`);
    }
    const socket = "/tmp/tmux-1/aldea";
    const pane = { screen: prompt };
    const got: string[] = [];
    const sessions = [{ id: "s-asks", project: "yunque", nativeWait: { kind: "permission_prompt", since }, tmux: { pane: "%1", socket }, ...more }];
    const running = aldea(fakeTenaza({ sessions }), undefined, {
      ...fakeTerminals().host,
      windows: async () => [{ id: "@1", name: "w", command: "claude", path: "/p", tmux: { socket, panes: ["%1"] } }],
      screen: async () => pane.screen,
      press: async (_window, _pane, key) => {
        got.push(key);
        pane.screen = await onKey(key);
      },
      send: async (_window, _pane, text) => {
        got.push(text);
        if (onText) pane.screen = onText();
      },
    }, folder);
    const base = `http://127.0.0.1:${running.port}`;
    await nextMessage(await fetch(`${base}/api/village`));
    const answer = async (body: unknown) => {
      const response = await fetch(`${base}/api/answer`, { method: "POST", body: JSON.stringify(body) });
      return { status: response.status, body: (await response.json()) as { at: number } };
    };
    const queue = async () => (await (await fetch(`${base}/api/queue`)).json()) as Queue;
    const item = async () => (await queue()).items[0] as SessionItem;
    return { pane, got, answer, queue, item, write: (row: object) => appendFileSync(file, `${JSON.stringify(row)}\n`) };
  }
  const refused = (error: string) => ({ status: 409, body: { error } as never });

  test("the queue gives the whole command, and that it can be answered here", async () => {
    const { item } = await start();
    expect(await item()).toMatchObject({ why: "prompt", permission: { call: "t2", tool: "Bash", command: 'touch a.txt && sleep 25 && echo "listo ñ"', answerable: true } });
  });

  test("approving presses 1, rejecting presses Escape, and neither writes a text", async () => {
    for (const [body, key] of [[approve, "1"], [reject, "Escape"]] as const) {
      const { got, answer } = await start();
      expect(await answer(body)).toEqual({ status: 200, body: { ok: true, at: expect.any(Number) } as never });
      expect(got).toEqual([key]);
    }
  });

  test("approving is confirmed when the prompt leaves the pane, while its command still runs", async () => {
    const { answer, queue, item } = await start({ onKey: () => capture("running") });
    try {
      const { at } = (await answer(approve)).body;
      setSystemTime(at + 10 * 60_000);
      expect((await queue()).waiting).toBe(0);
      expect((await item()).sent).toEqual({ at, state: "taken" });
    } finally {
      setSystemTime();
    }
  });

  test("an approval whose prompt stays up is not confirmed, comes back, and can be given again", async () => {
    const { got, answer, item } = await start({ onKey: () => PROMPT });
    try {
      const { at } = (await answer(approve)).body;
      expect((await item()).sent?.state).toBe("sent");
      setSystemTime(at + 15_000);
      expect(await item()).toMatchObject({ state: "waiting", sent: { state: "returned" }, permission: { answerable: true } });
      expect((await answer(approve)).status).toBe(200);
      expect(got).toEqual(["1", "1"]);
    } finally {
      setSystemTime();
    }
  });

  test("rejecting with no text leaves the agent waiting on him, and he can write to it", async () => {
    const { got, answer, queue, item } = await start();
    await answer(reject);
    expect((await queue()).waiting).toBe(1);
    expect(await item()).toMatchObject({ state: "waiting", why: "done", sent: { state: "stopped" } });
    expect((await answer({ agent: "s-asks", text: "Usá otra cosa" })).status).toBe(200);
    expect(got).toEqual(["Escape", "Usá otra cosa"]);
    expect(await queue()).toMatchObject({ waiting: 0, items: [{ sent: { state: "sent" } }] });
  });

  test("rejecting with a command that starts no turn says it was typed", async () => {
    const { answer, item } = await start();
    try {
      const { at } = (await answer({ ...reject, text: "/context" })).body;
      setSystemTime(at + 15_000);
      expect(await item()).toMatchObject({ state: "waiting", why: "done", sent: { state: "typed" } });
    } finally {
      setSystemTime();
    }
  });

  test("rejecting with a text waits for the prompt to close, and only then sends it", async () => {
    const { pane, got, answer, item } = await start({ onKey: () => PROMPT });
    const answered = answer({ ...reject, text: " Usá otra cosa " });
    await Bun.sleep(250);
    expect(got).toEqual(["Escape"]);
    pane.screen = BOX;
    expect((await answered).status).toBe(200);
    expect(got).toEqual(["Escape", "Usá otra cosa"]);
    expect((await item()).sent?.state).toBe("sent");
  });

  test("when another prompt is up after the rejection, the text is not sent, and it says so", async () => {
    const { got, answer } = await start({ onKey: () => capture("write") });
    expect(await answer({ ...reject, text: "Usá otra cosa" })).toEqual(refused("untold"));
    expect(got).toEqual(["Escape"]);
  });

  test("a request that changed gets no key, and the queue shows the new state", async () => {
    const ran = await start();
    ran.write({ type: "call-started", toolUseId: "t2" });
    const gone = await start();
    gone.pane.screen = BOX;
    const another = await start();
    another.pane.screen = capture("write");
    for (const { got, answer } of [ran, gone, another]) {
      for (const body of [approve, reject, { ...reject, text: "No" }]) expect(await answer(body)).toEqual(refused("changed"));
      expect(got).toEqual([]);
    }
    expect((await gone.queue()).waiting).toBe(0);
    expect((await another.item()).permission?.answerable).toBe(false);
    const { got, answer } = await start();
    expect(await answer({ ...approve, call: "t1" })).toEqual(refused("changed"));
    expect(got).toEqual([]);
  });

  test("two presses at once send one key", async () => {
    const { got, answer } = await start({ onKey: () => PROMPT });
    expect((await Promise.all([answer(approve), answer(approve)])).map(({ status }) => status).toSorted()).toEqual([200, 409]);
    expect(got).toEqual(["1"]);
  });

  test("a key that could not be pressed says so, and the request still waits", async () => {
    const { answer, item } = await start({ onKey: () => Promise.reject(new AgentGone("only a shell")) });
    expect(await answer(approve)).toEqual(refused("gone"));
    expect(await item()).toMatchObject({ state: "waiting", permission: { answerable: true } });
    expect(await item()).not.toHaveProperty("sent");
  });

  test("no text approves: not beside an approval, not alone, not before Tenaza hears of the prompt", async () => {
    const { got, answer } = await start();
    for (const text of ["Dale", ""]) expect((await answer({ ...approve, text })).status).toBe(400);
    expect((await answer({ ...approve, answer: "yes", text: "Dale" })).status).toBe(400);
    expect((await answer({ agent: "s-asks", answer: "approve" })).status).toBe(400);
    expect(await answer({ agent: "s-asks", text: "1" })).toEqual(refused("prompt"));
    const unheard = await start({ more: { nativeWait: undefined } });
    expect(await unheard.answer({ agent: "s-asks", text: "Dale" })).toEqual(refused("prompt"));
    expect([...got, ...unheard.got]).toEqual([]);
  });

  test("a session out of reach shows what it asks, and gets no key", async () => {
    const { got, answer, item } = await start({ more: { tmux: { pane: "%9", socket: "/tmp/tmux-1/default" } } });
    expect(await item()).toMatchObject({ runs: "outside", permission: { tool: "Bash", answerable: false } });
    expect(await answer(approve)).toEqual(refused("outside"));
    expect(got).toEqual([]);
  });

  describe("a question", () => {
    const options = (pairs: Record<string, string>) => Object.entries(pairs).map(([label, description]) => ({ label, description }));
    const GATE = {
      question: "Which color should the garden gate be? It faces the street, so the neighbours will see it every day of the year, and the paint must last through a wet winter.",
      header: "Gate",
      multiSelect: false,
      options: options({
        "Green (Recommended)": "Blends with the hedge, and hides the dirt that the rain throws up from the path, so it needs washing only once a year.",
        "Ñandú blue": "Bright.",
        "Leave it": "Bare wood; it costs nothing.",
      }),
    };
    const SHED = { question: "Which tools should go in the shed?", header: "Shed", multiSelect: true, options: options({ Rake: "For the leaves.", Spade: "For the beds.", Hose: "Twenty metres long." }) };
    const asked = { agent: "s-asks", call: "t2" };
    const one = (more: Start = {}) => start({ prompt: capture("question"), questions: [GATE], ...more });

    function several(more: Start = {}) {
      const ticks = new Set<string>();
      const draw = () => capture("choices").replace(/(\d)\. \[ \]/g, (row, n: string) => (ticks.has(n) ? `${n}. [✔]` : row));
      const onKey = (key: string) => {
        if (key === "Enter") return BOX;
        if (key === "Tab") return capture("choices-submit");
        if (!ticks.delete(key)) ticks.add(key);
        return draw();
      };
      return start({ prompt: capture("choices"), questions: [SHED], onKey, onText: () => capture("choices-typed"), ...more });
    }

    test("picking an option presses its number, and is confirmed when the question leaves the pane", async () => {
      const { got, answer, item, queue } = await one();
      expect(await item()).toMatchObject({ why: "prompt", question: { call: "t2", answerable: true } });
      expect((await answer({ ...asked, picks: [2] })).status).toBe(200);
      expect(got).toEqual(["2"]);
      expect((await item()).sent?.state).toBe("taken");
      expect((await queue()).waiting).toBe(0);
    });

    test("a text opens the free entry, whatever its number, and is sent once it is open", async () => {
      const { pane, got, answer } = await one({ onKey: () => capture("question"), onText: () => BOX });
      const answered = answer({ ...asked, text: " 1 y medio " });
      await Bun.sleep(250);
      expect(got).toEqual(["4"]);
      pane.screen = capture("question-free");
      expect((await answered).status).toBe(200);
      expect(got).toEqual(["4", "1 y medio"]);
    });

    test("several choices are ticked, checked, and sent from Submit", async () => {
      const { got, answer } = await several();
      expect((await answer({ ...asked, picks: [1, 3] })).status).toBe(200);
      expect(got).toEqual(["1", "3", "Tab", "Enter"]);
    });

    test("a text goes with the ticked choices", async () => {
      const { got, answer } = await several();
      expect((await answer({ ...asked, picks: [3], text: "1 lamp" })).status).toBe(200);
      expect(got).toEqual(["3", "4", "1 lamp", "Enter"]);
    });

    test("what was ticked in the terminal is unticked when he did not choose it", async () => {
      const { got, answer } = await several({ prompt: capture("choices-ticked"), onKey: (key) => (key === "Tab" ? capture("choices-submit") : key === "Enter" ? BOX : capture("choices").replace("3. [ ]", "3. [✔]")) });
      expect((await answer({ ...asked, picks: [3] })).status).toBe(200);
      expect(got).toEqual(["1", "Tab", "Enter"]);
    });

    test("an answer that could not be completed never sends, says so, and still waits", async () => {
      const text = await one({ onKey: () => capture("question") });
      expect(await text.answer({ ...asked, text: "Otra" })).toEqual(refused("unfinished"));
      expect(text.got).toEqual(["4"]);
      const ticks = await several({ onKey: () => capture("choices") });
      expect(await ticks.answer({ ...asked, picks: [1] })).toEqual(refused("unfinished"));
      expect(ticks.got).toEqual(["1"]);
      for (const { item } of [text, ticks]) {
        expect(await item()).toMatchObject({ state: "waiting", question: { answerable: true } });
        expect(await item()).not.toHaveProperty("sent");
      }
    }, 10_000);

    test("a key that could not be pressed says so, and the question still waits", async () => {
      const { answer, item } = await one({ onKey: () => Promise.reject(new AgentGone("only a shell")) });
      expect(await answer({ ...asked, picks: [1] })).toEqual(refused("gone"));
      expect(await item()).toMatchObject({ state: "waiting", question: { answerable: true } });
    });

    test("a question that changed gets no key", async () => {
      const gone = await one({ prompt: BOX });
      const another = await one({ prompt: capture("question-cut") });
      const started = await one({ prompt: capture("question-typed") });
      const parts = await one({ prompt: capture("question-parts"), questions: [GATE, SHED] });
      const permission = await start();
      for (const { got, answer } of [gone, another, started, parts, permission]) {
        for (const body of [{ picks: [1] }, { text: "Otra" }]) expect(await answer({ ...asked, ...body })).toEqual(refused("changed"));
        expect(got).toEqual([]);
      }
      const { got, answer } = await one();
      expect(await answer({ ...asked, call: "t1", picks: [1] })).toEqual(refused("changed"));
      expect(await answer({ ...asked, answer: "approve" })).toEqual(refused("changed"));
      expect(await answer({ agent: "s-asks", text: "1" })).toEqual(refused("prompt"));
      expect(got).toEqual([]);
    });

    test("two presses at once send one key", async () => {
      const { got, answer } = await one({ onKey: () => capture("question") });
      expect((await Promise.all([1, 2].map((n) => answer({ ...asked, picks: [n] })))).map(({ status }) => status).toSorted()).toEqual([200, 409]);
      expect(got).toHaveLength(1);
    });

    test("an answer the question does not offer gets no key", async () => {
      const single = await one();
      for (const body of [{}, { picks: [] }, { picks: [4] }, { picks: [0] }, { picks: [1.5] }, { picks: ["1"] }, { picks: "1" }, { picks: [1, 2] }, { picks: [1], text: "Otra" }])
        expect((await single.answer({ ...asked, ...body })).status).toBe(400);
      const many = await several();
      for (const body of [{ picks: [] }, { picks: [4] }, { picks: [1, 1] }]) expect((await many.answer({ ...asked, ...body })).status).toBe(400);
      expect([...single.got, ...many.got]).toEqual([]);
    });
  });
});

describe("an agent's whole talk", () => {
  const board: Board = { sessions: [{ id: "s-busy", project: "yunque" }, { id: "s-no-talk", project: "yunque" }] };

  async function talkUrl() {
    const folder = mkdtempSync(join(tmpdir(), "aldea-talk-"));
    cleanup.push(() => rmSync(folder, { recursive: true, force: true }));
    mkdirSync(join(folder, "-demo-yunque"));
    for (const id of ["s-busy", "s-private"]) copyFileSync(join(import.meta.dir, "talks/fixtures/plain.jsonl"), join(folder, "-demo-yunque", `${id}.jsonl`));
    const server = aldea(fakeTenaza(board), undefined, undefined, folder);
    await nextMessage(await fetch(`http://127.0.0.1:${server.port}/api/village`));
    return `http://127.0.0.1:${server.port}/api/talk`;
  }
  const texts = async (url: string) => {
    const thread = (await (await fetch(url)).json()) as TalkPage;
    return thread.ok ? thread.says.map((say) => say.text) : thread.reason;
  };

  test("opens on his last request, reaches the first message when asked, and then answers only what is new", async () => {
    const url = `${await talkUrl()}?agent=s-busy`;
    expect(await texts(url)).toEqual(["Now document it", "Documented in the README."]);
    expect((await texts(`${url}&whole`))[0]).toBe("Read the port from the environment");
    const { says } = (await (await fetch(url)).json()) as Extract<TalkPage, { ok: true }>;
    expect(await texts(`${url}&after=${says[0]!.pos}`)).toEqual(["Documented in the README."]);
    expect(await texts(`${url}&after=${says[1]!.pos}`)).toEqual([]);
  });

  test("a talk with no transcript says why", async () => {
    expect(await texts(`${await talkUrl()}?agent=s-no-talk`)).toBe("missing");
  });

  test("answers only for the agents on the board, and refuses a place that is no place", async () => {
    const url = await talkUrl();
    expect((await fetch(`${url}?agent=s-private`)).status).toBe(404);
    expect((await fetch(url)).status).toBe(404);
    expect((await fetch(`${url}?agent=s-busy&after=-1`)).status).toBe(400);
    expect((await fetch(`${url}?agent=s-busy&after=x`)).status).toBe(400);
  });

  test("refuses a foreign origin, and answers 503 while Tenaza is down", async () => {
    expect((await fetch(`${await talkUrl()}?agent=s-busy`, { headers: { origin: "http://evil.example" } })).status).toBe(403);
    expect((await fetch(`http://127.0.0.1:${aldea("http://127.0.0.1:1").port}/api/talk?agent=s-busy`)).status).toBe(503);
  });
});
