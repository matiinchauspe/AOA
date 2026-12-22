import type { Village } from "../../model/village";
import { plotOf } from "./fieldplot";
import { plotFloor } from "./fields";
import { gateFloor } from "./gate";
import { gateOf } from "./layout";
import { byLayout } from "./layoutKey";
import type { SurfaceOp } from "./surface";
import { sceneryOf } from "./terrain";

/** Later floors lie over earlier ones. */
const FLOORS: readonly ((village: Village, lod: boolean) => SurfaceOp[])[] = [
  (village, lod) => (lod ? [] : gateFloor(gateOf(village))),
  (village, lod) => sceneryOf(village).flatMap((item, i) => (item.kind === "field" ? plotFloor(plotOf(item, i), lod) : [])),
];

const near = byLayout((village) => FLOORS.flatMap((floor) => floor(village, false)));
const far = byLayout((village) => FLOORS.flatMap((floor) => floor(village, true)));

/** The same array until the layout changes, so the engine keeps its geometry. */
export const floorOps = (village: Village, lod: boolean): readonly SurfaceOp[] => (lod ? far : near)(village);
