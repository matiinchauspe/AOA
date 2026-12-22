import { CanvasSource, ColorBlend, Container, extensions, Matrix, RenderTexture, Sprite, Texture, type BLEND_MODES, type WebGLRenderer } from "pixi.js";
import type { Size } from "./camera";
import { CAP_FROM, CAP_REACH, featherStops, SHADOW_INK, SHADOW_SQUASH, SHADOW_STOPS, type CloudBodies } from "./clouds";
import type { Rgb } from "./colors";
import type { WorldTransform } from "./engine";
import type { SkyItem } from "./sky";
import { VIGNETTE_INK, vignetteRing } from "./skypaint";
import { RAIN_SLANT, type Veil } from "./weather";

extensions.add(ColorBlend);

type Item<K extends SkyItem["kind"]> = Extract<SkyItem, { kind: K }>;
type Stops = readonly (readonly [at: number, k: number])[];

const RADIAL = 256;
const FEATHER_STEP = 64;

const hex = ([r, g, b]: Rgb) => (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
const hexOf = (rgb: string) => hex(rgb.split(",").map(Number) as unknown as Rgb);

function bake(width: number, height: number, paint: (g: CanvasRenderingContext2D) => void): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext("2d")!);
  return new Texture({ source: new CanvasSource({ resource: canvas, scaleMode: "linear" }) });
}

/** White, so a sprite's tint colours it. */
function radial(stops: Stops): Texture {
  return bake(RADIAL, RADIAL, (g) => {
    const r = RADIAL / 2;
    const ramp = g.createRadialGradient(r, r, 0, r, r, r);
    for (const [at, k] of stops) ramp.addColorStop(at, `rgba(255,255,255,${k})`);
    g.fillStyle = ramp;
    g.fillRect(0, 0, RADIAL, RADIAL);
  });
}

class Pool {
  private readonly free: Sprite[] = [];
  private readonly used: Sprite[] = [];

  take(into: Container, texture: Texture, blendMode: BLEND_MODES = "normal"): Sprite {
    const sprite = this.free.pop() ?? new Sprite();
    this.used.push(sprite);
    sprite.texture = texture;
    sprite.anchor.set(0.5);
    sprite.tint = 0xffffff;
    sprite.alpha = 1;
    sprite.blendMode = blendMode;
    into.addChild(sprite);
    return sprite;
  }

  release() {
    for (const sprite of this.used) sprite.removeFromParent();
    this.free.push(...this.used.splice(0));
  }

  destroy() {
    for (const sprite of [...this.free, ...this.used]) sprite.destroy();
  }
}

const DROP_W = 3;
const DROP_H = 32;

function streak(): Texture {
  return bake(DROP_W, DROP_H, (g) => {
    const ramp = g.createLinearGradient(0, 0, 0, DROP_H);
    ramp.addColorStop(0, "rgba(255,255,255,0)");
    ramp.addColorStop(1, "rgba(255,255,255,1)");
    g.fillStyle = ramp;
    g.fillRect(1, 0, 1.4, DROP_H);
  });
}

export class PixiSky {
  private readonly sprites = new Pool();
  /** Its own pool: the drops are rotated, and a sprite handed on keeps its rotation. */
  private readonly drops = new Pool();
  private readonly puffs = new Pool();
  private readonly glow = radial([
    [0, 1],
    [1, 0],
  ]);
  /** Flat at its rim as well as its centre: a linear fall leaves a ring to the eye where it ends. */
  private readonly softGlow = radial(Array.from({ length: 9 }, (_, i): Stops[number] => [i / 8, 1 - (i / 8) ** 2 * (3 - i / 4)]));
  private readonly shadow = radial(SHADOW_STOPS);
  private readonly fog = radial([
    [0, 0.85],
    [0.5, 0.35],
    [1, 0],
  ]);
  private readonly streak = streak();
  private readonly feathers = new Map<number, Texture>();
  private readonly grades = new Map<string, { key: string; texture: Texture }>();
  private vignette: { key: string; texture: Texture } | undefined;
  private readonly veil = { layer: RenderTexture.create({ width: 1, height: 1, resolution: 1 }), root: new Container() };

  begin() {
    this.sprites.release();
    this.drops.release();
  }

  private veilOf(into: Container, veil: Veil, width: number, height: number) {
    const sprite = this.cover(this.sprites.take(into, Texture.WHITE), width, height);
    sprite.tint = hexOf(veil.rgb);
    sprite.alpha = veil.alpha;
  }

  rain(into: Container, item: Item<"rain">, width: number, height: number, dpr: number) {
    this.veilOf(into, item.veil, width, height);
    for (const { x, y, len, alpha } of item.drops) {
      const drop = this.drops.take(into, this.streak);
      drop.anchor.set(0.5, 1);
      drop.rotation = RAIN_SLANT;
      drop.tint = 0xdce8ff;
      drop.alpha = alpha;
      drop.position.set(x * dpr, y * dpr);
      drop.setSize(1.8 * dpr, len * dpr);
    }
  }

  fogOf(into: Container, item: Item<"fog">, width: number, height: number, dpr: number) {
    this.veilOf(into, item.veil, width, height);
    for (const { x, y, w, h, alpha } of item.banks) {
      const bank = this.sprites.take(into, this.fog);
      bank.alpha = alpha;
      bank.position.set(x * dpr, y * dpr);
      bank.setSize(w * dpr, h * dpr);
    }
  }

  cloudShadows(into: Container, { puffs }: Item<"cloud-shadows">, world: WorldTransform) {
    const tint = hexOf(SHADOW_INK);
    for (const { x, y, r, a } of puffs) {
      const sprite = this.sprites.take(into, this.shadow);
      sprite.tint = tint;
      sprite.alpha = a;
      sprite.position.set(world.e + x * world.scale, world.f + y * world.scale);
      sprite.setSize(2 * r * world.scale, 2 * r * SHADOW_SQUASH * world.scale);
    }
  }

  private light(into: Container, x: number, y: number, radius: number, squash: number, alpha: number, rgb: string, texture = this.glow) {
    const sprite = this.sprites.take(into, texture, "add");
    sprite.tint = hexOf(rgb);
    sprite.alpha = alpha;
    sprite.position.set(x, y);
    sprite.setSize(2 * radius, 2 * radius * squash);
  }

  glowOf(into: Container, item: Item<"glow">, dpr: number) {
    const [x, y] = [item.at[0] * dpr, item.at[1] * dpr];
    if (item.haze) this.light(into, x, y, item.haze.radius * dpr, item.squash, item.haze.alpha, item.rgb);
    this.light(into, x, y, item.radius * dpr, item.squash, item.alpha, item.rgb, item.soft ? this.softGlow : this.glow);
  }

  lamps(into: Container, item: Item<"lamps">, lamps: readonly number[], size: Size, dpr: number) {
    const rr = item.radius;
    for (let i = 0; i < lamps.length; i += 2) {
      const [x, y] = [lamps[i]!, lamps[i + 1]!];
      const [sx, sy] = [x / dpr, y / dpr];
      if (sx < -rr || sy < -rr || sx > size.width + rr || sy > size.height + rr) continue;
      this.light(into, x, y, rr * dpr, 1, item.alpha, item.rgb);
    }
  }

  desk(into: Container, item: Item<"desk">, dpr: number) {
    this.light(into, item.at[0] * dpr, item.at[1] * dpr, item.radius * dpr, 1, item.alpha, item.rgb);
  }

  gradeOf(into: Container, item: Item<"grade">, width: number, height: number) {
    const { top, bottom } = item.grade;
    const key = `${top}|${bottom}`;
    let held = this.grades.get(item.of);
    if (held?.key !== key) {
      held?.texture.destroy(true);
      held = {
        key,
        texture: bake(1, RADIAL, (g) => {
          const ramp = g.createLinearGradient(0, 0, 0, RADIAL);
          ramp.addColorStop(0, top);
          ramp.addColorStop(1, bottom);
          g.fillStyle = ramp;
          g.fillRect(0, 0, 1, RADIAL);
        }),
      };
      this.grades.set(item.of, held);
    }
    this.cover(this.sprites.take(into, held.texture), width, height);
  }

  /** Baked at half the view's size: a ramp this soft loses nothing to the upscale. */
  vignetteOf(into: Container, item: Item<"vignette">, size: Size, width: number, height: number) {
    const key = `${size.width}x${size.height}`;
    if (this.vignette?.key !== key) {
      this.vignette?.texture.destroy(true);
      const [w, h] = [Math.max(1, Math.ceil(size.width / 2)), Math.max(1, Math.ceil(size.height / 2))];
      this.vignette = {
        key,
        texture: bake(w, h, (g) => {
          g.scale(w / size.width, h / size.height);
          const [inner, outer] = vignetteRing(size);
          const rim = g.createRadialGradient(size.width / 2, size.height / 2, inner, size.width / 2, size.height / 2, outer);
          rim.addColorStop(0, `rgba(${VIGNETTE_INK},0)`);
          rim.addColorStop(1, `rgba(${VIGNETTE_INK},1)`);
          g.fillStyle = rim;
          g.fillRect(0, 0, size.width, size.height);
        }),
      };
    }
    this.cover(this.sprites.take(into, this.vignette.texture), width, height).alpha = item.alpha;
  }

  /** Rendered here, before the frame, so the layer's own pass stays out of the frame's. */
  clouds(into: Container, bodies: CloudBodies, world: readonly [number, number, number, number, number, number], size: Size, renderer: WebGLRenderer, width: number, height: number) {
    const { layer, root } = this.veil;
    const [w, h] = [Math.ceil(size.width), Math.ceil(size.height)];
    if (layer.width !== w || layer.height !== h) layer.resize(w, h, 1);
    this.puffs.release();
    root.setFromMatrix(new Matrix(...world));
    const lit = hex(bodies.lit);
    for (const puff of bodies.puffs) {
      const body = this.puffs.take(root, this.feather(puff.edge));
      body.tint = hex(puff.under);
      body.alpha = puff.a;
      body.position.set(puff.x, puff.y);
      body.setSize(2 * puff.r, 2 * puff.r * puff.flat);
      const cap = this.puffs.take(root, this.feather(CAP_FROM));
      cap.tint = lit;
      cap.alpha = puff.cap;
      cap.position.set(puff.x + puff.ox, puff.y + puff.oy * puff.flat);
      cap.setSize(2 * puff.r * CAP_REACH, 2 * puff.r * CAP_REACH * puff.flat);
    }
    renderer.render({ container: root, target: layer, clear: true, clearColor: [0, 0, 0, 0] });
    if (bodies.hue !== undefined) this.cover(this.sprites.take(into, layer, "color"), width, height).alpha = bodies.hue;
    this.cover(this.sprites.take(into, layer), width, height).alpha = bodies.cover;
  }

  private cover(sprite: Sprite, width: number, height: number): Sprite {
    sprite.position.set(width / 2, height / 2);
    sprite.setSize(width, height);
    return sprite;
  }

  private feather(from: number): Texture {
    const key = Math.round(from * FEATHER_STEP) / FEATHER_STEP;
    let texture = this.feathers.get(key);
    if (!texture) this.feathers.set(key, (texture = radial(featherStops(key))));
    return texture;
  }

  destroy() {
    this.sprites.destroy();
    this.drops.destroy();
    this.puffs.destroy();
    this.veil.root.destroy();
    this.veil.layer.destroy(true);
    for (const texture of [this.glow, this.softGlow, this.shadow, this.fog, this.streak, ...this.feathers.values(), ...[...this.grades.values()].map((g) => g.texture)]) texture.destroy(true);
    this.vignette?.texture.destroy(true);
  }
}
