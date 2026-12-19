import { drawButterfly, drawFlock } from "./ambient";
import type { Size } from "./camera";
import { noise } from "./colors";
import type { Draw2D } from "./draw2d";
import type { SkyItem } from "./sky";

export const NIGHT = "#0e130c";
export const VIGNETTE_INK = "10,6,3";

export const vignetteRing = ({ width, height }: Size): [inner: number, outer: number] => [Math.min(width, height) * 0.45, Math.max(width, height) * 0.78];

const STARS = Array.from({ length: 170 }, (_, i) => [noise(i * 3.1 + 1), noise(i * 7.7 + 2), 0.5 + noise(i * 1.3) * 1.3] as const);

export type DrawnSky = Extract<SkyItem, { kind: "night" | "flock" | "butterfly" | "firefly" }>;

/** Only the night's stars and moon: its fill is the frame's clear colour. */
export function drawSkyItem(ctx: Draw2D, item: DrawnSky, size: Size) {
  switch (item.kind) {
    case "night":
      if (item.stars === undefined) return;
      ctx.fillStyle = "#fffbe8";
      for (const [x, y, r] of STARS) {
        ctx.globalAlpha = item.stars * 0.8;
        ctx.fillRect(x * size.width, y * size.height, r, r);
      }
      ctx.globalAlpha = item.stars;
      ctx.beginPath();
      ctx.arc(size.width * 0.86, size.height * 0.16, 17, 0, Math.PI * 2);
      ctx.fillStyle = "#efecdf";
      ctx.fill();
      ctx.globalAlpha = 1;
      return;
    case "flock":
      return drawFlock(ctx, item.flock);
    case "butterfly":
      return drawButterfly(ctx, item.butterfly);
    case "firefly":
      ctx.fillStyle = `rgba(230,255,150,${item.k})`;
      ctx.beginPath();
      ctx.arc(item.at[0], item.at[1], item.radius, 0, Math.PI * 2);
      ctx.fill();
      return;
  }
}
