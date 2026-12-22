import { noise } from "./colors";
import type { Draw2D } from "./draw2d";
import { iso, type Pt } from "./iso";
import type { Gate } from "./layout";
import type { Prop } from "./props";
import { shade } from "./squarethings";
import { LINE, polys, SOFT } from "./inks";

/** The gate faces the camera: `u` pixels right of its middle, `v` up, `q` towards the viewer. */
export type Front = (u: number, v: number, q?: number) => Pt;

export const frontOf = (gate: Gate): Front => {
  const [x, y] = iso(gate.g.x, gate.g.y);
  return (u, v, q = 0) => [x + u, y + q / 2 - v];
};

/** Pixels from the gate's middle to each post. */
export const POST = 68;
/** Tiles of a spot `u` pixels along the gate's line and `q` pixels towards the viewer. */
export const tileOf = (gate: Gate, u: number, q = 0) => ({ x: gate.g.x + u / 64 + q / 64, y: gate.g.y - u / 64 + q / 64 });

/** Seen from its front corner, like the lamp posts; `r` is half its width. */
export function corner(ctx: Draw2D, p: Front, u: number, v0: number, r0: number, v1: number, r1: number, color: string, width = 0.9) {
  polys(ctx, [[p(u - r0, v0), p(u, v0, r0), p(u, v1, r1), p(u - r1, v1)]], shade(color, 1.02), LINE, width);
  polys(ctx, [[p(u, v0, r0), p(u + r0, v0), p(u + r1, v1), p(u, v1, r1)]], shade(color, 0.66), LINE, width);
  if (r1 > 0.5) polys(ctx, [[p(u - r1, v1), p(u, v1, r1), p(u + r1, v1), p(u, v1, -r1)]], shade(color, 1.22), LINE, width * 0.8);
}

export function pool(ctx: Draw2D, p: Front, u: number, rx: number, ry: number) {
  for (let k = 0; k < 6; k++) {
    const [x, y] = p(u + rx * 0.08, 0);
    ctx.beginPath();
    ctx.ellipse(x, y, rx * (1.3 - k * 0.1), ry * (1.3 - k * 0.1), 0, 0, Math.PI * 2);
    ctx.fillStyle = SOFT;
    ctx.fill();
  }
}

/** Blades of grass at a wall's foot, in pixels along it. */
export function footGrass(ctx: Draw2D, p: Front, u0: number, u1: number, seed: number, q = 3, step = 4) {
  const tones: Pt[][][] = [[], [], []];
  for (let u = u0, i = 0; u < u1; i++) {
    for (let k = 0; k < 4; k++) {
      const o = (k - 1.5) * 1.5 + noise(seed + i + k) - 0.5;
      const h = 3.6 + noise(seed + i * 2.3 + k * 1.7) * 4.6;
      tones[Math.floor(noise(seed + i * 3.7 + k * 5.3) * 3)]!.push([p(u + o - 0.8, -0.4, q), p(u + o + 0.8, -0.4, q), p(u + o * 1.7 + (noise(seed + k + i * 1.3) - 0.5) * 2, h, q)]);
    }
    u += step * (0.6 + noise(seed + i * 1.9) * 1.6);
  }
  ["#4a7a31", "#649a3d", "#88b656"].forEach((tone, i) => polys(ctx, tones[i]!, tone));
}

/** Nothing but the shadow of something drawn elsewhere. */
export function shadowOnly(gate: Gate, u: number, reach: number, half: number): Prop {
  const { x, y } = tileOf(gate, u);
  return { depth: x + y, draw: () => {}, cast: { kind: "blob", x, y, reach, half } };
}
