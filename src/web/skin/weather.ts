import { toScreen, type Camera, type Size } from "./camera";
import { noise } from "./colors";
import { iso } from "./iso";

export type Weather = "rain" | "fog";

/** `k` ramps 0 to 1 as a spell sets in and back as it lifts. */
export interface Spell {
  kind: Weather;
  k: number;
}

const SLOT_MS = 30 * 60_000;
const FADE_MS = 3 * 60_000;
const SPELL_ODDS = 1 / 16;

export const isWeather = (name: string | null): name is Weather => name === "rain" || name === "fog";

/** The dev override, like `?time=`. */
export function parseWeather(search: string): Weather | undefined {
  const raw = new URLSearchParams(search).get("weather");
  return isWeather(raw) ? raw : undefined;
}

/** Hashed on the slot number alone, so a project's state can never cause or cancel weather. */
function slotKind(slot: number): Weather | undefined {
  if (noise(slot * 0.731 + 0.17) >= SPELL_ODDS) return undefined;
  return noise(slot * 1.913 + 5.3) < 0.5 ? "rain" : "fog";
}

export function weatherAt(ms: number, forced?: Weather): Spell | undefined {
  if (forced) return { kind: forced, k: 1 };
  const slot = Math.floor(ms / SLOT_MS);
  const kind = slotKind(slot);
  if (!kind) return undefined;
  const into = ms - slot * SLOT_MS;
  // A neighbour of the same weather carries the spell across the seam, so only a real start or end ramps.
  const rises = slotKind(slot - 1) === kind ? 1 : into / FADE_MS;
  const lifts = slotKind(slot + 1) === kind ? 1 : (SLOT_MS - into) / FADE_MS;
  return { kind, k: Math.max(0, Math.min(1, rises, lifts)) };
}

export interface Drop {
  x: number;
  y: number;
  len: number;
  alpha: number;
}

const DROPS = 260;
export const RAIN_SLANT = 0.17;

/** CSS pixels. A fixed crowd fades with `k` rather than growing, so a starting spell never pops drops in. */
export function dropsAt(seconds: number, size: Size, k: number, night: number): Drop[] {
  const drops: Drop[] = [];
  for (let i = 0; i < DROPS; i++) {
    const speed = 0.8 + noise(i * 3.7) * 0.6;
    const fell = noise(i * 1.3 + 9) + seconds * speed * 0.55;
    // A new lap picks a new column, or each drop would trace the same line forever.
    const x = noise(i * 5.9 + Math.floor(fell) * 7.3) * (size.width + 200) - 100;
    const y = (fell % 1) * (size.height + 60) - 30;
    drops.push({ x: x - y * RAIN_SLANT, y, len: 22 + speed * 22, alpha: (0.3 + 0.3 * speed) * k * (1 - 0.35 * night) });
  }
  return drops;
}

export interface Bank {
  x: number;
  y: number;
  w: number;
  h: number;
  alpha: number;
}

const BANKS = 11;

/** Laid over the island, so panning carries them with the village. */
export function banksAt(seconds: number, camera: Camera, size: Size, radius: number, k: number, night: number): Bank[] {
  const banks: Bank[] = [];
  for (let i = 0; i < BANKS; i++) {
    const [px, py] = iso((noise(i * 4.1) * 2 - 1) * radius, (noise(i * 8.7 + 3) * 2 - 1) * radius);
    const [sx, sy] = toScreen(camera, [px, py], size);
    const drift = Math.sin(seconds * 0.12 + i * 1.9) * 80 * camera.zoom;
    const breath = 0.55 + 0.15 * Math.sin(seconds * 0.3 + i * 1.9);
    banks.push({ x: sx + drift, y: sy, w: 560 * camera.zoom, h: 230 * camera.zoom, alpha: breath * k * (1 - 0.45 * night) });
  }
  return banks;
}

/** A flat wash over the whole frame, so the sun goes out of the village. */
export interface Veil {
  rgb: string;
  alpha: number;
}

const mix = (day: readonly number[], dusk: readonly number[], night: number) => day.map((v, i) => Math.round(v + (dusk[i]! - v) * night)).join(",");

export function veilOf(kind: Weather, k: number, night: number): Veil {
  return kind === "rain"
    ? { rgb: mix([120, 135, 150], [24, 32, 60], night), alpha: 0.26 * k }
    : { rgb: mix([230, 236, 240], [40, 52, 90], night), alpha: 0.26 * k };
}
