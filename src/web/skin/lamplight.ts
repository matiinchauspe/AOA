import { iso, type Pt } from "./iso";
import { headsOf } from "./lamppost";
import type { Post } from "./layout";

export const HALO = 2.2;

/** One additive light of a lamp post, in world pixels. */
export interface LampGlow {
  of: "pool" | "head";
  at: Pt;
  radius: number;
  alpha: number;
  rgb: string;
  /** Height over width. */
  squash: number;
  /** Fades out with no visible rim, for a small bright light on dark ground. */
  soft?: true;
}

/** A pool on the ground, a halo round the lanterns and a core inside each glass, so the light reads as coming from the lamp. */
export function lampGlows(post: Post, night: number): LampGlow[] {
  const [x, y] = iso(post.x, post.y);
  const heads = headsOf(post);
  const mid = heads.reduce((sum, h) => sum + h.u, 0) / heads.length;
  const high = heads.reduce((sum, h) => sum + h.v, 0) / heads.length + 6;
  const grand = post.kind !== undefined;
  return [
    { of: "pool", at: [x + mid, y + 6], radius: grand ? 74 : 60, alpha: 0.24 * night, rgb: "255,176,96", squash: 0.42 },
    { of: "head", at: [x + mid, y - high], radius: grand ? 50 : 44, alpha: 0.24 * night, rgb: "255,184,100", squash: 1 },
    ...heads.map((h): LampGlow => ({ of: "head", at: [x + h.u, y - h.v - 5 * h.s], radius: 18 * h.s, alpha: 0.58 * night, rgb: "255,214,140", squash: 1, soft: true })),
  ];
}

/**
 * Lantern pools stack with the `add` blend, so this sums them the same way. Head glows are excluded:
 * they are drawn in the air above the lamp, not on the ground.
 */
export function groundLightAt(posts: readonly Post[], at: { x: number; y: number }, night: number): number {
  const [gx, gy] = iso(at.x, at.y);
  let light = 0;
  for (const post of posts) {
    for (const { of, at: [px, py], radius, alpha, squash } of lampGlows(post, night)) {
      if (of === "pool") light += alpha * Math.max(0, 1 - Math.hypot(gx - px, (gy - py) / squash) / radius);
    }
  }
  return Math.min(1, light);
}
