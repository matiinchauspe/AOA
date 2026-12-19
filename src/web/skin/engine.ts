import { isLayer, type Layer } from "./layers";
import type { WorldItem } from "./scenelist";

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

export interface GroundEngine {
  /**
   * `terrain` is undefined while the bake's context is lost. Returns undefined when this engine
   * cannot paint the frame, so the caller paints the ground with Canvas instead.
   */
  paint(item: GroundItem, terrain: { canvas: HTMLCanvasElement; version: number } | undefined, world: WorldTransform, width: number, height: number): CanvasImageSource | undefined;
  destroy(): void;
}
