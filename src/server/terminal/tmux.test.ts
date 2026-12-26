import { afterAll, describe, expect, setDefaultTimeout, spyOn, test } from "bun:test";
import { realpathSync, rmSync } from "node:fs";
import { KEYS } from "../../terminal/keys";
import type { TerminalHost, TerminalViewer, TerminalWindow } from "../../terminal/host";
import { controlClient, createTmuxHost } from "./tmux";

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

const viewerSessions = () => tmux("list-sessions", "-F", "#{session_name}").split("\n").filter((n) => n.startsWith("aldea-web-")).length;

/** Raw mode and no echo: the program shows exactly the bytes that reached it, control bytes as ^X. */
const ECHO_BYTES = `sh -c 'stty raw -echo; echo ready; cat -vt'`;

describe("tmux adapter", () => {
  test("opens a window running a command and streams its output", async () => {
    const window = await host.open({ name: "hello", cwd: "/tmp", command: `sh -c 'echo hello-from-window; sleep 30'` });
    expect(await host.windows()).toContainEqual(expect.objectContaining({ id: window.id, name: "hello" }));
    const { seen } = await watch(host, window.id);
    await until(() => seen().includes("hello-from-window"), "the window's output");
  });

  test("windows of another session are elsewhere, and aldea's own are not", async () => {
    const own = await host.open({ name: "own", cwd: "/tmp", command: "sleep 30" });
    tmux("new-session", "-d", "-s", "other", "-n", "away", "-c", "/tmp", "sleep 30");
    const away = (await host.elsewhere()).map((w) => w.name);
    expect(away).toContain("away");
    expect((await host.elsewhere()).map((w) => w.id)).not.toContain(own.id);
  });

  test("a window names every pane in it and the server they are on, so a session's pane finds it", async () => {
    const window = await host.open({ name: "split", cwd: "/tmp", command: "sleep 30" });
    const added = tmux("split-window", "-d", "-t", window.id, "-c", "/", "-P", "-F", "#{pane_id}", "sleep 30");
    const listed = (await listedAs([window])).find((w) => w.id === window.id);
    expect(listed?.tmux?.socket).toBe(tmux("display-message", "-p", "#{socket_path}"));
    expect(listed?.tmux?.panes).toEqual([...window.tmux!.panes, added]);
    expect(listed?.path).toBe(window.path);
    tmux("new-session", "-d", "-s", "panes-away", "-n", "far", "sleep 30");
    tmux("new-session", "-d", "-t", "=panes-away", "-s", "panes-away-viewer");
    const far = (await host.elsewhere()).find((w) => w.name === "far");
    expect(far?.tmux?.panes).toHaveLength(1);
  });

  test("a new window reports the directory it was opened in, as the window list shows it later", async () => {
    // One open can win the race `open` guards against, so the test opens enough that losing it shows.
    const opened = [];
    for (let i = 0; i < 20; i++) opened.push(await host.open({ name: `dir-${i}`, cwd: "/tmp", command: "sleep 30" }));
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
    const gone = await host.open({ name: "gone", cwd: "/tmp", command: "sleep 30" });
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
    const window = await c.open({ name: "under-c", cwd: "/tmp", command: "sleep 30" });
    expect(window.id).toMatch(/^@\d+$/);
    expect(window.name).toBe("under-c");
    await until(() => tmux("display-message", "-p", "-t", window.id, "#{pane_current_command}") === "sleep", "the program to start");
    expect((await c.windows()).find((w) => w.id === window.id)).toEqual(expect.objectContaining({ name: "under-c", command: "sleep" }));
  });

  test("typing still reaches the program when the copy-mode check cannot run", async () => {
    const window = await host.open({ name: "check-fails", cwd: "/tmp", command: ECHO_BYTES });
    const { viewer, seen } = await watch(host, window.id);
    await until(() => seen().includes("ready"), "the program to start");
    const mark = seen().length;
    // Neither the viewer's own tmux client nor a fresh tmux process can run the check.
    for (const line of tmux("list-clients", "-F", "#{client_name} #{client_control_mode}").split("\n")) {
      const [name, control] = line.split(" ");
      if (control === "1") tmux("detach-client", "-t", name!);
    }
    const spawn = spyOn(Bun, "spawn").mockImplementation(() => {
      throw new Error("spawn failed");
    });
    try {
      viewer.write("kept");
      await until(() => seen().slice(mark).includes("kept"), "the bytes to reach the program");
    } finally {
      spawn.mockRestore();
    }
  });

  test("a burst of wheel steps scrolls by their sum, however few tmux calls carry it", async () => {
    const window = await host.open({ name: "burst", cwd: "/tmp", command: `sh -c 'seq 1 500; sleep 60'` });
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
    const window = await host.open({ name: "exit-first", cwd: "/tmp", command: `sh -c 'seq 1 500; echo ready; sleep 60'` });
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
    const window = await host.open({ name, cwd: "/tmp", command: "sleep 30" });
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
    const window = await host.open({ name: "live", cwd: "/tmp", command: "sleep 60" });
    const { viewer } = await watch(host, window.id);
    viewer.scroll(10);
    await Bun.sleep(300);
    expect(tmux("display-message", "-p", "-t", window.id, "#{pane_in_mode}")).toBe("0");
  });

  test("Ctrl-C interrupts the program", async () => {
    const window = await host.open({
      name: "interrupt",
      cwd: "/tmp",
      command: `sh -c 'trap "echo interrupted; sleep 30" INT; echo ready; while :; do sleep 0.05; done'`,
    });
    const { viewer, seen } = await watch(host, window.id);
    await until(() => seen().includes("ready"), "the program to start");
    viewer.write("\x03");
    await until(() => seen().includes("interrupted"), "the interrupt");
  });

  test("resizing the viewer resizes the window in both columns and rows", async () => {
    const window = await host.open({ name: "size", cwd: "/tmp", command: "sleep 60" });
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
    const first = await host.open({ name: "first", cwd: "/tmp", command: "sleep 60" });
    const second = await host.open({ name: "second", cwd: "/tmp", command: "sleep 60" });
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

  test("a window the human makes with the prefix key stays in aldea, once", async () => {
    const { viewer, exited } = await shell("prefix");
    const before = tmux("list-windows", "-t", "=aldea", "-F", "#{window_id}").split("\n");
    viewer.write("\x02c");
    await until(exited, "the terminal to end");
    await Bun.sleep(200);
    const after = tmux("list-windows", "-t", "=aldea", "-F", "#{window_id}").split("\n");
    expect(after.length).toBe(before.length + 1);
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
    const window = await target.open({ name: "ten", cwd: "/tmp", command: "sleep 60" });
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
    const window = await target.open({ name: "first", cwd: "/tmp", command: "sleep 60" });
    let shown = false;
    let exited = false;
    const viewer = await target.attach(window.id, { onData: () => (shown = true), onExit: () => (exited = true) });
    await until(() => shown, "the terminal to show");
    const path = its("display-message", "-p", "#{socket_path}");
    try {
      its("kill-server");
      await until(() => exited, "the terminal to end");
      await Bun.sleep(300);
      for (const name of ["one", "two", "three", "four"]) its("new-session", "-d", "-s", name, "sleep 60");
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
        const window = await target.open({ name, cwd: "/tmp", command: "sleep 60" });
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
      const window = await host.open({ name: "crash", cwd: "/tmp", command: "sh -c 'seq 1 500; sleep 60'" });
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

describe("control client", () => {
  async function connect() {
    await host.open({ name: "controlled", cwd: "/tmp", command: "sleep 30" });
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
