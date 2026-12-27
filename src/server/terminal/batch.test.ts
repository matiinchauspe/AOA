import { describe, expect, test } from "bun:test";
import { batchOutput, type FrameClock } from "./batch";

function manualClock() {
  let due: (() => void) | undefined;
  const clock: FrameClock = {
    next(fire) {
      due = fire;
      return () => (due = undefined);
    },
  };
  return {
    clock,
    pending: () => due !== undefined,
    tick() {
      const fire = due;
      due = undefined;
      fire?.();
    },
  };
}

const bytes = (...values: number[]) => new Uint8Array(values);
const joined = (chunks: Uint8Array[]) => chunks.flatMap((chunk) => Array.from(chunk));

describe("terminal output batching", () => {
  test("a lone read after a quiet moment is sent at once, not held for the next frame", () => {
    const frames = manualClock();
    const sent: Uint8Array[] = [];
    const output = batchOutput((chunk) => sent.push(chunk), frames.clock);

    output.push(bytes(104, 105));
    expect(sent.map((chunk) => Array.from(chunk))).toEqual([[104, 105]]);

    frames.tick();
    expect(frames.pending()).toBe(false);
    output.push(bytes(33));
    expect(sent.map((chunk) => Array.from(chunk))).toEqual([[104, 105], [33]]);
  });

  test("reads that arrive while the first travels go out together on the next frame", () => {
    const frames = manualClock();
    const sent: Uint8Array[] = [];
    const output = batchOutput((chunk) => sent.push(chunk), frames.clock);

    output.push(bytes(1));
    output.push(bytes(2, 3));
    output.push(bytes(4));
    expect(sent).toHaveLength(1);

    frames.tick();
    expect(sent.map((chunk) => Array.from(chunk))).toEqual([[1], [2, 3, 4]]);
  });

  test("a burst's bytes arrive complete and in order, at most one send per frame", () => {
    const frames = manualClock();
    const sent: Uint8Array[] = [];
    const output = batchOutput((chunk) => sent.push(chunk), frames.clock);
    const read: number[] = [];
    let ticks = 0;

    for (let i = 0; i < 5000; i++) {
      const chunk = bytes(i % 256, (i * 7) % 256, (i * 13) % 256);
      read.push(...chunk);
      output.push(chunk);
      if (i % 100 === 99) {
        frames.tick();
        ticks++;
      }
    }
    while (frames.pending()) {
      frames.tick();
      ticks++;
    }

    expect(joined(sent)).toEqual(read);
    expect(sent.length).toBeLessThanOrEqual(ticks + 1);
  });

  test("a read whose buffer is reused after the call is still sent as it was read", () => {
    const frames = manualClock();
    const sent: Uint8Array[] = [];
    const output = batchOutput((chunk) => sent.push(chunk), frames.clock);
    const reused = bytes(0);

    output.push(bytes(9));
    reused[0] = 1;
    output.push(reused);
    reused[0] = 2;
    output.push(reused);
    reused[0] = 3;
    frames.tick();

    expect(joined(sent)).toEqual([9, 1, 2]);
  });

  test("flush sends what is held at once, and stop drops the pending frame", () => {
    const frames = manualClock();
    const sent: Uint8Array[] = [];
    const output = batchOutput((chunk) => sent.push(chunk), frames.clock);

    output.push(bytes(1));
    output.push(bytes(2));
    output.flush();
    expect(sent.map((chunk) => Array.from(chunk))).toEqual([[1], [2]]);

    output.push(bytes(3));
    output.stop();
    expect(frames.pending()).toBe(false);
  });

  test("on real timers, a burst within one frame goes out as two sends", async () => {
    const sent: Uint8Array[] = [];
    const output = batchOutput((chunk) => sent.push(chunk));
    for (let i = 0; i < 1000; i++) output.push(bytes(i % 256));
    await Bun.sleep(50);
    expect(sent).toHaveLength(2);
    expect(joined(sent)).toEqual(Array.from({ length: 1000 }, (_, i) => i % 256));
    output.stop();
  });
});
