import type { Market } from "../../model/pockets";
import { sheet, rig, knobs, type Sheet } from "./awning";
import { fp } from "./buildings";
import { hash } from "./colors";
import { drawFigure } from "./figure";
import { iso, type Pt } from "./iso";
import { keptProps } from "./keptprops";
import { lookOf } from "./look";
import { appleBasket, bolt, cabbage, cheese, contact, fish, heap, INK, lines, loaf, planked, pot, sack, slats, type Ctx } from "./marketkit";
import { earth } from "./marketfloor";
import { around, piece } from "./marketplan";
import { poseOf } from "./pose";
import type { Prop } from "./props";
import { shade } from "./squarethings";
import type { SurfaceOp } from "./surface";

/** Beside the market's middle, clear of the goods. */
const SELLER = { x: -1.58, y: 0.22 };

/** A trestle table under a cloth. Its goods come after. */
function table(ctx: Ctx, x: number, y: number, w: number, d: number, h: number, cloth?: string) {
  planked(ctx, x, y, 0, w, d, h, "#a4784a", 5);
  if (!cloth) return;
  fp(ctx, [iso(x, y, h), iso(x + w, y, h), iso(x + w, y + d, h), iso(x, y + d, h)], shade(cloth, 1.08), INK, 0.9);
  const hem = (at: (t: number, z: number) => Pt, tone: number) => fp(ctx, [at(0, h), at(1, h), ...Array.from({ length: 17 }, (_, i) => at(1 - i / 16, 4.6 + Math.sin((i / 16) * Math.PI * 6) * 0.7))], shade(cloth, tone), INK, 0.9);
  hem((t, z) => iso(x + w * t, y + d + 0.01, z), 0.95);
  hem((t, z) => iso(x + w + 0.01, y + d * t, z), 0.74);
  lines(ctx, [0.25, 0.5, 0.75].map((t) => [iso(x + w * t, y + d, h - 2), iso(x + w * t, y + d, 5)]), "rgba(40,22,10,.25)");
}

type Trade = (ctx: Ctx, x: number, y: number, w: number) => void;
/** Each fills the top of a table `w` wide and 0.5 deep at z 15. */
const bakery: Trade = (ctx, x, y, w) => {
  table(ctx, x, y, w, 0.5, 14, "#efe3c8");
  heap(x + 0.02, y, 15, w * 0.56, 0.48, 2, 3, (px, py, i) => loaf(ctx, px, py + 1, 1, 0.92 + (i % 3) * 0.08));
  const [cx, cy] = iso(x + w * 0.8, y + 0.17, 14);
  cheese(ctx, cx, cy, 7.4, 5);
  cheese(ctx, cx, cy - 5, 6.6, 4.6, "#d98a3a");
  const [dx, dy] = iso(x + w * 0.76, y + 0.42, 14);
  cheese(ctx, dx, dy, 6.4, 5, "#ecc659", true);
};
const fishmonger: Trade = (ctx, x, y, w) => {
  table(ctx, x, y, w, 0.5, 14, "#7fa6b8");
  fp(ctx, [iso(x + 0.04, y + 0.03, 16), iso(x + w - 0.04, y + 0.03, 16), iso(x + w - 0.04, y + 0.47, 16), iso(x + 0.04, y + 0.47, 16)], "#e6f0f2", INK, 0.9);
  const kinds = ["#8fb2c4", "#c9806a", "#7ea1b8", "#a7bcae"];
  heap(x + 0.04, y + 0.02, 16.6, w - 0.1, 0.46, 4, 2, (px, py, i) => fish(ctx, px, py, 16, 2.55, kinds[(i * 3) % 4]));
};
const draper: Trade = (ctx, x, y, w) => {
  table(ctx, x, y, w, 0.5, 13);
  ["#b8432f", "#3f7fae", "#e3a936", "#6c8f42", "#8a4f7d"].forEach((c, i) => bolt(ctx, x + 0.1 + i * ((w - 0.16) / 4.4), y - 0.02, 13, 0.52, 3.8, c));
  ["#e8ddc4", "#b8432f", "#3f7fae"].forEach((c, i) => bolt(ctx, x + 0.26 + i * ((w - 0.16) / 4.2), y - 0.02, 20, 0.5, 3.5, c));
};
const potter: Trade = (ctx, x, y, w) => {
  table(ctx, x, y, w, 0.5, 11, "#c9b98f");
  const glaze = ["#b8653c", "#4f7f8c", "#c9975a", "#8f4f38"];
  heap(x, y, 11, w, 0.46, 3, 2, (px, py, i) => pot(ctx, px, py + 1, 0.92 + (i % 2) * 0.12, glaze[(i * 3 + 1) % 4], i % 2 ? "#f0e0b8" : "#5a2f1c"));
};

const TRADES: readonly { goods: Trade; color: string; pale: string }[] = [
  { goods: bakery, color: "#c4422f", pale: "#f3e7cd" },
  { goods: fishmonger, color: "#3b78a6", pale: "#eef0e4" },
  { goods: draper, color: "#dba035", pale: "#f5ead0" },
  { goods: potter, color: "#5f8f4e", pale: "#f1ead2" },
];

function stalls(m: Market, turn: number): Prop[] {
  const { x, y } = m.at;
  const back = y - 1.08;
  const still = (n: string) => `market|${m.id}|${n}`;
  const spans = [[-1.7, 1.12, 50, 38], [-0.54, 1.1, 61, 48], [0.6, 1.12, 52, 39]] as const;
  const out = spans.map(([dx, w, zb, zf], i) => {
    const trade = TRADES[(turn + i) % TRADES.length]!;
    const s: Sheet = { x0: x + dx, x1: x + dx + w, yb: back - 0.04, yf: back + 0.86, zb, zf, sag: 3.4, dip: 4, stripes: 6 + (i % 2), color: trade.color, pale: trade.pale, valance: 6 };
    return piece({ x0: s.x0, y0: back, x1: s.x1, y1: back + 0.95 }, (ctx) => {
      contact(ctx, x + dx + w / 2, back + 0.5, 32, 15, 0.3);
      rig(ctx, s, "back");
      trade.goods(ctx, s.x0 + 0.1, back + 0.42, w - 0.2);
      rig(ctx, s, "front", i === 0 ? [-1] : i === 2 ? [1] : []);
      sheet(ctx, s);
      knobs(ctx, s);
    }, 1, 20, still(`stall${i}`));
  });
  const crop = { x: x - 0.24, y: y + 0.3 };
  const bags = { x: x - 0.92, y: y + 0.44 };
  const jars = { x: x + 1.1, y: y + 0.4 };
  return [
    ...out,
    piece(around(crop.x, crop.y, 0.34), (ctx) => {
      contact(ctx, crop.x, crop.y, 23, 11);
      slats(ctx, crop.x - 0.36, crop.y - 0.24, 0, 0.7, 0.48, 10);
      heap(crop.x - 0.34, crop.y - 0.22, 11, 0.66, 0.44, 3, 2, (px, py, i) => cabbage(ctx, px, py + 1.6, 5.4, i % 3 === 1 ? "#96699a" : "#7fae4a"));
    }, 0.4, 10, still("crop")),
    piece(around(bags.x, bags.y, 0.28), (ctx) => {
      contact(ctx, bags.x, bags.y, 19, 8);
      const [px, py] = iso(bags.x, bags.y);
      sack(ctx, px + 7, py - 5, 1);
      sack(ctx, px - 7, py + 1, 0.94, "#cdb482", "#e3c26a");
      sack(ctx, px + 8, py + 5, 0.88, "#d9c396", "#b8532f");
    }, 0.4, 10, still("bags")),
    piece(around(jars.x, jars.y, 0.3), (ctx) => {
      contact(ctx, jars.x, jars.y, 19, 8);
      const [px, py] = iso(jars.x, jars.y);
      pot(ctx, px + 8, py - 3, 1.35, "#a9583a");
      pot(ctx, px - 7, py - 1, 1.1, "#4f7f8c", "#f0e0b8");
      pot(ctx, px + 2, py + 6, 0.9, "#c9975a", "#5a2f1c");
    }, 0.4, 10, still("jars")),
    piece(around(x + 1.75, y + 0.05, 0.14), (ctx) => appleBasket(ctx, x + 1.72, y + 0.05), 0.2, 6, still("basket")),
  ];
}

/** `now` in ms, 0 with reduced motion. Only the seller reads it; the rest is built once per market. */
export function marketProps(markets: readonly Market[], now: number, shown: (m: Market) => boolean): Prop[] {
  const seconds = now / 1000;
  return markets.filter(shown).flatMap((m) => {
    const x = m.at.x + SELLER.x;
    const y = m.at.y + SELLER.y;
    const seller: Prop = {
      depth: x + y,
      draw: (ctx) => drawFigure(ctx, iso(x, y), { look: lookOf(`${m.id}-seller`), color: "#2f6fa8", pose: poseOf({ kind: "stand" }, seconds, 0, 0.3), dir: "front", clock: seconds }),
      foot: around(x, y, 0.2),
      cast: { kind: "blob", x, y, reach: 0.4, half: 8 },
      still: `market|${m.id}|seller|${now}`,
    };
    return [...keptProps(m, `market|${m.id}`, () => stalls(m, hash(m.id) % 4)), seller];
  });
}

export function marketFloor(m: Market, lod: boolean): SurfaceOp[] {
  const { x, y } = m.at;
  return earth({ c: { x: x + 0.05, y: y + 0.62 }, rx: 2.3, ry: 2.15, seed: x * 7 + y, bare: 1, straw: 60, way: { x: 0.2, y: 1 }, prints: 9 }, lod);
}
