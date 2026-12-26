import { realpathSync } from "node:fs";
import type { OpenWindow, TerminalHost, TerminalViewer, TerminalWindow, ViewerEvents } from "../../terminal/host";

type Result = { ok: boolean; out: string };

export interface TmuxOptions {
  session?: string;
  /** So tests and previews never touch the human's tmux server. */
  socket?: string;
}

const PANE_FORMAT = "#{window_id}\t#{window_name}\t#{pane_active}\t#{pane_current_command}\t#{pane_current_path}\t#{pane_id}\t#{socket_path}";

/**
 * One line per pane, and once per session for a window grouped sessions share. A window shows its
 * active pane's command and directory, as tmux's own window list does.
 */
function parseWindows(output: string): TerminalWindow[] {
  const windows = new Map<string, TerminalWindow & { tmux: { socket: string; panes: string[] } }>();
  for (const line of output.split("\n").filter(Boolean)) {
    const [id = "", name = "", active = "", command = "", path = "", pane = "", socket = ""] = line.split("\t");
    const window = windows.get(id) ?? { id, name, command, path, tmux: { socket, panes: [] } };
    if (!window.tmux.panes.includes(pane)) window.tmux.panes.push(pane);
    if (active === "1") Object.assign(window, { command, path });
    windows.set(id, window);
  }
  return [...windows.values()];
}

/** Absent when the directory does not exist, and tmux then starts the pane somewhere else. */
function resolved(dir: string): string | undefined {
  try {
    return realpathSync(dir);
  } catch {
    return undefined;
  }
}

/** A bare ";" stays unquoted: tmux reads it as the command separator. */
const quote = (arg: string) => (arg === ";" ? arg : `'${arg.replaceAll("'", `'\\''`)}'`);

/**
 * tmux replies once per command it runs, a count the line cannot tell (`if-shell` adds replies, an
 * error cuts them short), so a marker closes each request.
 */
export function controlClient(argv: string[], env: Record<string, string | undefined>, onNotice: (line: string) => void = () => {}) {
  const proc = Bun.spawn(argv, { stdin: "pipe", stdout: "pipe", stderr: "ignore", env });
  const pending: { marker?: string; ok: boolean; out: string[]; settle: (result: Result) => void }[] = [];
  let alive = true;
  let requests = 0;
  const started = new Promise<Result>((settle) => pending.push({ ok: true, out: [], settle }));

  function reply(ok: boolean, lines: string[]) {
    const request = pending[0];
    if (!request) return;
    const marked = request.marker !== undefined && lines.join("\n") === request.marker;
    if (!marked) {
      request.ok &&= ok;
      request.out.push(...lines);
      if (request.marker !== undefined) return;
    }
    pending.shift();
    request.settle({ ok: request.ok, out: request.out.join("\n") });
  }

  void (async () => {
    const decoder = new TextDecoder();
    let rest = "";
    let block: string[] | undefined;
    for await (const chunk of proc.stdout) {
      const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) {
        if (block === undefined) {
          if (line.startsWith("%begin ")) block = [];
          else onNotice(line);
        } else if (line.startsWith("%end ") || line.startsWith("%error ")) {
          reply(line.startsWith("%end "), block);
          block = undefined;
        } else block.push(line);
      }
    }
  })()
    .catch(() => {})
    .finally(() => {
      alive = false;
      for (const { settle } of pending.splice(0)) settle({ ok: false, out: "" });
    });

  return {
    started,
    get alive() {
      return alive;
    },
    run(args: string[]): Promise<Result> {
      if (!alive) return Promise.resolve({ ok: false, out: "" });
      const marker = `aldea-reply-${++requests}`;
      try {
        proc.stdin.write(`${args.map(quote).join(" ")}\ndisplay-message -p ${marker}\n`);
        proc.stdin.flush();
      } catch {
        // The client can die between the check above and the write; its pipe then throws.
        return Promise.resolve({ ok: false, out: "" });
      }
      return new Promise<Result>((settle) => pending.push({ marker, ok: true, out: [], settle }));
    },
    kill() {
      // A dying client still accepts a line on its stdin and loses it.
      alive = false;
      proc.kill();
    },
  };
}

export function createTmuxHost({ session = "aldea", socket }: TmuxOptions = {}): TerminalHost {
  // `=` makes the match exact: tmux otherwise falls back to a name prefix and could pick a viewer's `aldea-web-*`.
  const exact = `=${session}`;
  // Without a UTF-8 locale tmux prints format tabs and non-ASCII bytes as "_"; -u forces UTF-8.
  const base = ["tmux", "-u", ...(socket ? ["-L", socket] : [])];
  // tmux refuses to start a client inside another tmux while $TMUX is set, and aldea may be launched from one.
  const env = { ...process.env, TERM: "xterm-256color", TMUX: undefined };
  let viewers = 0;
  let survivor: ReturnType<typeof Bun.spawn> | undefined;

  /**
   * Cleans up after aldea ends, which closes the pipe this shell reads. tmux's own `destroy-unattached` can
   * crash tmux 3.6a, and every agent with it. Clients are found by command line because a tmux that is shutting
   * down answers no commands, and it waits forever on a control client whose reader is gone.
   */
  function outlive() {
    if (survivor) return;
    const tmux = [...base.map(quote), ""].join(" ");
    const mine = (kind: string) => `${session}-${kind}-${process.pid}-`;
    const literal = (text: string) => text.replace(/[\\^$.|?*+()[\]{}]/g, "\\$&");
    const clients = [`-C new-session -s ${mine("work")}`, `attach-session -t =${mine("web")}`];
    const script = [
      "trap '' HUP INT TERM",
      "read -r _",
      `pkill -f ${quote(`^${literal(base.join(" "))} (${clients.map(literal).join("|")})`)}`,
      `${tmux}list-sessions -F '#{session_name}' | while read -r name; do case $name in ${quote(mine("web"))}*|${quote(mine("work"))}*) ${tmux}kill-session -t "=$name";; esac; done`,
    ].join("\n");
    survivor = Bun.spawn(["sh", "-c", script], { stdin: "pipe", stdout: "ignore", stderr: "ignore", env });
    survivor.unref();
  }

  async function run(args: string[]): Promise<Result> {
    const proc = Bun.spawn([...base, ...args], { stdout: "pipe", stderr: "pipe", env });
    const [out, , code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
    return { ok: code === 0, out: out.trim() };
  }

  const windows = async () => {
    const listed = await run(["list-panes", "-s", "-t", exact, "-F", PANE_FORMAT]);
    return listed.ok ? parseWindows(listed.out) : [];
  };

  // Viewer sessions share aldea's windows; the server-wide window id drops those duplicates.
  const elsewhere = async () => {
    const [all, own] = await Promise.all([run(["list-panes", "-a", "-F", PANE_FORMAT]), windows()]);
    if (!all.ok) return [];
    const owned = new Set(own.map((w) => w.id));
    return parseWindows(all.out).filter((w) => !owned.has(w.id));
  };

  async function create({ name, cwd, command, reuse }: OpenWindow): Promise<TerminalWindow> {
    if (reuse) {
      const open = (await windows()).find((w) => w.name === name);
      if (open) return open;
    }
    const exists = (await run(["has-session", "-t", exact])).ok;
    const program = command === undefined ? [] : [command];
    const created = exists
      ? await run(["new-window", "-t", `${exact}:`, "-n", name, "-c", cwd, "-P", "-F", PANE_FORMAT, ...program])
      : await run(["new-session", "-d", "-s", session, "-n", name, "-c", cwd, "-P", "-F", PANE_FORMAT, ...program]);
    const [window] = parseWindows(created.out);
    if (!created.ok || !window) throw new Error("tmux could not open the window");
    // tmux reads the path off the pane's process, which on Linux may not have entered `cwd` yet when tmux
    // answers. Resolved, it reads as the window list will (macOS's /tmp is /private/tmp).
    return { ...window, path: resolved(cwd) ?? window.path };
  }

  let opening: Promise<unknown> = Promise.resolve();

  return {
    available: async () => Bun.which("tmux") !== null,
    windows,
    elsewhere,

    open(window: OpenWindow) {
      // Looking up a name and creating it must not interleave, or two presses make two windows.
      const next = opening.then(() => create(window));
      opening = next.catch(() => {});
      return next;
    },

    async attach(windowId: string, events: ViewerEvents): Promise<TerminalViewer> {
      if (!(await windows()).some((w) => w.id === windowId)) throw new Error(`no window ${windowId}`);
      // The terminal's session holds only this window, so the terminal ends with it; grouped with aldea's,
      // tmux would move it to another window and type there.
      const id = `${process.pid}-${++viewers}`;
      const viewer = `${session}-web-${id}`;
      const target = `=${viewer}:${windowId}`;
      // tmux runs a program's untargeted command in the last used session holding its window. That has to be this one,
      // which has all of aldea's: in the terminal's, the program would see no other, and any it made would die with the
      // terminal. The name must sort after the terminal's, or destroying aldea's group can make tmux skip that session.
      const inside = `${session}-work-${id}`;
      const renamed = `${inside}-`;
      let client: string | undefined;
      let moved = false;
      const control = controlClient([...base, "-C", "new-session", "-s", inside, "-t", exact, "-f", "no-output,ignore-size"], env, (line) => {
        const [, name, to] = /^%client-session-changed (.+) \$\d+ (.+)$/.exec(line) ?? [];
        if (to === viewer) client ??= name;
        else if (name !== undefined && name === client) {
          moved = true;
          proc.kill();
        }
      });
      outlive();
      const made = await control.started;
      const named = made.ok
        ? await control.run([
            // The human's config may turn this on.
            ...["set-option", "-t", inside, "destroy-unattached", "off", ";"],
            ...["display-message", "-p", "#{client_name}\t#{session_id}\t#{escape-time}"],
          ])
        : made;
      const [controller = "", grouped = "", escapeTime = ""] = named.out.split("\t");
      const linked = named.ok
        ? await control.run([
            ...["new-session", "-d", "-s", viewer, "sleep", "60", ";"],
            ...["set-option", "-t", viewer, "destroy-unattached", "off", ";"],
            // The human's config may turn this off, and tmux would then move the terminal to another session.
            ...["set-option", "-t", viewer, "detach-on-destroy", "on", ";"],
            ...["link-window", "-k", "-s", windowId, "-t", `=${viewer}:^`],
          ])
        : named;
      const hook = (name: string, command: string) => ["set-hook", "-t", viewer, name, command];
      // Through `run-shell`, the terminal's client runs this, so `select-window` keeps it the window's latest client.
      // If another client became the latest, the next key would fire tmux's hooks, which take longer than the key.
      const useInside = `run-shell -b -C "switch-client -E -c '${controller}' -t '${grouped}:' ; select-window -t '${grouped}:${windowId}'"`;
      // The human's own `C-b c` still opens its window in the terminal's session.
      const keep = `if-shell -F '#{==:#{window_linked_sessions},1}' "link-window -d -t '${exact}:'"`;
      // In its own request, or linking the window above would fire these hooks too.
      const ready = linked.ok
        ? await control.run([
            ...[...hook("window-linked[0]", keep), ";"],
            ...[...hook("session-window-changed[0]", keep), ";"],
            ...[...hook("session-window-changed[1]", `kill-session -t '=${viewer}'`), ";"],
            ...[...hook("client-session-changed[0]", useInside), ";"],
            ...["set-hook", "-t", inside, "session-renamed[0]", useInside, ";"],
            ...["select-window", "-t", `${grouped}:${windowId}`, ";"],
            ...["switch-client", "-E", "-t", `${grouped}:`],
          ])
        : linked;
      const command = (args: string[]) => (control.alive ? control.run(args) : run(args));
      const end = async () => {
        // By name: a tmux started since may have given the id to another session.
        for (const name of [viewer, inside, renamed]) await command(["kill-session", "-t", `=${name}`]).catch(() => {});
        control.kill();
      };
      if (!ready.ok) {
        await end();
        throw new Error(`no window ${windowId}`);
      }
      const proc = Bun.spawn([...base, "attach-session", "-t", `=${viewer}`], {
        env,
        terminal: { cols: 120, rows: 30, data: (_terminal, bytes) => events.onData(bytes) },
      });
      let closing = false;
      void proc.exited.then(() => {
        // close() may have its copy-mode exit in flight on the control client; a kill here would lose it.
        if (!closing) void end();
        events.onExit();
      });
      // Copy-mode is pane-wide, so another client may have left the pane in it.
      // In copy-mode tmux reads keys as its own commands, so input leaves it first.
      const leave = (pane: string) => ["if-shell", "-F", "-t", pane, "#{pane_in_mode}", `send-keys -X -t ${pane} cancel`];
      // Writes and scrolls share one queue so a key never overtakes the scroll before it. Merging into the
      // step not yet started keeps a fast trackpad or typist from queuing faster than tmux drains.
      type Step = { bytes: (string | Uint8Array)[] } | { lines: number };
      let queue: Promise<unknown> = Promise.resolve();
      let waiting: Step | undefined;
      function enqueue<S extends Step>(step: S, perform: (step: S) => Promise<unknown>) {
        waiting = step;
        queue = queue
          .then(() => {
            if (waiting === step) waiting = undefined;
            return perform(step);
          })
          .catch(() => {});
      }
      let renames = 0;
      // A key makes the terminal's session the last used. The rename only fires the hook that makes `inside` it again.
      // The wait lets the program's answer to the key go first.
      const useInsideAfter = (ms: number) =>
        setTimeout(() => void control.run(["rename-session", "-t", `${grouped}:`, ++renames % 2 ? renamed : inside]), ms + 2);
      return {
        write(input) {
          if (waiting && "bytes" in waiting) return void waiting.bytes.push(input);
          enqueue({ bytes: [input] }, async ({ bytes }) => {
            // A failed check still sends the bytes: keys lost in silence are worse than keys copy-mode reads.
            await command(leave(target)).catch(() => {});
            // tmux tells of a move before it answers the check, so a move made before the check is known here.
            if (moved) return;
            for (const chunk of bytes) proc.terminal?.write(chunk);
            useInsideAfter(0);
            // tmux holds a lone Escape for `escape-time` before taking it as a key, and for at least 500 ms while the
            // terminal owes it an answer.
            const last = bytes.at(-1)?.at(-1);
            if (last === "\x1b" || last === 0x1b) for (const held of [Number(escapeTime), 500]) useInsideAfter(held);
          });
        },
        resize: (cols, rows) => proc.terminal?.resize(cols, rows),
        // Copy-mode, not tmux's `mouse` option, which would steal xterm's drag-selection.
        scroll(lines) {
          const whole = Math.trunc(lines);
          if (whole === 0) return;
          if (waiting && "lines" in waiting && Math.sign(waiting.lines) === Math.sign(whole)) return void (waiting.lines += whole);
          enqueue({ lines: whole }, ({ lines }) => {
            const count = String(Math.abs(lines));
            // `-e` leaves copy-mode on reaching the live bottom, so typing then reaches the program again.
            const up = ["copy-mode", "-e", "-t", target, ";", "send-keys", "-X", "-t", target, "-N", count, "scroll-up"];
            const down = ["if-shell", "-F", "-t", target, "#{pane_in_mode}", `send-keys -X -t ${target} -N ${count} scroll-down`];
            return command(lines < 0 ? up : down);
          });
        },
        close() {
          closing = true;
          proc.kill();
          // The viewer session may already be gone, so the window id names the pane; queued so a pending
          // scroll cannot re-enter copy-mode after.
          queue = queue
            .then(() => command(leave(windowId)))
            .catch(() => {})
            .finally(end);
        },
      };
    },
  };
}
