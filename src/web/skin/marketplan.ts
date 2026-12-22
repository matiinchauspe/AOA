// Where a camp's pieces go so the side its workers drop on stays open.
import type { Camp } from "./camps";
import { iso } from "./iso";
import type { Foot, Prop } from "./props";
import type { Ctx } from "./marketkit";
import type { Item } from "./trades";

export const around = (x: number, y: number, r: number): Foot => ({ x0: x - r, y0: y - r, x1: x + r, y1: y + r });

export function piece(foot: Foot, draw: (ctx: Ctx) => void, reach = 0.4, half = 8, still?: string): Prop {
  const [x, y] = [(foot.x0 + foot.x1) / 2, (foot.y0 + foot.y1) / 2];
  return { depth: x + y, draw: (ctx) => {
    ctx.lineJoin = "round";
    draw(ctx);
    ctx.lineJoin = "miter";
  }, foot, cast: { kind: "blob", x, y, reach, half }, still };
}

/** A camp is two tiles wide: at full size its things would touch. */
const SMALL = 0.88;

export interface CampPlan {
  /** The shelter's near-left corner of the back edge, in tiles. */
  shelter: { x: number; y: number };
  /** Free places, the farthest from the drop first. */
  slots: { x: number; y: number }[];
}

/** The shelter keeps to the back edge; it slides to the right when the workers come from the left. */
export function planCamp({ at, face }: Camp, w: number): CampPlan {
  const right = face.x < -0.3 && face.y < 0.5;
  const toward = (p: { x: number; y: number }) => (p.x * face.x + p.y * face.y) / (Math.hypot(p.x, p.y) * (Math.hypot(face.x, face.y) || 1));
  const free = (p: { x: number; y: number }) => toward(p) < (p.y < 0 ? 0.3 : 0.7);
  // Workers behind the camp must show over it, so everything moves down to them.
  const down = face.y < -0.5 ? 1 : 0;
  const [left, near, side] = [{ x: -0.62, y: 0.5 + down * 0.1 }, { x: 0.68, y: 0.46 + down * 0.06 }, { x: right ? -0.74 : 0.74, y: -0.42 }];
  const spots = [left, near, side].filter(free);
  // One front corner is the workers': its thing moves in beside the other's.
  const beside = (free(left) ? [0.42, 0.12] : [-0.36, -0.06]).map((x) => ({ x, y: 0.56 })).find(free);
  if (beside && !(free(left) && free(near))) spots.push(beside);
  return {
    shelter: { x: right ? at.x + 1.06 - w : at.x - 1.06, y: at.y - 0.82 + down * 0.22 },
    slots: [...spots].sort((a, b) => toward(a) - toward(b)).slice(0, 3).map((p) => ({ x: at.x + p.x, y: at.y + p.y })),
  };
}

/** The camp's things on the free places, the trade's main piece first. `lift` stands them on a deck. */
export const setOut = (plan: CampPlan, items: readonly Item[], lift = 0): Prop[] =>
  items.slice(0, plan.slots.length).map((item, i) => {
    const { x, y } = plan.slots[i]!;
    return piece(around(x, y, 0.3), (ctx) => {
      const [px, py] = iso(x, y);
      ctx.save();
      ctx.translate(px, py - lift);
      ctx.scale(SMALL, SMALL);
      ctx.translate(-px, -py);
      item(ctx, x, y);
      ctx.restore();
    }, 0.5, 11);
  });
