import { describe, expect, spyOn, test } from "bun:test";
import { buildContextBatches, Container, DOMAdapter, GpuGraphicsContext, Graphics, type Matrix, Sprite, Texture } from "pixi.js";
import type { Workshop } from "../../model/village";
import { drawBuilding, type BuildingLook } from "./buildings";
import { drawPlaque } from "./forge";
import { footprintOf, STYLES } from "./layout";
import { COLOR_LIMIT, heldColors, LATE_REDRAWS, PixiDraw, RAMP_LIMIT } from "./pixidraw";
import { drawWorkshopPlate } from "./plates";
import { stillKeyOf } from "./scenepaint";
import { drawWeeds, patchesOf } from "./weeds";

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
  const segment = ctx.open(world);
  ctx.paint(paint);
  return { ctx, segment, root: segment.children[0] ?? new Container() };
}

function frame(ctx: PixiDraw, world: typeof WORLD, ...painters: ((ctx: PixiDraw) => void)[]) {
  ctx.begin();
  const segment = ctx.open(world);
  for (const painter of painters) ctx.paint(painter);
  ctx.end();
  const items = segment.children.flatMap((child) => (child.isRenderGroup ? child.children : [child]));
  return { segment, items };
}

interface Baked {
  width: number;
  height: number;
  stops: string[];
}

function withGradients(run: (baked: readonly Baked[]) => void) {
  // Pixi bakes a gradient on a canvas, which Bun lacks; one that notes its stops is enough to build it.
  const adapter = DOMAdapter.get();
  const baked: Baked[] = [];
  const createCanvas = (width = 1, height = 1) => {
    const stops: string[] = [];
    const gradient = () => ({ addColorStop: (_: number, color: string) => void stops.push(color) });
    const canvas = { width, height, stops, getContext: () => ({ createLinearGradient: gradient, createRadialGradient: gradient, fillRect() {}, translate() {}, rotate() {}, scale() {} }) };
    baked.push(canvas);
    return canvas as never;
  };
  DOMAdapter.set({ ...adapter, createCanvas });
  try {
    run(baked);
  } finally {
    DOMAdapter.set(adapter);
  }
}

const square = (color: string) => (c: PixiDraw) => {
  c.fillStyle = color;
  c.fillRect(0, 0, 4, 4);
};

const disc = (c: PixiDraw) => {
  c.beginPath();
  c.arc(0, 0, 30, 0, Math.PI * 2);
  c.fill();
};

function bounds({ root }: { root: Container }) {
  const [first] = root.children;
  expect(first).toBeInstanceOf(Graphics);
  const { x, y, width, height } = (first as Graphics).getLocalBounds().rectangle;
  return { x, y, width, height };
}

describe("PixiDraw", () => {
  test("an item asked to batch keeps a large graphic in Pixi's batches", () => {
    const ctx = new PixiDraw();
    ctx.begin();
    const segment = ctx.open(WORLD);
    ctx.paint(disc, undefined, { batched: true });
    ctx.paint(square("#c33"));
    const [large, small] = segment.children.map((root) => root.children[0] as Graphics);
    expect([large!.context.batchMode, small!.context.batchMode]).toEqual(["batch", "auto"]);
  });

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

  test("an even-odd clip shows what is outside the inner shapes and hides what is in them; a plain one shows it all", () => {
    const shown = (rule?: CanvasFillRule) => {
      const { root } = drawn((c) => {
        c.beginPath();
        c.rect(0, 0, 60, 40);
        c.rect(10, 10, 10, 20);
        c.rect(40, 10, 10, 20);
        c.clip(rule);
        c.fillRect(0, 0, 60, 40);
      }, { scale: 1, e: 0, f: 0 });
      const mask = root.children[0]!.mask as Graphics;
      return [5, 15, 30, 45, 55].map((x) => mask.containsPoint({ x, y: 20 }));
    };
    expect(shown("evenodd")).toEqual([true, false, true, false, true]);
    expect(shown()).toEqual([true, true, true, true, true]);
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
    const { ctx, segment } = drawn((c) => c.fillRect(0, 0, 4, 4));
    const parent = new Container();
    parent.addChild(segment);
    ctx.begin();
    expect(segment.children.length).toBe(0);
    expect(segment.parent).toBeNull();
  });

  test("painting before a segment is opened throws", () => {
    const ctx = new PixiDraw();
    ctx.begin();
    expect(() => ctx.fillRect(0, 0, 4, 4)).toThrow();
  });

  test("each segment carries its own base", () => {
    const ctx = new PixiDraw();
    ctx.begin();
    const world = ctx.open(WORLD);
    ctx.paint(square("#c33"));
    const screen = ctx.open({ scale: 1, e: 0, f: 0 });
    ctx.paint(square("#c33"));
    expect([world.scale.x, world.position.x, screen.scale.x, screen.position.x]).toEqual([2, 10, 1, 0]);
    expect(world.children.length).toBe(1);
    expect(screen.children.length).toBe(1);
  });

  test("an item painted as it was last frame keeps its display objects, even with the segment panned", () => {
    const ctx = new PixiDraw();
    const [kept] = frame(ctx, WORLD, square("#c33")).items;
    const { segment, items } = frame(ctx, { ...WORLD, e: 400, f: -90 }, square("#c33"));
    expect(items[0]).toBe(kept!);
    expect(kept!.destroyed).toBe(false);
    expect([segment.position.x, segment.position.y]).toEqual([400, -90]);
  });

  test("a workshop's weeds keep their display objects on a still frame, near and far", () => {
    const f = footprintOf({ project: "shop", name: "shop", plot: { x: 6, y: 6 }, inForge: false, tier: "house" });
    for (const lod of [false, true]) {
      const weeds = (c: PixiDraw) => drawWeeds(c, patchesOf(f, STYLES.house, 7), 1, 0, lod);
      const ctx = new PixiDraw();
      const first = frame(ctx, WORLD, weeds).items;
      const still = frame(ctx, WORLD, weeds).items;
      expect(first.length).toBeGreaterThan(0);
      expect(still).toHaveLength(first.length);
      expect(still.every((item, i) => item === first[i])).toBe(true);
    }
  });

  test("shut weeds hold one still key until something that changes what they paint does", () => {
    const f = footprintOf({ project: "shop", name: "shop", plot: { x: 6, y: 6 }, inForge: false, tier: "house" });
    const base = { kind: "weeds", space: "world", role: "information", project: "shop", f, style: STYLES.house, seed: 7, cover: 0.5, open: 0, lod: false } as const;
    const key = stillKeyOf(base);
    expect(key).toBeDefined();
    expect(stillKeyOf({ ...base, f: { ...f } })).toBe(key!);
    for (const change of [{ cover: 0.55 }, { lod: true }, { seed: 8 }, { style: STYLES.mill }, { f: { ...f, x: f.x + 1 } }]) {
      expect(stillKeyOf({ ...base, ...change })).not.toBe(key!);
    }
    expect(stillKeyOf({ ...base, open: 0.5 })).toBeUndefined();
  });

  test("an item that paints anything else is drawn afresh, and what nobody painted is destroyed", () => {
    const ctx = new PixiDraw();
    const [before] = frame(ctx, WORLD, square("#c33")).items;
    const [after] = frame(ctx, WORLD, square("#c34")).items;
    expect(after).not.toBe(before!);
    expect(before!.destroyed).toBe(true);
  });

  test("two items that paint alike in one frame each get their own", () => {
    const ctx = new PixiDraw();
    const first = frame(ctx, WORLD, square("#c33"), square("#c33")).items;
    expect(first.length).toBe(2);
    expect(first[0]).not.toBe(first[1]!);
    const again = frame(ctx, WORLD, square("#c33"), square("#c33")).items;
    expect(new Set([...again, ...first]).size).toBe(2);
  });

  test("a run of kept items keeps one render group while the run stays the same", () => {
    const ctx = new PixiDraw();
    const [a, b, moving] = [square("#c33"), square("#3c3"), (n: number) => square(`#33${n}`)];
    frame(ctx, WORLD, a, b, moving(1));
    const second = frame(ctx, WORLD, a, b, moving(2));
    const [group, fresh] = second.segment.children;
    expect(group!.isRenderGroup).toBe(true);
    expect(group!.children.length).toBe(2);
    expect(fresh!.isRenderGroup).toBe(false);
    const third = frame(ctx, WORLD, a, b, moving(3));
    expect(third.segment.children[0]).toBe(group!);
    expect(third.items.slice(0, 2)).toEqual(second.items.slice(0, 2));
  });

  test("a fresh item between kept ones keeps the painting order", () => {
    const ctx = new PixiDraw();
    const [a, b, c] = [square("#c33"), square("#3c3"), square("#33c")];
    const first = frame(ctx, WORLD, a, square("#111"), b, c).items;
    const second = frame(ctx, WORLD, a, square("#222"), b, c).items;
    expect(second.length).toBe(4);
    expect([second[0], second[2], second[3]]).toEqual([first[0], first[2], first[3]]);
    expect(second[1]).not.toBe(first[1]!);
  });

  describe("an item given a key", () => {
    const counted = (n: { painted: number }, color = "#c33") => (c: PixiDraw) => {
      n.painted++;
      square(color)(c);
    };
    const keyed = (ctx: PixiDraw, world: typeof WORLD, key: string, painter: (c: PixiDraw) => void) => {
      ctx.begin();
      const segment = ctx.open(world);
      ctx.paint(painter, key);
      ctx.end();
      return segment.children.flatMap((child) => (child.isRenderGroup ? child.children : [child]));
    };

    test("is not painted again while its key holds, and keeps the same display objects", () => {
      const ctx = new PixiDraw();
      const n = { painted: 0 };
      const [first] = keyed(ctx, WORLD, "a", counted(n));
      const [second] = keyed(ctx, { ...WORLD, e: 99 }, "a", counted(n));
      expect(n.painted).toBe(1);
      expect(second).toBe(first!);
    });

    test("is painted again when its key changes", () => {
      const ctx = new PixiDraw();
      const n = { painted: 0 };
      const [first] = keyed(ctx, WORLD, "a", counted(n));
      const [second] = keyed(ctx, WORLD, "b", counted(n, "#3c3"));
      expect(n.painted).toBe(2);
      expect(second).not.toBe(first!);
    });

    test("is painted again when the curve flattening step changes", () => {
      const ctx = new PixiDraw();
      const n = { painted: 0 };
      keyed(ctx, WORLD, "a", counted(n));
      keyed(ctx, { ...WORLD, scale: 8 }, "a", counted(n));
      expect(n.painted).toBe(2);
    });

    describe("that may wait for its curves", () => {
      const many = LATE_REDRAWS * 2 + 1;
      const zoomed = () => {
        const ctx = new PixiDraw();
        const n = { painted: 0 };
        return (scale: number) => {
          n.painted = 0;
          ctx.begin();
          ctx.open({ ...WORLD, scale });
          for (let i = 0; i < many; i++) ctx.paint((c) => (n.painted++, c.translate(i * 9, 0), disc(c)), `a${i}`, { late: true });
          ctx.end();
          return n.painted;
        };
      };

      test("is painted again over the next frames after one flattening step, and then rests", () => {
        const at = zoomed();
        expect([at(2), at(2.5), at(2.5), at(2.5), at(2.5)]).toEqual([many, LATE_REDRAWS, LATE_REDRAWS, 1, 0]);
      });

      test("is painted again at once after two", () => {
        const at = zoomed();
        expect([at(2), at(4)]).toEqual([many, many]);
      });
    });

    test("turns about its foot without being painted again, and lands where Canvas would have put it", () => {
      const ctx = new PixiDraw();
      const n = { painted: 0 };
      const turned = (angle?: number) => {
        ctx.begin();
        const segment = ctx.open(WORLD);
        ctx.paint(counted(n), "a", angle === undefined ? {} : { turn: { x: 1, y: 3, angle } });
        ctx.end();
        return segment.children[0]!;
      };
      const first = turned(0);
      const leaning = turned(0.3);
      expect([n.painted, leaning === first]).toEqual([1, true]);
      const [c, s] = [Math.cos(0.3), Math.sin(0.3)];
      leaning.updateLocalTransform();
      const at = leaning.localTransform.apply({ x: 4, y: 0 });
      expect([at.x, at.y]).toEqual([expect.closeTo(1 + 3 * c + 3 * s, 9), expect.closeTo(3 + 3 * s - 3 * c, 9)]);
      const upright = turned();
      upright.updateLocalTransform();
      expect(upright.localTransform.apply({ x: 4, y: 0 })).toMatchObject({ x: 4, y: 0 });
    });

    test("is painted again after a frame that skipped it", () => {
      const ctx = new PixiDraw();
      const n = { painted: 0 };
      keyed(ctx, WORLD, "a", counted(n));
      frame(ctx, WORLD);
      const [back] = keyed(ctx, WORLD, "a", counted(n));
      expect(n.painted).toBe(2);
      expect(back!.destroyed).toBe(false);
    });

    test("is painted every frame when it reads the device transform", () => {
      const ctx = new PixiDraw();
      const n = { painted: 0 };
      const reading = (c: PixiDraw) => {
        n.painted++;
        c.getTransform();
        square("#c33")(c);
      };
      keyed(ctx, WORLD, "a", reading);
      keyed(ctx, WORLD, "a", reading);
      expect(n.painted).toBe(2);
    });

    test("a still building runs its painter once, and again for each thing that changes what it paints", () => {
      const base: Workshop = { project: "shop", name: "shop", plot: { x: 6, y: 6 }, inForge: false, tier: "cabin", building: "house" };
      const closed: BuildingLook = { open: 0, lit: false, lod: false, fine: false, highlight: "none" };
      const changes: Record<string, [Partial<Workshop>, Partial<BuildingLook>]> = {
        tier: [{ tier: "hall" }, {}],
        colour: [{ color: "#123456" }, {}],
        "roof style": [{ building: "mill" }, {}],
        plot: [{ plot: { x: 9, y: 6 } }, {}],
        "night windows": [{}, { lit: true }],
        "far lod": [{}, { lod: true }],
        "close-up zoom": [{}, { fine: true }],
        hover: [{}, { highlight: "hover" }],
        selection: [{}, { highlight: "selected" }],
      };
      withGradients(() => {
        for (const [what, [shop, look]] of Object.entries(changes)) {
          const ctx = new PixiDraw();
          let painted = 0;
          const show = (workshop: Workshop, over: BuildingLook) => {
            const key = stillKeyOf({ kind: "building", space: "world", role: "information", workshop, look: over });
            return keyed(ctx, WORLD, key!, (c) => {
              painted++;
              drawBuilding(c, workshop, over);
            });
          };
          const [first] = show(base, closed);
          const [still] = show({ ...base }, { ...closed });
          expect([what, painted, still === first]).toEqual([what, 1, true]);
          const [changed] = show({ ...base, ...shop }, { ...closed, ...look });
          expect([what, painted, changed === first]).toEqual([what, 2, false]);
        }
      });
    });
  });

  test("an item filled with a gradient is kept from frame to frame", () => {
    const ctx = new PixiDraw();
    const shaded = (c: PixiDraw) => {
      const g = c.createLinearGradient(0, 0, 0, 8);
      g.addColorStop(0, "#fff");
      g.addColorStop(1, "#000");
      c.fillStyle = g;
      c.fillRect(0, 0, 8, 8);
    };
    withGradients(() => {
      const [kept] = frame(ctx, WORLD, shaded).items;
      const [again] = frame(ctx, WORLD, shaded).items;
      expect(again).toBe(kept!);
    });
  });

  describe("a gradient", () => {
    const sized = (ctx: PixiDraw) =>
      Object.assign(ctx, { measureText: (text: string) => ({ width: text.length * 6 }), fillText() {} });
    const fillsOf = (items: Container[]) =>
      items.flatMap((item) => item.children.flatMap((g) => (g as Graphics).context.instructions.map(({ data }) => (data as { style: { texture: Texture; matrix: Matrix } }).style)));
    const washed = (from: string, x = 0) => (c: PixiDraw) => {
      const g = c.createLinearGradient(x, 0, x, 8);
      g.addColorStop(0, from);
      g.addColorStop(1, "#000");
      c.fillStyle = g;
      c.fillRect(x, 0, 8, 8);
    };

    test("panning past plaques builds no more gradients than standing still", () => {
      const over = (step: number) => {
        const ctx = sized(new PixiDraw());
        let built = 0;
        withGradients((baked) => {
          for (let i = 0; i < 60; i++) {
            const at: [number, number] = [200 + i * step, 100 - i * step];
            frame(
              ctx,
              WORLD,
              (c) => drawWorkshopPlate(c, { name: "aldea", color: "#2e86de", badges: [] }, at[0], at[1]),
              (c) => drawPlaque(c, [], "The Forge", at),
            );
          }
          built = baked.length;
        });
        return built;
      };
      const still = over(0);
      expect(still).toBeGreaterThan(0);
      expect(over(1.37)).toBe(still);
    });

    test("runs from its start to its end wherever the transform puts it, whichever way it points", () => {
      withGradients(() => {
        for (const [from, to] of [[[0, 0], [0, 8]], [[0, 8], [0, 0]], [[6, 8], [0, 0]], [[6, 0], [0, 8]]] as const) {
          const { items } = frame(new PixiDraw(), WORLD, (c) => {
            c.translate(30, 40);
            c.scale(2, 2);
            const g = c.createLinearGradient(from[0], from[1], to[0], to[1]);
            g.addColorStop(0, "#fff");
            g.addColorStop(1, "#000");
            c.fillStyle = g;
            c.fillRect(0, 0, 8, 8);
          });
          const [style] = fillsOf(items);
          const along = ([x, y]: readonly [number, number]) => style!.matrix.applyInverse({ x: 30 + x * 2, y: 40 + y * 2 }).x / style!.texture.source.width;
          expect(along(from)).toBeCloseTo(0);
          expect(along([(from[0] + to[0]) / 2, (from[1] + to[1]) / 2])).toBeCloseTo(0.5);
          expect(along(to)).toBeCloseTo(1);
        }
      });
    });

    test("a radial one is centred on its outer circle and reaches its rim", () => {
      withGradients(() => {
        const { items } = frame(new PixiDraw(), WORLD, (c) => {
          c.translate(30, 40);
          const g = c.createRadialGradient(5, 5, 2, 5, 5, 20);
          g.addColorStop(0, "#fff");
          g.addColorStop(1, "#000");
          c.fillStyle = g;
          c.fillRect(0, 0, 8, 8);
        });
        const [{ matrix, texture }] = fillsOf(items) as [{ matrix: Matrix; texture: Texture }];
        const across = (x: number, y: number) => {
          const p = matrix.applyInverse({ x, y });
          return [p.x / texture.source.width, p.y / texture.source.height];
        };
        for (const [at, want] of [[[35, 45], [0.5, 0.5]], [[55, 45], [1, 0.5]], [[35, 25], [0.5, 0]]] as const) {
          const [u, v] = across(at[0], at[1]);
          expect(u).toBeCloseTo(want[0]);
          expect(v).toBeCloseTo(want[1]);
        }
      });
    });

    /** Where across its baked colours each corner of an item is painted, once Pixi has built it and set its sampler. */
    const sampledAt = (item: Container) => {
      const gpu = new GpuGraphicsContext();
      buildContextBatches((item.children[0] as Graphics).context, gpu);
      const { addressModeU, addressModeV } = gpu.batches[0]!.texture.source.style;
      const wrapped = (v: number, mode?: string) => (mode === "clamp-to-edge" ? Math.min(1, Math.max(0, v)) : v - Math.floor(v));
      const { vertices, uvs } = gpu.geometryData;
      return Array.from({ length: vertices.length / 2 }, (_, i) => ({
        x: vertices[i * 2]!,
        y: vertices[i * 2 + 1]!,
        u: wrapped(uvs[i * 2]!, addressModeU),
        v: wrapped(uvs[i * 2 + 1]!, addressModeV),
      }));
    };
    const expectHeld = (item: Container, start: number, end: number) => {
      const corners = sampledAt(item);
      expect(corners.some(({ x }) => x < start) && corners.some(({ x }) => x > end)).toBe(true);
      for (const { x, u } of corners) expect(u).toBeCloseTo(x < start ? 0 : 1);
    };
    const acrossX = (c: PixiDraw, color = "#fff") => {
      const g = c.createLinearGradient(0, 0, 8, 0);
      g.addColorStop(0, color);
      g.addColorStop(1, "#000");
      return g;
    };
    const wide = (color?: string) => (c: PixiDraw) => {
      c.fillStyle = acrossX(c, color);
      c.fillRect(-4, 0, 16, 8);
    };

    test("a linear one holds its first and last colours past its ends", () => {
      withGradients(() => expectHeld(frame(new PixiDraw(), WORLD, wide()).items[0]!, 0, 8));
    });

    test("a stroke holds them too", () => {
      withGradients(() => {
        const { items } = frame(new PixiDraw(), WORLD, (c) => {
          c.strokeStyle = acrossX(c);
          c.lineWidth = 2;
          c.beginPath();
          c.moveTo(-4, 3);
          c.lineTo(12, 3);
          c.stroke();
        });
        expectHeld(items[0]!, 0, 8);
      });
    });

    test("a radial one holds its last colour past its rim, on every side", () => {
      withGradients(() => {
        const { items } = frame(new PixiDraw(), WORLD, (c) => {
          const g = c.createRadialGradient(0, 0, 0, 0, 0, 8);
          g.addColorStop(0, "#fff");
          g.addColorStop(1, "#000");
          c.fillStyle = g;
          c.fillRect(-12, -12, 24, 24);
        });
        for (const { x, y, u, v } of sampledAt(items[0]!)) expect([u, v]).toEqual([x < 0 ? 0 : 1, y < 0 ? 0 : 1]);
      });
    });

    test("a texture set aside and used again still holds its ends", () => {
      const ctx = new PixiDraw();
      const sources = new Set<Texture["source"]>();
      withGradients(() => {
        for (let i = 0; i < RAMP_LIMIT * 3; i++) {
          const { items } = frame(ctx, WORLD, wide(`#${i.toString(16).padStart(6, "0")}`));
          expectHeld(items[0]!, 0, 8);
          sources.add(fillsOf(items)[0]!.texture.source);
        }
      });
      expect(sources.size).toBeLessThan(RAMP_LIMIT * 3);
    });

    test("ever new colours reuse the textures no item needs, and destroy none Pixi may still hold", () => {
      const ctx = new PixiDraw();
      const seen = new Set<Texture["source"]>();
      withGradients(() => {
        for (let i = 0; i < RAMP_LIMIT * 4; i++) {
          const color = `#${i.toString(16).padStart(6, "0")}`;
          const { items } = frame(ctx, WORLD, washed("#fff"), washed(color, 10));
          const [kept, fresh] = fillsOf(items);
          for (const { texture } of [kept!, fresh!]) seen.add(texture.source);
          expect((kept!.texture.source.resource as Baked).stops).toEqual(["#ffffffff", "#000000ff"]);
          expect((fresh!.texture.source.resource as Baked).stops).toEqual([`${color}ff`, "#000000ff"]);
        }
      });
      expect([...seen].filter((source) => source.destroyed)).toEqual([]);
      expect(seen.size).toBeLessThanOrEqual(RAMP_LIMIT + 2);
    });
  });

  describe("an image", () => {
    const image = { width: 8, height: 8 } as HTMLCanvasElement;
    const stamped = (x: number, alpha = 0.5) => (c: PixiDraw) => {
      c.globalAlpha = alpha;
      c.save();
      c.translate(x, 3);
      c.drawImage(image, -4, -4, 16, 8);
      c.restore();
    };
    const withTexture = (run: (ctx: PixiDraw) => void) => {
      const from = Texture.from;
      Texture.from = (() => new Texture()) as never;
      try {
        run(new PixiDraw());
      } finally {
        Texture.from = from;
      }
    };

    test("stretches over its box under the current transform and alpha", () => {
      withTexture((ctx) => {
        const { items } = frame(ctx, WORLD, stamped(10));
        const sprite = (items[0] as Container).children[0] as Sprite;
        expect(sprite).toBeInstanceOf(Sprite);
        expect(sprite.alpha).toBe(0.5);
        expect([sprite.x, sprite.y, sprite.scale.x, sprite.scale.y]).toEqual([6, -1, 2, 1]);
      });
    });

    test("is kept from frame to frame while it lands in the same place, and redrawn when it moves", () => {
      withTexture((ctx) => {
        const [kept] = frame(ctx, WORLD, stamped(10)).items;
        expect(frame(ctx, WORLD, stamped(10)).items[0]).toBe(kept!);
        expect(frame(ctx, WORLD, stamped(11)).items[0]).not.toBe(kept!);
      });
    });

    test("uploads a canvas once, however many items stamp it", () => {
      const from = Texture.from;
      let made = 0;
      Texture.from = (() => (made++, new Texture())) as never;
      try {
        const ctx = new PixiDraw();
        frame(ctx, WORLD, stamped(1), stamped(2));
        frame(ctx, WORLD, stamped(3));
        expect(made).toBe(1);
      } finally {
        Texture.from = from;
      }
    });
  });

  test("an item is kept even when the next one goes on drawing into the path it left open", () => {
    const ctx = new PixiDraw();
    const left = (c: PixiDraw) => {
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(8, 0);
      c.lineTo(8, 8);
      c.fill();
    };
    const goesOn = (c: PixiDraw) => {
      c.lineTo(0, 8);
      c.stroke();
    };
    const [kept] = frame(ctx, WORLD, left, goesOn).items;
    const [again] = frame(ctx, WORLD, left, goesOn).items;
    expect(again).toBe(kept!);
  });

  test("a zoom inside a half octave flattens curves the same, so the item is kept; past it, the curve redraws", () => {
    const ctx = new PixiDraw();
    const [at21] = frame(ctx, { ...WORLD, scale: 2.1 }, disc).items;
    const [at26] = frame(ctx, { ...WORLD, scale: 2.6 }, disc).items;
    const [at3] = frame(ctx, { ...WORLD, scale: 3 }, disc).items;
    expect(at26).toBe(at21!);
    expect(at3).not.toBe(at21!);
  });

  test("painting an item before a segment is opened throws", () => {
    const ctx = new PixiDraw();
    ctx.begin();
    expect(() => ctx.paint(square("#c33"))).toThrow();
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

  describe("the colour cache", () => {
    const paintMany = (c: PixiDraw, count: number, blue: number) => {
      for (let i = 0; i < count; i++) square(`rgb(${i >> 8},${i & 255},${blue})`)(c);
    };

    test("stays within its limit however many colours are painted", () => {
      let most = 0;
      drawn((c) => {
        for (let round = 0; round < 6; round++) {
          paintMany(c, COLOR_LIMIT / 2, round);
          most = Math.max(most, heldColors());
        }
      });
      expect(most).toBeGreaterThan(0);
      expect(most).toBeLessThanOrEqual(COLOR_LIMIT);
    });

    test("a colour paints the same before and after it empties in the middle of a frame", () => {
      const warn = spyOn(console, "warn").mockImplementation(() => {});
      try {
        const { root } = drawn((c) => {
          square("not a colour")(c);
          square("rgba(51,102,153,.25)")(c);
          paintMany(c, COLOR_LIMIT, 100);
          square("rgba(51,102,153,.25)")(c);
          square("not a colour")(c);
        });
        // A second warning proves the cache emptied in between.
        expect(warn).toHaveBeenCalledTimes(2);
        const styles = root.children.flatMap((g) => (g as Graphics).context.instructions.map(({ data }) => (data as { style: { color: number; alpha: number } }).style));
        expect(styles[1]).toMatchObject({ color: 0x336699, alpha: 0.25 });
        const [first, second, beforeLast, last] = [styles[0]!, styles[1]!, styles.at(-2)!, styles.at(-1)!];
        expect([beforeLast.color, beforeLast.alpha]).toEqual([second.color, second.alpha]);
        expect([last.color, last.alpha]).toEqual([first.color, first.alpha]);
      } finally {
        warn.mockRestore();
      }
    });
  });
});

describe("a piece", () => {
  const badge = (at: number, angle = 0, n = { drawn: 0 }) => (c: PixiDraw) => {
    c.save();
    c.translate(at, 0);
    c.rotate(angle);
    c.piece("badge", () => {
      n.drawn++;
      square("#c33")(c);
    });
    c.restore();
  };
  const graphicOf = (item: Container | undefined) => item!.children[0] as Graphics;

  test("keeps its drawing when it moves and turns, and lands where Canvas would put it", () => {
    const ctx = new PixiDraw();
    const n = { drawn: 0 };
    const before = graphicOf(frame(ctx, WORLD, badge(0, 0, n)).items[0]);
    const context = before.context;
    const after = graphicOf(frame(ctx, WORLD, badge(7, Math.PI / 2, n)).items[0]);
    expect(n.drawn).toBe(1);
    expect(after.context).toBe(context);
    expect(context.destroyed).toBe(false);
    after.updateLocalTransform();
    const corner = after.localTransform.apply({ x: 4, y: 0 });
    expect(corner.x).toBeCloseTo(7);
    expect(corner.y).toBeCloseTo(4);
  });

  test("is drawn again at another scale or curve flattening step, and the old drawing is freed", () => {
    const ctx = new PixiDraw();
    const n = { drawn: 0 };
    const first = graphicOf(frame(ctx, WORLD, badge(0, 0, n)).items[0]).context;
    frame(ctx, WORLD, (c) => (c.save(), c.scale(3, 3), badge(0, 0, n)(c), c.restore()));
    expect(n.drawn).toBe(2);
    expect(first.destroyed).toBe(true);
    frame(ctx, { ...WORLD, scale: 8 }, (c) => (c.save(), c.scale(3, 3), badge(0, 0, n)(c), c.restore()));
    expect(n.drawn).toBe(3);
  });

  test("leaves the styles, the transform and the open path as they were, drawn or kept", () => {
    const ctx = new PixiDraw();
    const painter = (c: PixiDraw) => {
      c.fillStyle = "#0f0";
      c.beginPath();
      c.rect(20, 0, 2, 2);
      badge(5)(c);
      expect(c.fillStyle).toBe("#0f0");
      c.fill();
    };
    const shapes = [0, 1].map(() => {
      const [, under] = frame(ctx, WORLD, painter).items[0]!.children as Graphics[];
      return under!.context.bounds;
    });
    for (const b of shapes) expect([b.minX, b.minY, b.maxX, b.maxY]).toEqual([20, 0, 22, 2]);
  });

  test("lives as long as a kept item holds it, even while that item's painter does not run", () => {
    const ctx = new PixiDraw();
    const shown = () => {
      ctx.begin();
      const segment = ctx.open(WORLD);
      ctx.paint(badge(0), "still");
      ctx.end();
      return graphicOf(segment.children[0] as Container).context;
    };
    const context = shown();
    shown();
    expect(shown()).toBe(context);
    expect(context.destroyed).toBe(false);
  });

  test("refuses a clip, which a kept drawing cannot hold", () => {
    const ctx = new PixiDraw();
    ctx.begin();
    ctx.open(WORLD);
    const clipped = (c: PixiDraw) =>
      c.piece("clipped", () => {
        c.beginPath();
        c.rect(0, 0, 4, 4);
        c.clip();
        square("#c33")(c);
      });
    expect(() => ctx.paint(clipped)).toThrow("flat paths");
  });
});
