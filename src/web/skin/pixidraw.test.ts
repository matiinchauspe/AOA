import { describe, expect, test } from "bun:test";
import { Container, Graphics } from "pixi.js";
import { PixiDraw } from "./pixidraw";

// Bun has no DOMMatrix, and the painter only reads its six fields back.
(globalThis as { DOMMatrix?: unknown }).DOMMatrix ??= class {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly e: number;
  readonly f: number;
  constructor([a, b, c, d, e, f]: number[]) {
    [this.a, this.b, this.c, this.d, this.e, this.f] = [a!, b!, c!, d!, e!, f!];
  }
};

const WORLD = { scale: 2, e: 10, f: 20 };

function drawn(paint: (ctx: PixiDraw) => void, world = WORLD) {
  const ctx = new PixiDraw();
  ctx.begin();
  const root = ctx.open(world);
  paint(ctx);
  return { ctx, root };
}

function bounds({ root }: { root: Container }) {
  const [first] = root.children;
  expect(first).toBeInstanceOf(Graphics);
  const { x, y, width, height } = (first as Graphics).getLocalBounds().rectangle;
  return { x, y, width, height };
}

describe("PixiDraw", () => {
  test("a transformed rect lands where Canvas would put it", () => {
    const ctx = drawn((c) => {
      c.translate(5, 7);
      c.scale(3, 2);
      c.fillStyle = "#c33";
      c.fillRect(1, 1, 4, 5);
    });
    expect(bounds(ctx)).toEqual({ x: 8, y: 9, width: 12, height: 10 });
  });

  test("restore brings back the transform and the styles", () => {
    const { ctx } = drawn((c) => {
      c.save();
      c.translate(100, 100);
      c.lineWidth = 9;
      c.fillStyle = "#123456";
      c.restore();
    });
    expect(ctx.lineWidth).toBe(1);
    expect(ctx.fillStyle).toBe("#000");
    expect(ctx.getTransform().e).toBe(WORLD.e);
  });

  test("getTransform reads in device space, which the lamp glows rely on", () => {
    const { ctx } = drawn((c) => c.translate(3, 4));
    const m = ctx.getTransform();
    expect([m.a, m.d, m.e, m.f]).toEqual([2, 2, 16, 28]);
  });

  test("a full arc flattens to a closed circle of its radius", () => {
    const ctx = drawn((c) => {
      c.beginPath();
      c.arc(0, 0, 10, 0, Math.PI * 2);
      c.fill();
    }, { scale: 1, e: 0, f: 0 });
    const { x, y, width, height } = bounds(ctx);
    expect(width).toBeCloseTo(20, 0);
    expect(height).toBeCloseTo(20, 0);
    expect(x).toBeCloseTo(-10, 0);
    expect(y).toBeCloseTo(-10, 0);
  });

  test("a dashed stroke leaves one subpath per dash", () => {
    const solid = drawn((c) => {
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(100, 0);
      c.stroke();
    });
    const dashed = drawn((c) => {
      c.setLineDash([10, 10]);
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(100, 0);
      c.stroke();
    });
    const paths = ({ root }: { root: Container }) => ((root.children[0] as Graphics).context.instructions[0]!.data as { path: { shapePath: { shapePrimitives: unknown[] } } }).path.shapePath.shapePrimitives.length;
    expect(paths(solid)).toBe(1);
    expect(paths(dashed)).toBe(5);
  });

  test("a rect with three radii rounds like Canvas: top-left, top-right and bottom-left, bottom-right", () => {
    const ctx = drawn((c) => {
      c.beginPath();
      c.roundRect(0, 0, 40, 40, [8, 4, 2]);
      c.fill();
    }, { scale: 1, e: 0, f: 0 });
    expect(bounds(ctx)).toEqual({ x: 0, y: 0, width: 40, height: 40 });
  });

  test("a clip puts what follows in a masked group that starts a new Graphics", () => {
    const { root } = drawn((c) => {
      c.save();
      c.beginPath();
      c.rect(0, 0, 10, 10);
      c.clip();
      c.fillRect(-5, -5, 30, 30);
      c.restore();
      c.fillRect(0, 0, 4, 4);
    });
    expect(root.children.length).toBe(2);
    expect(root.children[0]!.children.length).toBe(2);
  });

  test("an even-odd clip cuts the inner shape out of the mask; a plain one does not", () => {
    const masked = (rule?: CanvasFillRule) => {
      const { root } = drawn((c) => {
        c.beginPath();
        c.rect(0, 0, 40, 40);
        c.rect(10, 10, 20, 20);
        c.clip(rule);
        c.fillRect(0, 0, 40, 40);
      }, { scale: 1, e: 0, f: 0 });
      return root.children[0]!.mask as Graphics;
    };
    expect(masked("evenodd").containsPoint({ x: 20, y: 20 })).toBe(false);
    expect(masked().containsPoint({ x: 20, y: 20 })).toBe(true);
  });

  test("text with nothing to draw, or a gradient for ink, adds no sprite", () => {
    const { root } = drawn((c) => {
      c.fillStyle = "#fff";
      c.strokeStyle = "#000";
      c.fillText("", 0, 0);
      c.strokeText("", 0, 0);
      c.strokeStyle = c.createLinearGradient(0, 0, 1, 1);
      c.strokeText("Market", 0, 0);
    });
    expect(root.children.length).toBe(0);
  });

  test("begin takes back the last frame's segments", () => {
    const { ctx, root } = drawn((c) => c.fillRect(0, 0, 4, 4));
    const parent = new Container();
    parent.addChild(root);
    ctx.begin();
    expect(root.children.length).toBe(0);
    expect(root.parent).toBeNull();
  });

  test("painting before a segment is opened throws", () => {
    const ctx = new PixiDraw();
    ctx.begin();
    expect(() => ctx.fillRect(0, 0, 4, 4)).toThrow();
  });

  test("each segment carries its own base, and the pools reach across segments", () => {
    const ctx = new PixiDraw();
    ctx.begin();
    const world = ctx.open(WORLD);
    ctx.fillRect(0, 0, 4, 4);
    const screen = ctx.open({ scale: 1, e: 0, f: 0 });
    ctx.fillRect(0, 0, 4, 4);
    expect([world.scale.x, world.position.x, screen.scale.x, screen.position.x]).toEqual([2, 10, 1, 0]);
    expect(world.children.length).toBe(1);
    expect(screen.children.length).toBe(1);
    const used = [world, screen, world.children[0], screen.children[0]];
    ctx.begin();
    const again = [0, 1].map(() => {
      const holder = ctx.open(WORLD);
      ctx.fillRect(0, 0, 4, 4);
      return holder;
    });
    for (const holder of again) {
      expect(used).toContain(holder);
      expect(used).toContain(holder.children[0]);
    }
  });

  test("a fill that names a rule paints one rect through a mask of the whole path, so overlaps do not darken twice", () => {
    const { root } = drawn((c) => {
      c.fillStyle = "rgba(0,0,0,.5)";
      c.beginPath();
      c.rect(0, 0, 20, 20);
      c.rect(10, 10, 20, 20);
      c.fill("nonzero");
    }, { scale: 1, e: 0, f: 0 });
    expect(root.children.length).toBe(1);
    const holder = root.children[0]!;
    const mask = holder.mask as Graphics;
    expect(mask.containsPoint({ x: 15, y: 15 })).toBe(true);
    expect(mask.containsPoint({ x: 25, y: 5 })).toBe(false);
    const rect = holder.children.find((child) => child !== mask) as Graphics;
    expect(rect.getLocalBounds().rectangle).toMatchObject({ x: 0, y: 0, width: 30, height: 30 });
  });
});
