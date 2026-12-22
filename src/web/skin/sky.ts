import { butterfliesAt, fireflyAt, flocksAt, type Ambient, type Butterfly, type ButterflySeen, type FlockSeen } from "./ambient";
import { toScreen, type Camera, type Size } from "./camera";
import { cloudBodiesAt, cloudShadowsAt, type CloudBodies, type ShadowPuff } from "./clouds";
import { dayGrade, lanternsLit, nightFinish, vignetteAt, type Grade, type Light } from "./daylight";
import { iso, type Pt } from "./iso";
import { HALO, lamplight } from "./lamplight";
import { squareGlows } from "./plaza";
import { banksAt, dropsAt, veilOf, type Bank, type Drop, type Spell, type Veil } from "./weather";

/** 1 small moving things and weather, 2 water, 3 clouds and vignette, 4 ambient lights, 5 sun shadows. */
export type Step = 1 | 2 | 3 | 4 | 5;

export type Role = { role: "information" } | { role: "decoration"; step: Step };

export const drawnAt = (item: Role, taken: number): boolean => item.role === "information" || item.step > taken;

/** `air` paints in world coordinates, `screen` in CSS pixels. */
export type Slot = "sky" | "ground" | "air" | "screen";

export type LightKind = "window" | "door" | "oven" | "mine" | "forge" | "hearth" | "station";

/** Lit only while an agent is there, so they tell where the agents are. */
const TELLING: ReadonlySet<GlowOf> = new Set<GlowOf>(["window", "door", "station"]);

/** In world pixels; whether it shows tonight is the list's call. */
export interface LightSource {
  kind: LightKind;
  at: Pt;
  radius: number;
  haze?: false;
  alpha?: number;
  rgb?: string;
  squash?: number;
}

/** `k` is how open the roof is. */
export interface DeskScreen {
  at: Pt;
  rgb: string;
  k: number;
}

export type GlowOf = LightKind | "firefly" | "pool" | "head" | "square";

type Paint =
  | { kind: "night"; slot: "sky"; stars?: number }
  | { kind: "cloud-shadows"; slot: "ground"; puffs: ShadowPuff[] }
  | { kind: "flock"; slot: "air"; flock: FlockSeen }
  | { kind: "butterfly"; slot: "air"; butterfly: ButterflySeen }
  | { kind: "tint"; slot: "screen"; color: string }
  | { kind: "grade"; slot: "screen"; of: "day" | "night"; grade: Grade }
  | { kind: "clouds"; slot: "screen"; bodies: CloudBodies }
  | { kind: "rain"; slot: "screen"; veil: Veil; drops: Drop[] }
  | { kind: "fog"; slot: "screen"; veil: Veil; banks: Bank[] }
  | { kind: "firefly"; slot: "screen"; at: Pt; radius: number; k: number }
  | { kind: "glow"; slot: "screen"; of: GlowOf; at: Pt; radius: number; alpha: number; rgb: string; squash: number; haze?: { radius: number; alpha: number } }
  | { kind: "lamps"; slot: "screen"; radius: number; alpha: number; rgb: string }
  | { kind: "desk"; slot: "screen"; at: Pt; radius: number; alpha: number; rgb: string }
  | { kind: "vignette"; slot: "screen"; alpha: number };

export type SkyItem = Paint & Role;

export interface SkyInput {
  light: Light;
  size: Size;
  camera: Camera;
  seconds: number;
  radius: number;
  lod: boolean;
  visible: (p: Pt) => boolean;
  ambient: Pick<Ambient, "clouds" | "flocks" | "fireflies">;
  butterflies: readonly Butterfly[];
  posts: readonly { x: number; y: number }[];
  lights: readonly LightSource[];
  desks: readonly DeskScreen[];
  /** The clock's, never the village's: weather means nothing about the projects. */
  weather?: Spell;
}

const INFORMATION = { role: "information" } as const;
const drop = (step: Step) => ({ role: "decoration", step }) as const;

export function skyList(input: SkyInput): SkyItem[] {
  const { light, size, camera, seconds, radius, lod, visible } = input;
  const zoom = camera.zoom;
  const n = light.night;
  const asScreen = (p: Pt) => toScreen(camera, p, size);
  const items: SkyItem[] = [];

  items.push({ kind: "night", slot: "sky", stars: n < 0.25 ? undefined : Math.min(1, (n - 0.25) / 0.5), ...INFORMATION });

  const shadows = cloudShadowsAt(input.ambient.clouds, seconds, radius, light, lod, visible);
  if (shadows.length > 0) items.push({ kind: "cloud-shadows", slot: "ground", puffs: shadows, ...drop(3) });

  if (!lod) {
    for (const flock of flocksAt(input.ambient.flocks, seconds, radius, n, visible)) items.push({ kind: "flock", slot: "air", flock, ...drop(1) });
    for (const butterfly of butterfliesAt(input.butterflies, seconds, n, visible)) items.push({ kind: "butterfly", slot: "air", butterfly, ...drop(1) });
  }

  if (light.tint !== "#ffffff") items.push({ kind: "tint", slot: "screen", color: light.tint, ...INFORMATION });
  const day = dayGrade(n);
  // Under the clouds: they were tuned against an ungraded day.
  if (day) items.push({ kind: "grade", slot: "screen", of: "day", grade: day, ...INFORMATION });
  // Clouds sit above the village's dusk haze, lit straight by the low sun: under the tint they turn to smoke.
  const bodies = cloudBodiesAt(input.ambient.clouds, seconds, radius, light, zoom, visible);
  if (bodies) items.push({ kind: "clouds", slot: "screen", bodies, ...drop(3) });
  const { weather } = input;
  if (weather?.kind === "rain") items.push({ kind: "rain", slot: "screen", veil: veilOf("rain", weather.k, n), drops: dropsAt(seconds, size, weather.k, n), ...drop(1) });
  if (weather?.kind === "fog") items.push({ kind: "fog", slot: "screen", veil: veilOf("fog", weather.k, n), banks: banksAt(seconds, camera, size, radius, weather.k, n), ...drop(1) });
  const finish = nightFinish(n);
  if (finish) items.push({ kind: "grade", slot: "screen", of: "night", grade: finish, ...INFORMATION });

  if (lanternsLit(light)) {
    const bugs = lod ? [] : input.ambient.fireflies.map((f) => fireflyAt(f, seconds)).filter((f) => f.k >= 0.25 && visible(iso(f.x, f.y, f.z)));
    for (const f of bugs) items.push({ kind: "firefly", slot: "screen", at: asScreen(iso(f.x, f.y, f.z)), radius: Math.max(1, 1.4 * zoom), k: f.k, ...drop(1) });
    const spot = (of: GlowOf, at: Pt, r: number, alpha: number, rgb: string, squash = 1, hazes = false) => {
      const [sx, sy] = asScreen(at);
      const haze = finish && hazes ? alpha * finish.halo : 0;
      const rr = r * zoom;
      const reach = haze > 0 ? rr * HALO : rr;
      if (sx < -reach || sy < -reach * squash || sx > size.width + reach || sy > size.height + reach * squash) return;
      const role = TELLING.has(of) ? INFORMATION : drop(of === "firefly" ? 1 : 4);
      items.push({ kind: "glow", slot: "screen", of, at: [sx, sy], radius: rr, alpha, rgb, squash, haze: haze > 0 ? { radius: reach, alpha: haze } : undefined, ...role });
    };
    for (const { kind, at, radius: r, haze, alpha, rgb, squash } of input.lights) spot(kind, at, r, (alpha ?? 0.34) * n, rgb ?? "255,190,100", squash ?? 1, haze ?? true);
    for (const f of bugs) spot("firefly", iso(f.x, f.y, f.z), 12, 0.5 * f.k * n, "200,255,120");
    items.push({ kind: "lamps", slot: "screen", radius: 14 * zoom, alpha: 0.55 * n, rgb: "255,205,120", ...drop(4) });
    const { pool, head } = lamplight(n);
    // A lantern hazes from its ground pool only: hazing its head too washes the dense square out at close zoom.
    for (const post of input.posts) {
      spot("pool", iso(post.x, post.y), pool.radius, pool.alpha, "255,170,90", pool.squash, true);
      spot("head", iso(post.x, post.y, head.z), head.radius, head.alpha, "255,190,110");
    }
    for (const g of squareGlows(n)) spot("square", g.at, g.radius, g.alpha, g.rgb, g.squash);
  }

  if (input.desks.length > 0) {
    const strength = 0.35 * (0.5 + n * 0.6);
    const rr = 24 * zoom;
    for (const { at, rgb, k } of input.desks) items.push({ kind: "desk", slot: "screen", at: asScreen(at), radius: rr, alpha: Math.min(1, strength * k), rgb, ...INFORMATION });
  }

  items.push({ kind: "vignette", slot: "screen", alpha: vignetteAt(n), ...drop(3) });
  return items;
}
