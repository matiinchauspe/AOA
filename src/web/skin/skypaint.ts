import { drawButterfly, drawFlock } from "./ambient";
import type { Size } from "./camera";
import { drawCloudBodies, drawCloudShadows, type Sky } from "./clouds";
import { noise } from "./colors";
import type { Grade } from "./daylight";
import type { Draw2D } from "./draw2d";
import type { SkyItem } from "./sky";

type Ctx = CanvasRenderingContext2D;

export interface SkyPaint {
  size: Size;
  dpr: number;
  /** Device-pixel lamp positions the figures left while they were drawn, as x, y pairs. */
  lamps: readonly number[];
  clouds: Sky;
}

export const NIGHT = "#0e130c";
export const VIGNETTE_INK = "10,6,3";

export const vignetteRing = ({ width, height }: Size): [inner: number, outer: number] => [Math.min(width, height) * 0.45, Math.max(width, height) * 0.78];

const STARS = Array.from({ length: 170 }, (_, i) => [noise(i * 3.1 + 1), noise(i * 7.7 + 2), 0.5 + noise(i * 1.3) * 1.3] as const);

function grade(ctx: Ctx, size: Size, { top, bottom }: Grade) {
  const g = ctx.createLinearGradient(0, 0, 0, size.height);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size.width, size.height);
}

function fill(ctx: Ctx, rr: number, alpha: number, rgb: string) {
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rr);
  g.addColorStop(0, `rgba(${rgb},${alpha})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(-rr, -rr, rr * 2, rr * 2);
}

export type DrawnSky = Extract<SkyItem, { kind: "night" | "flock" | "butterfly" | "firefly" }>;

/** The sky's vector parts, which both engines paint through a 2D context; the night's fill is not one of them. */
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

/** The caller sets the transform the item's slot paints in. */
export function paintSkyItem(ctx: Ctx, item: SkyItem, { size, dpr, lamps, clouds }: SkyPaint) {
  switch (item.kind) {
    case "night":
      ctx.fillStyle = NIGHT;
      ctx.fillRect(0, 0, size.width, size.height);
      return drawSkyItem(ctx, item, size);
    case "cloud-shadows":
      return drawCloudShadows(ctx, item.puffs);
    case "flock":
    case "butterfly":
    case "firefly":
      return drawSkyItem(ctx, item, size);
    case "tint":
      ctx.globalCompositeOperation = "multiply";
      ctx.fillStyle = item.color;
      ctx.fillRect(0, 0, size.width, size.height);
      ctx.globalCompositeOperation = "source-over";
      return;
    case "grade":
      return grade(ctx, size, item.grade);
    case "clouds":
      return drawCloudBodies(ctx, clouds, item.bodies);
    case "glow":
      ctx.globalCompositeOperation = "screen";
      ctx.save();
      ctx.translate(item.at[0], item.at[1]);
      ctx.scale(1, item.squash);
      if (item.haze) fill(ctx, item.haze.radius, item.haze.alpha, item.rgb);
      fill(ctx, item.radius, item.alpha, item.rgb);
      ctx.restore();
      ctx.globalCompositeOperation = "source-over";
      return;
    case "lamps": {
      const rr = item.radius;
      ctx.globalCompositeOperation = "screen";
      for (let i = 0; i < lamps.length; i += 2) {
        const sx = lamps[i]! / dpr;
        const sy = lamps[i + 1]! / dpr;
        if (sx < -rr || sy < -rr || sx > size.width + rr || sy > size.height + rr) continue;
        ctx.save();
        ctx.translate(sx, sy);
        fill(ctx, rr, item.alpha, item.rgb);
        ctx.restore();
      }
      ctx.globalCompositeOperation = "source-over";
      return;
    }
    case "desk": {
      const [sx, sy] = item.at;
      const rr = item.radius;
      ctx.globalCompositeOperation = "screen";
      const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, rr);
      g.addColorStop(0, `rgba(${item.rgb},${item.alpha})`);
      g.addColorStop(1, `rgba(${item.rgb},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(sx - rr, sy - rr, rr * 2, rr * 2);
      ctx.globalCompositeOperation = "source-over";
      return;
    }
    case "vignette": {
      const { width, height } = size;
      const [inner, outer] = vignetteRing(size);
      const rim = ctx.createRadialGradient(width / 2, height / 2, inner, width / 2, height / 2, outer);
      rim.addColorStop(0, `rgba(${VIGNETTE_INK},0)`);
      rim.addColorStop(1, `rgba(${VIGNETTE_INK},${item.alpha})`);
      ctx.fillStyle = rim;
      ctx.fillRect(0, 0, width, height);
      return;
    }
  }
}
