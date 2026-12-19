import { drawButterfly, drawFlock } from "./ambient";
import type { Size } from "./camera";
import { drawCloudBodies, drawCloudShadows, type Sky } from "./clouds";
import { noise } from "./colors";
import type { Grade } from "./daylight";
import type { SkyItem, Slot } from "./sky";

type Ctx = CanvasRenderingContext2D;

export interface SkyPaint {
  size: Size;
  dpr: number;
  /** Device-pixel lamp positions the figures left while they were drawn, as x, y pairs. */
  lamps: readonly number[];
  clouds: Sky;
}

const STARS = Array.from({ length: 170 }, (_, i) => [noise(i * 3.1 + 1), noise(i * 7.7 + 2), 0.5 + noise(i * 1.3) * 1.3] as const);

/** The caller sets the transform the slot paints in. */
export function paintSky(ctx: Ctx, items: readonly SkyItem[], slot: Slot, paint: SkyPaint) {
  for (const item of items) if (item.slot === slot) paintItem(ctx, item, paint);
}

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

function paintItem(ctx: Ctx, item: SkyItem, { size, dpr, lamps, clouds }: SkyPaint) {
  switch (item.kind) {
    case "night": {
      ctx.fillStyle = "#0e130c";
      ctx.fillRect(0, 0, size.width, size.height);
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
    }
    case "cloud-shadows":
      return drawCloudShadows(ctx, item.puffs);
    case "flock":
      return drawFlock(ctx, item.flock);
    case "butterfly":
      return drawButterfly(ctx, item.butterfly);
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
    case "firefly":
      ctx.fillStyle = `rgba(230,255,150,${item.k})`;
      ctx.beginPath();
      ctx.arc(item.at[0], item.at[1], item.radius, 0, Math.PI * 2);
      ctx.fill();
      return;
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
      const rim = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.45, width / 2, height / 2, Math.max(width, height) * 0.78);
      rim.addColorStop(0, "rgba(10,6,3,0)");
      rim.addColorStop(1, `rgba(10,6,3,${item.alpha})`);
      ctx.fillStyle = rim;
      ctx.fillRect(0, 0, width, height);
      return;
    }
  }
}
