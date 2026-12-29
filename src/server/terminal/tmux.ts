import { realpathSync } from "node:fs";
import { AgentGone, CommandTooLong, HostTooOld, plainText, type OpenWindow, type TerminalHost, type TerminalViewer, type TerminalWindow, type ViewerEvents } from "../../terminal/host";
import { BAR_FORMAT, MOUSE_FORMAT, mouseBytes, parseInput, type Input } from "./input";

type Result = { ok: boolean; out: string; err?: string };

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

/**
 * Before 3.7, tmux with a control client connected can crash, and every agent with it: when two panes of any window
 * end together, or when a session comes, goes or is renamed while that client connects.
 */
export function safeVersion(version: string): boolean {
  const [, major, minor] = /(\d+)\.(\d+)/.exec(version) ?? [];
  return Number(major) > 3 || (Number(major) === 3 && Number(minor) >= 7);
}

/** In bytes. As arguments, long text holds up the tmux server for seconds, and every agent with it. */
const LONG_TEXT = 256;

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

const SHELL_NAMES = "^((ba|da|a|z|k|mk|c|tc|fi)?sh|nu|elvish|pwsh)$";
const ONLY_A_SHELL = "aldea-only-a-shell";

/** Names the pane because tmux, asked about one that is gone, answers for the window's active one. */
const shellIn = (pane: string) =>
  `#{&&:#{==:#{pane_id},${pane}},#{||:#{m/r:${SHELL_NAMES},#{pane_current_command}},#{==:#{pane_current_command},#{b:default-shell}}}}`;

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
   * Cleans up after aldea ends, which closes the pipe this shell reads. Clients are found by command line: a tmux
   * shutting down answers no commands, and waits forever on a control client whose reader is gone.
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

  async function run(args: string[], stdin?: string): Promise<Result> {
    try {
      const proc = Bun.spawn([...base, ...args], { stdin: stdin === undefined ? "ignore" : new Blob([stdin]), stdout: "pipe", stderr: "pipe", env });
      const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
      return { ok: code === 0, out: out.trim(), err: err.trim() };
    } catch {
      // Bun throws when tmux is not installed.
      return { ok: false, out: "" };
    }
  }

  // Any other value in the human's config ends aldea's session, and every agent, once no client shows it.
  const outlivesClients = ["set-option", "-t", `${exact}:`, "destroy-unattached", "off"];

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
    // tmux takes a `;` that ends an argument as the end of its own command.
    const program = typeof command === "string" ? [command] : (command ?? []).map((word) => word.replace(/;$/, "\\;"));
    const created = exists
      ? await run(["new-window", "-t", `${exact}:`, "-n", name, "-c", cwd, "-P", "-F", PANE_FORMAT, ...program])
      : await run(["new-session", "-d", "-s", session, "-n", name, "-c", cwd, "-P", "-F", PANE_FORMAT, ...program, ";", ...outlivesClients]);
    const [window] = parseWindows(created.out);
    if (/too long/.test(created.err ?? "")) throw new CommandTooLong(created.err);
    if (!created.ok || !window) throw new Error("tmux could not open the window");
    // tmux reads the path off the pane's process, which on Linux may not have entered `cwd` yet when tmux
    // answers. Resolved, it reads as the window list will (macOS's /tmp is /private/tmp).
    return { ...window, path: resolved(cwd) ?? window.path };
  }

  let opening: Promise<unknown> = Promise.resolve();
  let sent = 0;

  /** Everything aldea sends an agent by itself goes through here; what the human types in the terminal does not. */
  async function toAgent(windowId: string, pane: string, commands: (at: string) => string[][], load?: { buffer: string; text: string }) {
    const at = `${exact}:${windowId}.${pane}`;
    // In a mode, tmux drops the paste's brackets and keeps the keys for itself.
    const deliver = [["copy-mode", "-q", "-t", at], ...commands(at)].map((args) => args.map(quote).join(" ")).join(" ; ");
    const { ok, out } = await run(
      [
        ...(load ? ["load-buffer", "-b", load.buffer, "-", ";"] : []),
        // tmux runs the check and what follows it in one go. Loading waits for the text, so it comes before.
        ...["if-shell", "-F", "-t", at, shellIn(pane), `display-message -p ${ONLY_A_SHELL}`, deliver],
      ],
      load?.text,
    );
    if (out === ONLY_A_SHELL) throw new AgentGone(`only a shell runs in ${pane}`);
    if (!ok) throw new Error(`no pane ${pane} in ${windowId}`);
  }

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

    async send(windowId, pane, text) {
      const buffer = `aldea-send-${process.pid}-${++sent}`;
      try {
        await toAgent(windowId, pane, (at) => [["paste-buffer", "-p", "-d", "-b", buffer, "-t", at], ["send-keys", "-t", at, "Enter"]], { buffer, text: plainText(text) });
      } catch (error) {
        await run(["delete-buffer", "-b", buffer]);
        throw error;
      }
    },

    press: (windowId, pane, key) => toAgent(windowId, pane, (at) => [["send-keys", "-t", at, key]]),

    async screen(windowId, pane) {
      const { ok, out } = await run(["capture-pane", "-p", "-t", `${exact}:${windowId}.${pane}`]);
      if (!ok) throw new Error(`no pane ${pane} in ${windowId}`);
      return out;
    },

    async attach(windowId: string, events: ViewerEvents, asked?: string): Promise<TerminalViewer> {
      // The server's version, not the installed one: after an upgrade the old server runs until its last session ends.
      const [listed, prepared] = await Promise.all([windows(), run(["display-message", "-p", "#{version}", ";", ...outlivesClients])]);
      const window = listed.find((w) => w.id === windowId);
      if (!window) throw new Error(`no window ${windowId}`);
      if (asked !== undefined && !window.tmux?.panes.includes(asked)) throw new Error(`no pane ${asked} in ${windowId}`);
      if (!safeVersion(prepared.out)) throw new HostTooOld(`tmux ${prepared.out} can crash with a terminal open`);
      // The terminal's session holds only this window, so the terminal ends with it; grouped with aldea's,
      // tmux would move it to another window and type there.
      const id = `${process.pid}-${++viewers}`;
      const viewer = `${session}-web-${id}`;
      const target = `=${viewer}:${windowId}`;
      // Named inside the window, so tmux refuses a pane that has left it.
      const inWindow = (pane: string) => `${target}.${pane}`;
      const choose = (pane: string) => ["select-pane", "-Z", "-t", inWindow(pane)];
      // tmux runs a program's untargeted command in the last used session holding its window. That has to be this one,
      // which has all of aldea's: in the terminal's, the program would see no other, and any it made would die with the
      // terminal. The name must sort after the terminal's, or destroying aldea's group can make tmux skip that session.
      const inside = `${session}-work-${id}`;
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
            ...["display-message", "-p", "#{client_name}\t#{session_id}"],
          ])
        : made;
      const [controller = "", grouped = ""] = named.out.split("\t");
      const linked = named.ok
        ? await control.run([
            ...["new-session", "-d", "-s", viewer, "sleep", "60", ";"],
            ...["set-option", "-t", viewer, "destroy-unattached", "off", ";"],
            // The human's config may turn this off, and tmux would then move the terminal to another session.
            ...["set-option", "-t", viewer, "detach-on-destroy", "on", ";"],
            ...["link-window", "-k", "-s", windowId, "-t", `=${viewer}:^`],
            ...(asked === undefined ? [] : [";", ...choose(asked)]),
            ...[";", "display-message", "-p", "-t", target, "#{pane_id}"],
          ])
        : named;
      const hook = (name: string, command: string) => ["set-hook", "-t", viewer, name, command];
      // Through `run-shell`, the terminal's client runs this, so `select-window` keeps it the window's latest client,
      // whose size the window takes.
      const useInside = `run-shell -b -C "switch-client -E -c '${controller}' -t '${grouped}:' ; select-window -t '${grouped}:${windowId}'"`;
      // A window made or moved into the terminal's session is aldea's too.
      const keep = `if-shell -F '#{==:#{window_linked_sessions},1}' "link-window -d -t '${exact}:'"`;
      // In its own request, or linking the window above would fire these hooks too.
      const ready = linked.ok
        ? await control.run([
            ...[...hook("window-linked[0]", keep), ";"],
            ...[...hook("session-window-changed[0]", keep), ";"],
            ...[...hook("session-window-changed[1]", `kill-session -t '=${viewer}'`), ";"],
            ...[...hook("client-session-changed[0]", useInside), ";"],
            ...["select-window", "-t", `${grouped}:${windowId}`, ";"],
            ...["switch-client", "-E", "-t", `${grouped}:`],
          ])
        : linked;
      const command = (args: string[]) => (control.alive ? control.run(args) : run(args));
      const end = async () => {
        // A human's plain `tmux attach` can land in `inside`, and would end with it.
        const { out } = await command(["list-clients", "-t", `=${inside}`, "-f", "#{!=:#{client_control_mode},1}", "-F", "#{client_name}"]);
        for (const client of out.split("\n").filter(Boolean)) await command(["switch-client", "-c", client, "-t", exact]);
        // By name: a tmux started since may have given the id to another session.
        for (const name of [viewer, inside]) await command(["kill-session", "-t", `=${name}`]).catch(() => {});
        control.kill();
      };
      if (!ready.ok) {
        await end();
        throw new Error(`no window ${windowId}`);
      }
      let pane = linked.out;
      let size = { cols: 120, rows: 30 };
      const proc = Bun.spawn([...base, "attach-session", "-t", `=${viewer}`], {
        env,
        terminal: { ...size, data: (_terminal, bytes) => events.onData(bytes) },
      });
      let closing = false;
      void proc.exited.then(() => {
        // close() may have its copy-mode exit in flight on the control client; a kill here would lose it.
        if (!closing) void end();
        events.onExit();
      });
      // A mode is pane-wide, so another client may have left the pane in one. In it tmux reads keys as its own
      // commands, so input leaves every mode first.
      const goLive = (pane: string) => ["if-shell", "-F", "-t", pane, "#{pane_in_mode}", `copy-mode -q -t ${pane}`];
      // Only copy-mode is this terminal's to end when nothing is typed.
      const leave = (pane: string) => ["if-shell", "-F", "-t", pane, "#{==:#{pane_mode},copy-mode}", `send-keys -X -t ${pane} cancel`];
      // Writes and scrolls share one queue so a key never overtakes the scroll before it. Merging into the
      // step not yet started keeps a fast trackpad or typist from queuing faster than tmux drains.
      type Step = { inputs: Input[] } | { lines: number } | { pane: string };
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
      // The window lives on, but shows another pane than the one typed in.
      const leftBehind = () => {
        moved = true;
        proc.kill();
      };
      let pastes = 0;
      const bytesTo = (at: string, bytes: Uint8Array) => ["send-keys", "-t", at, "-H", ...Array.from(bytes, (byte) => byte.toString(16))];
      async function textTo(at: string, text: string, pasted: boolean): Promise<string[][]> {
        const bytes = new TextEncoder().encode(text);
        if (bytes.length > LONG_TEXT) {
          // Its own buffer: another long text of the same step is loaded before this one is pasted.
          const buffer = `aldea-paste-${id}-${++pastes}`;
          await run(["load-buffer", "-b", buffer, "-"], text);
          return [["paste-buffer", "-d", "-r", "-S", ...(pasted ? ["-p"] : []), "-b", buffer, "-t", at]];
        }
        const mark = (code: string) => ["if-shell", "-F", "-t", at, "#{bracket_paste_flag}", bytesTo(at, new TextEncoder().encode(`\x1b[${code}~`)).join(" ")];
        const typed = bytes.length === 0 ? [] : [bytesTo(at, bytes)];
        return pasted ? [mark("200"), ...typed, mark("201")] : typed;
      }
      /** The commands that hand `input` to the pane, whichever is the active one. */
      async function deliver(at: string, input: Input): Promise<string[][]> {
        if ("key" in input) return [["send-keys", "-t", at, input.key]];
        if ("text" in input) return textTo(at, input.text, false);
        if ("paste" in input) return textTo(at, input.paste, true);
        if ("answer" in input) return [];
        const seenBy = client === undefined ? [] : ["-c", client];
        const bytes = mouseBytes(input.mouse, (await command(["display-message", "-p", ...seenBy, "-t", at, MOUSE_FORMAT])).out);
        return bytes ? [bytesTo(at, bytes)] : [];
      }
      return {
        write(input) {
          const parsed = parseInput(typeof input === "string" ? input : new TextDecoder().decode(input));
          // Out of the queue: tmux takes an answer that comes late for keys.
          for (const part of parsed) if ("answer" in part) proc.terminal?.write(part.answer);
          const inputs = parsed.filter((part) => !("answer" in part));
          if (inputs.length === 0) return;
          if (waiting && "inputs" in waiting) return void waiting.inputs.push(...inputs);
          enqueue({ inputs }, async ({ inputs }) => {
            if (moved) return;
            const at = inWindow(pane);
            const sent: string[][] = [];
            const before = pastes;
            for (const part of inputs) sent.push(...(await deliver(at, part)));
            if (sent.length === 0) return;
            const show = ["if-shell", "-F", "-t", at, "#{?pane_active,,1}", choose(pane).join(" ")];
            const shown = ["display-message", "-p", "-t", at, `#{window_width} #{window_height} ${BAR_FORMAT}`];
            const { ok, out } = await command([goLive(at), show, ...sent, shown].flatMap((args, i) => (i ? [";", ...args] : args)));
            if (!ok) {
              for (let n = before + 1; n <= pastes; n++) await run(["delete-buffer", "-b", `aldea-paste-${id}-${n}`]);
              return leftBehind();
            }
            // The window has the size of the client used last, and these keys were no client's. The signal makes tmux
            // read this one's size again, which counts as using it.
            const [width = 0, height = 0, bar = 0] = out.split(" ").map(Number);
            if (width !== size.cols || height + bar !== size.rows) proc.kill("SIGWINCH");
          });
        },
        resize(cols, rows) {
          size = { cols, rows };
          proc.terminal?.resize(cols, rows);
        },
        // Copy-mode, not tmux's `mouse` option, which would steal xterm's drag-selection.
        scroll(lines) {
          const whole = Math.trunc(lines);
          if (whole === 0) return;
          if (waiting && "lines" in waiting && Math.sign(waiting.lines) === Math.sign(whole)) return void (waiting.lines += whole);
          enqueue({ lines: whole }, ({ lines }) => {
            const at = inWindow(pane);
            const count = String(Math.abs(lines));
            // `-e` leaves copy-mode on reaching the live bottom, so typing then reaches the program again.
            const up = ["copy-mode", "-e", "-t", at, ";", "send-keys", "-X", "-t", at, "-N", count, "scroll-up"];
            const down = ["if-shell", "-F", "-t", at, "#{pane_in_mode}", `send-keys -X -t ${at} -N ${count} scroll-down`];
            return command(lines < 0 ? up : down);
          });
        },
        choosePane(chosen) {
          enqueue({ pane: chosen }, async () => {
            const left = pane;
            pane = chosen;
            if (!(await command([...(left === chosen ? [] : [...leave(left), ";"]), ...choose(chosen)])).ok) leftBehind();
          });
        },
        close() {
          closing = true;
          proc.kill();
          // The viewer session may already be gone, so the pane goes by its id alone; queued so a pending
          // scroll cannot re-enter copy-mode after.
          queue = queue
            .then(() => command(leave(pane)))
            .catch(() => {})
            .finally(end);
        },
      };
    },
  };
}
