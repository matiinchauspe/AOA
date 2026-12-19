import type { CloudLayer } from "./clouds";
import type { GroundEngine } from "./engine";
import type { GroundBake } from "./ground";
import { onLayer, type Layer } from "./layers";
import { sceneList, type Frame, type Picks, type SceneState } from "./scenelist";
import { paintScene } from "./scenepaint";

export { LOD_ZOOM, type Labels, type Picks, type SceneState } from "./scenelist";
export { SIGN_INK } from "./scenepaint";

export interface View extends Frame {
  dpr: number;
  bake: GroundBake;
  clouds: CloudLayer;
  ground?: GroundEngine;
  layer?: Layer;
}

export function drawVillage(ctx: CanvasRenderingContext2D, village: Parameters<typeof sceneList>[0], state: SceneState, view: View): Picks {
  const list = sceneList(village, state, view, ctx);
  const { layer } = view;
  if (layer) {
    // The sky that paints over the whole canvas each frame may be filtered out, which would leave the last frame showing.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  }
  paintScene(ctx, layer ? { ...list, items: list.items.filter((item) => onLayer(item, layer)) } : list, view);
  return list.picks;
}
