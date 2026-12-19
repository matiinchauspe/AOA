import { CanvasSource, Container, getTestContext, Graphics, Sprite, Texture, WebGLRenderer } from "pixi.js";
import type { Draw2D } from "./draw2d";
import type { GroundItem, Label, Standing, WorldEngine, WorldTransform } from "./engine";
import { iso, type Pt } from "./iso";
import { OUTSKIRTS_HALF } from "./layout";
import { clearingOf } from "./props";
import { PixiDraw } from "./pixidraw";
import { plotCorners, surfaceOps, trace, type SurfaceOp } from "./surface";
import { soilOf, STRATA } from "./terrain";

const flat = (pts: readonly Pt[]) => pts.flatMap(([x, y]) => [x, y]);
const diamond = (r: number) => flat([iso(-r, -r), iso(r, -r), iso(r, r), iso(-r, r)]);

/** Pixi has no dashed stroke, so each dash becomes its own subpath, restarting the pattern on every road as Canvas does. */
function dashed(g: Graphics, pts: readonly Pt[], dash: readonly number[]) {
  let at = 0;
  let index = 0;
  let on = true;
  let left = dash[0]!;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i]!;
    const [bx, by] = pts[i + 1]!;
    const len = Math.hypot(bx - ax, by - ay);
    at = 0;
    while (at < len) {
      const step = Math.min(left, len - at);
      if (on) {
        const t0 = at / len;
        const t1 = (at + step) / len;
        g.moveTo(ax + (bx - ax) * t0, ay + (by - ay) * t0);
        g.lineTo(ax + (bx - ax) * t1, ay + (by - ay) * t1);
      }
      at += step;
      left -= step;
      if (left <= 0) {
        index = (index + 1) % dash.length;
        left = dash[index]!;
        on = !on;
      }
    }
  }
}

function paintOps(g: Graphics, ops: readonly SurfaceOp[]) {
  g.clear();
  for (const op of ops) {
    if (op.op === "stroke") {
      for (const { pts } of op.roads) {
        if (op.dash.length > 0) dashed(g, pts, op.dash);
        else trace(g, pts);
      }
      g.stroke({ width: op.width, color: op.color, cap: "round", join: "round" });
    } else if (op.op === "plot") {
      g.poly(flat(plotCorners(op))).fill(op.fill);
    } else {
      const { stride, rx, ry, dx, dy } = op;
      for (const run of op.runs) {
        for (let i = 0; i < run.length; i += stride) {
          const w = stride === 2 ? rx : run[i + 2]!;
          const h = stride === 4 ? run[i + 3]! : stride === 3 ? w * 0.42 : ry;
          g.ellipse(run[i]! + dx, run[i + 1]! + dy, w, h);
        }
      }
      g.fill(op.fill);
    }
  }
}

/**
 * The 2D canvas stays the compositor: its night tint, grade and glows must blend over the ground,
 * and a WebGL canvas stacked under it would not take them.
 */
class PixiEngine implements WorldEngine {
  private readonly stage = new Container();
  private readonly draw = new PixiDraw();
  private readonly soil = new Graphics();
  private readonly island = new Container();
  private readonly mask = new Graphics();
  private readonly fallback = new Graphics();
  private readonly surface = new Graphics();
  private readonly clearing = new Graphics();
  private terrain: { sprite: Sprite; source: CanvasSource; of: HTMLCanvasElement; version: number } | undefined;
  private ops: readonly SurfaceOp[] | undefined;
  private shapes = { soil: NaN, fallback: NaN, clearing: "" };

  constructor(private readonly renderer: WebGLRenderer) {
    this.island.addChild(this.fallback, this.surface, this.clearing);
    this.stage.addChild(this.soil, this.island, this.mask);
  }

  private fit(width: number, height: number) {
    const { renderer } = this;
    if (renderer.context.isLost) return false;
    if (renderer.width !== width || renderer.height !== height) renderer.resize(width, height, 1);
    return true;
  }

  paintItems<T extends Standing | Label>(items: readonly T[], paint: (ctx: Draw2D, item: T) => void, world: WorldTransform, width: number, height: number) {
    if (!this.fit(width, height)) return undefined;
    const { root } = this.draw;
    root.scale.set(world.scale);
    root.position.set(world.e, world.f);
    this.draw.begin(world);
    for (const item of items) paint(this.draw, item);
    this.renderer.render({ container: root });
    return this.renderer.canvas;
  }

  paintGround(item: GroundItem, terrain: { canvas: HTMLCanvasElement; version: number } | undefined, world: WorldTransform, width: number, height: number) {
    const { renderer } = this;
    if (!this.fit(width, height)) return undefined;
    this.stage.scale.set(world.scale);
    this.stage.position.set(world.e, world.f);

    const { radius, drawn, frame, village } = item;
    const sprite = terrain && this.terrainOf(terrain);
    if (sprite) sprite.position.set(frame.x, frame.y), sprite.setSize(frame.width, frame.height);
    if (this.terrain) this.terrain.sprite.visible = sprite !== undefined;
    this.fallback.visible = !sprite;
    if (!sprite && this.shapes.fallback !== radius) {
      this.fallback.clear().poly(diamond(radius)).fill("#6f9f48").stroke({ width: 3, color: "#4c7a2c" });
      this.shapes.fallback = radius;
    }

    const growing = sprite !== undefined && drawn < radius;
    this.soil.visible = growing;
    this.mask.visible = growing;
    this.island.mask = growing ? this.mask : null;
    if (growing && this.shapes.soil !== drawn) {
      const { faces, strata } = soilOf(drawn);
      this.soil.clear();
      for (const face of faces) this.soil.poly(flat(face.pts)).fill(face.fill);
      for (const line of strata) this.soil.poly(flat(line), false);
      this.soil.stroke({ width: STRATA.width, color: STRATA.color });
      this.mask.clear().poly(diamond(drawn)).fill(0xffffff);
      this.shapes.soil = drawn;
    }

    const ops = surfaceOps(village, item.lod);
    if (ops !== this.ops) paintOps(this.surface, (this.ops = ops));
    const at = `${village.outskirts.x},${village.outskirts.y}`;
    if (at !== this.shapes.clearing) {
      this.clearing.clear();
      for (const { pts, fill } of clearingOf(village.outskirts, OUTSKIRTS_HALF)) this.clearing.poly(flat(pts)).fill(fill);
      this.shapes.clearing = at;
    }

    renderer.render({ container: this.stage });
    return renderer.canvas;
  }

  /** Stays a Canvas 2D bake: tens of thousands of static shapes and a blur. */
  private terrainOf(terrain: { canvas: HTMLCanvasElement; version: number }): Sprite {
    let held = this.terrain;
    if (!held || held.of !== terrain.canvas) {
      held?.sprite.destroy({ texture: true, textureSource: true });
      const source = new CanvasSource({ resource: terrain.canvas, scaleMode: "linear", autoGenerateMipmaps: true });
      const sprite = new Sprite(new Texture({ source }));
      this.island.addChildAt(sprite, 0);
      held = this.terrain = { sprite, source, of: terrain.canvas, version: terrain.version };
    } else if (held.version !== terrain.version) {
      held.source.update();
      held.version = terrain.version;
    }
    return held.sprite;
  }

  destroy() {
    this.draw.destroy();
    this.stage.destroy({ children: true, texture: true, textureSource: true, context: true });
    this.renderer.destroy({ removeView: true });
  }
}

export async function createEngine(): Promise<WorldEngine> {
  const renderer = new WebGLRenderer();
  await renderer.init({ width: 1, height: 1, resolution: 1, autoDensity: false, antialias: true, backgroundAlpha: 0 });
  // Pixi keeps the context it probed shader precision with alive for good; the answer is cached, so
  // losing it leaves the village one WebGL context, out of the browser's small per-page budget.
  getTestContext().getExtension("WEBGL_lose_context")?.loseContext();
  return new PixiEngine(renderer);
}
