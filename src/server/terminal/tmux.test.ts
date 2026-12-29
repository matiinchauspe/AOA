import { afterAll, describe, expect, setDefaultTimeout, spyOn, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KEYS } from "../../terminal/keys";
import { AgentGone, HostTooOld, type TerminalHost, type TerminalViewer, type TerminalWindow } from "../../terminal/host";
import { controlClient, createTmuxHost, safeVersion } from "./tmux";

// Its own tmux server: the human's default server and sessions are never touched.
const socket = `aldea-test-${process.pid}`;
const host = createTmuxHost({ session: "aldea", socket });
const tmux = (...args: string[]) => Bun.spawnSync(["tmux", "-L", socket, ...args]).stdout.toString().trim();

setDefaultTimeout(20_000);

const closers: (() => void)[] = [];
afterAll(() => {
  for (const close of closers) close();
  const path = tmux("display-message", "-p", "#{socket_path}");
  tmux("kill-server");
  // tmux leaves its socket file behind when the server dies; each run's name is new.
  if (path) rmSync(path, { force: true });
});

async function until(check: () => boolean, what: string) {
  for (let i = 0; i < 100; i++) {
    if (check()) return;
    await Bun.sleep(50);
  }
  throw new Error(`timed out waiting for ${what}`);
}

/**
 * A new pane reads as the tmux server's directory until its process enters `-c`, and a tmux built with
 * systemd (Ubuntu's) first waits up to a second for systemd to give the pane its own cgroup.
 */
async function listedAs(opened: TerminalWindow[]) {
  let listed = await host.windows();
  const settled = () => opened.every((w) => listed.find((l) => l.id === w.id)?.path === w.path);
  for (let i = 0; i < 40 && !settled(); i++) {
    await Bun.sleep(50);
    listed = await host.windows();
  }
  return listed;
}

async function watch(target: TerminalHost, windowId: string) {
  let output = "";
  const viewer: TerminalViewer = await target.attach(windowId, {
    onData: (bytes) => (output += new TextDecoder().decode(bytes)),
    onExit: () => {},
  });
  closers.push(viewer.close);
  return { viewer, seen: () => output };
}

const viewerSessions = (its = tmux) => its("list-sessions", "-F", "#{session_name}").split("\n").filter((n) => n.startsWith("aldea-web-")).length;

/** Raw mode and no echo: the program shows exactly the bytes that reached it, control bytes as ^X. */
const ECHO_BYTES = `sh -c 'stty raw -echo; echo ready; cat -vt'`;

describe("tmux adapter", () => {
  test("opens a window running a command and streams its output", async () => {
    const window = await host.open({ name: "hello", cwd: "/tmp", command: `sh -c 'echo hello-from-window; sleep 299'` });
    expect(await host.windows()).toContainEqual(expect.objectContaining({ id: window.id, name: "hello" }));
    const { seen } = await watch(host, window.id);
    await until(() => seen().includes("hello-from-window"), "the window's output");
  });

  test("windows of another session are elsewhere, and aldea's own are not", async () => {
    const own = await host.open({ name: "own", cwd: "/tmp", command: "sleep 299" });
    tmux("new-session", "-d", "-s", "other", "-n", "away", "-c", "/tmp", "sleep 299");
    const away = (await host.elsewhere()).map((w) => w.name);
    expect(away).toContain("away");
    expect((await host.elsewhere()).map((w) => w.id)).not.toContain(own.id);
  });

  test("a window names every pane in it and the server they are on, so a session's pane finds it", async () => {
    const window = await host.open({ name: "split", cwd: "/tmp", command: "sleep 299" });
    const added = tmux("split-window", "-d", "-t", window.id, "-c", "/", "-P", "-F", "#{pane_id}", "sleep 299");
    const listed = (await listedAs([window])).find((w) => w.id === window.id);
    expect(listed?.tmux?.socket).toBe(tmux("display-message", "-p", "#{socket_path}"));
    expect(listed?.tmux?.panes).toEqual([...window.tmux!.panes, added]);
    expect(listed?.path).toBe(window.path);
    tmux("kill-window", "-t", window.id);
    tmux("new-session", "-d", "-s", "panes-away", "-n", "far", "sleep 299");
    tmux("new-session", "-d", "-t", "=panes-away", "-s", "panes-away-viewer");
    const far = (await host.elsewhere()).find((w) => w.name === "far");
    expect(far?.tmux?.panes).toHaveLength(1);
  });

  test("a new window reports the directory it was opened in, as the window list shows it later", async () => {
    // One open can win the race `open` guards against, so the test opens enough that losing it shows.
    const opened = [];
    for (let i = 0; i < 20; i++) opened.push(await host.open({ name: `dir-${i}`, cwd: "/tmp", command: "sleep 299" }));
    const listed = await listedAs(opened);
    for (const window of opened) {
      expect(window.path).toBe(realpathSync("/tmp"));
      expect(listed.find((w) => w.id === window.id)?.path).toBe(window.path);
    }
  });

  test("a reused window opens once: the second open finds it by name and leaves what runs there alone", async () => {
    const first = await host.open({ name: "sh:keep", cwd: "/tmp", reuse: true });
    const pid = () => tmux("display-message", "-p", "-t", first.id, "#{pane_pid}");
    const before = pid();
    const second = await host.open({ name: "sh:keep", cwd: "/", reuse: true });
    expect(second.id).toBe(first.id);
    expect(pid()).toBe(before);
    expect((await host.windows()).filter((w) => w.name === "sh:keep")).toHaveLength(1);
  });

  test("two reused opens at once still make one window", async () => {
    const [a, b] = await Promise.all([1, 2].map(() => host.open({ name: "sh:twice", cwd: "/tmp", reuse: true })));
    expect(a!.id).toBe(b!.id);
    expect((await host.windows()).filter((w) => w.name === "sh:twice")).toHaveLength(1);
  });

  test("a window opened without a command runs the default shell in its directory", async () => {
    const window = await host.open({ name: "sh:plain", cwd: "/tmp", reuse: true });
    const { viewer, seen } = await watch(host, window.id);
    viewer.write("echo at-$(pwd -P)\r");
    await until(() => seen().includes(`at-${realpathSync("/tmp")}`), "the shell to answer from its directory");
  });

  test("an unknown window is refused", async () => {
    await expect(host.attach("@9999", { onData: () => {}, onExit: () => {} })).rejects.toThrow("no window");
  });

  test("attaching fails when the window goes before it is selected, and no byte reaches another window", async () => {
    const other = await host.open({ name: "bystander", cwd: "/tmp", command: ECHO_BYTES });
    const gone = await host.open({ name: "gone", cwd: "/tmp", command: "sleep 299" });
    const shows = () => tmux("capture-pane", "-p", "-t", other.id);
    await until(() => shows().includes("ready"), "the other program to start");
    tmux("select-window", "-t", `aldea:${other.id}`);
    const real = Bun.spawn;
    const spawn = spyOn(Bun, "spawn").mockImplementation(((...args: Parameters<typeof real>) => {
      // `-C` is the spawn that creates the viewer's session, after attach has found the window listed.
      if ((args[0] as unknown as string[]).includes("-C")) tmux("kill-window", "-t", gone.id);
      return real(...args);
    }) as typeof real);
    const attached = await watch(host, gone.id)
      .catch((error: Error) => error)
      .finally(() => spawn.mockRestore());
    if (!(attached instanceof Error)) {
      attached.viewer.write("stray");
      await Bun.sleep(500);
    }
    expect(shows()).not.toContain("stray");
    expect(attached).toBeInstanceOf(Error);
    expect((attached as Error).message).toBe(`no window ${gone.id}`);
  });

  test("every key button reaches the program as the bytes a terminal sends", async () => {
    const window = await host.open({ name: "keys", cwd: "/tmp", command: ECHO_BYTES });
    const { viewer, seen } = await watch(host, window.id);
    await until(() => seen().includes("ready"), "the program to start");
    const shown: Record<string, string> = {
      Esc: "^[",
      "↑": "^[[A",
      "↓": "^[[B",
      Enter: "^M",
      Tab: "^I",
      "Shift-Tab": "^[[Z",
      Ctrl: "^C",
    };
    for (const key of KEYS) {
      const before = seen().length;
      viewer.write(key.bytes);
      const expected = shown[key.label] ?? (key.label === "Ctrl-C" ? shown.Ctrl! : key.label);
      await until(() => seen().slice(before).includes(expected), `${key.label} to reach the program`);
    }
  });

  test("scrolling walks the pane's history without touching any option, and the live bottom takes typing again", async () => {
    const window = await host.open({ name: "history", cwd: "/tmp", command: `sh -c 'seq 1 500; stty raw -echo; echo ready; cat -vt'` });
    const { viewer, seen } = await watch(host, window.id);
    await until(() => seen().includes("ready"), "the program to start");
    const options = () => [tmux("show-options", "-g"), tmux("show-options", "-t", "=aldea"), tmux("show-window-options", "-g")].join("\n");
    const before = options();
    const pane = () => tmux("display-message", "-p", "-t", window.id, "#{pane_in_mode} #{scroll_position}").split(" ").map(Number);

    expect(pane()[0]).toBe(0);
    viewer.scroll(-20);
    await until(() => pane()[0] === 1 && pane()[1]! >= 20, "the pane to scroll back into its history");
    viewer.scroll(5);
    await until(() => pane()[1]! > 0 && pane()[1]! < 20, "a scroll back down to come closer to the bottom");
    viewer.scroll(1000);
    await until(() => pane()[0] === 0, "the live pane to return at the bottom");

    const mark = seen().length;
    viewer.write("typed");
    await until(() => seen().slice(mark).includes("typed"), "typing to reach the program");
    expect(options()).toBe(before);
  });

  for (const keys of ["emacs", "vi"]) {
    test(`with ${keys} mode-keys, typing while scrolled up leaves history and reaches the program whole and in order`, async () => {
      const window = await host.open({ name: `typed-${keys}`, cwd: "/tmp", command: `sh -c 'seq 1 500; stty raw -echo; echo ready; cat -vt'` });
      tmux("set-window-option", "-t", window.id, "mode-keys", keys);
      const { viewer, seen } = await watch(host, window.id);
      await until(() => seen().includes("ready"), "the program to start");
      const inMode = () => tmux("display-message", "-p", "-t", window.id, "#{pane_in_mode}") === "1";

      viewer.scroll(-20);
      await until(inMode, "the pane to scroll into its history");
      const mark = seen().length;
      for (const bytes of ["jk", "q/", "\x1b", "\r", "\x03", "end"]) viewer.write(bytes);
      await until(() => seen().slice(mark).includes("jkq/^[^M^Cend"), "every byte to reach the program, in order");
      expect(inMode()).toBe(false);
    });
  }

  test("typing spawns no process per key", async () => {
    const window = await host.open({ name: "no-spawn", cwd: "/tmp", command: ECHO_BYTES });
    const { viewer, seen } = await watch(host, window.id);
    await until(() => seen().includes("ready"), "the program to start");
    const mark = seen().length;
    const spawn = spyOn(Bun, "spawn");
    const spawnSync = spyOn(Bun, "spawnSync");
    try {
      for (const key of "typed-one-key-at-a-time") {
        viewer.write(key);
        await Bun.sleep(5);
      }
      await until(() => seen().slice(mark).includes("typed-one-key-at-a-time"), "every key to reach the program");
      expect(spawn).toHaveBeenCalledTimes(0);
      expect(spawnSync).toHaveBeenCalledTimes(0);
    } finally {
      spawn.mockRestore();
      spawnSync.mockRestore();
    }
  });

  test("typing leaves the history another client left the pane in, and reaches the program", async () => {
    const window = await host.open({ name: "left-by-other", cwd: "/tmp", command: `sh -c 'seq 1 500; stty raw -echo; echo ready; cat -vt'` });
    const { viewer, seen } = await watch(host, window.id);
    await until(() => seen().includes("ready"), "the program to start");
    const inMode = () => tmux("display-message", "-p", "-t", window.id, "#{pane_in_mode}") === "1";
    tmux("copy-mode", "-t", window.id, ";", "send-keys", "-X", "-t", window.id, "-N", "20", "scroll-up");
    await until(inMode, "another client to put the pane in its history");
    const mark = seen().length;
    viewer.write("q");
    viewer.write("jk");
    await until(() => seen().slice(mark).includes("qjk"), "the keys to reach the program, none read as copy-mode commands");
    expect(inMode()).toBe(false);
  });

  test("the window list parses when aldea runs under a non-UTF-8 locale", async () => {
    const saved = { LANG: process.env.LANG, LC_ALL: process.env.LC_ALL, LC_CTYPE: process.env.LC_CTYPE };
    Object.assign(process.env, { LANG: "C" });
    delete process.env.LC_ALL;
    delete process.env.LC_CTYPE;
    let c: TerminalHost;
    try {
      c = createTmuxHost({ session: "aldea", socket });
    } finally {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
    const window = await c.open({ name: "under-c", cwd: "/tmp", command: "sleep 299" });
    expect(window.id).toMatch(/^@\d+$/);
    expect(window.name).toBe("under-c");
    await until(() => tmux("display-message", "-p", "-t", window.id, "#{pane_current_command}") === "sleep", "the program to start");
    expect((await c.windows()).find((w) => w.id === window.id)).toEqual(expect.objectContaining({ name: "under-c", command: "sleep" }));
  });

  /** Detaches every control client, so the terminal is left with one-off tmux commands. */
  function dropControl() {
    for (const line of tmux("list-clients", "-F", "#{client_name} #{client_control_mode}").split("\n")) {
      const [name, control] = line.split(" ");
      if (control === "1") tmux("detach-client", "-t", name!);
    }
  }

  test("typing still reaches the program once the control client is gone", async () => {
    const window = await host.open({ name: "no-control", cwd: "/tmp", command: ECHO_BYTES });
    const { viewer, seen } = await watch(host, window.id);
    await until(() => seen().includes("ready"), "the program to start");
    dropControl();
    await Bun.sleep(200);
    viewer.write("kept");
    await until(() => tmux("capture-pane", "-p", "-t", window.id).includes("kept"), "the bytes to reach the program");
  });

  test("the terminal ends, rather than lose keys in silence, when no tmux command can run", async () => {
    const window = await host.open({ name: "no-commands", cwd: "/tmp", command: ECHO_BYTES });
    let exited = false;
    const viewer = await host.attach(window.id, { onData: () => {}, onExit: () => (exited = true) });
    dropControl();
    await Bun.sleep(200);
    const spawn = spyOn(Bun, "spawn").mockImplementation(() => {
      throw new Error("spawn failed");
    });
    try {
      viewer.write("lost");
      await until(() => exited, "the terminal to end");
    } finally {
      spawn.mockRestore();
    }
  });

  test("with no tmux installed there are no windows, rather than an error", async () => {
    const spawn = spyOn(Bun, "spawn").mockImplementation(() => {
      throw new Error('Executable not found in $PATH: "tmux"');
    });
    try {
      expect(await host.windows()).toEqual([]);
      expect(await host.elsewhere()).toEqual([]);
    } finally {
      spawn.mockRestore();
    }
  });

  test("a burst of wheel steps scrolls by their sum, however few tmux calls carry it", async () => {
    const window = await host.open({ name: "burst", cwd: "/tmp", command: `sh -c 'seq 1 500; sleep 299'` });
    const { viewer, seen } = await watch(host, window.id);
    await until(() => seen().includes("500"), "the history to print");
    for (let i = 0; i < 30; i++) viewer.scroll(-1);
    for (let i = 0; i < 10; i++) viewer.scroll(1);
    const position = () => tmux("display-message", "-p", "-t", window.id, "#{scroll_position}");
    await until(() => position() === "20", "the pane to rest 20 lines up");
    await Bun.sleep(300);
    expect(position()).toBe("20");
  });

  test("a write right behind a scroll lands after it, so the view ends at the live bottom", async () => {
    const window = await host.open({ name: "behind", cwd: "/tmp", command: `sh -c 'seq 1 500; stty raw -echo; echo ready; cat -vt'` });
    const { viewer, seen } = await watch(host, window.id);
    await until(() => seen().includes("ready"), "the program to start");
    const mark = seen().length;
    viewer.scroll(-20);
    viewer.write("after");
    await until(() => seen().slice(mark).includes("after"), "the write to reach the program");
    await Bun.sleep(300);
    expect(tmux("display-message", "-p", "-t", window.id, "#{pane_in_mode}")).toBe("0");
  });

  test("closing a viewer scrolled up leaves the pane live for the next one", async () => {
    const window = await host.open({ name: "closed-up", cwd: "/tmp", command: `sh -c 'seq 1 500; stty raw -echo; echo ready; cat -vt'` });
    const inMode = () => tmux("display-message", "-p", "-t", window.id, "#{pane_in_mode}");
    const before = viewerSessions();
    const first = await watch(host, window.id);
    await until(() => first.seen().includes("ready"), "the program to start");
    first.viewer.scroll(-20);
    await until(() => inMode() === "1", "the pane to scroll into its history");
    first.viewer.close();
    await until(() => inMode() === "0", "the pane to leave its history");

    const second = await watch(host, window.id);
    second.viewer.scroll(-20);
    second.viewer.close();
    await Bun.sleep(500);
    expect(inMode()).toBe("0");
    expect(viewerSessions()).toBe(before);
  });

  test("closing leaves copy-mode even when the terminal exits before that step reaches tmux", async () => {
    const window = await host.open({ name: "exit-first", cwd: "/tmp", command: `sh -c 'seq 1 500; echo ready; sleep 299'` });
    const inMode = () => tmux("display-message", "-p", "-t", window.id, "#{pane_in_mode}");
    let output = "";
    let exited = false;
    const viewer = await host.attach(window.id, {
      onData: (bytes) => (output += new TextDecoder().decode(bytes)),
      onExit: () => (exited = true),
    });
    closers.push(viewer.close);
    await until(() => output.includes("ready"), "the program to start");
    const [terminal, session] = tmux("list-clients", "-f", `#{&&:#{!=:#{client_control_mode},1},#{==:#{window_id},${window.id}}}`, "-F", "#{client_pid} #{client_session}").split(" ");
    const server = Number(tmux("display-message", "-p", "#{pid}"));
    // A stopped server leaves the scroll unanswered, which holds the queue until the terminal's exit is over.
    process.kill(server, "SIGSTOP");
    try {
      viewer.scroll(-20);
      await Bun.sleep(100);
      viewer.close();
      process.kill(Number(terminal), "SIGKILL");
      await until(() => exited, "the terminal to exit");
      await Bun.sleep(100);
    } finally {
      process.kill(server, "SIGCONT");
    }
    await until(() => !tmux("list-sessions", "-F", "#{session_name}").split("\n").includes(session!), "the viewer's session to go");
    expect(inMode()).toBe("0");
  });

  async function endAlone(name: string, onExit: (viewer: TerminalViewer) => void) {
    const window = await host.open({ name, cwd: "/tmp", command: "sleep 299" });
    const clients = () => tmux("list-clients", "-f", `#{==:#{window_id},${window.id}}`, "-F", "#{client_name} #{client_control_mode}").split("\n").filter(Boolean);
    const inMode = () => tmux("display-message", "-p", "-t", window.id, "#{pane_in_mode}");
    let exited = false;
    const viewer = await host.attach(window.id, {
      onData: () => {},
      onExit: () => {
        exited = true;
        onExit(viewer);
      },
    });
    closers.push(viewer.close);
    await until(() => clients().length === 2, "the terminal and its control client");
    viewer.scroll(-1);
    await until(() => inMode() === "1", "the pane to enter its history");
    tmux("detach-client", "-t", clients().find((line) => line.endsWith(" 0"))!.split(" ")[0]!);
    await until(() => exited, "the terminal to exit");
    return { clients, inMode };
  }

  test("a terminal that ends by itself takes its control client with it", async () => {
    const { clients } = await endAlone("ends-alone", () => {});
    await until(() => clients().length === 0, "both clients to go");
  });

  test("closing a terminal that has just ended by itself still leaves copy-mode", async () => {
    const { inMode } = await endAlone("ends-then-closes", (viewer) => viewer.close());
    await until(() => inMode() === "0", "the pane to leave its history");
  });

  test("scrolling down on a live pane does not enter history", async () => {
    const window = await host.open({ name: "live", cwd: "/tmp", command: "sleep 299" });
    const { viewer } = await watch(host, window.id);
    viewer.scroll(10);
    await Bun.sleep(300);
    expect(tmux("display-message", "-p", "-t", window.id, "#{pane_in_mode}")).toBe("0");
  });

  test("Ctrl-C interrupts the program", async () => {
    const window = await host.open({
      name: "interrupt",
      cwd: "/tmp",
      command: `sh -c 'trap "echo interrupted; sleep 299" INT; echo ready; while :; do sleep 0.05; done'`,
    });
    const { viewer, seen } = await watch(host, window.id);
    await until(() => seen().includes("ready"), "the program to start");
    viewer.write("\x03");
    await until(() => seen().includes("interrupted"), "the interrupt");
  });

  test("resizing the viewer resizes the window in both columns and rows", async () => {
    const window = await host.open({ name: "size", cwd: "/tmp", command: "sleep 299" });
    const { viewer } = await watch(host, window.id);
    // The status line takes a row of the client, so the window is `rows` or `rows - 1` tall.
    const fits = (cols: number, rows: number) => {
      const [width, height] = tmux("display-message", "-p", "-t", window.id, "#{window_width} #{window_height}").split(" ").map(Number);
      return width === cols && (height === rows || height === rows - 1);
    };
    viewer.resize(100, 30);
    await until(() => fits(100, 30), "100 columns by 30 rows");
    viewer.resize(60, 12);
    await until(() => fits(60, 12), "60 columns by 12 rows");
  });

  test("a viewer never moves the window another client shows, and leaves nothing behind", async () => {
    const first = await host.open({ name: "first", cwd: "/tmp", command: "sleep 299" });
    const second = await host.open({ name: "second", cwd: "/tmp", command: "sleep 299" });
    tmux("select-window", "-t", `aldea:${first.id}`);
    const terminal = Bun.spawn(["tmux", "-L", socket, "attach", "-t", "=aldea"], {
      // CI runners leave TERM unset, and tmux refuses to attach without it.
      env: { ...process.env, TERM: "xterm-256color", TMUX: undefined },
      terminal: { cols: 80, rows: 24, data: () => {} },
    });
    closers.push(() => terminal.kill());
    const shown = () => tmux("display-message", "-p", "-t", "=aldea:", "#{window_id}");
    await until(() => tmux("list-clients", "-t", "=aldea").length > 0, "the human's client");
    expect(shown()).toBe(first.id);

    const before = viewerSessions();
    const { viewer } = await watch(host, second.id);
    await until(() => viewerSessions() === before + 1, "the viewer's session");
    expect(shown()).toBe(first.id);

    viewer.close();
    await until(() => viewerSessions() === before, "the viewer's session to go");
    expect(shown()).toBe(first.id);
  });
});

describe("sending a message to an agent", () => {
  const folder = mkdtempSync(join(tmpdir(), "aldea-send-"));
  afterAll(() => rmSync(folder, { recursive: true, force: true }));

  const running = (pane: string) => tmux("display-message", "-p", "-t", pane, "#{pane_current_command}");

  /** `?2004h` asks for bracketed paste, as a real agent does. */
  async function agent(name: string) {
    const file = join(folder, name);
    const window = await host.open({ name, cwd: "/tmp", command: `sh -c 'stty raw -echo; printf "\\033[?2004h"; echo ready; exec cat > ${file}'` });
    const [pane] = window.tmux!.panes as [string];
    await until(() => tmux("capture-pane", "-p", "-t", pane).includes("ready") && running(pane) === "cat", "the agent to start");
    return { window, pane, got: () => readFileSync(file, "utf8") };
  }
  const asOne = (text: string) => `\x1b[200~${text.replaceAll("\n", "\r")}\x1b[201~\r`;
  const gets = async (got: () => string, text: string) => {
    await until(() => got().endsWith("\x1b[201~\r"), "the message");
    expect(got()).toBe(asOne(text));
  };

  test("the text arrives whole, as one message, whatever characters it holds", async () => {
    const { window, pane, got } = await agent("whole");
    const text = "¿Mañana, ñandú?\n\n\"dobles\" y 'simples'; $HOME `whoami` \\ #{pane_id} 🎉\n\ttres\n-- fin;";
    await host.send(window.id, pane, text);
    await gets(got, text);
    expect(tmux("list-buffers")).toBe("");
  });

  test("a text of several thousand characters arrives whole too", async () => {
    const { window, pane, got } = await agent("long");
    const text = "una línea cualquiera\n".repeat(1_500) + "fin";
    await host.send(window.id, pane, text);
    await gets(got, text);
  });

  for (const mode of ["copy-mode", "clock-mode"])
    test(`reaches an agent whose pane was left in ${mode}`, async () => {
      const { window, pane, got } = await agent(`in-${mode}`);
      tmux(mode, "-t", pane);
      expect(tmux("display-message", "-p", "-t", pane, "#{pane_in_mode}")).toBe("1");
      await host.send(window.id, pane, "seguí");
      await gets(got, "seguí");
    });

  for (const mode of ["copy-mode", "clock-mode"])
    test(`a key alone reaches an agent whose pane was left in ${mode}, whose screen can still be read`, async () => {
      const { window, pane, got } = await agent(`key-in-${mode}`);
      for (const [key, bytes] of [["1", "1"], ["4", "14"], ["Tab", "14\t"], ["Escape", "14\t\x1b"]] as const) {
        tmux(mode, "-t", pane);
        expect(await host.screen(window.id, pane)).toContain("ready");
        await host.press(window.id, pane, key);
        await until(() => got() === bytes, `the agent to get ${key}`);
      }
    });

  test("a shell gets no key either, and a pane that is gone has no screen", async () => {
    const window = await host.open({ name: "bare-keys", cwd: "/tmp", command: "PS1='$ ' exec sh" });
    const [pane] = window.tmux!.panes as [string];
    await until(() => tmux("capture-pane", "-p", "-t", pane).includes("$"), "the shell to start");
    const before = await host.screen(window.id, pane);
    for (const key of ["1", "4", "Tab", "Enter", "Escape"] as const) await expect(host.press(window.id, pane, key)).rejects.toThrow(AgentGone);
    await Bun.sleep(200);
    expect(await host.screen(window.id, pane)).toBe(before);
    await expect(host.screen(window.id, "%9999")).rejects.toThrow();
  });

  test("reaches the pane it names though another is the active one, and leaves that one active", async () => {
    const { window, pane, got } = await agent("beside");
    const other = tmux("split-window", "-t", window.id, "-P", "-F", "#{pane_id}", ECHO_BYTES);
    await host.send(window.id, pane, "para vos");
    await gets(got, "para vos");
    expect(tmux("display-message", "-p", "-t", window.id, "#{pane_id}")).toBe(other);
    expect(tmux("capture-pane", "-p", "-t", other)).not.toContain("para vos");
  });

  test("a text that holds the end of a paste cannot end it early", async () => {
    const { window, pane, got } = await agent("escape");
    await host.send(window.id, pane, "antes\x1b[201~\rrm -rf x\x03después");
    await until(() => got().endsWith("\x1b[201~\r"), "the message");
    expect(got()).toStartWith("\x1b[200~antes");
    expect(got().slice(6, -7)).not.toMatch(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/);
  });

  test("a pane that is gone, or not in that window, is refused, and no text stays behind", async () => {
    const { window, pane, got } = await agent("stays");
    const gone = tmux("split-window", "-d", "-t", window.id, "-P", "-F", "#{pane_id}", "sleep 299");
    tmux("kill-pane", "-t", gone);
    const elsewhere = await agent("elsewhere");
    await expect(host.send(window.id, gone, "nadie")).rejects.toThrow();
    await expect(host.send(window.id, elsewhere.pane, "nadie")).rejects.toThrow();
    await expect(host.send("@9999", pane, "nadie")).rejects.toThrow();
    expect(tmux("list-buffers")).toBe("");
    await Bun.sleep(200);
    expect(got() + elsewhere.got()).toBe("");
  });

  /** The shell reads its input in order, so once it ran `then`, it would have run anything sent before. */
  async function refusesShell(window: TerminalWindow, then: string) {
    const [pane] = window.tmux!.panes as [string];
    const trace = join(folder, `${then}-trace`);
    await expect(host.send(window.id, pane, `touch ${trace}`)).rejects.toThrow(AgentGone);
    expect(tmux("list-buffers")).toBe("");
    const ran = join(folder, then);
    tmux("send-keys", "-t", pane, `touch ${ran}`, "Enter");
    await until(() => existsSync(ran), "the shell to run what is typed");
    expect(existsSync(trace)).toBe(false);
  }

  test("a shell gets neither the text nor Enter, and no text stays behind", async () => {
    await refusesShell(await host.open({ name: "bare", cwd: "/tmp", command: "exec sh" }), "bare");
  });

  test("a default shell with a name of its own is refused too", async () => {
    const odd = join(folder, "parrot");
    symlinkSync("/bin/sh", odd);
    const before = tmux("show-options", "-gv", "default-shell");
    tmux("set-option", "-g", "default-shell", odd);
    try {
      await refusesShell(await host.open({ name: "odd", cwd: "/tmp" }), "odd");
    } finally {
      tmux("set-option", "-g", "default-shell", before);
    }
  });

  test("an agent started by hand from a shell is reached while it lives, and its shell is refused once it ends", async () => {
    const window = await host.open({ name: "by-hand", cwd: "/tmp", command: "exec sh" });
    const [pane] = window.tmux!.panes as [string];
    const file = join(folder, "by-hand-got");
    tmux("send-keys", "-t", pane, `cat > ${file}`, "Enter");
    await until(() => running(pane) === "cat", "the agent to start");
    await host.send(window.id, pane, "seguí");
    await until(() => readFileSync(file, "utf8") === "seguí\n", "the message");
    tmux("send-keys", "-t", pane, "C-c");
    await until(() => running(pane) !== "cat", "the agent to end");
    await refusesShell(window, "by-hand");
  });

  test("a pane that is gone is not taken for the shell beside it", async () => {
    const window = await host.open({ name: "beside-shell", cwd: "/tmp", command: "exec sh" });
    const gone = tmux("split-window", "-d", "-t", window.id, "-P", "-F", "#{pane_id}", "sleep 299");
    tmux("kill-pane", "-t", gone);
    const refusal = await host.send(window.id, gone, "nadie").catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(Error);
    expect(refusal).not.toBeInstanceOf(AgentGone);
    expect(tmux("list-buffers")).toBe("");
  });
});

describe("what the terminal types", () => {
  async function typing(name: string, modes = "") {
    const window = await host.open({ name, cwd: "/tmp", command: `sh -c 'stty raw -echo; printf "${modes}ready"; cat -vt'` });
    const { viewer } = await watch(host, window.id);
    const shows = () => tmux("capture-pane", "-p", "-J", "-t", window.id).trim();
    await until(() => shows() === "ready", "the program to start");
    return { window, viewer, shows: () => shows().slice("ready".length) };
  }

  // xterm encodes its keys for the modes tmux asked of it, not for the program's.
  for (const [asks, modes, up] of [["does not ask", "", "^[[A"], ["asks", "\\033[?1h", "^[OA"]] as const) {
    test(`an arrow reaches a program that ${asks} for application keys as it expects it`, async () => {
      const { viewer, shows } = await typing(`arrow-${asks.length}`, modes);
      viewer.write("\x1bOA\x1b[A.");
      await until(() => shows().endsWith("."), "the keys");
      expect(shows()).toBe(`${up}${up}.`);
    });
  }

  for (const [asks, modes, start, end] of [["does not ask", "", "", ""], ["asks", "\\033[?2004h", "^[[200~", "^[[201~"]] as const) {
    for (const [size, times] of [["short", 1], ["long", 60]] as const) {
      test(`a ${size} paste reaches a program that ${asks} for its marks whole, and leaves no buffer`, async () => {
        const { viewer, shows } = await typing(`paste-${size}-${asks.length}`, modes);
        viewer.write(`\x1b[200~${"a;'\x1b[A ".repeat(times)}\x1b[201~`);
        viewer.write(".");
        await until(() => shows().endsWith("."), "the paste");
        expect(shows()).toBe(`${start}${"a;'^[[A ".repeat(times)}${end}.`);
        expect(tmux("list-buffers")).toBe("");
      });
    }
  }

  test("two long pastes made while the terminal opens both arrive, in order", async () => {
    const { viewer, shows } = await typing("paste-twice");
    viewer.scroll(-1);
    const [one, two] = ["1".repeat(300), "2".repeat(300)];
    for (const text of [one, two]) viewer.write(`\x1b[200~${text}\x1b[201~`);
    viewer.write(".");
    await until(() => shows().endsWith("."), "the pastes");
    expect(shows()).toBe(`${one}${two}.`);
    expect(tmux("list-buffers")).toBe("");
  });

  const modes = {
    clock: (pane: string) => tmux("clock-mode", "-t", pane),
    "a list": (pane: string) => tmux("choose-tree", "-t", pane),
    "a history over another mode": (pane: string) => tmux("clock-mode", "-t", pane, ";", "copy-mode", "-t", pane),
  };
  for (const [what, enter] of Object.entries(modes)) {
    test(`typing over ${what} that another client left on the pane reaches the program`, async () => {
      const { window, viewer, shows } = await typing(`mode-${what.length}`);
      enter(window.id);
      expect(tmux("display-message", "-p", "-t", window.id, "#{pane_in_mode}")).not.toBe("0");
      viewer.write("on");
      await until(() => shows() === "on", "the keys");
    });
  }

  test("a click counts tmux's bar when it is on top", async () => {
    tmux("set-option", "-g", "status-position", "top");
    try {
      const { viewer, shows } = await typing("bar-on-top", "\\033[?1000h\\033[?1006h");
      viewer.write("\x1b[<0;1;1M\x1b[<0;4;3M");
      await until(() => shows() !== "", "the click");
      expect(shows()).toBe("^[[<0;4;2M");
    } finally {
      tmux("set-option", "-gu", "status-position");
    }
  });

  test("tmux's prefix key is the program's", async () => {
    const { viewer, shows } = await typing("prefix");
    viewer.write("\x02c");
    await until(() => shows() === "^Bc", "the keys");
  });

  test("the terminal's answers and its focus are not keys", async () => {
    const { viewer, shows } = await typing("answers");
    viewer.write("\x1b[?1;2c");
    viewer.write("\x1b]11;rgb:0f0f/0d0d/0c0c\x1b\\");
    viewer.write("\x1b[O");
    viewer.write(".");
    await until(() => shows() !== "", "the key");
    await Bun.sleep(200);
    expect(shows()).toBe(".");
  });

  for (const [side, cols, rows, taken] of [["width", 60, 30, "60x29"], ["height", 100, 20, "100x19"]] as const) {
    test(`typing gives the window this terminal's ${side} again after another client took it`, async () => {
      const { window, viewer } = await typing(`sized-${side}`);
      viewer.resize(100, 30);
      const size = () => tmux("display-message", "-p", "-t", window.id, "#{window_width}x#{window_height}");
      await until(() => size() === "100x29", "the terminal's size");
      tmux("new-session", "-d", "-s", "other-size", "sleep 299");
      tmux("link-window", "-s", window.id, "-t", "other-size:9");
      const human = Bun.spawn(["tmux", "-L", socket, "attach", "-t", "other-size:9"], {
        env: { ...process.env, TERM: "xterm-256color", TMUX: undefined },
        terminal: { cols, rows, data: () => {} },
      });
      try {
        await until(() => size() === taken, "the other client's size");
        viewer.write("x");
        await until(() => size() === "100x29", "the terminal's size again");
      } finally {
        human.kill();
        await human.exited;
        tmux("kill-session", "-t", "other-size");
      }
    });
  }
});

describe("a terminal and its window", () => {
  /** `other` is made aldea's current window: the one tmux would move the viewer's terminal to. */
  async function open(name: string) {
    const other = await host.open({ name: `${name}-other`, cwd: "/tmp", command: ECHO_BYTES });
    const window = await host.open({ name, cwd: "/tmp", command: ECHO_BYTES });
    const shows = () => tmux("capture-pane", "-p", "-t", other.id).trim();
    await until(() => shows() === "ready", "the other program to start");
    tmux("select-window", "-t", `aldea:${other.id}`);
    return { other, window, shows };
  }

  async function show(windowId: string, target = host) {
    let output = "";
    let exited = false;
    const viewer = await target.attach(windowId, {
      onData: (bytes) => (output += new TextDecoder().decode(bytes)),
      onExit: () => (exited = true),
    });
    closers.push(viewer.close);
    await until(() => output.includes("ready"), "the program to start");
    const [client, name] = tmux("list-clients", "-f", `#{&&:#{!=:#{client_control_mode},1},#{==:#{window_id},${windowId}}}`, "-F", "#{client_name} #{client_session}").split(" ");
    return { viewer, exited: () => exited, client: client!, session: name! };
  }

  test("the terminal ends with its window, and what is typed next reaches no other", async () => {
    const { window, shows } = await open("ends");
    const { viewer, exited } = await show(window.id);
    tmux("kill-window", "-t", window.id);
    viewer.write("stray");
    await until(exited, "the terminal to end");
    viewer.write("later");
    await Bun.sleep(300);
    expect(shows()).toBe("ready");
  });

  test("keys sent while the window goes reach no other window", async () => {
    for (let round = 0; round < 8; round++) {
      const { window, shows } = await open(`gap-${round}`);
      const { viewer, exited } = await show(window.id);
      const kill = Bun.spawn(["tmux", "-L", socket, "kill-window", "-t", window.id]);
      for (let i = 0; i < 1000 && !exited(); i++) {
        viewer.write("x");
        await Bun.sleep(0);
      }
      await kill.exited;
      await until(exited, "the terminal to end");
      await Bun.sleep(100);
      expect(shows()).toBe("ready");
    }
  });

  test("the terminal ends with the last window too, and leaves no session", async () => {
    const lone = createTmuxHost({ session: "lone", socket });
    const window = await lone.open({ name: "only", cwd: "/tmp", command: ECHO_BYTES });
    const { viewer, exited } = await show(window.id, lone);
    tmux("kill-window", "-t", window.id);
    viewer.write("stray");
    await until(exited, "the terminal to end");
    await until(() => !tmux("list-sessions", "-F", "#{session_name}").includes("lone"), "every session to go");
  });

  test("the terminal ends with its window under a config that moves clients to another session", async () => {
    tmux("set-option", "-g", "detach-on-destroy", "off");
    try {
      const { window, shows } = await open("moves-clients");
      const { viewer, exited } = await show(window.id);
      tmux("kill-window", "-t", window.id);
      viewer.write("stray");
      await until(exited, "the terminal to end");
      expect(shows()).toBe("ready");
    } finally {
      tmux("set-option", "-gu", "detach-on-destroy");
    }
  });

  test("a window opened from inside the terminal joins aldea's, and the terminal ends rather than type in it", async () => {
    const { window } = await open("inside");
    const { viewer, exited, session } = await show(window.id);
    const added = tmux("new-window", "-t", `=${session}:`, "-P", "-F", "#{window_id}", ECHO_BYTES);
    viewer.write("stray");
    await until(exited, "the terminal to end");
    await Bun.sleep(300);
    expect((await host.windows()).map((w) => w.id)).toEqual(expect.arrayContaining([window.id, added]));
    expect(tmux("capture-pane", "-p", "-t", added)).not.toContain("stray");
  });

  test("a terminal switched to another session ends, and types nothing there", async () => {
    const { window, shows } = await open("switched");
    const { viewer, exited, client, session } = await show(window.id);
    const pid = Number(tmux("display-message", "-p", "-c", client, "#{client_pid}"));
    // A stopped client cannot die yet, and tmux still reads what is typed in its terminal.
    process.kill(pid, "SIGSTOP");
    try {
      tmux("switch-client", "-c", client, "-t", "=aldea");
      viewer.write("stray");
      await Bun.sleep(300);
      expect(shows()).toBe("ready");
    } finally {
      process.kill(pid, "SIGCONT");
    }
    await until(exited, "the terminal to end");
    await until(() => !tmux("list-sessions", "-F", "#{session_name}").split("\n").includes(session), "the viewer's session to go");
    expect(shows()).toBe("ready");
  });
});

describe("a program's own tmux commands, while its terminal is open", () => {
  const SHELL = "bash --norc --noprofile";
  const inAldea = () => tmux("list-windows", "-t", "=aldea", "-F", "#{window_name}").split("\n");
  const alive = (name: string) => {
    const pid = tmux("list-panes", "-s", "-t", "=aldea", "-f", `#{==:#{window_name},${name}}`, "-F", "#{pane_pid}");
    return pid !== "" && Bun.spawnSync(["kill", "-0", pid]).exitCode === 0;
  };

  /** A shell in a window aldea is not showing, as an agent's is while the human looks at another. */
  async function shell(name: string) {
    const window = await host.open({ name, cwd: "/tmp", command: SHELL });
    const other = await host.open({ name: `${name}-other`, cwd: "/tmp", command: ECHO_BYTES });
    let output = "";
    let exited = false;
    const viewer = await host.attach(window.id, {
      onData: (bytes) => (output += new TextDecoder().decode(bytes)),
      onExit: () => (exited = true),
    });
    closers.push(viewer.close);
    const screen = () => tmux("capture-pane", "-p", "-J", "-t", window.id);
    await until(() => output.length > 0 && screen().includes("$"), "the shell to start");
    return { window, other, viewer, screen, exited: () => exited };
  }

  const clientOf = (windowId: string) =>
    tmux("list-clients", "-f", `#{&&:#{!=:#{client_control_mode},1},#{==:#{window_id},${windowId}}}`, "-F", "#{client_pid}");

  const ways = {
    "new-window -d": (name: string) => `tmux new-window -d -n ${name} 'sleep 299'`,
    "break-pane -d": (name: string) => `tmux break-pane -d -n ${name} -s $(tmux split-window -d -P -F '#{pane_id}' -t $TMUX_PANE 'sleep 299')`,
  };
  for (const [way, line] of Object.entries(ways)) {
    for (const ending of ["closed", "killed"]) {
      test(`a window made with ${way} is aldea's at once and outlives a ${ending} terminal`, async () => {
        const name = `${way.slice(0, 3)}-${ending}`;
        const { window, viewer, exited } = await shell(`${name}-agent`);
        const before = viewerSessions();
        viewer.write(`${line(name)}\r`);
        await until(() => inAldea().includes(name), "the window to be aldea's");
        expect(exited()).toBe(false);
        if (ending === "closed") viewer.close();
        else process.kill(Number(clientOf(window.id)), "SIGKILL");
        await until(() => exited() && viewerSessions() < before, "the terminal to end");
        await Bun.sleep(200);
        expect(inAldea().filter((n) => n === name)).toEqual([name]);
        expect(alive(name)).toBe(true);
      });
    }
  }

  test("a window made with new-window leaves the human's terminal typing in its own", async () => {
    const { window, viewer, screen, exited } = await shell("foreground");
    viewer.write(`tmux new-window -n made cat\r`);
    await until(() => inAldea().includes("made"), "the window to be aldea's");
    viewer.write("echo still-$((40+2))\r");
    await until(() => screen().includes("still-42"), "the shell to answer");
    expect(exited()).toBe(false);
    expect(clientOf(window.id)).not.toBe("");
    expect(tmux("capture-pane", "-p", "-t", "=aldea:made")).toBe("");
  });

  test("windows listed from inside the terminal are aldea's", async () => {
    const { window, other, viewer, screen } = await shell("lists");
    viewer.write("clear; tmux list-windows -F '<#{window_id}>'; echo end-$((40+2))\r");
    await until(() => screen().includes("end-42"), "the list");
    expect(screen()).toContain(`<${window.id}>`);
    expect(screen()).toContain(`<${other.id}>`);
  });

  test("a command that names no window acts on the program's own", async () => {
    const { window, viewer, screen } = await shell("untargeted");
    viewer.write("tmux rename-window renamed; echo end-$((40+2))\r");
    await until(() => screen().includes("end-42"), "the command");
    expect(tmux("display-message", "-p", "-t", window.id, "#{window_name}")).toBe("renamed");
  });

  test("windows listed after the terminal loses focus are still aldea's", async () => {
    tmux("set-option", "-s", "focus-events", "on");
    try {
      const { other, viewer, screen } = await shell("unfocused");
      viewer.write("clear; sleep 1; tmux list-windows -F '<#{window_id}>'; echo end-$((40+2))\r");
      await Bun.sleep(300);
      viewer.write("\x1b[O");
      await until(() => screen().includes("end-42"), "the list");
      expect(screen()).toContain(`<${other.id}>`);
    } finally {
      tmux("set-option", "-su", "focus-events");
    }
  });

  test("windows listed after a lone Escape, which tmux counts late, are still aldea's", async () => {
    const { other, viewer, screen } = await shell("escaped");
    viewer.write("clear; sleep 2; tmux list-windows -F '<#{window_id}>'; echo end-$((40+2))\r");
    await Bun.sleep(300);
    viewer.write("\x1b");
    await until(() => screen().includes("end-42"), "the list");
    expect(screen()).toContain(`<${other.id}>`);
  });

  test("a program that swaps its window for another agent's leaves the keys in its own", async () => {
    const { window, other, viewer, screen } = await shell("swaps");
    viewer.write(`tmux swap-window -s ${window.id} -t ${other.id}; echo swapped-$((40+2))\r`);
    await until(() => screen().includes("swapped-42"), "the swap");
    viewer.write("echo after-$((40+2))\r");
    await until(() => screen().includes("after-42"), "the shell to answer");
    expect(tmux("capture-pane", "-p", "-t", other.id).trim()).toBe("ready");
  });

  test("ten terminals opened and closed leave no session, client or window behind", async () => {
    const target = createTmuxHost({ session: "ten", socket });
    const window = await target.open({ name: "ten", cwd: "/tmp", command: "sleep 299" });
    const clients = () => tmux("list-clients", "-F", "#{client_name}").split("\n").filter(Boolean).length;
    const sessions = () => tmux("list-sessions", "-F", "#{session_name}").split("\n").filter((n) => n.startsWith("ten"));
    const before = clients();
    for (let i = 0; i < 10; i++) {
      const next = await watch(target, window.id);
      await until(() => next.seen().length > 0, "the terminal to show");
      next.viewer.close();
    }
    await until(() => sessions().length === 1 && clients() <= before, "every session and client to go");
    expect(tmux("list-windows", "-t", "=ten", "-F", "#{window_id}")).toBe(window.id);
  });

  test("a terminal closed after tmux started again takes none of its sessions", async () => {
    const again = `${socket}-again`;
    const its = (...args: string[]) => Bun.spawnSync(["tmux", "-L", again, ...args]).stdout.toString().trim();
    const target = createTmuxHost({ socket: again });
    const window = await target.open({ name: "first", cwd: "/tmp", command: "sleep 299" });
    let shown = false;
    let exited = false;
    const viewer = await target.attach(window.id, { onData: () => (shown = true), onExit: () => (exited = true) });
    await until(() => shown, "the terminal to show");
    const path = its("display-message", "-p", "#{socket_path}");
    try {
      its("kill-server");
      await until(() => exited, "the terminal to end");
      await Bun.sleep(300);
      for (const name of ["one", "two", "three", "four"]) its("new-session", "-d", "-s", name, "sleep 299");
      viewer.close();
      await Bun.sleep(500);
      expect(its("list-sessions", "-F", "#{session_name}").split("\n").sort()).toEqual(["four", "one", "three", "two"]);
    } finally {
      its("kill-server");
      rmSync(path, { force: true });
    }
  });

  test("aldea and tmux ending at the same moment leave no process behind", async () => {
    const both = `${socket}-both`;
    const script = `
      const { createTmuxHost } = await import(${JSON.stringify(`${import.meta.dir}/tmux.ts`)});
      const target = createTmuxHost({ socket: "${both}" });
      for (const name of ["one", "two", "three", "four"]) {
        const window = await target.open({ name, cwd: "/tmp", command: "sleep 299" });
        await target.attach(window.id, { onData() {}, onExit() {} });
      }
      console.log(Bun.spawnSync(["tmux", "-L", "${both}", "display-message", "-p", "#{socket_path}"]).stdout.toString().trim());
      Bun.spawnSync(["tmux", "-L", "${both}", "kill-server"]);
      process.kill(process.pid, "SIGKILL");`;
    const aldea = Bun.spawn([process.execPath, "-e", script], { stdout: "pipe", stderr: "ignore" });
    const path = (await new Response(aldea.stdout).text()).trim();
    expect(path).toEndWith(both);
    const left = () =>
      Bun.spawnSync(["ps", "-axo", "pid=,command="]).stdout.toString().split("\n").filter((line) => line.includes(`tmux -u -L ${both} `));
    try {
      await until(() => left().length === 0, "every tmux process to end");
    } finally {
      for (const line of left()) process.kill(Number.parseInt(line, 10), "SIGKILL");
      rmSync(path, { force: true });
    }
  });

  for (const signal of ["SIGKILL", "SIGTERM"] as const) {
    test(`aldea dying by ${signal} with a terminal scrolled up takes no window and leaves no session`, async () => {
      const window = await host.open({ name: "crash", cwd: "/tmp", command: "sh -c 'seq 1 500; sleep 299'" });
      const script = `
        const { createTmuxHost } = await import(${JSON.stringify(`${import.meta.dir}/tmux.ts`)});
        const viewer = await createTmuxHost({ socket: "${socket}" }).attach("${window.id}", { onData() {}, onExit() {} });
        viewer.scroll(-20);
        await Bun.sleep(60_000);`;
      const server = tmux("display-message", "-p", "#{pid}");
      const windows = tmux("list-windows", "-t", "=aldea", "-F", "#{window_id}");
      const aldea = Bun.spawn([process.execPath, "-e", script], { stdout: "ignore", stderr: "ignore" });
      const its = (list: string, format: string) => tmux(list, "-F", format).split("\n").filter((name) => name.includes(`-${aldea.pid}-`));
      try {
        await until(() => tmux("display-message", "-p", "-t", window.id, "#{pane_in_mode}") === "1", "the pane to enter its history");
        expect(its("list-clients", "#{client_session}")).toHaveLength(2);
      } finally {
        aldea.kill(signal);
      }
      await until(() => its("list-sessions", "#{session_name}").length === 0, "its sessions to go");
      await Bun.sleep(300);
      expect(its("list-clients", "#{client_session}")).toEqual([]);
      expect(tmux("display-message", "-p", "#{pid}")).toBe(server);
      expect(tmux("list-windows", "-t", "=aldea", "-F", "#{window_id}")).toBe(windows);
    });
  }
});

describe("a terminal on a window split into panes", () => {
  async function split(name: string) {
    const window = await host.open({ name, cwd: "/tmp", command: ECHO_BYTES });
    const first = window.tmux!.panes[0]!;
    const second = tmux("split-window", "-t", window.id, "-P", "-F", "#{pane_id}", ECHO_BYTES);
    const shows = (pane: string) => tmux("capture-pane", "-p", "-t", pane).trim();
    await until(() => shows(first) === "ready" && shows(second) === "ready", "both programs to start");
    return { window, first, second, shows };
  }

  test("types in the pane it was opened for, though another is the active one", async () => {
    const { window, first, second, shows } = await split("split-typed");
    const viewer = await host.attach(window.id, { onData: () => {}, onExit: () => {} }, first);
    closers.push(viewer.close);
    viewer.write("mine");
    await until(() => shows(first).includes("mine") || shows(second).includes("mine"), "the keys to reach a program");
    expect(shows(first)).toContain("mine");
    expect(shows(second)).toBe("ready");
  });

  test("is refused for a pane that is not in the window, and leaves the active pane as it was", async () => {
    const { window, second } = await split("split-gone");
    const away = await host.open({ name: "split-away", cwd: "/tmp", command: "sleep 299" });
    for (const pane of ["%9999", away.tmux!.panes[0]!]) {
      await expect(host.attach(window.id, { onData: () => {}, onExit: () => {} }, pane)).rejects.toThrow("no pane");
    }
    expect(tmux("display-message", "-p", "-t", window.id, "#{pane_id}")).toBe(second);
  });

  async function opened(name: string) {
    const made = await split(name);
    let exited = false;
    const viewer = await host.attach(made.window.id, { onData: () => {}, onExit: () => (exited = true) }, made.first);
    closers.push(viewer.close);
    return { ...made, viewer, exited: () => exited };
  }

  test("typing reaches its pane after another was made active, and makes it the active one again", async () => {
    const { window, second, first, shows, viewer } = await opened("split-stolen");
    tmux("select-pane", "-t", second);
    viewer.write("mine");
    await until(() => shows(first).includes("mine") || shows(second).includes("mine"), "the keys to reach a program");
    expect(shows(first)).toContain("mine");
    expect(shows(second)).toBe("ready");
    expect(tmux("display-message", "-p", "-t", window.id, "#{pane_id}")).toBe(first);
  });

  test("opened for no pane, it keeps the one that was active then", async () => {
    const { window, first, second, shows } = await split("split-unnamed");
    let exited = false;
    const viewer = await host.attach(window.id, { onData: () => {}, onExit: () => (exited = true) });
    closers.push(viewer.close);
    tmux("select-pane", "-t", first);
    viewer.write("mine");
    await until(() => shows(first).includes("mine") || shows(second).includes("mine"), "the keys to reach a program");
    expect(shows(second)).toContain("mine");
    tmux("kill-pane", "-t", second);
    viewer.write("stray");
    await until(() => exited, "the terminal to end");
    expect(shows(first)).toBe("ready");
  });

  test("scrolls its own pane, which is live again once another is chosen", async () => {
    const { first, second, viewer } = await opened("split-scroll");
    const inHistory = (pane: string) => tmux("display-message", "-p", "-t", pane, "#{pane_in_mode}") === "1";
    tmux("select-pane", "-t", second);
    viewer.scroll(-1);
    await until(() => inHistory(first) || inHistory(second), "a pane to enter its history");
    expect(inHistory(second)).toBe(false);
    viewer.choosePane(second);
    await until(() => !inHistory(first), "the pane left to be live");
  });

  test("a click reaches the program at its place in the pane, and one outside the pane reaches none", async () => {
    const window = await host.open({ name: "split-mouse", cwd: "/tmp", command: ECHO_BYTES });
    const sgr = tmux("split-window", "-h", "-t", window.id, "-P", "-F", "#{pane_id}", `sh -c 'stty raw -echo; printf "\\033[?1000h\\033[?1006hready"; cat -vt'`);
    const legacy = tmux("split-window", "-v", "-t", sgr, "-P", "-F", "#{pane_id}", `sh -c 'stty raw -echo; printf "\\033[?1000hready"; cat -vt'`);
    const shows = (pane: string) => tmux("capture-pane", "-p", "-J", "-t", pane).trim();
    await until(() => [window.id, sgr, legacy].every((pane) => shows(pane).includes("ready")), "the programs to start");
    const viewer = await host.attach(window.id, { onData: () => {}, onExit: () => {} }, sgr);
    closers.push(viewer.close);
    await until(() => tmux("display-message", "-p", "-t", window.id, "#{window_width}") === "120", "the terminal's size");
    const corner = (pane: string) => tmux("display-message", "-p", "-t", pane, "#{pane_left} #{pane_top}").split(" ").map(Number) as [number, number];
    const click = (pane: string, x: number, y: number) => viewer.write(`\x1b[<0;${corner(pane)[0] + x};${corner(pane)[1] + y}M`);
    viewer.write("\x1b[<0;1;1M");
    click(sgr, 3, 2);
    await until(() => shows(sgr).includes("["), "the click");
    // Moving with the button down is for programs that asked for it.
    viewer.write(`\x1b[<32;${corner(sgr)[0] + 4};2M`);
    viewer.choosePane(legacy);
    click(legacy, 3, 2);
    await until(() => shows(legacy).includes("["), "the click in the old encoding");
    expect(shows(sgr)).toBe("ready^[[<0;3;2M");
    expect(shows(legacy)).toBe('ready^[[M #"');
  });

  test("chosen again, its pane takes the keys back from the one made active since", async () => {
    const { second, first, shows, viewer } = await opened("split-again");
    tmux("select-pane", "-t", second);
    viewer.choosePane(first);
    viewer.write("mine");
    await until(() => shows(first).includes("mine") || shows(second).includes("mine"), "the keys to reach a program");
    expect(shows(first)).toContain("mine");
    expect(shows(second)).toBe("ready");
  });

  test("moves to the neighbour's pane when that one is chosen, and outlives the pane it left", async () => {
    const { second, first, shows, viewer, exited } = await opened("split-moves");
    viewer.choosePane(second);
    viewer.write("one");
    await until(() => shows(first).includes("one") || shows(second).includes("one"), "the keys to reach a program");
    expect(shows(first)).toBe("ready");
    tmux("kill-pane", "-t", first);
    viewer.write("two");
    await until(() => shows(second).includes("onetwo"), "the keys to reach the pane chosen");
    expect(exited()).toBe(false);
  });

  test("moves to another pane though the one it was on has ended", async () => {
    const { second, first, shows, viewer, exited } = await opened("split-after");
    tmux("kill-pane", "-t", first);
    viewer.choosePane(second);
    viewer.write("on");
    await until(() => shows(second).includes("on"), "the keys to reach the pane chosen");
    expect(exited()).toBe(false);
  });

  const leaves = {
    ends: (pane: string) => tmux("kill-pane", "-t", pane),
    "moves to a window of its own": (pane: string) => tmux("break-pane", "-d", "-s", pane),
  };
  for (const [way, leave] of Object.entries(leaves)) {
    test(`ends once its pane ${way}, and the keys reach no neighbour`, async () => {
      const { first, second, shows, viewer, exited } = await opened(`split-${way.slice(0, 4)}`);
      leave(first);
      viewer.write("stray");
      await until(exited, "the terminal to end");
      viewer.write("later");
      await Bun.sleep(300);
      expect(shows(second)).toBe("ready");
    });
  }

  test("ends when the pane chosen has left the window, and leaves the active one as it was", async () => {
    const { first, second, shows, viewer, exited } = await opened("split-left");
    tmux("break-pane", "-d", "-s", first);
    viewer.choosePane(first);
    viewer.write("stray");
    await until(exited, "the terminal to end");
    expect(shows(second)).toBe("ready");
  });
});

describe("on a tmux server of its own", () => {
  /** An option that ends sessions cannot end another test's, and a command with no target finds only aldea's sessions. */
  async function apart(name: string, body: (its: (...args: string[]) => string, target: TerminalHost) => Promise<void>) {
    const own = `${socket}-${name}`;
    const its = (...args: string[]) => Bun.spawnSync(["tmux", "-L", own, ...args]).stdout.toString().trim();
    const target = createTmuxHost({ socket: own });
    let path = "";
    try {
      await target.open({ name: "agent", cwd: "/tmp", command: "sleep 299" });
      path = its("display-message", "-p", "#{socket_path}");
      await body(its, target);
    } finally {
      its("kill-server");
      if (path) rmSync(path, { force: true });
    }
  }

  /** A terminal typed in once, so that `aldea-work-*` is the last used session. */
  async function typedIn(its: (...args: string[]) => string, target: TerminalHost) {
    const window = await target.open({ name: "typed", cwd: "/tmp", command: ECHO_BYTES });
    const { viewer, seen } = await watch(target, window.id);
    await until(() => seen().includes("ready"), "the program to start");
    viewer.write("k");
    await until(() => its("capture-pane", "-p", "-t", window.id).includes("k"), "the key to arrive");
    await Bun.sleep(100);
    return viewer;
  }

  test("a window made from outside with no target joins aldea's, and outlives the terminal", async () => {
    await apart("outside", async (its, target) => {
      const viewer = await typedIn(its, target);
      const made = its("new-window", "-d", "-n", "from-outside", "-P", "-F", "#{window_id}", "sleep 299");
      viewer.close();
      await until(() => viewerSessions(its) === 0, "the terminal to end");
      await Bun.sleep(200);
      expect((await target.windows()).map((w) => w.id)).toContain(made);
    });
  });

  test("a plain attach shows aldea's session, and the terminal's keys never move it", async () => {
    await apart("plain-attach", async (its, target) => {
      const [other] = await target.windows();
      const viewer = await typedIn(its, target);
      const human = Bun.spawn(["tmux", "-L", `${socket}-plain-attach`, "attach"], {
        env: { ...process.env, TERM: "xterm-256color", TMUX: undefined },
        terminal: { cols: 80, rows: 24, data: () => {} },
      });
      try {
        const at = () => its("list-clients", "-f", `#{==:#{client_pid},${human.pid}}`, "-F", "#{session_name}\t#{window_id}").split("\t");
        await until(() => at().length === 2, "the human's client");
        expect(at()[0]).toBe("aldea");
        its("select-window", "-t", `=aldea:${other!.id}`);
        viewer.write("more");
        await Bun.sleep(300);
        expect(at()).toEqual(["aldea", other!.id]);
      } finally {
        human.kill();
        await human.exited;
      }
    });
  });

  test("a second plain attach stays in aldea's windows when the terminal closes", async () => {
    await apart("second-attach", async (its, target) => {
      const viewer = await typedIn(its, target);
      const humans = [1, 2].map(() => () =>
        Bun.spawn(["tmux", "-L", `${socket}-second-attach`, "attach"], {
          env: { ...process.env, TERM: "xterm-256color", TMUX: undefined },
          terminal: { cols: 80, rows: 24, data: () => {} },
        }),
      );
      const open: Bun.Subprocess[] = [];
      const at = (pid: number) => its("list-clients", "-f", `#{==:#{client_pid},${pid}}`, "-F", "#{session_name}");
      try {
        for (const attach of humans) {
          const human = attach();
          open.push(human);
          await until(() => at(human.pid) !== "", "the human's client");
          // tmux orders sessions by the second they were last used.
          await Bun.sleep(1100);
          viewer.write("k");
          await Bun.sleep(100);
        }
        viewer.close();
        await until(() => viewerSessions(its) === 0, "the terminal to end");
        await until(() => !its("list-sessions", "-F", "#{session_name}").includes("aldea-work-"), "its sessions to go");
        expect(open.map((human) => at(human.pid))).toEqual(["aldea", "aldea"]);
      } finally {
        for (const human of open) {
          human.kill();
          await human.exited;
        }
      }
    });
  });

  test("with destroy-unattached keep-last on a session aldea did not make, opening and closing a terminal ends no agent", async () => {
    await apart("theirs", async (its, target) => {
      const [window] = await target.windows();
      its("set-option", "-u", "-t", "=aldea:", "destroy-unattached", ";", "set-option", "-g", "destroy-unattached", "keep-last");
      let shown = false;
      let exited = false;
      const viewer = await target.attach(window!.id, { onData: () => (shown = true), onExit: () => (exited = true) });
      await until(() => shown, "the terminal to show");
      viewer.close();
      await until(() => exited, "the terminal to end");
      await Bun.sleep(500);
      expect((await target.windows()).map((w) => w.id)).toEqual([window!.id]);
    });
  });

  test("with destroy-unattached on, an agent opened before any terminal stays", async () => {
    await apart("born-unattached", async (its) => {
      its("set-option", "-g", "destroy-unattached", "on");
      const second = createTmuxHost({ session: "second", socket: `${socket}-born-unattached` });
      const window = await second.open({ name: "agent", cwd: "/tmp", command: "sleep 299" });
      await Bun.sleep(300);
      expect((await second.windows()).map((w) => w.id)).toEqual([window.id]);
    });
  });

  for (const value of ["keep-last", "keep-group", "on"]) {
    test(`with destroy-unattached ${value}, opening and closing a terminal ends no agent`, async () => {
      await apart(`unattached-${value}`, async (its, target) => {
        const [window] = await target.windows();
        its("set-option", "-g", "destroy-unattached", value);
        let shown = false;
        let exited = false;
        const viewer = await target.attach(window!.id, { onData: () => (shown = true), onExit: () => (exited = true) });
        await until(() => shown, "the terminal to show");
        viewer.close();
        await until(() => exited, "the terminal to end");
        await Bun.sleep(500);
        expect((await target.windows()).map((w) => w.id)).toEqual([window!.id]);
      });
    });
  }
});

describe("what crashes a tmux before 3.7", () => {
  test("the version is read from any name tmux gives itself, and an unknown one is not trusted", () => {
    for (const version of ["3.7", "3.7b", "3.8a", "3.10", "4.0", "next-3.9"]) expect([version, safeVersion(version)]).toEqual([version, true]);
    for (const version of ["3.6a", "3.6", "2.9", "master", ""]) expect([version, safeVersion(version)]).toEqual([version, false]);
  });

  test("a server too old is refused before any client reaches it", async () => {
    const window = await host.open({ name: "old", cwd: "/tmp", command: "sleep 299" });
    const real = Bun.spawn;
    const control: unknown[] = [];
    const spawn = spyOn(Bun, "spawn").mockImplementation(((argv: string[], options: never) => {
      if (argv.includes("-C")) control.push(argv);
      return real(argv.map((arg) => (arg === "#{version}" ? "3.6a" : arg)), options);
    }) as typeof real);
    try {
      await expect(host.attach(window.id, { onData: () => {}, onExit: () => {} })).rejects.toBeInstanceOf(HostTooOld);
    } finally {
      spawn.mockRestore();
    }
    expect(control).toEqual([]);
  });

  test("two panes of one window ending together leave tmux up with a terminal open", async () => {
    const shown = await host.open({ name: "pair-shown", cwd: "/tmp", command: ECHO_BYTES });
    const { seen } = await watch(host, shown.id);
    await until(() => seen().includes("ready"), "the program to start");
    const server = tmux("display-message", "-p", "#{pid}");
    for (let round = 0; round < 10; round++) {
      const pair = await host.open({ name: `pair-${round}`, cwd: "/tmp", command: "exec sleep 299" });
      tmux("split-window", "-d", "-t", pair.id, "exec sleep 299");
      for (const pid of tmux("list-panes", "-t", pair.id, "-F", "#{pane_pid}").split("\n")) process.kill(Number(pid), "SIGKILL");
      await until(() => !tmux("list-windows", "-t", "=aldea", "-F", "#{window_id}").split("\n").includes(pair.id), "the window to go");
    }
    expect(tmux("display-message", "-p", "#{pid}")).toBe(server);
  });

  test("terminals opening at once, while one is typed in and sessions come and go, leave tmux up", async () => {
    const typed = await host.open({ name: "busy", cwd: "/tmp", command: ECHO_BYTES });
    const busy = await watch(host, typed.id);
    await until(() => busy.seen().includes("ready"), "the program to start");
    const server = tmux("display-message", "-p", "#{pid}");
    const windows = await Promise.all([1, 2, 3, 4].map((n) => host.open({ name: `busy-${n}`, cwd: "/tmp", command: "sleep 299" })));
    for (let round = 0; round < 3; round++) {
      let opening = true;
      const noise = (async () => {
        for (let i = 0; opening; i++) {
          busy.viewer.write("k");
          tmux("new-session", "-d", "-s", `noise-${round}-${i}`, "sleep 299", ";", "kill-session", "-t", `=noise-${round}-${i}`);
          await Bun.sleep(1);
        }
      })();
      const viewers = await Promise.all(windows.map((window) => host.attach(window.id, { onData: () => {}, onExit: () => {} })));
      opening = false;
      await noise;
      for (const viewer of viewers) viewer.close();
    }
    expect(tmux("display-message", "-p", "#{pid}")).toBe(server);
  });
});

describe("control client", () => {
  async function connect() {
    await host.open({ name: "controlled", cwd: "/tmp", command: "sleep 299" });
    const env = { ...process.env, TERM: "xterm-256color", TMUX: undefined };
    const client = controlClient(["tmux", "-L", socket, "-C", "attach-session", "-t", "=aldea", "-f", "no-output,ignore-size"], env);
    closers.push(client.kill);
    expect((await client.started).ok).toBe(true);
    return client;
  }
  const print = (text: string) => ["display-message", "-p", text];

  test("a request sent after a line of several commands gets its own answer", async () => {
    const client = await connect();
    const several = client.run([...print("one"), ";", ...print("two")]);
    const nested = client.run(["if-shell", "-F", "1", "display-message -p three"]);
    const after = client.run(print("mine"));
    expect(await after).toEqual({ ok: true, out: "mine" });
    expect(await several).toEqual({ ok: true, out: "one\ntwo" });
    expect(await nested).toEqual({ ok: true, out: "three" });
  });

  test("a request fails when any of its commands fails, and the next one does not", async () => {
    const client = await connect();
    const last = client.run([...print("one"), ";", "select-window", "-t", "@9999"]);
    const first = client.run(["select-window", "-t", "@9999", ";", ...print("never")]);
    const nested = client.run(["if-shell", "-F", "1", "select-window -t @9999"]);
    const after = client.run(print("mine"));
    expect((await last).ok).toBe(false);
    expect((await first).ok).toBe(false);
    expect((await nested).ok).toBe(false);
    expect(await after).toEqual({ ok: true, out: "mine" });
  });
});
