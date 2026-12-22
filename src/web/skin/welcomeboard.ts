import { BRAND } from "../../i18n";
import type { Draw2D } from "./draw2d";
import { dots, lines, polys } from "./inks";
import type { Pt } from "./iso";
import { BOARD_FONTS, boardSize, type Labels } from "./scenelist";

export const SIGN_INK = {
  boardTop: "#6e3527",
  boardBottom: "#5d2c21",
  title: "#ffe9b8",
  subtitle: "#f8e3bd",
  counts: "#f8e3bd",
  countsBg: "#5f3a20",
};

const WOOD = "#a1713f";
const LIT = "#dcb272";
const EDGE = "#2a150c";
const HANG = "#4a3220";
const HOVER = "#f5c45e";

/** Its corners stay inside the box: clicks use the box. */
/** Its corners stay inside the box: clicks use the box. */
function plate(x: number, y: number, w: number, h: number): Pt[] {
  const c = 6;
  return [[x + c, y], [x + w - c, y], [x + w - c, y + 2.4], [x + w - 2.4, y + c], [x + w, y + c], [x + w, y + h - c], [x + w - 2.4, y + h - c], [x + w - c, y + h - 2.4], [x + w - c, y + h], [x + c, y + h], [x + c, y + h - 2.4], [x + 2.4, y + h - c], [x, y + h - c], [x, y + c], [x + 2.4, y + c], [x + c, y + 2.4]];
}

const inset = (x: number, y: number, w: number, h: number, by: number): Pt[] => [[x + by, y + by], [x + w - by, y + by], [x + w - by, y + h - by], [x + by, y + h - by]];

/** In screen pixels, over the beam at `at`, inside the boxes `boardSize` gives. */
export function drawWelcomeBoard(ctx: Draw2D, at: Pt, labels: Labels, scale: number, hover: boolean) {
  ctx.save();
  ctx.translate(at[0], at[1]);
  ctx.scale(scale, scale);
  const { tw, w, h, cw, y, y2 } = boardSize(ctx, labels);
  const x = -w / 2;
  const hangers: Pt[][] = [...[-40, 40].map((u): Pt[] => [[u, y - 5], [u, y + 2]]), ...[-1, 1].map((s): Pt[] => [[s * (cw / 2 - 12), y + h - 1], [s * (cw / 2 - 12), y2 + 1]])];
  lines(ctx, hangers, EDGE, 3.4);
  lines(ctx, hangers, HANG, 1.8);
  polys(ctx, [plate(x, y, w, h).map(([a, b]): Pt => [a + 1.5, b + 2.5]), plate(-cw / 2, y2, cw, 18).map(([a, b]): Pt => [a + 1.2, b + 2])], "rgba(0,0,0,.3)");

  const edge = hover ? HOVER : EDGE;
  polys(ctx, [plate(x, y, w, h)], WOOD, edge, hover ? 2.4 : 1.5);
  lines(ctx, [[[x + 7, y + 1.5], [x + w - 7, y + 1.5]]], LIT, 1.2);
  polys(ctx, [inset(x, y, w, h, 4)], SIGN_INK.boardTop, EDGE, 1);
  polys(ctx, [[[x + 4.5, y + h * 0.6], [x + w - 4.5, y + h * 0.6], [x + w - 4.5, y + h - 4.5], [x + 4.5, y + h - 4.5]]], SIGN_INK.boardBottom);
  lines(ctx, [inset(x, y, w, h, 6.2).concat([[x + 6.2, y + 6.2]])], "rgba(220,178,114,.55)", 0.8);
  const nails = (r: number) => [-1, 1].flatMap((s) => [y + 5.4, y + h - 5.4].map((v) => [s * (w / 2 - 5.4), v, r, r] as const));
  dots(ctx, nails(2.3), EDGE);
  dots(ctx, nails(1.5), LIT);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = BOARD_FONTS.title;
  ctx.fillStyle = "rgba(0,0,0,.35)";
  ctx.fillText(BRAND, 6, y + 19);
  ctx.fillStyle = SIGN_INK.title;
  ctx.fillText(BRAND, 6, y + 18);
  const mx = -tw / 2 - 5.5;
  polys(ctx, [[[-5, -4.4], [5.4, -4.4], [5.2, -2.4], [2, -0.8], [2, 1.8], [4.2, 3], [4.2, 5], [-4.2, 5], [-4.2, 3], [-2, 1.8], [-2, -0.6], [-4, -1.8]].map(([u, v]): Pt => [mx + u!, y + 19 + v!])], LIT);
  ctx.font = BOARD_FONTS.subtitle;
  ctx.fillStyle = SIGN_INK.subtitle;
  ctx.fillText(labels.subtitle, 0, y + 35);

  polys(ctx, [plate(-cw / 2, y2, cw, 18)], WOOD, edge, 1.3);
  polys(ctx, [inset(-cw / 2, y2, cw, 18, 2.2)], SIGN_INK.countsBg, EDGE, 0.7);
  ctx.font = BOARD_FONTS.counts;
  ctx.fillStyle = SIGN_INK.counts;
  ctx.fillText(labels.counts, 0, y2 + 9.5);
  ctx.restore();
}
