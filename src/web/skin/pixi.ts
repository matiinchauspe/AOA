import { CanvasSource, Color, Container, getTestContext, Graphics, Sprite, Texture, WebGLRenderer } from "pixi.js";
import { baseOf, isNative, type GroundItem, type PaintFrame, type WorldEngine, type WorldTransform } from "./engine";
import { iso, type Pt } from "./iso";
import { OUTSKIRTS_HALF } from "./layout";
import { clearingOf } from "./props";
import { PixiDraw } from "./pixidraw";
import { PixiShadows } from "./pixishadows";
import { PixiSky } from "./pixisky";
import { spaceOf, type SceneItem, type Space } from "./scenelist";
import { NIGHT } from "./skypaint";
import { plotCorners, surfaceOps, trace, type SurfaceOp } from "./surface";
import { soilOf, STRATA } from "./terrain";

const flat = (pts: readonly Pt[]) => pts.flatMap(([x, y]) => [x, y]);
const diamond = (r: number) => flat([iso(-r, -r), iso(r, -r), iso(r, r), iso(-r, r)]);

/** Pixi has no dashed stroke, so each dash becomes its own subpath, restarting the pattern on every road. */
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
    } else if (op.op === "poly") {
      for (const pts of op.polys) g.poly(flat(pts));
      g.fill(op.fill);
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

/** The tint never reaches the clear, so the night colour is tinted here. */
export function clearOf(night: boolean, tint: Color): [number, number, number, number] {
  if (!night) return [0, 0, 0, 0];
  const [r, g, b] = new Color(NIGHT).toArray();
  const [tr, tg, tb] = tint.toArray();
  return [r! * tr!, g! * tg!, b! * tb!, 1];
}

/**
 * The `color` blend reads the frame under it. The back buffer that allows that renders the whole frame
 * offscreen and presents it in one more full-screen pass.
 */
export const readsBack = (items: readonly SceneItem[]) => items.some((item) => item.kind === "clouds" && item.bodies.hue !== undefined);

/**
 * Pixi composites the whole frame and the 2D canvas only copies it. The night tint is the tint of
 * the container holding everything painted before it, a multiply over an opaque frame.
 */
class PixiEngine implements WorldEngine {
  private readonly frame = new Container();
  private readonly tinted = new Container();
  private readonly sky = new PixiSky();
  private readonly shadows = new PixiShadows();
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

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly unlisten: () => void,
  ) {
    this.island.addChild(this.fallback, this.surface, this.clearing);
    this.stage.addChild(this.soil, this.island, this.mask);
  }

  paintFrame(frame: PaintFrame) {
    const { renderer, sky } = this;
    const { width, height, dpr, size, world } = frame;
    if (renderer.context.isLost) return undefined;
    if (renderer.width !== width || renderer.height !== height) renderer.resize(width, height, 1);
    this.draw.begin();
    sky.begin();
    this.frame.removeChildren();
    this.tinted.removeChildren();
    this.tinted.tint = 0xffffff;
    this.frame.addChild(this.tinted);
    let into = this.tinted;
    let segment: Space | undefined;
    let night = false;
    let tint = new Color(0xffffff);
    for (const item of frame.items) {
      if (!isNative(item)) {
        const space = spaceOf(item);
        if (space !== segment) into.addChild(this.draw.open(baseOf(space, world, dpr)));
        segment = space;
        night ||= item.kind === "night";
        this.draw.paint((ctx) => frame.draw(ctx, item), frame.keyOf?.(item), item.kind === "wind" && item.lean !== 0, item.kind === "lantern");
        continue;
      }
      segment = undefined;
      switch (item.kind) {
        case "ground":
          this.ground(item, frame.terrain, world);
          into.addChild(this.stage);
          break;
        case "tint":
          tint = new Color(item.color);
          this.tinted.tint = tint;
          into = this.frame;
          break;
        case "shadows":
          this.shadows.paint(into, item, world, renderer, width, height);
          break;
        case "cloud-shadows":
          sky.cloudShadows(into, item, world);
          break;
        case "glow":
          sky.glowOf(into, item, dpr);
          break;
        case "lamps":
          sky.lamps(into, item, frame.lamps, size, dpr);
          break;
        case "desk":
          sky.desk(into, item, dpr);
          break;
        case "grade":
          sky.gradeOf(into, item, width, height);
          break;
        case "rain":
          sky.rain(into, item, width, height, dpr);
          break;
        case "fog":
          sky.fogOf(into, item, width, height, dpr);
          break;
        case "vignette":
          sky.vignetteOf(into, item, size, width, height);
          break;
        case "clouds":
          sky.clouds(into, item.bodies, frame.clouds, size, renderer, width, height);
          break;
      }
    }
    this.draw.end();
    renderer.backBuffer.useBackBuffer = readsBack(frame.items);
    renderer.render({ container: this.frame, clearColor: clearOf(night, tint) });
    return renderer.canvas;
  }

  private ground(item: GroundItem, terrain: PaintFrame["terrain"], world: WorldTransform) {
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
    this.unlisten();
    this.draw.destroy();
    this.sky.destroy();
    this.shadows.destroy();
    this.frame.destroy();
    this.tinted.destroy();
    this.stage.destroy({ children: true, texture: true, textureSource: true, context: true });
    this.renderer.destroy({ removeView: true });
  }
}

/** `onRestored` asks for a frame: nothing else repaints a still village once Pixi has its context back. */
export async function createEngine(onRestored: () => void): Promise<WorldEngine> {
  const renderer = new WebGLRenderer();
  await renderer.init({ width: 1, height: 1, resolution: 1, autoDensity: false, antialias: true, backgroundAlpha: 0 });
  // Pixi keeps the context it probed shader precision with alive for good; the answer is cached, so
  // losing it leaves the village one WebGL context, out of the browser's small per-page budget.
  getTestContext().getExtension("WEBGL_lose_context")?.loseContext();
  const view = renderer.canvas;
  const onLost = () => console.warn("The village lost its WebGL context; it shows its last frame until the browser gives it back.");
  const onBack = () => {
    console.info("The village has its WebGL context back.");
    onRestored();
  };
  // Pixi's own listeners, added in init, run first: it has already rebuilt its GL state when these fire.
  view.addEventListener("webglcontextlost", onLost);
  view.addEventListener("webglcontextrestored", onBack);
  return new PixiEngine(renderer, () => {
    view.removeEventListener("webglcontextlost", onLost);
    view.removeEventListener("webglcontextrestored", onBack);
  });
}
