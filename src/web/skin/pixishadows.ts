import { BlurFilter, Container, Graphics, RenderTexture, Sprite, type WebGLRenderer } from "pixi.js";
import type { WorldTransform } from "./engine";
import type { WorldItem } from "./scenelist";
import { shadowShapes } from "./shadows";

type Shadows = Extract<WorldItem, { kind: "shadows" }>;

/** A quarter per side: the blur touches a sixteenth of the pixels, and the upscale softens the edge. */
export const MASK_SCALE = 0.25;
/** In iso pixels, so a shadow's edge is as soft at the fit zoom as up close. */
export const SOFTNESS = 5;
const INK = 0x1c260e;
/** The blur spreads a shadow's ink past its outline, so the core is laid darker than the sun's strength to keep its weight. */
const DEPTH = 1.55;

/** Same outlines, same mask: a still village tessellates nothing. */
export function sameShapes(a: readonly number[][], b: readonly number[][]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const [p, q] = [a[i]!, b[i]!];
    if (p.length !== q.length) return false;
    for (let j = 0; j < p.length; j++) if (p[j] !== q[j]) return false;
  }
  return true;
}

/** One white shape, so overlaps never darken, and a blur on a small mask, so the edge costs no full-size pass. */
export class PixiShadows {
  private readonly root = new Container();
  private readonly shapes = new Graphics();
  private readonly blur = new BlurFilter({ quality: 3 });
  private readonly mask = RenderTexture.create({ width: 1, height: 1, resolution: 1 });
  private readonly sprite = new Sprite(this.mask);
  private drawn: number[][] = [];

  constructor() {
    this.root.addChild(this.shapes);
    this.root.filters = [this.blur];
    this.sprite.tint = INK;
  }

  paint(into: Container, { sun, casters }: Shadows, world: WorldTransform, renderer: WebGLRenderer, width: number, height: number) {
    const outlines = shadowShapes(casters, sun).map((poly) => poly.flat());
    if (!sameShapes(outlines, this.drawn)) {
      this.shapes.clear();
      for (const poly of outlines) this.shapes.poly(poly);
      this.shapes.fill(0xffffff);
      this.drawn = outlines;
    }
    const [w, h] = [Math.max(1, Math.ceil(width * MASK_SCALE)), Math.max(1, Math.ceil(height * MASK_SCALE))];
    if (this.mask.width !== w || this.mask.height !== h) this.mask.resize(w, h, 1);
    this.root.scale.set(world.scale * MASK_SCALE);
    this.root.position.set(world.e * MASK_SCALE, world.f * MASK_SCALE);
    this.blur.strength = SOFTNESS * world.scale * MASK_SCALE;
    renderer.render({ container: this.root, target: this.mask, clear: true, clearColor: [0, 0, 0, 0] });
    this.sprite.alpha = Math.min(1, sun.strength * DEPTH);
    this.sprite.setSize(width, height);
    into.addChild(this.sprite);
  }

  destroy() {
    this.sprite.destroy();
    this.root.destroy({ children: true });
    this.mask.destroy(true);
  }
}
