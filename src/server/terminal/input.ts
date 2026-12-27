export type Mouse = { button: number; x: number; y: number; release: boolean };

/** `answer` is xterm's reply to a question of tmux's own, so it is the attached client's to read and no program's. */
export type Input = { text: string } | { key: string } | { paste: string } | { mouse: Mouse } | { answer: string };

const LETTER: Record<string, string> = { A: "Up", B: "Down", C: "Right", D: "Left", H: "Home", F: "End", P: "F1", Q: "F2", R: "F3", S: "F4" };
const NUMBER: Record<string, string> = {
  ...{ 1: "Home", 2: "IC", 3: "DC", 4: "End", 5: "PPage", 6: "NPage", 11: "F1", 12: "F2", 13: "F3", 14: "F4" },
  ...{ 15: "F5", 17: "F6", 18: "F7", 19: "F8", 20: "F9", 21: "F10", 23: "F11", 24: "F12" },
};

const KEY = /^\x1b(?:O([A-DFHP-S])|\[([A-DFH])|\[1;(\d+)([A-DFHP-S])|\[(\d+)(?:;(\d+))?~|\[(Z))/;
const MOUSE = /^\x1b\[<(\d+);(\d+);(\d+)([Mm])/;
const FOCUS = /^\x1b\[[IO]/;
const ANSWER = /^(?:\x1b\[[?>=][\d;]*(?:c|\$y|u|n|R)|\x1b\[\d+;\d+R|\x1b\[[468];\d+;\d+t|\x1b[P\]][^\x07\x1b]*(?:\x07|\x1b\\))/;
const PASTE = "\x1b[200~";
const PASTED = "\x1b[201~";

function modified(name: string, modifier = "1") {
  const bits = Number(modifier) - 1;
  return `${bits & 4 ? "C-" : ""}${bits & 2 ? "M-" : ""}${bits & 1 ? "S-" : ""}${name}`;
}

function keyName([, application, cursor, modifier, letter, number, numberModifier, backTab]: RegExpExecArray): string | undefined {
  if (backTab) return "BTab";
  if (number) return NUMBER[number] && modified(NUMBER[number], numberModifier);
  return modified(LETTER[(application ?? cursor ?? letter)!]!, modifier);
}

/**
 * Splits one message of xterm's. Its special keys are named, since xterm encodes them for the modes tmux asked of it
 * and not for the program's. Focus reports are left out: tmux would take the terminal's session as the last used.
 */
export function parseInput(message: string): Input[] {
  const inputs: Input[] = [];
  let text = "";
  const add = (input?: Input) => {
    if (text) inputs.push({ text });
    text = "";
    if (input) inputs.push(input);
  };
  let at = 0;
  while (at < message.length) {
    const escape = message.indexOf("\x1b", at);
    if (escape !== at) {
      const end = escape < 0 ? message.length : escape;
      text += message.slice(at, end);
      at = end;
      continue;
    }
    if (message.startsWith(PASTE, at)) {
      const end = message.indexOf(PASTED, at);
      add({ paste: message.slice(at + PASTE.length, end < 0 ? undefined : end) });
      at = end < 0 ? message.length : end + PASTED.length;
      continue;
    }
    const rest = message.slice(at);
    const focus = FOCUS.exec(rest);
    const mouse = MOUSE.exec(rest);
    // `CSI 1;2R` is Shift-F3 and also a cursor report; the key wins.
    const key = KEY.exec(rest);
    const name = key && keyName(key);
    const answer = ANSWER.exec(rest);
    const found = focus ?? mouse ?? (name ? key : answer);
    if (!found) {
      text += "\x1b";
      at++;
      continue;
    }
    if (focus) add();
    else if (mouse) add({ mouse: { button: Number(mouse[1]), x: Number(mouse[2]), y: Number(mouse[3]), release: mouse[4] === "m" } });
    else if (name) add({ key: name });
    else add({ answer: found[0] });
    at += found[0].length;
  }
  add();
  return inputs;
}

/** The lines tmux's bar takes from the window. `status` is `on` for one. */
export const BAR_FORMAT = "#{?#{==:#{status},on},1,#{?#{==:#{status},off},0,#{status}}}";

/**
 * Where the pane sits in the window, what its program asked of the mouse, and what lies between the client's corner and
 * the window's: tmux's bar when it is on top, and the part of a larger window that is out of view.
 */
export const MOUSE_FORMAT = [
  ...["pane_left", "pane_top", "pane_width", "pane_height", "mouse_any_flag", "mouse_button_flag", "mouse_all_flag", "mouse_sgr_flag"].map((name) => `#{${name}}`),
  `#{?#{==:#{status-position},top},${BAR_FORMAT},0}`,
  ...["#{window_offset_x}", "#{window_offset_y}"],
].join(" ");

const MOTION = 32;
const NO_BUTTON = 3;
/** The old encoding holds each number in one byte, 32 up. */
const OLD_LIMIT = 223;

/** The bytes the pane's program reads for an event at a place of the window; none for one it is not to have. */
export function mouseBytes({ button, x, y, release }: Mouse, answer: string): Uint8Array | undefined {
  const [left = 0, top = 0, width = 0, height = 0, any, dragged, all, sgr, bar = 0, hiddenX = 0, hiddenY = 0] = answer.split(" ").map(Number);
  const column = x + hiddenX - left;
  const row = y - bar + hiddenY - top;
  if (!any || y <= bar || column < 1 || row < 1 || column > width || row > height) return undefined;
  if (button & MOTION && !all && !(dragged && (button & NO_BUTTON) !== NO_BUTTON)) return undefined;
  if (sgr) return new TextEncoder().encode(`\x1b[<${button};${column};${row}${release ? "m" : "M"}`);
  if (column > OLD_LIMIT || row > OLD_LIMIT) return undefined;
  return Uint8Array.of(0x1b, 0x5b, 0x4d, (release ? button | NO_BUTTON : button) + 32, column + 32, row + 32);
}
