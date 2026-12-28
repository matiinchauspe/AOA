export interface TerminalWindow {
  /** Stable for the window's life; an index would renumber when a neighbour closes. */
  id: string;
  name: string;
  command: string;
  /** The window's current directory, which ties it to a Tenaza session that reports no pane. */
  path: string;
  tmux?: { socket: string; panes: string[] };
}

export interface TerminalViewer {
  /**
   * What xterm sends, keys and pastes alike. It reaches the terminal's pane whichever is the active one, and makes it
   * the active one again. Nothing in it is a command to the host: tmux's prefix key goes to the program.
   */
  write(input: string | Uint8Array): void;
  resize(cols: number, rows: number): void;
  /**
   * Negative lines scroll toward older output; reaching the bottom returns to the live pane. It moves
   * what every client of that window shows; input and `close` return it live.
   */
  scroll(lines: number): void;
  /**
   * Makes `pane` the window's active one, for every client that shows it, and the terminal that pane's from then on. It
   * ends, on the next key, once its pane has left the window.
   */
  choosePane(pane: string): void;
  close(): void;
}

export interface ViewerEvents {
  onData(bytes: Uint8Array): void;
  /** Fires however the terminal ended, `close` included. */
  onExit(): void;
}

export interface OpenWindow {
  name: string;
  cwd: string;
  /** Absent runs the host's default shell. A string is read by a shell; a list is a program and its arguments, and no shell reads it. */
  command?: string | readonly string[];
  /** A window already open under this name is returned as it is, so what runs in it survives. */
  reuse?: boolean;
}

/** The host's running version can lose every window it holds while a terminal is open. */
export class HostTooOld extends Error {}

export class CommandTooLong extends Error {}

/** Only a shell is left in the pane, and it would run a message as commands. */
export class AgentGone extends Error {}

/** Not every tmux takes control characters out of a paste, where one could end it early and press keys. */
export const plainText = (text: string) => text.replace(/\r\n?/g, "\n").replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "");

export type AgentKey = `${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}` | "Escape" | "Tab" | "Enter";

export interface TerminalHost {
  /** Absent means the host cannot tell, and is taken as there. */
  available?(): Promise<boolean>;
  windows(): Promise<TerminalWindow[]>;
  /** Windows the host runs outside aldea's own session, so a miss can say "not here" rather than "nowhere". */
  elsewhere(): Promise<TerminalWindow[]>;
  open(window: OpenWindow): Promise<TerminalWindow>;
  /**
   * Rejects when the window or the pane is gone, and with `HostTooOld`. `pane`, by default the active one, is made
   * active for every client that shows the window. A viewer changes nothing else another client shows, but for `scroll`.
   */
  attach(windowId: string, events: ViewerEvents, pane?: string): Promise<TerminalViewer>;
  /**
   * Pastes `text` as one message and presses Enter. Rejects when the pane is not in that window, and with `AgentGone`;
   * resolving does not mean the program took it.
   */
  send(windowId: string, pane: string, text: string): Promise<void>;
  /** Rejects as `send` does. */
  press(windowId: string, pane: string, key: AgentKey): Promise<void>;
  /** What the program shows now, even if the human scrolled back. Rejects when the pane is not in that window. */
  screen(windowId: string, pane: string): Promise<string>;
}
