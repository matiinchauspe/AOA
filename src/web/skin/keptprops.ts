import type { Prop } from "./props";

const built = new WeakMap<object, Prop[]>();

/** `name` must tell apart every owner on the map: a repeated `still` shows one owner's drawing for both. */
export function keptProps(owner: object, name: string, build: () => Prop[]): Prop[] {
  let props = built.get(owner);
  if (!props) built.set(owner, (props = build().map((prop, i) => ({ ...prop, still: prop.still ?? `${name}|${i}` }))));
  return props;
}
