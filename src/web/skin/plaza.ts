// The Town Square's furniture: what stands on the paving, and the little of it that moves.
import { ellipse, fp, OUTLINE } from "./buildings";
import type { Draw2D } from "./draw2d";
import { drawFigure } from "./figure";
import { iso, type Pt } from "./iso";
import { OVEN, SELLER_AT, STALL, WELL_AT } from "./layout";
import { lookOf } from "./look";
import { poseOf } from "./pose";
import type { Prop } from "./props";
import * as t from "./squarethings";

type Ctx = Draw2D;
type TilePt = { x: number; y: number };

export const FOUNTAIN_REACH = 1.1;
export { OVEN, SELLER_AT, STALL, WELL_AT };

/** The quality steps at which the moving water and the bunting go; the bunting's lantern glows drop at the same one. */
const WATER_STEP = 2;
const BUNTING_STEP = 4;

const STONE = "#a79d87";
const OVEN_AT = { x: OVEN.x + OVEN.w / 2, y: OVEN.y + OVEN.d / 2 };
const OVEN_LOOK = { body: "#c08a62", brick: "#8d4a34" };
/** The chimney's spot on the ground, where the wind that bends its smoke is read. */
export const OVEN_CHIMNEY = { x: OVEN_AT.x + 0.12, y: OVEN_AT.y - 0.2 };
/** Draw order of the smoke: just over the oven's own. */
export const OVEN_SMOKE_DEPTH = OVEN_AT.x + OVEN_AT.y + 0.9;

/** Top of the chimney, where the smoke leaves. */
export function ovenMouth(): Pt {
  return iso(OVEN_CHIMNEY.x, OVEN_CHIMNEY.y, 53);
}

/** Where the fire in the oven's mouth throws its light. */
export function ovenFire(): Pt {
  const [x, y] = iso(OVEN_AT.x, OVEN_AT.y);
  return [x - 10, y - 6];
}

/** The market's poles, clear of the roads and the standing rows. */
const POLES: readonly TilePt[] = [{ x: 3.2, y: -3.4 }, { x: 4.12, y: -1.3 }, { x: -2.6, y: 0.6 }];
const POLE_H = 62;
export const BOARD_AT = { x: -2.65, y: 2.95 };

/** The fire's arch and the board's panels, in world pixels: what no rope may hang across. */
export const KEPT_IN_SIGHT = (() => {
  const [x, y] = iso(OVEN_AT.x, OVEN_AT.y);
  const [left, top] = iso(BOARD_AT.x, BOARD_AT.y + 0.05, 39);
  const [right, bottom] = iso(BOARD_AT.x + 1, BOARD_AT.y + 0.05, 14);
  return { ovenMouth: { x0: x - 22, y0: y - 24, x1: x + 2, y1: y }, noticeBoard: { x0: left, y0: top, x1: right, y1: bottom } };
})();

const PILLAR_TOP: Pt = [0, -73];
export const ROPE_SAG = 13;
/** Each rope runs from a pole's head to the top of the fountain's pillar, in world pixels. */
export const ROPES: readonly (readonly [Pt, Pt])[] = POLES.map((p) => [iso(p.x, p.y, POLE_H - 2), PILLAR_TOP]);

const box = (x: number, y: number, rx: number, ry = rx) => ({ x0: x - rx, y0: y - ry, x1: x + rx, y1: y + ry });
/** A rope shares its pole's footprint, as the fountain's parts share the basin's: one thing on the ground. */
const POLE_FEET = POLES.map((p) => box(p.x, p.y, 0.12));

function standing(at: TilePt, foot: ReturnType<typeof box>, reach: number, half: number, draw: (ctx: Ctx) => void): Prop {
  return { depth: at.x + at.y, draw, foot, still: `square|${at.x},${at.y}`, cast: { kind: "blob", x: at.x, y: at.y, reach, half } };
}

const cask = (x: number, y: number) => standing({ x, y }, box(x, y, 0.2), 0.45, 8, (ctx) => t.cask(ctx, x, y));
const basket = (x: number, y: number, fruit: string) => standing({ x, y }, box(x, y, 0.17), 0.3, 6, (ctx) => t.basket(ctx, x, y, fruit));

/** Still stone and moving water are separate props, so the water drops without taking the basin with it. */
function fountain(now: number): Prop[] {
  const foot = box(0, 0, FOUNTAIN_REACH);
  const part = (i: number, draw: (ctx: Ctx) => void): Prop => ({ depth: 0.3 + i * 0.001, draw, foot });
  const water = (i: number, draw: (ctx: Ctx) => void): Prop => ({ ...part(i, draw), drop: WATER_STEP, still: `square|water${i}|${now}` });
  return [
    { ...part(0, (ctx) => {
      t.basin(ctx, 0, 0, 43, 16, STONE, 4);
      for (const [mx, my, r] of [[-34, 3, 5], [-29, 8, 4], [20, 13, 5], [27, 10, 3.4]] as const) ellipse(ctx, mx, my, r, r * 0.5, "rgba(96,132,58,.85)");
    }), still: "square|basin", cast: { kind: "blob", x: 0, y: 0, reach: 1.3, half: 42 } },
    water(1, (ctx) => t.ripples(ctx, 0, -13.5, 12, 33, now)),
    { ...part(2, (ctx) => {
      t.drum(ctx, 0, -11, { r0: 13, r1: 13, z0: 0, z1: 6, color: t.shade(STONE, 0.92), sides: 2 });
      t.drum(ctx, 0, -11, { r0: 10, r1: 9, z0: 6, z1: 42, color: STONE, sides: 2, courses: 5, blocks: 4 });
      t.drum(ctx, 0, -11, { r0: 13, r1: 13, z0: 42, z1: 46, color: t.shade(STONE, 1.06), sides: 2 });
      fp(ctx, [[-13, -57], [0, -50.5], [0, -74]], t.shade(STONE, 1.08), OUTLINE);
      fp(ctx, [[0, -50.5], [13, -57], [0, -74]], t.shade(STONE, 0.76), OUTLINE);
      ellipse(ctx, 0, -75, 3.2, 3.2, "#d8a63c");
      for (const s of [-1, 1]) {
        ellipse(ctx, s * 5.5, -34, 4, 4.4, t.shade(STONE, 0.7));
        ellipse(ctx, s * 5.5, -34.5, 3, 3.4, "#c39a4a");
        ellipse(ctx, s * 5.8, -33, 1.2, 1.4, "#2a2018");
      }
    }), still: "square|pillar" },
    water(3, (ctx) => {
      for (const s of [-1, 1]) t.spout(ctx, [s * 6, -32], [s * 20, -8], 2, 3.4, now, s);
    }),
  ];
}

/**
 * Everything that stands or moves on the square. `now` is in ms and 0 under reduced motion.
 * The fountain's basin comes first: it is the one prop that stands where the roads meet.
 */
export function plazaProps(now: number): Prop[] {
  const seconds = now / 1000;
  const seller = (ctx: Ctx) => drawFigure(ctx, iso(SELLER_AT.x, SELLER_AT.y), { look: lookOf("market-seller"), color: "#b5651d", pose: poseOf({ kind: "stand" }, seconds, 0, 0.3), dir: "front", clock: seconds });
  return [
    ...fountain(now),
    standing(WELL_AT, box(WELL_AT.x, WELL_AT.y, 0.55), 0.9, 16, (ctx) => t.well(ctx, WELL_AT.x, WELL_AT.y, "#a19a86")),
    { ...standing(OVEN_AT, box(OVEN_AT.x, OVEN_AT.y, 0.62), 0.9, 20, (ctx) => t.domeOven(ctx, OVEN_AT.x, OVEN_AT.y, OVEN_LOOK)), depth: OVEN_AT.x + OVEN_AT.y + 0.4 },
    {
      depth: STALL.x + STALL.y + STALL.d,
      still: "square|stall",
      draw: (ctx) => t.marketStall(ctx, STALL.x, STALL.y, STALL.w, STALL.d, { stripe: "#d99a2f", pale: "#f6ecd6" }),
      foot: { x0: STALL.x - 0.1, y0: STALL.y - 0.1, x1: STALL.x + STALL.w + 0.1, y1: STALL.y + STALL.d + 0.1 },
      cast: { kind: "blob", x: STALL.x + STALL.w / 2, y: STALL.y + STALL.d / 2, reach: 1, half: 24 },
    },
    { ...standing(SELLER_AT, box(SELLER_AT.x, SELLER_AT.y, 0.25, 0.14), 0.6, 8, seller), still: `square|seller|${now}` },
    ...POLES.map((p, i) => standing(p, POLE_FEET[i]!, 1.1, 5, (ctx) => t.pole(ctx, p.x, p.y, POLE_H))),
    ...ROPES.map(([from, to], i): Prop => ({
      depth: Math.max(0.31, POLES[i]!.x + POLES[i]!.y + 0.01),
      draw: (ctx) => t.bunting(ctx, from, to, ROPE_SAG, now, i * 2),
      foot: POLE_FEET[i]!,
      drop: BUNTING_STEP,
      still: `square|rope${i}|${now}`,
    })),
    standing(BOARD_AT, { x0: BOARD_AT.x - 0.1, y0: BOARD_AT.y - 0.15, x1: BOARD_AT.x + 1.1, y1: BOARD_AT.y + 0.2 }, 0.7, 14, (ctx) => t.noticeBoard(ctx, BOARD_AT.x, BOARD_AT.y)),
    cask(4.16, -0.8),
    cask(4.2, -0.4),
    basket(2.75, 0.68, "#d8472f"),
    basket(3.1, 0.5, "#e9a13a"),
    basket(3.46, 0.3, "#7fa83c"),
    cask(0.35, -3.55),
    basket(0.62, -3.15, "#d8b06a"),
    standing({ x: -0.6, y: 3.3 }, box(-0.6, 3.3, 0.58, 0.2), 0.4, 12, (ctx) => t.seat(ctx, -0.6, 3.3, false)),
    cask(-2.55, -1.5),
  ];
}

const FIRE = "255,176,92";
const LAMP = "255,206,128";

/** The square's own light at `night` 0..1: lit ropes, the fire, the stall, and lamps under the water. */
export function squareGlows(night: number): { at: Pt; radius: number; alpha: number; rgb: string; squash: number }[] {
  const glow = (at: Pt, radius: number, alpha: number, rgb = FIRE, squash = 1) => ({ at, radius, alpha: alpha * night, rgb, squash });
  const pooled = (x: number, y: number, radius: number, alpha: number) => glow(iso(x, y), radius, alpha, FIRE, 0.5);
  const lantern = (at: Pt, radius: number, halo: number, core: number) => [glow(at, radius, halo), glow(at, core, 0.95, LAMP)];
  return [
    pooled(0, 0, 215, 0.3),
    pooled(1.5, 1.5, 120, 0.26),
    pooled(OVEN_AT.x - 0.1, OVEN_AT.y + 1, 60, 0.45),
    pooled(STALL.x + 0.4, STALL.y + 1.3, 70, 0.45),
    ...lantern(iso(STALL.x + STALL.w / 2, STALL.y + STALL.d + 0.1, 34), 46, 0.42, 9),
    // The basin is the one cool light, so the warm ones read warmer.
    glow([0, -11], 50, 0.5, "120,214,240", 0.5),
    ...ROPES.flatMap(([from, to]) => t.ropeLanterns(from, to, ROPE_SAG).flatMap((at) => lantern(at, 24, 0.5, 6))),
    ...POLES.map((p) => pooled(p.x * 0.6, p.y * 0.6, 80, 0.26)),
  ];
}
