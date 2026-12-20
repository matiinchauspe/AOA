const BUILDINGS = ["building", "weeds", "smoke", "forge", "lean-to"] as const;
const PROPS = ["prop", "lantern", "signpost", "gate", "owner-yard", "dust"] as const;
const AGENTS = ["apprentice"] as const;
const LABELS = ["marks", "workshop-plate", "plaque", "tag", "cluster", "caption"] as const;
const SKY = ["night", "shadows", "cloud-shadows", "flock", "butterfly", "tint", "grade", "clouds", "rain", "fog", "firefly", "glow", "lamps", "desk", "vignette"] as const;

/** What `?layer=` paints alone, so the parity check can hold one part of the scene to a reference at a time. */
export const LAYERS = {
  ground: ["ground", "path-wear"],
  buildings: BUILDINGS,
  props: PROPS,
  agents: AGENTS,
  labels: LABELS,
  sky: SKY,
  village: [...BUILDINGS, ...PROPS, ...AGENTS],
} as const satisfies Record<string, readonly string[]>;

export type Layer = keyof typeof LAYERS;

export const isLayer = (name: string): name is Layer => Object.hasOwn(LAYERS, name);

export const onLayer = (item: { kind: string }, layer: Layer): boolean => (LAYERS[layer] as readonly string[]).includes(item.kind);
