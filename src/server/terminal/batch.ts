export interface FrameClock {
  next(fire: () => void): () => void;
}

/** Without batching, a burst is tens of thousands of IPC messages a second and the browser stops painting. */
const FRAME_MS = 1000 / 120;

const timers: FrameClock = {
  next(fire) {
    const handle = setTimeout(fire, FRAME_MS);
    return () => clearTimeout(handle);
  },
};

export interface BatchedOutput {
  push(bytes: Uint8Array): void;
  /** Call before stop() on close: stop() drops held bytes. */
  flush(): void;
  stop(): void;
}

/** The first read after a quiet frame is sent at once so a typed key's echo never waits. */
export function batchOutput(send: (bytes: Uint8Array) => void, clock: FrameClock = timers): BatchedOutput {
  let held: Uint8Array[] = [];
  let heldBytes = 0;
  let cancel: (() => void) | undefined;

  const take = () => {
    const out = new Uint8Array(heldBytes);
    let at = 0;
    for (const chunk of held) {
      out.set(chunk, at);
      at += chunk.length;
    }
    held = [];
    heldBytes = 0;
    return out;
  };

  const frameEnds = () => {
    cancel = undefined;
    if (heldBytes === 0) return;
    send(take());
    cancel = clock.next(frameEnds);
  };

  return {
    push(bytes) {
      if (cancel) {
        // Copied: the pty may overwrite its read buffer before the frame ends.
        held.push(bytes.slice());
        heldBytes += bytes.length;
        return;
      }
      send(bytes);
      cancel = clock.next(frameEnds);
    },
    flush() {
      if (heldBytes > 0) send(take());
    },
    stop() {
      cancel?.();
      cancel = undefined;
      held = [];
      heldBytes = 0;
    },
  };
}
