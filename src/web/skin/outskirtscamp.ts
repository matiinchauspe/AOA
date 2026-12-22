import { ellipse, fp, OUTLINE } from "./buildings";
import { add, backpack, chopping, CONTACT, flames, hearthBack, hearthFront, line, logPile, rock, roll, type Ctx } from "./campkit";
import { RIDGE, ridgeLamp, ridgeOutline, ridgeTent } from "./camptent";
import { iso, type Pt } from "./iso";
import { keptProps } from "./keptprops";
import type { Prop } from "./props";
import type { Caster } from "./shadows";
import type { LightSource } from "./sky";

interface TilePt {
  x: number;
  y: number;
}

/** Tiles from the camp's middle; the agents' column runs between the tent and the fire. */
const FIRE = { x: 2.1, y: -1.15, r: 18, size: 1.05 };
export const fireAt = (o: TilePt): TilePt => ({ x: o.x + FIRE.x, y: o.y + FIRE.y });

type Box = readonly [x0: number, y0: number, x1: number, y1: number];
interface Thing {
  /** Tiles from the camp's middle: the ground it covers. */
  box: Box;
  draw(ctx: Ctx, o: TilePt): void;
  /** Its height in px, for the sun. */
  tall: number;
  round?: boolean;
}

const around = (x: number, y: number, r: number): Box => [x - r, y - r, x + r, y + r];
const at = (o: TilePt, x: number, y: number, z = 0): Pt => iso(o.x + x, o.y + y, z);

function kettle(ctx: Ctx, p: Pt) {
  rock(ctx, p, 8, 21, "#b3a894");
  const c = add(p, 0, -10);
  fp(ctx, [add(c, 5, 0), add(c, 11, -5), add(c, 10, -7), add(c, 4, -3)], "#8f5a30", OUTLINE);
  ellipse(ctx, c[0], c[1], 6.6, 5.4, "#7a4a28");
  ellipse(ctx, c[0], c[1] - 0.4, 6, 4.8, "#b8733a");
  ellipse(ctx, c[0] - 2, c[1] - 1.6, 2, 1.6, "#e2a868");
  ellipse(ctx, c[0], c[1] - 5, 3, 1.3, "#8f5a30");
  ellipse(ctx, c[0], c[1] - 6.6, 1.2, 1.1, "#3a2617");
  line(ctx, Array.from({ length: 9 }, (_, i): Pt => add(c, -5.5 * Math.cos((i / 8) * Math.PI), -3 - 9 * Math.sin((i / 8) * Math.PI))), "#3a2617", 1.3);
}

const LOG = { color: "#80593a", cap: "#dcb57c", kind: "log" } as const;
const seatLog = (x: number, y: number, long: number, axis: "x" | "y"): Thing => ({
  box: axis === "x" ? [x - long / 2, y - 0.16, x + long / 2, y + 0.16] : [x - 0.16, y - long / 2, x + 0.16, y + long / 2],
  tall: 13,
  draw: (ctx, o) => {
    fp(ctx, axis === "x" ? [at(o, x - long / 2, y + 0.24), at(o, x + long / 2 + 0.05, y + 0.24), at(o, x + long / 2 + 0.12, y - 0.1), at(o, x - long / 2, y - 0.1)] : [at(o, x - 0.1, y + long / 2 + 0.1), at(o, x + 0.28, y + long / 2), at(o, x + 0.28, y - long / 2), at(o, x - 0.1, y - long / 2)], CONTACT);
    roll(ctx, { x: o.x + x, y: o.y + y, z: 6.8, long, r: 7, axis, ...LOG });
  },
});

const TENT: Thing = { box: [RIDGE.x0, RIDGE.y0, RIDGE.x1, RIDGE.y1], tall: 46, draw: ridgeTent };

const THINGS: readonly Thing[] = [
  TENT,
  seatLog(1.55, -2.35, 1.25, "x"),
  seatLog(3.3, -1.2, 1.15, "y"),
  { box: around(2.45, 0.02, 0.18), tall: 14, round: true, draw: (ctx, o) => kettle(ctx, at(o, 2.45, 0.02)) },
  { box: [-1.8, 2.85, -0.95, 3.45], tall: 20, draw: (ctx, o) => logPile(ctx, o.x - 1.35, o.y + 3.15) },
  { box: around(-0.35, 2.75, 0.24), tall: 16, round: true, draw: (ctx, o) => chopping(ctx, o.x - 0.35, o.y + 2.75) },
  { box: around(0.72, -2.3, 0.22), tall: 26, round: true, draw: (ctx, o) => backpack(ctx, o.x + 0.72, o.y - 2.3) },
];

/** The ground each standing thing covers, where no grass grows. */
export const campBare = (o: TilePt) => THINGS.map(({ box: [x0, y0, x1, y1] }) => ({ x0: o.x + x0, y0: o.y + y0, x1: o.x + x1, y1: o.y + y1 }));

function propOf({ box: [x0, y0, x1, y1], tall, round, draw }: Thing, o: TilePt): Prop {
  const [w, d] = [x1 - x0, y1 - y0];
  const reach = tall / 40;
  const cast: Caster = round ? { kind: "blob", x: o.x + (x0 + x1) / 2, y: o.y + (y0 + y1) / 2, reach, half: w * 20 } : { kind: "box", x: o.x + x0, y: o.y + y0, w, d, reach };
  return { depth: o.x + o.y + (x0 + x1 + y0 + y1) / 2, draw: (ctx) => draw(ctx, o), foot: { x0: o.x + x0, y0: o.y + y0, x1: o.x + x1, y1: o.y + y1 }, cast };
}

/** The hearth is two props so the flames stand among its stones. */
function hearth(o: TilePt, by: number, draw: (ctx: Ctx, c: Pt, r: number) => void): Prop {
  const f = fireAt(o);
  return { depth: f.x + f.y + by, draw: (ctx) => draw(ctx, iso(f.x, f.y), FIRE.r), foot: { x0: f.x - 0.42, y0: f.y - 0.42, x1: f.x + 0.42, y1: f.y + 0.42 } };
}

/** `now` is 0 with reduced motion, which holds the flames still. */
export function campProps(o: TilePt, now: number): Prop[] {
  const key = `camp|${o.x},${o.y}`;
  const f = fireAt(o);
  const kept = keptProps(o, key, () => [...THINGS.map((thing) => propOf(thing, o)), hearth(o, -0.02, hearthBack), hearth(o, 0.02, hearthFront)]);
  return [...kept, { depth: f.x + f.y, draw: (ctx) => flames(ctx, iso(f.x, f.y), FIRE.size, now), still: now ? undefined : `${key}|flames` }];
}

/** The fire and the tent's lantern, at full night; the sky dims them by the hour. */
export function campLights(o: TilePt, now: number): LightSource[] {
  const f = fireAt(o);
  const beat = 1 + Math.sin(now / 130) * 0.04 + Math.sin(now / 47) * 0.025;
  const lamp = ridgeLamp(o);
  const light = (at: Pt, radius: number, alpha: number, rgb: string, rest?: Partial<LightSource>): LightSource => ({ kind: "campfire", at, radius, alpha, rgb, haze: false, soft: true, ...rest });
  return [
    light(iso(f.x, f.y), 150 * beat, 0.34, "255,150,70", { squash: 0.52, soft: undefined }),
    light(iso(f.x, f.y, 14), 62 * beat, 0.3, "255,150,70"),
    light(iso(f.x, f.y, 7), 21 * FIRE.size * beat, 0.42, "255,170,80"),
    light(iso(f.x, f.y, 17 * FIRE.size), 13 * FIRE.size * beat, 0.3, "255,170,90"),
    light(lamp, 38, 0.42, "255,180,95"),
    light(lamp, 9, 0.7, "255,220,150"),
  ];
}

/** Where the fire's smoke leaves it, and the tile whose wind bends it. */
export function campSmoke(o: TilePt): { mouth: Pt; tile: Pt; depth: number } {
  const f = fireAt(o);
  return { mouth: iso(f.x, f.y, 26), tile: [f.x, f.y], depth: f.x + f.y + 0.1 };
}

/** What a click on the camp hits, in world pixels: a convex outline round the tent. */
export const campOutline = (o: TilePt): Pt[] => ridgeOutline(o);
