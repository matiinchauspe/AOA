// Each work camp is one patched canvas in its trade's colour, with its trade's tools.
import { sheet, rig, knobs, type Sheet } from "./awning";
import type { Camp, CampKind } from "./camps";
import { iso, type Pt } from "./iso";
import { keptProps } from "./keptprops";
import { contact } from "./marketkit";
import { deck, DECK, earth } from "./marketfloor";
import { piece, planCamp, setOut } from "./marketplan";
import type { Prop } from "./props";
import type { SurfaceOp } from "./surface";
import { boat, fishCrate, hideFrame, logPile, netRack, oreCart, orePile, pickRack, sawhorse, store, stump, target, trophy, type Item } from "./trades";

const CLOTH: Record<CampKind, string> = { lumber: "#7c8f54", mining: "#a9643f", dock: "#5486a0", post: "#c0934a" };
const ITEMS: Record<CampKind, readonly Item[]> = {
  lumber: [sawhorse, stump, logPile],
  mining: [oreCart, orePile, pickRack],
  dock: [boat, netRack, fishCrate],
  post: [hideFrame, target, trophy],
};

function shelterAndTools(camp: Camp, lift: number): Prop[] {
  const w = 1.14;
  const plan = planCamp(camp, w);
  const { x, y } = plan.shelter;
  const s: Sheet = { x0: x, x1: x + w, yb: y, yf: y + 0.86, zb: 47, zf: 30, sag: 4.4, dip: 5, stripes: 5, color: "#e2d2ab", pale: CLOTH[camp.kind], valance: 0, patch: 0.62 };
  return [
    piece({ x0: x, y0: y, x1: x + w, y1: y + 0.8 }, (ctx) => {
      ctx.save();
      ctx.translate(0, -lift);
      contact(ctx, x + w / 2, y + 0.45, 32, 15, 0.3);
      rig(ctx, s, "back");
      store(ctx, camp.kind, x + 0.16, y + 0.4);
      rig(ctx, s, "front", [-1]);
      sheet(ctx, s);
      knobs(ctx, s);
      ctx.restore();
    }, 0.8, 18),
    ...setOut(plan, ITEMS[camp.kind], lift),
  ];
}

export const workCampProps = (camps: Iterable<Camp>, seen: (p: Pt) => boolean): Prop[] =>
  [...camps].flatMap((camp) =>
    seen(iso(camp.at.x, camp.at.y)) ? keptProps(camp, `work|${camp.id}|${camp.at.x},${camp.at.y}`, () => shelterAndTools(camp, camp.kind === "dock" ? DECK : 0)) : [],
  );

export function workFloor({ at, face, kind, box }: Camp, lod: boolean): SurfaceOp[] {
  const ground = earth({ c: { x: at.x + face.x * 0.05, y: at.y + face.y * 0.05 }, rx: 1.62, ry: 1.36, seed: at.x * 5 + at.y, bare: 0.4, straw: kind === "mining" ? 6 : 18, way: face, prints: 3 }, lod);
  return kind === "dock" ? [...ground, ...deck(box, lod)] : ground;
}
