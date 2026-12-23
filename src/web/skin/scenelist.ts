import { BRAND } from "../../i18n";
import { badgesOf, tagOf, waitingByProject } from "../../model/plates";
import type { Tag } from "../../model/plates";
import type { ContextTrack } from "../../model/contextbar";
import type { SessionState } from "../../model/sessionstate";
import { contextBarOf, stateOf } from "../../model/states";
import type { Plates } from "../usePlates";
import type { Apprentice, Tier, Village, Workshop } from "../../model/village";
import { campsOf, withCamps } from "./camps";
import { campLights, campOutline, campProps, campSmoke } from "./outskirtscamp";
import { carryFor, type Carry } from "./carry";
import { gameProps, mineLights, siteProps } from "./siteprops";
import { fireflySites, keepOffOf, nearestGame, piersOf, sitesOf, spotAt, type Site } from "./sites";
import { ambientPlan, butterfliesOf, critterProps, pierProps, type Ambient } from "./ambient";
import { buildingDepth, buildingHit, colorOf, doorGlow, FINE_ZOOM, ROOF_LIFT, screenGlows, silhouetteOf, windowGlows, type BuildingLook, type Inside } from "./buildings";
import { toScreen, type Camera, type Cover, type Size } from "./camera";
import { hash, TRIBELESS } from "./colors";
import { coverOf } from "../../model/weeds";
import { lanternsLit, type Light, type Sun } from "./daylight";
import { DESKS, screenOf } from "./desks";
import { FORGE_CHIMNEYS, forgeDepth, forgeGlows, forgeHits, forgeSilhouette, hearthGlows, leanToDepth, plaqueAt, plaqueBox, plaqueDepth, plaquePills, stationGlows, type ForgeLook, type Station } from "./forge";
import { groundFrame, type GroundFrame } from "./ground";
import { iso, TH, TW, type Pt } from "./iso";
import { gateScene } from "./gate";
import { fieldProps } from "./fields";
import {
  footprintOf,
  FORGE_BODY,
  forgeMembers,
  gateOf,
  type Footprint,
  type Post,
  islandBounds,
  islandRadius,
  leanToAt,
  styleFor,
  type Style,
  SQUARE_HALF,
  OUTSKIRTS_HALF,
  apprenticeSpots,
} from "./layout";
import type { BuildingHit, PersonHit, Picked, PlateHit } from "./pick";
import { marketsFor } from "../../model/pockets";
import { centerOf } from "../../model/gathering";
import { clusterPlates, placeOf, type Clustered, type PlateSpot } from "./clusters";
import type { Figure } from "./figure";
import { lookOf, phaseOf } from "./look";
import { modeOf, poseOf, type Dir } from "./pose";
import { arrange, RANK, type Box, type Plate } from "./declutter";
import { edgeArrows, type Arrow, type Insets, type Target } from "./edge";
import { clusterBox, tagBox, workshopBox, type Measure, type WorkshopSign } from "./plates";
import { marketProps } from "./market";
import { workCampProps } from "./workcamps";
import { railProps } from "./crossingpaint";
import { riverOf } from "./crossings";
import { riverReedsOf } from "./paintriver";
import { reedsOf, type Reed } from "./paintwater";
import { riverFlowOf, type FlowStretch } from "./riverflow";
import { forgeProps, sceneryProp, yardProps, type Foot, type Prop, type Scenery } from "./props";
import { groundFeatures, postsOf, signpostsOf, type Spot } from "./roads";
import { layoutKey } from "./layoutKey";
import { OVEN_CHIMNEY, OVEN_SMOKE_DEPTH, ovenFire, ovenMouth, plazaProps } from "./plaza";
import { chimneyMouth, plumeOf, smokePuffs, type Plan, type Plume } from "./smoke";
import type { Caster } from "./shadows";
import { markScale, waveAt, type Mark, type Occluder } from "./marks";
import { ownerOf, type Owner } from "./owner";
import { dustPuffs, type Dust } from "./dust";
import { groundTexture, sceneryOf, treesOf, type GroundTexture, type Tree } from "./terrain";
import { gustAt, leanAt, SWAY, WIND_ZOOM } from "./wind";
import { gaitAt, walkAt, walkHeading, type Walk } from "./walks";
import type { Spell } from "./weather";
import { wornPaths, type WornPath } from "./wear";
import { drawnAt, skyList, type DeskScreen, type LightSource, type Role, type SkyItem } from "./sky";

/** The dense reeds are redrawn only when this much time has passed; between, Pixi keeps their last drawing. */
const REED_STEP = 0.15;
const CURRENT_STEP = 1 / 30;

export interface Labels {
  square: string;
  forge: string;
  market: string;
  outskirts: string;
  subtitle: string;
  counts: string;
  grove: string;
  quarry: string;
  gold: string;
  lake: string;
  hunting: string;
  road: string;
  tiers: Record<Tier, string>;
}

export interface SceneState {
  open: ReadonlyMap<string, number>;
  hover?: string;
  selected?: string;
  owned?: readonly string[];
  /** Only this map draws an apprentice walking out, since the village has dropped it. */
  walks?: ReadonlyMap<string, Walk>;
  /** Settled by the canvas when the village arrived, so a state flip between messages never teleports an apprentice. */
  spots?: ReadonlyMap<string, Spot>;
  plates?: Plates;
  grown?: ReadonlyMap<string, number>;
  now?: number;
  still?: boolean;
  hoverEntrance?: boolean;
}

export interface Frame {
  size: Size;
  camera: Camera;
  light: Light;
  weather?: Spell;
  labels: Labels;
  shown?: number;
  insets?: Insets;
  cover?: Cover;
  step?: number;
}

export interface Picks {
  people: PersonHit[];
  buildings: BuildingHit[];
  arrows: Arrow[];
  plates: PlateHit[];
  entrance?: Box;
  camp?: Pt[];
}

export type Space = "world" | "screen";

type World<T> = T & { space: "world" };
type Screen<T> = T & { space: "screen" };

export type Plaque = Screen<{ kind: "plaque"; stations: Station[]; title: string; at: Pt }>;
export type PlateItem =
  | Screen<{ kind: "workshop-plate"; sign: WorkshopSign; at: Pt }>
  | Plaque
  | Screen<{ kind: "tag"; tag: Tag; track?: ContextTrack; color: string; waiting: boolean; at: Pt }>
  | Screen<{ kind: "cluster"; label: string; colors: string[]; at: Pt }>;

type Paint =
  | World<{ kind: "ground"; key: string; frame: GroundFrame; radius: number; drawn: number; village: Village; fields: Scenery[]; texture: GroundTexture; lod: boolean; trees: boolean }>
  | World<{ kind: "path-wear"; paths: WornPath[]; lod: boolean }>
  | World<{ kind: "wind"; tree: Tree; lean: number }>
  | World<{ kind: "reeds"; reeds: readonly Reed[]; seconds?: number }>
  | World<{ kind: "current"; flow: FlowStretch; seconds: number; night: number }>
  | World<{ kind: "lake-life"; sites: Site[]; seconds: number; night: number; visible: (p: Pt) => boolean }>
  | World<{ kind: "shadows"; sun: Sun; casters: Caster[] }>
  | World<{ kind: "lantern"; at: Post; lit: boolean }>
  | World<{ kind: "signpost"; at: Spot }>
  | World<{ kind: "owner-yard"; owner: Owner }>
  | World<{ kind: "building"; workshop: Workshop; look: BuildingLook; scaffold?: { f: Footprint; age: number } }>
  | World<{ kind: "weeds"; project: string; f: Footprint; style: Style; seed: number; cover: number; open: number; lod: boolean }>
  | World<{ kind: "dust"; puffs: Dust[] }>
  | World<{ kind: "smoke" } & Plan>
  | World<{ kind: "prop"; prop: Prop }>
  | World<{ kind: "forge"; crew: Workshop[]; look: ForgeLook }>
  | World<{ kind: "lean-to"; at: { x: number; y: number }; hot: boolean; seconds: number; open: number }>
  | World<{ kind: "apprentice"; at: Pt; figure: Omit<Figure, "glows">; far: boolean; pulse?: number }>
  | Screen<{ kind: "marks"; marks: Mark[]; occluders: Occluder[]; scale: number }>
  | Screen<{ kind: "owner-line"; from: Pt; to: Pt; color: string; seconds: number }>
  | Screen<{ kind: "board"; at: Pt; labels: Labels; scale: number; hover: boolean }>
  | Screen<{ kind: "caption"; text: string; at: Pt }>
  | PlateItem
  | Screen<{ kind: "rising"; text: string; at: Pt; age: number }>
  | Screen<{ kind: "arrow"; arrow: Arrow; now: number; still: boolean }>;

export type WorldItem = Paint & Role;
export type SceneItem = SkyItem | WorldItem;

/** In paint order: the painter only paints it. */
export interface SceneList {
  items: SceneItem[];
  picks: Picks;
}

export function spaceOf(item: SceneItem): Space {
  if ("space" in item) return item.space;
  return item.slot === "ground" || item.slot === "air" ? "world" : "screen";
}

export const LOD_ZOOM = 0.3;
const DETAIL_ZOOM = 0.7;

const FORGE_CROWD = "\u0000forge";

const INFORMATION = { role: "information" } as const;

/** Rounded, so a village that grew no further gives the painter the same item and it keeps what it drew. */
const COVER_STEP = 0.05;
const coverStep = (cover: number) => Math.round(cover / COVER_STEP) * COVER_STEP;

const yardKeyOf = (w: Workshop) => `${w.project}|${w.plot.x}|${w.plot.y}|${w.tier}|${w.building}`;

const butterflies = new WeakMap<Village, ReturnType<typeof butterfliesOf>>();

let scenery: { key: string; plan: Scenery[]; ambient: Ambient; keepOff: ReturnType<typeof keepOffOf>; yards: Map<string, Prop[]>; taken: Foot[]; forge?: Prop[] } | undefined;

export const BOARD_FONTS = { title: "800 20px Georgia, system-ui, serif", subtitle: "600 11px system-ui, sans-serif", counts: "650 10.5px system-ui, sans-serif" };

/** In the board's own unscaled pixels; the caller scales. */
export function boardSize(measure: Measure, labels: Pick<Labels, "subtitle" | "counts">) {
  measure.font = BOARD_FONTS.title;
  const tw = measure.measureText(BRAND).width;
  measure.font = BOARD_FONTS.subtitle;
  const sw = measure.measureText(labels.subtitle).width;
  measure.font = BOARD_FONTS.counts;
  const cw = measure.measureText(labels.counts).width + 20;
  const w = Math.max(tw + 34, sw + 24);
  const h = 46;
  const y = 5;
  return { tw, w, h, cw, y, y2: y + h + 9 };
}

function boardBox(measure: Measure, at: Pt, labels: Labels, scale: number): Box {
  const { w, cw, y, y2 } = boardSize(measure, labels);
  const half = Math.max(w, cw) / 2;
  return { left: at[0] - half * scale, top: at[1] + y * scale, width: half * 2 * scale, height: (y2 + 18 - y) * scale };
}

const BOARD_Z = 56;
export const PULSE_MS = 1400;
/** Offsets from the feet at zoom 1. */
const FIGURE: Pt[] = [[-9, 3], [9, 3], [12, -30], [8, -54], [-8, -54], [-12, -30]];
/** Tallest dwarf's height in world pixels, crown included. */
const HEAD = 54;

function facingOf(at: Pt, target: Pt | undefined, working: boolean): Dir {
  return working && target ? (target[0] >= at[0] ? "right" : "left") : "front";
}

interface Standing {
  apprentice: Apprentice;
  spot: Spot;
  color: string;
  state: SessionState;
  walk?: Walk;
  carry?: Carry;
  /** Where the apprentice looks while it works: the pocket's centre or the scaffold's building. */
  target?: Pt;
}

function apprenticeItem(s: Standing, zoom: number, now: number, still: boolean): WorldItem {
  const at = iso(s.spot.x, s.spot.y);
  const { apprentice, walk, state } = s;
  const seconds = still ? 0 : now / 1000;
  const working = !walk && apprentice.work !== undefined && state === "working";
  const paused = walk !== undefined && walkAt(walk, now).paused;
  const carry = !walk && s.carry?.phase !== "gather" ? s.carry : undefined;
  const mining = working && !carry && /(^|\.)gold\./.test(apprentice.work!.site);
  const mode = paused
    ? { kind: "stand" as const }
    : modeOf({ state, walking: walk !== undefined, trip: walk?.trip, atWork: working ? (mining ? "run" : apprentice.work!.activity) : undefined, carry: carry?.phase });
  const phase = phaseOf(apprentice.id);
  const pose = poseOf(mode, seconds, walk ? gaitAt(walk, now) : (carry?.gait ?? 0), phase);
  const look = lookOf(apprentice.id);
  const pit = apprentice.work?.activity === "run" || apprentice.work?.activity === "git";
  const far = zoom < LOD_ZOOM;
  const pulse = !far && state === "waiting" && !walk ? (still ? 0.4 : (now % PULSE_MS) / PULSE_MS) : undefined;
  const dir = far ? "front" : walk && !paused ? walkHeading(walk, now) : carry ? walkHeading(carry.track, now) : facingOf(at, s.target, working);
  return { kind: "apprentice", space: "world", at, figure: { look, color: s.color, pose, dir, clock: seconds + phase * 10, target: s.target, pit }, far, pulse, ...INFORMATION };
}

/** `parts` sit on the plate and win over its own target. */
type Tagged = Plate & { item: PlateItem; target?: Picked; parts?: { box: Box; target: Picked }[] };

interface Entry {
  depth: number;
  item?: WorldItem;
  plate?: () => Tagged | undefined;
  lights?: LightSource[];
  desks?: DeskScreen[];
  occluder?: Occluder;
  mark?: Mark;
  buildings?: BuildingHit[];
  person?: PersonHit;
}

function shifted(item: PlateItem, dy: number): PlateItem {
  return { ...item, at: [item.at[0], item.at[1] + dy] };
}

export function sceneList(village: Village, state: SceneState, view: Frame, measure: Measure): SceneList {
  const { size, camera, light } = view;
  const zoom = camera.zoom;
  const lod = zoom < LOD_ZOOM;
  const fine = zoom >= FINE_ZOOM;
  /** Wind, dust and flags only move while decoration of step 1 is still drawn. */
  const swaying = (view.step ?? 0) < 1;
  const radius = islandRadius(village);
  const bounds = islandBounds(radius);

  const view0 = {
    x0: camera.x - size.width / 2 / zoom - 100,
    y0: camera.y - size.height / 2 / zoom - 100,
    x1: camera.x + size.width / 2 / zoom + 100,
    y1: camera.y + size.height / 2 / zoom + 160,
  };
  const visible = (p: Pt) => p[0] > view0.x0 && p[0] < view0.x1 && p[1] > view0.y0 && p[1] < view0.y1;

  const now = state.now ?? Date.now();
  const still = state.still ?? false;
  const blowing = swaying && !still;
  // With motion reduced nothing schedules frames, so wall-clock ambient life would jump on every repaint.
  const ambientMs = still ? 0 : now;
  const seconds = ambientMs / 1000;
  const frame = groundFrame(bounds);
  const key = layoutKey(village);
  if (scenery?.key !== key) {
    const roads = groundFeatures(village).roads;
    const plan = sceneryOf(village);
    const yards = village.workshops
      .filter((w) => !w.inForge)
      .map((w) => ({ ...footprintOf(w), hall: w.tier === "hall", grown: w.tier !== "cabin", key: w.plot.x * 1.7 + w.plot.y }));
    const keepOff = withCamps(keepOffOf(village), village);
    const yardsByKey = new Map<string, Prop[]>();
    const ambientOf = (blocked: Foot[]) =>
      ambientPlan({
        blocked,
        gap: riverOf(village).gap,
        radius,
        roads,
        yards,
        burrows: plan.filter((s) => s.kind === "bush").map((s): Pt => [s.x, s.y]),
        piers: piersOf(village),
        ...fireflySites(village),
      });
    // Piers do not depend on the props, so planning them first lets the yards keep off them.
    const taken: Foot[] = plazaProps(0).flatMap((p) => (p.foot ? [p.foot] : []));
    for (const pier of ambientOf([]).piers) taken.push({ x0: Math.min(pier.x0, pier.x1), x1: Math.max(pier.x0, pier.x1), y0: Math.min(pier.y0, pier.y1), y1: Math.max(pier.y0, pier.y1) });
    const blocked = village.workshops
      .filter((w) => !w.inForge)
      .flatMap((w) => {
        const props = yardProps(w, keepOff, taken);
        yardsByKey.set(yardKeyOf(w), props);
        return props.flatMap((p) => (p.foot ? [p.foot] : []));
      });
    for (const p of marketProps(marketsFor(village.world), 0, () => true)) if (p.foot) blocked.push(p.foot);
    const ambient = ambientOf(blocked);
    scenery = { key, plan, ambient, keepOff, yards: yardsByKey, taken };
  }
  const drawn = Math.min(radius, view.shown ?? radius);
  // What stands on the ground not yet grown in would float over the dark; a field's stone edge reaches 1.5 past its middle.
  const onGrown = (p: Pt) => {
    const [a, b] = [(p[0] * 2) / TW, (p[1] * 2) / TH];
    return drawn >= radius || Math.max(Math.abs(a + b), Math.abs(b - a)) / 2 <= drawn - 1.5;
  };
  const grounded = (p: Pt) => visible(p) && onGrown(p);
  const worked = sitesOf(village);

  const lit = lanternsLit(light);
  const staffed = new Set(village.apprentices.flatMap((a) => (a.place === "workshop" ? [a.project] : [])));
  const gate = gateOf(village);
  const casters: Caster[] = [];
  const workshops = new Map(village.workshops.map((w) => [w.project, w] as const));
  const world = (paint: Paint, role: Role = INFORMATION): WorldItem => ({ ...paint, ...role });

  const entries: Entry[] = [];
  for (const post of postsOf(village)) {
    if (!grounded(iso(post.x, post.y))) continue;
    entries.push({ depth: post.x + post.y, item: world({ kind: "lantern", space: "world", at: post, lit }) });
    if (!lod) casters.push({ kind: "blob", x: post.x, y: post.y, reach: 0.95, half: 1.6 });
  }
  if (!lod) for (const sign of signpostsOf(village)) if (grounded(iso(sign.x, sign.y))) entries.push({ depth: sign.x + sign.y, item: world({ kind: "signpost", space: "world", at: sign }) });
  // The lamps are the gate's outermost parts, so the whole gate is on grown ground once they are.
  const gateUp = gate.lamps.every((lamp) => onGrown(iso(lamp.x, lamp.y)));

  const forgeCrew = forgeMembers(village.workshops);
  // Lights not positioned by item draw order.
  const early: LightSource[] = [];
  const asScreen = (p: Pt) => toScreen(camera, p, size);
  const crowdAt = new Map<string, number>();
  const plated = new Set<string>();
  const titled = (name: string, key: string) => {
    const n = crowdAt.get(key);
    return n ? `${name} · ${n}` : name;
  };
  const clock = new Date(now);
  const crewWorking = new Map<string, number>();
  for (const a of village.apprentices) {
    if (a.place === "workshop" && stateOf(a, village, clock) === "working") crewWorking.set(a.project, (crewWorking.get(a.project) ?? 0) + 1);
  }
  const waitingAt = waitingByProject(village, clock);
  const rising: { text: string; at: Pt; age: number }[] = [];
  for (const workshop of village.workshops) {
    if (workshop.inForge) continue;
    const open = state.open.get(workshop.project) ?? 0;
    const highlight = state.selected === workshop.project ? "selected" : state.hover === workshop.project ? "hover" : "none";
    const f = footprintOf(workshop);
    if (!visible(iso(f.x + f.w / 2, f.y + f.d / 2))) continue;
    const grownAt = state.grown?.get(workshop.project);
    if (grownAt !== undefined) rising.push({ text: view.labels.tiers[workshop.tier], at: iso(f.x + f.w / 2, f.y + f.d / 2, f.H + f.rh + 16), age: (now - grownAt) / 1000 });
    casters.push({ kind: "box", x: f.x, y: f.y, w: f.w, d: f.d, reach: (f.H + f.rh * 0.7) / 40 });
    const inside = open > 0.01 ? insideOf(village, workshop, state, clock, seconds) : undefined;
    const depth = buildingDepth(workshop);
    const [px, py] = iso(f.x + f.w * 0.22, f.y + f.d / 2, f.H + f.rh);
    const hit = buildingHit(workshop, f, open);
    const windows = lit && staffed.has(workshop.project);
    entries.push({
      depth,
      lights: windows ? [...windowGlows(workshop).map((at): LightSource => ({ kind: "window", at, radius: 34 })), { kind: "door", at: doorGlow(workshop), radius: 46, squash: 0.45, alpha: 0.3 }] : undefined,
      desks: inside && screenGlows(workshop, inside.desks).map(({ at, rgb }) => ({ at, rgb, k: open })),
      item: world({ kind: "building", space: "world", workshop, look: { open, lit: windows, lod, fine, highlight, inside }, scaffold: grownAt === undefined ? undefined : { f, age: (now - grownAt) / 1000 } }),
      occluder: { depth, shapes: silhouetteOf(f, styleFor(workshop), open).map((shape) => shape.map(asScreen)) },
      mark: open < 0.98 ? { kind: "flag", at: asScreen([px, py - open * ROOF_LIFT]), color: colorOf(workshop), depth, alpha: 1 - open } : undefined,
      buildings: [{ ...hit, outline: hit.outline.map(asScreen), reach: hit.reach.map(asScreen) }],
      plate: () => {
        const at = asScreen(iso(f.x + f.w + 0.25, f.y + f.d + 0.25));
        const facts = state.plates?.[workshop.project];
        const sign: WorkshopSign = { name: workshop.name, color: colorOf(workshop), badges: badgesOf(facts, waitingAt.get(workshop.project) ?? 0) };
        const marked = sign.badges.length > 0;
        return {
          rank: marked ? RANK.marked : RANK.workshop,
          slides: marked,
          target: { kind: "workshop", workshop },
          box: workshopBox(measure, sign, at[0], at[1]),
          item: { kind: "workshop-plate", space: "screen", sign, at },
        };
      },
    });
    plated.add(workshop.project);
    const cover = coverStep(coverOf(now, village.memory?.lastActive[workshop.project], village.memory?.receding?.[workshop.project]));
    if (cover > 0) entries.push({ depth: depth + 0.4, item: world({ kind: "weeds", space: "world", project: workshop.project, f, style: styleFor(workshop), seed: hash(workshop.project) % 1000, cover, open, lod }) });
  }

  const feet = new Map<string, Pt>();
  const owners = (state.owned ?? []).flatMap((id) => {
    const apprentice = village.apprentices.find((a) => a.id === id);
    const owner = apprentice && ownerOf(village, apprentice);
    return owner ? [{ id, owner }] : [];
  });
  for (const { owner } of owners) entries.push({ depth: -1e6, item: world({ kind: "owner-yard", space: "world", owner }) });
  const stand = (prop: Prop, role: Role = INFORMATION) => {
    entries.push({ depth: prop.depth, item: world({ kind: "prop", space: "world", prop }, role) });
    if (prop.cast && !lod) casters.push(prop.cast);
  };
  /** `tile` is the chimney's spot on the ground, where the wind that bends its plume is read. */
  const smoke = (depth: number, mouth: Pt, tile: Pt, seed: number, plume: Plume, dark: boolean) => {
    if (plume === "none") return;
    const wind = blowing ? (at: number) => gustAt(at, tile[0] + tile[1]) : undefined;
    const puffs = smokePuffs(mouth, ambientMs, seed, plume, dark, wind);
    entries.push({ depth, item: world({ kind: "smoke", space: "world", puffs, mouth, plume, dark, warm: lit ? light.night : 0, day: 1 - light.night, rich: swaying }) });
  };
  for (const workshop of village.workshops) {
    const f = footprintOf(workshop);
    if (workshop.inForge || !visible(iso(f.x + f.w / 2, f.y + f.d / 2))) continue;
    scenery.yards.get(yardKeyOf(workshop))?.forEach((prop) => stand(prop));
    if (lod || styleFor(workshop).kind === "hall") continue;
    smoke(buildingDepth(workshop) + 0.5, chimneyMouth(f, f.x + f.w * 0.78, f.y + f.d * 0.3), [f.x + f.w * 0.78, f.y + f.d * 0.3], f.x * 0.37 + f.y * 0.11, plumeOf(crewWorking.get(workshop.project) ?? 0), false);
  }
  if (gateUp && visible(iso(gate.g.x, gate.g.y))) gateScene(village).forEach((prop) => stand(prop));
  plazaProps(ambientMs).forEach((prop) => stand(prop, prop.drop ? { role: "decoration", step: prop.drop } : INFORMATION));
  marketProps(marketsFor(village.world), ambientMs, (m) => grounded(iso(m.at.x, m.at.y))).forEach((prop) => stand(prop));
  if (!lod) {
    smoke(OVEN_SMOKE_DEPTH, ovenMouth(), [OVEN_CHIMNEY.x, OVEN_CHIMNEY.y], 0.43, "column", false);
    early.push({ kind: "oven", at: ovenFire(), radius: 46 });
  }
  if (forgeCrew.length > 0) {
    const open = Math.max(...forgeCrew.map((m) => state.open.get(m.project) ?? 0));
    const { x, y, w, d } = FORGE_BODY;
    const near = [iso(x, y), iso(x + w, y), iso(x, y + d), iso(x + w, y + d)];
    if (near.some(visible) || (near[0]![0] < view0.x0 && near[1]![0] > view0.x1)) {
      (scenery.forge ??= forgeProps(scenery.keepOff, scenery.taken)).forEach((prop) => stand(prop));
      const forged = plumeOf(forgeCrew.reduce((sum, m) => sum + (crewWorking.get(m.project) ?? 0), 0));
      if (!lod) for (const c of FORGE_CHIMNEYS) smoke(forgeDepth + 0.5, chimneyMouth(FORGE_BODY, c.x, c.y), [c.x, c.y], c.y * 0.21, forged, true);
      casters.push({ kind: "box", x, y, w, d, reach: (FORGE_BODY.H + FORGE_BODY.rh * 0.7) / 40 });
      const working = new Set(crewWorking.keys());
      // Open, the door and window glows hang over the cut-away walls and their haze washes the floor pale.
      const glows = forgeGlows(forgeCrew, staffed);
      const lights: LightSource[] =
        open < 0.01
          ? [{ kind: "forge", at: glows.door, radius: 40 }, ...(lit ? glows.windows.map((at): LightSource => ({ kind: "window", at, radius: 40 })) : [])]
          : open > 0.01
            ? [...hearthGlows.map((glow) => ({ ...glow, kind: "hearth" as const, haze: false as const })), ...stationGlows(forgeCrew, working).map((at) => ({ kind: "station" as const, at, radius: 36, haze: false as const }))]
            : [];
      entries.push({
        depth: forgeDepth,
        lights,
        item: world({ kind: "forge", space: "world", crew: forgeCrew, look: { open, lit, lod, fine, working, staffed, seconds, hover: state.hover, selected: state.selected } }),
        occluder: { depth: forgeDepth, shapes: forgeSilhouette(open).map((shape) => shape.map(asScreen)) },
        buildings: forgeHits(forgeCrew, open).map((hit) => ({ ...hit, outline: hit.outline.map(asScreen), reach: hit.reach.map(asScreen) })),
      });
      const leanTo = leanToAt(forgeCrew.length);
      const smithing = forgeCrew.some((m) => working.has(m.project));
      entries.push({ depth: leanToDepth(leanTo), item: world({ kind: "lean-to", space: "world", at: leanTo, hot: smithing, seconds, open }) });
      entries.push({
        depth: plaqueDepth,
        plate: () => {
          const at = asScreen(plaqueAt);
          const title = titled(view.labels.forge, FORGE_CROWD);
          const stations = forgeCrew.map((workshop) => ({ workshop, badges: badgesOf(state.plates?.[workshop.project], waitingAt.get(workshop.project) ?? 0) }));
          return {
            rank: RANK.plaque,
            slides: false,
            target: { kind: "forge" },
            parts: plaquePills(measure, stations, title, at).map(({ box, workshop }) => ({ box, target: { kind: "workshop", workshop, via: "forge" } })),
            box: plaqueBox(measure, stations, title, at),
            item: { kind: "plaque", space: "screen", stations, title, at },
          };
        },
      });
      plated.add(FORGE_CROWD);
    }
  }
  if (!lod) {
    critterProps(scenery.ambient, seconds, grounded).forEach((prop) => stand(prop, { role: "decoration", step: 1 }));
    railProps(village, grounded).forEach((prop) => stand(prop));
    pierProps(scenery.ambient, grounded).forEach((prop) => stand(prop));
    gameProps(worked.values(), visible, seconds, still).forEach((prop) => stand(prop, { role: "decoration", step: 1 }));
  }
  siteProps(worked.values(), visible).forEach((prop) => stand(prop));
  workCampProps(campsOf(village).values(), visible).forEach((prop) => stand(prop));
  for (const site of worked.values()) if (site.kind === "quarry" && visible(iso(site.at.x, site.at.y))) early.push(...mineLights(site));
  scenery.plan.forEach((item, i) => {
    if (!grounded(iso(item.x, item.y))) return;
    if (item.kind === "field") fieldProps(item, i).forEach((prop) => stand(prop));
    else stand(sceneryProp(item, i, item.kind === "bush" && blowing && zoom >= WIND_ZOOM ? leanAt(item.x, item.y, seconds, SWAY.bush) : 0));
  });
  if (grounded(iso(village.outskirts.x, village.outskirts.y))) {
    campProps(village.outskirts, ambientMs).forEach((prop) => stand(prop));
    if (!lod) {
      const fire = campSmoke(village.outskirts);
      smoke(fire.depth, fire.mouth, fire.tile, 0.71, "thread", false);
      if (lit) early.push(...campLights(village.outskirts, ambientMs));
    }
  }
  const spots = apprenticeSpots(village);
  const names = { square: view.labels.square, forge: view.labels.forge, outskirts: view.labels.outskirts, market: view.labels.market, grove: view.labels.grove, quarry: view.labels.quarry, gold: view.labels.gold, lake: view.labels.lake, hunting: view.labels.hunting, road: view.labels.road };
  const plateSpots: PlateSpot[] = [];
  const folded = new Set<string>();
  const away: Target[] = [];
  const targetOf = (apprentice: Apprentice, workshop: Workshop | undefined): Pt | undefined => {
    const site = apprentice.work?.site;
    if (!site) return undefined;
    const worksite = worked.get(site);
    if (worksite) {
      const { at, look } = spotAt(worksite, apprentice.work!.n);
      if (worksite.kind === "hunting" && !lod && swaying) {
        const game = nearestGame(worksite, at, seconds, still);
        if (game) return iso(game.x, game.y);
      }
      return iso(look.x, look.y, worksite.kind === "quarry" ? 10 : 0);
    }
    const center = centerOf(site, village.world);
    if (center) return iso(center.x, center.y);
    if (!workshop) return undefined;
    const f = footprintOf(workshop);
    return iso(f.x + f.w / 2, f.y + f.d / 2, 14);
  };
  const place = (standing: Standing, tag: ReturnType<typeof tagOf>, bar: ReturnType<typeof contextBarOf>, pickable: boolean, workshop: Workshop | undefined) => {
    const { apprentice, spot, color } = standing;
    const p = iso(spot.x, spot.y);
    feet.set(apprentice.id, p);
    const waiting = standing.state === "waiting";
    if (waiting && pickable && !standing.walk) away.push({ id: apprentice.id, at: asScreen([p[0], p[1] - HEAD / 2]) });
    if (!visible(p)) return;
    const working = !standing.walk && apprentice.work !== undefined && standing.state === "working";
    const where = placeOf({ apprentice, workshop, at: spot, walking: standing.walk !== undefined, site: working ? apprentice.work!.site : undefined }, names);
    if (!lod) casters.push({ kind: "blob", x: spot.x, y: spot.y, reach: 0.45, half: 3.5 });
    const track = standing.walk ?? (standing.carry?.phase !== "gather" ? standing.carry?.track : undefined);
    if (swaying && !still && !lod && track) {
      const puffs = dustPuffs(track, now, gustAt(seconds, spot.x + spot.y));
      if (puffs.length > 0) entries.push({ depth: spot.x + spot.y, item: world({ kind: "dust", space: "world", puffs }, { role: "decoration", step: 1 }) });
    }
    plateSpots.push({ id: apprentice.id, place: where.key, label: where.label, kind: where.kind, waiting, x: p[0], y: p[1], color });
    const depth = spot.x + spot.y + 0.01;
    const [sx, sy] = asScreen(p);
    entries.push({
      depth,
      item: apprenticeItem(standing, zoom, now, still),
      occluder: { depth, shapes: [FIGURE.map(([dx, dy]): Pt => [sx + dx * zoom, sy + dy * zoom])] },
      // Up close the figure and its plate already say whose it is; the banner is for the zoomed-out village.
      mark: color !== TRIBELESS && zoom < DETAIL_ZOOM ? { kind: "banner", at: asScreen([p[0], p[1] - 44]), color, depth, alpha: 1 } : undefined,
      person: pickable ? { apprentice, left: sx - 14 * zoom, right: sx + 14 * zoom, top: sy - 52 * zoom, bottom: sy + 4 * zoom } : undefined,
      plate: () => {
        if (folded.has(apprentice.id)) return undefined;
        const [tx, ty] = asScreen([p[0], p[1] - HEAD]);
        return {
          rank: waiting ? RANK.waiting : RANK.tag,
          slides: waiting,
          target: pickable ? { kind: "apprentice", apprentice } : undefined,
          box: tagBox(measure, tag, bar?.track, waiting, tx, ty - 6),
          item: { kind: "tag", space: "screen", tag, track: bar?.track, color, waiting, at: [tx, ty - 6] },
        };
      },
    });
  };
  for (const apprentice of village.apprentices) {
    const spot = state.spots?.get(apprentice.id) ?? spots.get(apprentice.id);
    if (!spot) continue;
    const workshop: Workshop | undefined = apprentice.place === "workshop" ? workshops.get(apprentice.project) : undefined;
    const walk = state.walks?.get(apprentice.id);
    const apprenticeState = stateOf(apprentice, village, clock);
    const carry = still ? undefined : carryFor({ village, apprentice, workshop, working: apprenticeState === "working", walking: walk !== undefined, now });
    place(
      {
        apprentice,
        spot: walk ? walkAt(walk, now).at : carry && carry.phase !== "gather" ? carry.at : spot,
        color: workshop ? colorOf(workshop) : TRIBELESS,
        state: apprenticeState,
        walk,
        carry,
        target: targetOf(apprentice, workshop),
      },
      tagOf(apprentice, village),
      contextBarOf(apprentice, village),
      true,
      workshop,
    );
  }
  for (const walk of state.walks?.values() ?? []) {
    if (walk.leaving) {
      place({ apprentice: walk.apprentice, spot: walkAt(walk, now).at, color: walk.color, state: "working", walk }, tagOf(walk.apprentice, village), undefined, false, undefined);
    }
  }

  entries.sort((a, b) => a.depth - b.depth);
  if (!butterflies.has(village)) butterflies.set(village, butterfliesOf(village));
  const sky = skyList({
    light,
    size,
    camera,
    seconds,
    radius,
    lod,
    visible,
    ambient: scenery.ambient,
    butterflies: butterflies.get(village)!,
    posts: postsOf(village),
    lights: [...early, ...entries.flatMap((entry) => entry.lights ?? [])],
    desks: entries.flatMap((entry) => entry.desks ?? []),
    weather: view.weather,
  });

  const people: PersonHit[] = [];
  const buildings: BuildingHit[] = [];
  const marks: Mark[] = [];
  const occluders: Occluder[] = [];
  for (const entry of entries) {
    if (entry.occluder) occluders.push(entry.occluder);
    if (entry.mark) marks.push(swaying && !still && !lod ? { ...entry.mark, wave: waveAt(seconds, entry.mark.depth) } : entry.mark);
    if (entry.buildings) buildings.push(...entry.buildings);
    if (entry.person) people.push(entry.person);
  }

  const items: SceneItem[] = sky.filter((item) => item.slot === "sky");
  items.push(world({ kind: "ground", space: "world", key: swaying ? `${key}|bare` : key, frame, radius, drawn, village, fields: scenery.plan.filter((s) => s.kind === "field"), texture: groundTexture(radius), lod, trees: !swaying }));
  const worn = wornPaths(village);
  if (worn.length > 0) items.push(world({ kind: "path-wear", space: "world", paths: worn, lod }));
  items.push(...sky.filter((item) => item.slot === "ground"));
  if (zoom >= WIND_ZOOM) {
    const at = Math.round(seconds / CURRENT_STEP) * CURRENT_STEP;
    for (const flow of riverFlowOf(village)) {
      if (flow.reach.some(visible)) items.push(world({ kind: "current", space: "world", flow, seconds: at, night: light.night }, { role: "decoration", step: 2 }));
    }
  }
  if (swaying) {
    const sway = !still && zoom >= WIND_ZOOM;
    for (const tree of treesOf(village)) {
      if (visible(iso(tree.x, tree.y))) items.push(world({ kind: "wind", space: "world", tree, lean: sway ? leanAt(tree.x, tree.y, seconds, tree.kind % 2 === 0 ? SWAY.pine : SWAY.oak) : 0 }, { role: "decoration", step: 1 }));
    }
    const beds = [...worked.values()].flatMap((site) => (site.kind === "lake" && !site.channel ? [{ reach: [iso(site.at.x, site.at.y)], reeds: reedsOf(site) }] : []));
    for (const { reach, reeds } of [...beds, ...riverReedsOf(village)]) {
      if (reach.some(visible)) items.push(world({ kind: "reeds", space: "world", reeds, seconds: sway ? Math.round(seconds / REED_STEP) * REED_STEP : undefined }, { role: "decoration", step: 1 }));
    }
  }
  if (!lod) items.push(world({ kind: "lake-life", space: "world", sites: [...worked.values()], seconds, night: light.night, visible }, { role: "decoration", step: 2 }));
  if (light.sun.strength > 0) items.push(world({ kind: "shadows", space: "world", sun: light.sun, casters }, { role: "decoration", step: 5 }));
  for (const entry of entries) if (entry.item) items.push(entry.item);
  items.push(...sky.filter((item) => item.slot === "air"));
  items.push(...sky.filter((item) => item.slot === "screen"));

  const screen = (paint: Paint) => items.push(world(paint));
  screen({ kind: "marks", space: "screen", marks, occluders, scale: markScale(zoom) });
  for (const { id, owner } of owners) {
    const from = feet.get(id);
    if (from) screen({ kind: "owner-line", space: "screen", from: asScreen(from), to: asScreen(iso(owner.door.x, owner.door.y)), color: owner.color, seconds });
  }

  const board = asScreen(iso(gate.g.x, gate.g.y, BOARD_Z));
  let entrance: Box | undefined;
  if (gateUp && board[0] > -200 && board[0] < size.width + 200 && board[1] > -200 && board[1] < size.height + 60) {
    const scale = Math.min(3, Math.max(0.75, 1 / zoom)) * zoom;
    screen({ kind: "board", space: "screen", at: board, labels: view.labels, scale, hover: state.hoverEntrance ?? false });
    entrance = boardBox(measure, board, view.labels, scale);
  }

  // Labels go on last, in screen pixels: one size at any zoom, and no post or roof can cover them.
  const caption = (text: string, at: Pt, rise: number) => {
    const [sx, sy] = asScreen([at[0], at[1] + rise]);
    if (sx > -100 && sx < size.width + 100 && sy > -30 && sy < size.height + 30) screen({ kind: "caption", space: "screen", text, at: [sx, sy] });
  };
  if (!lod) {
    caption(view.labels.square, iso(SQUARE_HALF - 0.2, SQUARE_HALF - 0.2), 6);
    for (const m of marketsFor(village.world)) caption(view.labels.market, iso(m.at.x, m.at.y), -62);
    caption(view.labels.outskirts, iso(village.outskirts.x, village.outskirts.y + OUTSKIRTS_HALF + 0.3), 12);
  }
  // A crowd in a workshop's yard or at its scaffold already has that workshop's plate: it becomes a count on it.
  const crowds = clusterPlates(plateSpots, zoom)
    .flatMap((c) => (c.kind === "single" ? [] : [c]))
    .filter((crowd): crowd is Extract<Clustered, { kind: "cluster" }> => {
      for (const id of crowd.ids) folded.add(id);
      if (crowd.kind === "quiet") return false;
      const project = /^(?:yard|scaffold):(.*)$/.exec(crowd.place)?.[1];
      const key = crowd.place === "forge" || (project !== undefined && workshops.get(project)?.inForge) ? FORGE_CROWD : project;
      if (key === undefined || !plated.has(key)) return true;
      crowdAt.set(key, (crowdAt.get(key) ?? 0) + crowd.count);
      return false;
    });
  const plates: Tagged[] = [];
  for (const entry of entries) {
    const plate = entry.plate?.();
    if (plate) plates.push(plate);
  }
  for (const crowd of crowds) {
    const [sx, sy] = asScreen([crowd.x, crowd.y - HEAD]);
    plates.push({
      rank: RANK.cluster,
      slides: true,
      target: { kind: "cluster", at: [crowd.x, crowd.y - HEAD / 2], label: crowd.label, ids: crowd.ids },
      box: clusterBox(measure, crowd.label, crowd.colors, sx, sy - 6),
      item: { kind: "cluster", space: "screen", label: crowd.label, colors: [...crowd.colors], at: [sx, sy - 6] },
    });
  }
  const shown = arrange(plates);
  for (const { plate, dy } of shown) screen(shifted(plate.item, dy));
  for (const { text, at, age } of rising) screen({ kind: "rising", space: "screen", text, at: asScreen(at), age });

  const arrows = edgeArrows(away, size, view.insets, view.cover);
  for (const arrow of arrows) screen({ kind: "arrow", space: "screen", arrow, now, still });

  const hits = shown.flatMap(({ plate, dy }) => [
    ...(plate.target ? [{ ...plate.box, top: plate.box.top + dy, target: plate.target }] : []),
    ...(plate.parts ?? []).map((part) => ({ ...part.box, top: part.box.top + dy, target: part.target })),
  ]);
  const camp = visible(iso(village.outskirts.x, village.outskirts.y)) ? campOutline(village.outskirts).map(asScreen) : undefined;
  const taken = view.step ?? 0;
  return { items: taken > 0 ? items.filter((item) => drawnAt(item, taken)) : items, picks: { people, buildings, arrows, plates: hits, entrance, camp } };
}

/** Seats go in id order, so a newcomer never takes a desk someone is already at. */
function insideOf(village: Village, workshop: Workshop, state: SceneState, clock: Date, seconds: number): Inside {
  const seated = village.apprentices
    .filter((a) => a.place === "workshop" && a.project === workshop.project)
    .sort((a, b) => a.id.localeCompare(b.id))
    .slice(0, DESKS);
  return {
    desks: seated.map((a) => screenOf(stateOf(a, village, clock))),
    board: state.plates?.[workshop.project]?.board ?? [],
    seconds,
  };
}
