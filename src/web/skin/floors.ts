import { marketsFor } from "../../model/pockets";
import type { Village } from "../../model/village";
import { campFloor } from "./campground";
import { campsOf } from "./camps";
import { plotOf } from "./fieldplot";
import { plotFloor } from "./fields";
import { gateFloor } from "./gate";
import { gateOf } from "./layout";
import { byLayout } from "./layoutKey";
import { marketFloor } from "./market";
import { quarryFloors } from "./rockfloor";
import type { SurfaceOp } from "./surface";
import { sceneryOf } from "./terrain";
import { workFloor } from "./workcamps";

/** Later floors lie over earlier ones. */
const FLOORS: readonly ((village: Village, lod: boolean) => SurfaceOp[])[] = [
  campFloor,
  quarryFloors,
  (village, lod) => (lod ? [] : gateFloor(gateOf(village))),
  (village, lod) => sceneryOf(village).flatMap((item, i) => (item.kind === "field" ? plotFloor(plotOf(item, i), lod) : [])),
  (village, lod) => marketsFor(village.world).flatMap((m) => marketFloor(m, lod)),
  (village, lod) => [...campsOf(village).values()].flatMap((camp) => workFloor(camp, lod)),
];

const near = byLayout((village) => FLOORS.flatMap((floor) => floor(village, false)));
const far = byLayout((village) => FLOORS.flatMap((floor) => floor(village, true)));

/** The same array until the layout changes, so the engine keeps its geometry. */
export const floorOps = (village: Village, lod: boolean): readonly SurfaceOp[] => (lod ? far : near)(village);
