import type { Size } from "./camera";
import type { Draw2D } from "./draw2d";
import { isLayer, LAYERS, onLayer, type Layer } from "./layers";
import type { SceneItem, Space, WorldItem } from "./scenelist";

export function layerOf(search: string): Layer | undefined {
  const name = new URLSearchParams(search).get("layer");
  return name !== null && isLayer(name) ? name : undefined;
}

export type GroundItem = Extract<WorldItem, { kind: "ground" }>;

/** In device pixels. */
export interface WorldTransform {
  scale: number;
  e: number;
  f: number;
}

export const baseOf = (space: Space, world: WorldTransform, dpr: number): WorldTransform => (space === "world" ? world : { scale: dpr, e: 0, f: 0 });

/** What stands on the ground, depth-sorted: Pixi paints it as one run, since its order is what makes a wall hide a dwarf. */
export type Standing = Extract<WorldItem, { kind: (typeof LAYERS.village)[number] }>;

export const isStanding = (item: SceneItem): item is Standing => !("slot" in item) && onLayer(item, "village");

/** Painted in screen pixels, not ground ones, so the world's zoom never scales them. */
export type Label = Extract<WorldItem, { kind: (typeof LAYERS.labels)[number] }>;

export const isLabel = (item: SceneItem): item is Label => !("slot" in item) && onLayer(item, "labels");

export const NATIVE = ["ground", "shadows", "cloud-shadows", "tint", "grade", "clouds", "rain", "fog", "glow", "lamps", "desk", "vignette"] as const;

export type Native = Extract<SceneItem, { kind: (typeof NATIVE)[number] }>;
export type Drawn = Exclude<SceneItem, Native>;

export const isNative = (item: SceneItem): item is Native => (NATIVE as readonly string[]).includes(item.kind);

/** Radians about a point in the item's own space. */
export interface Turn {
  x: number;
  y: number;
  angle: number;
}

export interface Part {
  key: string;
  draw: (ctx: Draw2D) => void;
  turn?: Turn;
  late?: boolean;
}

export interface PaintFrame {
  /** The scene list, already filtered to a layer where one is asked for. */
  items: readonly SceneItem[];
  world: WorldTransform;
  dpr: number;
  /** In CSS pixels; `width` and `height` are the canvas's device pixels. */
  size: Size;
  width: number;
  height: number;
  /** Undefined while the bake's context is lost. */
  terrain: { canvas: HTMLCanvasElement; version: number } | undefined;
  /** World to CSS pixels, which the cloud bodies are placed in. */
  clouds: readonly [number, number, number, number, number, number];
  /** Device-pixel x, y pairs the figures push while `draw` paints them, before the lamps item reads them. */
  lamps: readonly number[];
  draw: (ctx: Draw2D, item: Drawn) => void;
  keyOf?: (item: Drawn) => string | undefined;
  /** The parts an item is kept as, where some of it moves and the rest does not. They replace `draw` and `keyOf`. */
  partsOf?: (item: Drawn) => readonly Part[] | undefined;
}

export interface WorldEngine {
  /** Undefined while the WebGL context is lost: the caller keeps the last frame it showed. */
  paintFrame(frame: PaintFrame): CanvasImageSource | undefined;
  destroy(): void;
}
