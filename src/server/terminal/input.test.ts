import { describe, expect, test } from "bun:test";
import { mouseBytes, parseInput } from "./input";

describe("parseInput", () => {
  test.each([
    ["\x1b[A", "Up"],
    ["\x1bOA", "Up"],
    ["\x1b[1;5D", "C-Left"],
    ["\x1b[1;4C", "M-S-Right"],
    ["\x1b[3~", "DC"],
    ["\x1b[5;2~", "S-PPage"],
    ["\x1b[Z", "BTab"],
    ["\x1b[1;2R", "S-F3"],
  ])("%j is the key %s", (bytes, key) => {
    expect(parseInput(bytes)).toEqual([{ key }]);
  });

  test("text, control characters, Escape and Alt go as they came", () => {
    for (const text of ["ñ 你 👍🏽", "\x03", "\x02", "\0", "\x1b", "\x1bx", "\x1b\x7f", "\x1b\x1b"]) expect(parseInput(text)).toEqual([{ text }]);
  });

  test("keys keep their place among the text", () => {
    expect(parseInput("ab\x1b[Acd")).toEqual([{ text: "ab" }, { key: "Up" }, { text: "cd" }]);
  });

  test("what looks like a key, an answer or a focus report in a paste is pasted", () => {
    const paste = "\x1b[A\x1b[?1;2c\x1b[O";
    expect(parseInput(`\x1b[200~${paste}\x1b[201~x`)).toEqual([{ paste }, { text: "x" }]);
  });

  test("xterm's answers to tmux are told from keys", () => {
    for (const answer of ["\x1b[?1;2c", "\x1b[>0;276;0c", "\x1b[?2026;2$y", "\x1b[?997;1n", "\x1b]11;rgb:0f0f/0d0d/0c0c\x1b\\", "\x1bP>|xterm.js(6.0.0)\x1b\\"])
      expect(parseInput(answer)).toEqual([{ answer }]);
  });

  test("a focus report is nobody's", () => {
    expect(parseInput("\x1b[Oa\x1b[I")).toEqual([{ text: "a" }]);
  });
});

describe("mouseBytes", () => {
  const read = (bytes: Uint8Array | undefined) => bytes && String.fromCharCode(...bytes);
  const press = { button: 0, x: 13, y: 7, release: false };
  /** A pane 40 by 10 whose corner is at 10, 5. */
  const pane = (any: number, dragged: number, all: number, sgr: number) => `10 5 40 10 ${any} ${dragged} ${all} ${sgr} 0 0 0`;

  test("a click is told where it is in the pane, in the encoding asked for", () => {
    expect(read(mouseBytes(press, pane(1, 0, 0, 1)))).toBe("\x1b[<0;3;2M");
    expect(read(mouseBytes({ ...press, release: true }, pane(1, 0, 0, 1)))).toBe("\x1b[<0;3;2m");
    expect(read(mouseBytes(press, pane(1, 0, 0, 0)))).toBe('\x1b[M #"');
    expect(read(mouseBytes({ ...press, release: true }, pane(1, 0, 0, 0)))).toBe('\x1b[M##"');
  });

  test("tmux's bar on top and the part of a larger window out of view are counted", () => {
    expect(read(mouseBytes(press, "10 5 40 10 1 0 0 1 2 0 0"))).toBeUndefined();
    expect(read(mouseBytes({ ...press, y: 9 }, "10 5 40 10 1 0 0 1 2 0 0"))).toBe("\x1b[<0;3;2M");
    expect(read(mouseBytes({ ...press, y: 2 }, "0 0 40 10 1 0 0 1 2 0 4"))).toBeUndefined();
    expect(read(mouseBytes(press, "10 5 40 10 1 0 0 1 0 20 4"))).toBe("\x1b[<0;23;6M");
  });

  test("a click outside the pane, or on a program that asked for no mouse, is dropped", () => {
    for (const at of [{ x: 10 }, { x: 51 }, { y: 5 }, { y: 16 }]) expect(mouseBytes({ ...press, ...at }, pane(1, 0, 0, 1))).toBeUndefined();
    expect(mouseBytes(press, pane(0, 0, 0, 0))).toBeUndefined();
  });

  test("movement goes only to a program that asked for it", () => {
    const drag = { ...press, button: 32 };
    const move = { ...press, button: 35 };
    expect([pane(1, 0, 0, 1), pane(1, 1, 0, 1), pane(1, 0, 1, 1)].map((p) => [mouseBytes(drag, p), mouseBytes(move, p)].map(Boolean))).toEqual([
      [false, false],
      [true, false],
      [true, true],
    ]);
  });
});
