import type { CloudLayer } from "./clouds";
import type { GroundBake } from "./ground";
import { sceneList, type Frame, type Picks, type SceneState } from "./scenelist";
import { paintScene } from "./scenepaint";

export { LOD_ZOOM, type Labels, type Picks, type SceneState } from "./scenelist";
export { SIGN_INK } from "./scenepaint";

export interface View extends Frame {
  dpr: number;
  bake: GroundBake;
  clouds: CloudLayer;
}

export function drawVillage(ctx: CanvasRenderingContext2D, village: Parameters<typeof sceneList>[0], state: SceneState, view: View): Picks {
  const list = sceneList(village, state, view, ctx);
  paintScene(ctx, list, view);
  return list.picks;
}
