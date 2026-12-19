import type { Draw2D } from "./draw2d";
import { isLayer, LAYERS, onLayer, type Layer } from "./layers";
import type { SceneItem, WorldItem } from "./scenelist";

export type Engine = "canvas" | "pixi";

export function engineOf(search: string): Engine {
  return new URLSearchParams(search).get("engine") === "pixi" ? "pixi" : "canvas";
}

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

/** What stands on the ground, depth-sorted: Pixi paints it as one run, since its order is what makes a wall hide a dwarf. */
export type Standing = Extract<WorldItem, { kind: (typeof LAYERS.village)[number] }>;

export const isStanding = (item: SceneItem): item is Standing => !("slot" in item) && onLayer(item, "village");

/** Painted in screen pixels, not ground ones, so the world's zoom never scales them. */
export type Label = Extract<WorldItem, { kind: (typeof LAYERS.labels)[number] }>;

export const isLabel = (item: SceneItem): item is Label => !("slot" in item) && onLayer(item, "labels");

/** A paint returns undefined when the engine cannot, and the caller falls back to Canvas. */
export interface WorldEngine {
  /** `terrain` is undefined while the bake's context is lost. */
  paintGround(item: GroundItem, terrain: { canvas: HTMLCanvasElement; version: number } | undefined, world: WorldTransform, width: number, height: number): CanvasImageSource | undefined;
  /** `draw` is the same painter Canvas runs, handed this engine's stand-in for a 2D context. */
  paintItems<T extends Standing | Label>(items: readonly T[], draw: (ctx: Draw2D, item: T) => void, world: WorldTransform, width: number, height: number): CanvasImageSource | undefined;
  destroy(): void;
}
