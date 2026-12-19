export const LAYERS = {
  ground: ["ground"],
} as const satisfies Record<string, readonly string[]>;

export type Layer = keyof typeof LAYERS;

export const isLayer = (name: string): name is Layer => Object.hasOwn(LAYERS, name);

export const onLayer = (item: { kind: string }, layer: Layer): boolean => (LAYERS[layer] as readonly string[]).includes(item.kind);
