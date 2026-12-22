import { describe, expect, test } from "bun:test";
import type { Draw2D } from "./draw2d";
import { drawLampPost } from "./lamppost";
import type { Post } from "./layout";
import { stillKeyOf } from "./scenepaint";

function painted(post: Post, lit: boolean): string[] {
  const fills: string[] = [];
  const ctx = new Proxy({} as Record<string | symbol, unknown>, {
    get: (target, key) => (key in target ? target[key] : () => void (key === "fill" && fills.push(String(target.fillStyle)))),
  });
  drawLampPost(ctx as unknown as Draw2D, post, lit);
  return fills;
}

const YARD: Post = { x: 8, y: 3 };
const keyOf = (at: Post, lit: boolean) => stillKeyOf({ kind: "lantern", space: "world", role: "information", at, lit });

describe("a lamp post", () => {
  test("paints a lit lantern apart from an unlit one, with no glow to help", () => {
    for (const kind of [undefined, "square", "gate"] as const) expect(painted({ ...YARD, kind }, true)).not.toEqual(painted({ ...YARD, kind }, false));
  });

  test("is kept from frame to frame until what it paints from changes", () => {
    const key = keyOf(YARD, false);
    expect(key).toBeDefined();
    expect(keyOf({ ...YARD }, false)).toBe(key!);
    for (const other of [keyOf(YARD, true), keyOf({ ...YARD, x: 9 }, false), keyOf({ ...YARD, kind: "square" }, false)]) expect(other).not.toBe(key);
  });
});
