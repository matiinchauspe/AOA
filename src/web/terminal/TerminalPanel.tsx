import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { useEffect, useRef, useState } from "react";
import { t, type Lang } from "../../i18n";
import type { TerminalWindow } from "../../terminal/host";
import { KEYS } from "../../terminal/keys";
import { HOST_TOO_OLD, paneMessage, resizeMessage } from "../../terminal/protocol";
import { wheelScroller } from "./wheel";

interface Props {
  /** Each click hands a new object, even for the same window: that is how an ended terminal knows to connect again. */
  window: TerminalWindow;
  pane?: string;
  lang: Lang;
  /** While the rail is dragged the panel holds its size, since each refit resizes the tmux window behind it. */
  resizing: boolean;
}

export function TerminalPanel({ window: target, pane, lang, resizing }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const socket = useRef<WebSocket | undefined>(undefined);
  const term = useRef<Terminal | undefined>(undefined);
  const [ended, setEnded] = useState<"terminalEnded" | "terminalTmuxOld" | undefined>();
  const [attempt, setAttempt] = useState(0);
  const refit = useRef<(() => void) | undefined>(undefined);
  const held = useRef(resizing);
  held.current = resizing;
  const wanted = useRef(pane);
  wanted.current = pane;

  useEffect(() => {
    const host = container.current;
    if (!host) return;
    setEnded(undefined);
    const terminal = new Terminal({ fontSize: 13, cursorBlink: true, theme: { background: "#0f0d0c", foreground: "#e2ddd5" } });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(host);
    term.current = terminal;

    const asked = wanted.current;
    const ws = new WebSocket(`ws://${location.host}/api/terminal?window=${encodeURIComponent(target.id)}${asked === undefined ? "" : `&pane=${encodeURIComponent(asked)}`}`);
    ws.binaryType = "arraybuffer";
    socket.current = ws;
    const send = (data: string) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(data);
    };
    const sendSize = () => send(resizeMessage(terminal.cols, terminal.rows));

    ws.onopen = () => {
      fit.fit();
      sendSize();
      if (wanted.current !== undefined && wanted.current !== asked) send(paneMessage(wanted.current));
      terminal.focus();
    };
    ws.onmessage = (event) => terminal.write(new Uint8Array(event.data as ArrayBuffer));
    ws.onclose = ({ code }) => setEnded(code === HOST_TOO_OLD ? "terminalTmuxOld" : "terminalEnded");
    terminal.onData(send);

    const wheel = wheelScroller({
      send,
      size: () => ({ cellHeight: (terminal.element?.clientHeight ?? 0) / terminal.rows || 1, rows: terminal.rows }),
      frame: (callback) => requestAnimationFrame(callback),
      cancel: (frame) => cancelAnimationFrame(frame),
    });
    terminal.attachCustomWheelEventHandler(wheel.onWheel);
    terminal.onResize(sendSize);
    refit.current = () => fit.fit();
    const observer = new ResizeObserver(() => {
      if (!held.current) fit.fit();
    });
    observer.observe(host);

    return () => {
      // The close event arrives late, when it would mark the next connection as ended.
      ws.onclose = null;
      refit.current = undefined;
      observer.disconnect();
      wheel.stop();
      ws.close();
      terminal.dispose();
    };
  }, [target.id, attempt]);

  useEffect(() => {
    const ws = socket.current;
    if (ws && ws.readyState >= WebSocket.CLOSING) setAttempt((n) => n + 1);
    if (ws?.readyState !== WebSocket.OPEN) return;
    // Another pane may have been made active since the last click.
    if (wanted.current !== undefined) ws.send(paneMessage(wanted.current));
    // The click took the focus, and the village would take what is typed for its shortcuts.
    term.current?.focus();
  }, [target]);

  useEffect(() => {
    if (!resizing) refit.current?.();
  }, [resizing]);

  const press = (bytes: string) => {
    const ws = socket.current;
    if (ws?.readyState === WebSocket.OPEN) ws.send(bytes);
    term.current?.focus();
  };

  return (
    <div className="terminal-view">
      <div className="terminal-sub" title={target.path}>
        {target.name} · {target.path}
      </div>
      <div className="terminal-body" ref={container} />
      {ended && <div className="terminal-ended">{t(lang, ended)}</div>}
      <div className="terminal-keys" role="group" aria-label={t(lang, "terminalKeys")}>
        {KEYS.map((key) => (
          <button key={key.label} onClick={() => press(key.bytes)}>
            {key.label}
          </button>
        ))}
      </div>
    </div>
  );
}
