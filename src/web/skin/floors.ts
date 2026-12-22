import type { Village } from "../../model/village";
import { campFloor } from "./campground";
import { byLayout } from "./layoutKey";
import { quarryFloors } from "./rockfloor";
import type { SurfaceOp } from "./surface";

/** Later floors lie over earlier ones. */
const FLOORS: readonly ((village: Village, lod: boolean) => SurfaceOp[])[] = [
  campFloor,
  quarryFloors,
];

const near = byLayout((village) => FLOORS.flatMap((floor) => floor(village, false)));
const far = byLayout((village) => FLOORS.flatMap((floor) => floor(village, true)));

/** The same array until the layout changes, so the engine keeps its geometry. */
export const floorOps = (village: Village, lod: boolean): readonly SurfaceOp[] => (lod ? far : near)(village);
