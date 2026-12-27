import { describe, expect, spyOn, test } from "bun:test";
import type { Badge } from "../../model/plates";
import { board } from "../../model/fixtures";
import { buildVillage, forgePlot, type Village, type Workshop } from "../../model/village";
import * as ambient from "./ambient";
import { buildingDepth, doorGlow, windowGlows } from "./buildings";
import * as plaza from "./plaza";
import * as siteprops from "./siteprops";
import * as wildpaint from "./wildpaint";
import { skyAt } from "./daylight";
import type { Draw2D } from "./draw2d";
import { baseOf, isNative, type WorldEngine } from "./engine";
import { Grounds } from "./ground";
import { BADGE_AT } from "./clusters";
import { arrange, overlap, RANK, type Box } from "./declutter";
import { drawVillage } from "./scene";
import { riverReedsOf } from "./paintriver";
import { riverFlowOf } from "./riverflow";
import { partsOf, stillKeyOf } from "./scenepaint";
import { sceneList, spaceOf, type Labels, type SceneItem, type SceneState } from "./scenelist";
import type { Plates } from "../usePlates";
import { fitCamera, toScreen } from "./camera";
import { iso, type Pt } from "./iso";
import { sitesOf } from "./sites";
import { footprintOf, forgeMembers, islandBounds, islandRadius, styleFor } from "./layout";
import { WIND_ZOOM } from "./wind";
import { chimneyMouth } from "./smoke";
import { RECEDES_MS, WEEK_MS } from "../../model/weeds";
import { forgeGlows } from "./forge";
import { drawCaption, type Measure } from "./plates";
import { pick, type PlateHit } from "./pick";
import { kindOfSite } from "../../model/pockets";
import type { Sheet } from "../../model/sheet";

type Matrix = [number, number, number, number, number, number];

interface Op {
  name: string;
  scale: number;
  text?: string;
  font?: string;
}

const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

const DRAWS = new Set(["fill", "stroke", "fillRect", "strokeRect", "drawImage", "fillText", "strokeText"]);

function recorder() {
  const ops: Op[] = [];
  let m: Matrix = [1, 0, 0, 1, 0, 0];
  const stack: Matrix[] = [];
  const props: Record<string | symbol, unknown> = {};
  const gradient = { addColorStop() {} };
  const methods: Record<string, (...args: never[]) => unknown> = {
    save: () => void stack.push(m),
    restore: () => void (m = stack.pop() ?? m),
    setTransform: (a: number, b: number, c: number, d: number, e: number, f: number) => void (m = [a, b, c, d, e, f]),
    translate: (x: number, y: number) => void (m = multiply(m, [1, 0, 0, 1, x, y])),
    scale: (x: number, y: number) => void (m = multiply(m, [x, 0, 0, y, 0, 0])),
    rotate: (r: number) => void (m = multiply(m, [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0])),
    getTransform: () => ({ a: m[0], b: m[1], c: m[2], d: m[3], e: m[4], f: m[5] }),
    measureText: (text: string) => ({ width: text.length * 6 }),
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    isContextLost: () => false,
  };
  const ctx = new Proxy(props, {
    get(target, key) {
      if (typeof key === "string" && key in methods) return methods[key];
      if (typeof key === "string" && DRAWS.has(key)) {
        return (...args: unknown[]) => {
          const text = key.endsWith("Text");
          ops.push({ name: key, scale: Math.hypot(m[0], m[1]), text: text ? String(args[0]) : undefined, font: text ? String(target.font) : undefined });
        };
      }
      if (key in target) return target[key];
      return () => {};
    },
    set(target, key, value) {
      target[key] = value;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, ops };
}

const labels: Labels = {
  tiers: { cabin: "Cabin", house: "House", hall: "Hall" },
  square: "Town Square",
  forge: "The Forge",
  market: "Market",
  outskirts: "Outskirts",
  subtitle: "Workshop village",
  counts: "5 agents · 3 workshops",
  grove: "Grove",
  quarry: "Quarry",
  gold: "Gold mine",
  lake: "Lake",
  hunting: "Hunting ground",
  road: "Road",
};

const village = buildVillage(board);
const SIZE = { width: 1440, height: 900 };
const DPR = 2;
const NOON = Date.parse("2026-12-14T12:00:00Z");
const measure = { font: "", measureText: (text: string) => ({ width: text.length * 6 }) } as Measure;

function listAt(camera: { x: number; y: number; zoom: number }, hour = 12, from: Village = village, state: Partial<SceneState> = {}) {
  return sceneList(from, { open: new Map(), now: NOON, ...state }, { size: SIZE, camera, light: skyAt(hour), labels }, measure);
}

const list = (zoom: number, hour = 12, from: Village = village, plates?: Plates) => listAt({ x: 0, y: 0, zoom }, hour, from, { plates });

const LABELS = new Set<SceneItem["kind"]>(["caption", "workshop-plate", "plaque", "tag", "cluster"]);
const isLabel = (item: SceneItem) => LABELS.has(item.kind);
const kinds = (items: SceneItem[]) => items.map((item) => item.kind);

function signs(items: SceneItem[]): { name: string; badges: Badge[] }[] {
  return items.flatMap((item) => {
    if (item.kind === "workshop-plate") return [item.sign];
    if (item.kind === "plaque") return item.stations.map((s) => ({ name: s.workshop.name, badges: s.badges }));
    return [];
  });
}

const within = (b: Box, [x, y]: Pt) => x >= b.left && x <= b.left + b.width && y >= b.top && y <= b.top + b.height;
const middle = (b: Box): Pt => [b.left + b.width / 2, b.top + b.height / 2];

describe("cloud bodies sit above the world, under the labels", () => {
  test("every building and person comes before them, every label and plate after, and from them on all is in screen pixels", () => {
    const { items } = list(0.78);
    const clouds = kinds(items).indexOf("clouds");
    expect(clouds).toBeGreaterThan(0);
    const world = items.flatMap((item, i) => (item.kind === "building" || item.kind === "apprentice" ? [i] : []));
    expect(world.length).toBeGreaterThan(0);
    for (const i of world) expect(i).toBeLessThan(clouds);
    expect(items.findIndex(isLabel)).toBeGreaterThan(clouds);
    for (const item of items.slice(clouds)) expect(spaceOf(item)).toBe("screen");
  });

  test("they are lit by the low sun, not dimmed by the village's dusk tint, which comes before them", () => {
    const order = kinds(list(0.78, 18.6).items);
    const clouds = order.indexOf("clouds");
    const tint = order.indexOf("tint");
    expect(tint).toBeGreaterThan(0);
    expect(clouds).toBeGreaterThan(tint);
    expect(order.slice(clouds + 1)).not.toContain("tint");
  });
});

describe("labels sit on the screen, not in the world", () => {
  for (const zoom of [0.35, 0.78, 1.6, 2.8]) {
    test(`at zoom ${zoom} every plate, tag and place label is in screen pixels`, () => {
      const { items } = list(zoom);
      const shown = items.filter(isLabel);
      expect(shown.some((item) => item.kind === "caption" && item.text === labels.square)).toBe(true);
      for (const item of shown) expect(spaceOf(item)).toBe("screen");
    });

    test(`at zoom ${zoom} nothing in the world comes after the first label`, () => {
      const { items } = list(zoom, 23);
      const first = items.findIndex(isLabel);
      expect(first).toBeGreaterThan(0);
      for (const item of items.slice(first)) expect(spaceOf(item)).toBe("screen");
    });
  }

  test("screen items are painted at one device-pixel size, whatever the zoom", () => {
    for (const zoom of [0.35, 2.8]) {
      const world = { scale: DPR * zoom, e: 120, f: -40 };
      expect(baseOf("screen", world, DPR)).toEqual({ scale: DPR, e: 0, f: 0 });
      expect(baseOf("world", world, DPR)).toBe(world);
    }
  });
});

const stubEngine = (): WorldEngine => ({
  paintFrame(frame) {
    for (const item of frame.items) if (!isNative(item)) frame.draw(recorder().ctx as unknown as Draw2D, item);
    return undefined;
  },
  destroy() {},
});

describe("ambient life allocates nothing per frame", () => {
  test("drawing at different times never asks for another canvas", () => {
    let made = 0;
    const canvas = () => {
      made++;
      return { width: 0, height: 0, getContext: () => recorder().ctx, addEventListener() {} } as unknown as HTMLCanvasElement;
    };
    const waiting: (() => void)[] = [];
    const grounds = new Grounds(canvas, (run) => waiting.push(run));
    const engine = stubEngine();
    for (const now of [0, 4000, 9000, 70000]) {
      drawVillage(recorder().ctx, village, { open: new Map(), now }, { size: SIZE, dpr: DPR, camera: { x: 0, y: 0, zoom: 1 }, light: skyAt(12), grounds, engine, labels });
      for (const run of waiting.splice(0)) run();
    }
    expect(made).toBe(2);
  });
});

describe("under reduced motion ambient life holds one frozen time", () => {
  const frozen = (now: number) => {
    const critters = spyOn(ambient, "critterProps");
    const square = spyOn(plaza, "plazaProps");
    try {
      const { items } = listAt({ x: 0, y: 0, zoom: 1.6 }, 12, village, { now, still: true });
      return {
        critters: critters.mock.calls.map((call) => call[1]),
        plaza: square.mock.calls.map((call) => call[0]),
        smoke: items.flatMap((item) => (item.kind === "smoke" ? [item.puffs] : [])),
        sky: items.filter((item) => "slot" in item),
      };
    } finally {
      critters.mockRestore();
      square.mockRestore();
    }
  };

  test("two lists a minute apart hold the same smoke and sky, and hand every ambient planner the same time", () => {
    const first = frozen(NOON);
    for (const part of Object.values(first)) expect(part.length).toBeGreaterThan(0);
    expect(frozen(Date.parse("2026-12-14T12:01:07Z"))).toEqual(first);
  });
});

describe("ambient life thins out at far zoom", () => {
  const calls = (zoom: number) => {
    const spies = (["critterProps", "pierProps"] as const).map((name) => spyOn(ambient, name));
    try {
      list(zoom);
      return spies.map((spy) => spy.mock.calls.length);
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
  };

  test("critters and piers are skipped when zoomed out", () => {
    expect(calls(0.2)).toEqual([0, 0]);
  });

  test("they are all planned when zoomed in", () => {
    for (const count of calls(1.6)) expect(count).toBeGreaterThan(0);
  });
});

describe("plates never stack", () => {
  const waitingBoard = {
    ...board,
    sessions: board.sessions.map((s) => (s.id === "s-yunque-1" ? { ...s, turnWait: { since: "2026-12-14T11:00:00.000Z" } } : s)),
  };
  const waiting = buildVillage(waitingBoard);

  for (const zoom of [0.35, 0.78, 1.6, 2.8]) {
    test(`at zoom ${zoom} no two placed plates overlap`, () => {
      for (const from of [village, waiting]) {
        const { plates } = list(zoom, 12, from).picks;
        for (let i = 0; i < plates.length; i++) for (let j = i + 1; j < plates.length; j++) expect(overlap(plates[i]!, plates[j]!)).toBe(false);
      }
    });
  }

  test("a waiting apprentice's plate is among the placed ones", () => {
    const { items } = list(1.6, 12, waiting);
    expect(items.some((item) => item.kind === "tag" && item.waiting)).toBe(true);
    expect(list(1.6, 12, waiting).picks.plates.length).toBeGreaterThanOrEqual(list(1.6).picks.plates.length);
  });
});

describe("workshop plates and place captions", () => {
  for (const zoom of [0.35, 0.78, 1.6]) {
    test(`at zoom ${zoom} a workshop plate hangs below its front ground corner, clear of the roof`, () => {
      const { items } = list(zoom);
      const shops = village.workshops.filter((w) => !w.inForge);
      expect(shops.length).toBeGreaterThan(0);
      let hung = 0;
      for (const shop of shops) {
        const f = footprintOf(shop);
        const [, cornerY] = toScreen({ x: 0, y: 0, zoom }, iso(f.x + f.w, f.y + f.d), SIZE);
        const plate = items.find((item) => item.kind === "workshop-plate" && item.sign.name === shop.name);
        if (!plate || plate.kind !== "workshop-plate") continue;
        hung++;
        expect(plate.at[1]).toBeGreaterThan(cornerY);
      }
      expect(hung).toBeGreaterThan(0);
    });
  }

  for (const zoom of [0.35, 0.78]) {
    test(`at zoom ${zoom} a plate names no tribe, and a calm workshop shows its name alone`, () => {
      const plates: Plates = { yunque: { pulls: [] }, tenaza: { pulls: [] } };
      const shown = signs(list(zoom, 12, village, plates).items);
      expect(shown.some((s) => /tribe of/.test(s.name))).toBe(false);
      expect(shown.find((s) => s.name === "yunque")?.badges).toEqual([]);
    });
  }

  for (const zoom of [0.35, 0.78]) {
    test(`at zoom ${zoom} a workshop with a ready PR or failing checks keeps its plate and its marks`, () => {
      const plates: Plates = {
        yunque: { pulls: [{ number: 3, checks: "pass", draft: false }] },
        tenaza: { pulls: [{ number: 9, checks: "fail", draft: false }] },
      };
      const shown = signs(list(zoom, 12, village, plates).items);
      expect(shown.find((s) => s.name === "yunque")?.badges.map((b) => b.text)).toContain("PR ✓");
      expect(shown.find((s) => s.name === "tenaza")?.badges.map((b) => b.text)).toContain("PR ✕");
    });
  }

  test("a marked plate is placed even where a calm one would be dropped for overlap", () => {
    const box = { left: 0, top: 0, width: 100, height: 20 };
    const plate = (rank: number) => ({ rank, box, slides: false });
    const placed = arrange([plate(RANK.workshop), plate(RANK.marked), plate(RANK.marked)]);
    expect(placed.map((p) => p.plate.rank)).toEqual([RANK.marked, RANK.marked]);
  });

  test("the Square and the market are named by captions", () => {
    const captions = list(0.78).items.flatMap((item) => (item.kind === "caption" ? [item.text] : []));
    expect(captions).toEqual(expect.arrayContaining([labels.square, labels.market]));
  });

  test("a caption is lettered in italics with a halo instead of a pill", () => {
    const { ctx, ops } = recorder();
    drawCaption(ctx, labels.square, 100, 100);
    expect(ops.find((op) => op.name === "fillText")?.font).toMatch(/italic/);
    expect(ops.some((op) => op.name === "strokeText" && op.text === labels.square)).toBe(true);
    expect(ops.some((op) => op.name === "fill" || op.name === "fillRect")).toBe(false);
  });
});

describe("sixty projects and a hundred and twenty agents", () => {
  const TOOLS: [string, string | undefined][] = [["Read", undefined], ["Bash", "bun test"], ["WebFetch", undefined], ["Edit", undefined], ["Bash", "git status"], ["Agent", undefined]];
  const crowded = buildVillage({
    sessions: Array.from({ length: 120 }, (_, i) => {
      const [name, command] = TOOLS[i % TOOLS.length]!;
      return {
        id: `s-${String(i).padStart(3, "0")}`,
        project: `p${i % 60}`,
        ticket: `T-${i}`,
        role: "sesión",
        lastTool: { name, ts: "2026-12-14T12:00:00.000Z" },
        ...(command && { lastSignal: { kind: "shell" as const, tool: "Bash", command } }),
        ...(i % 7 === 3 && { turnWait: { since: "2026-12-14T11:00:00.000Z" } }),
      };
    }),
  });
  const badgesIn = (items: SceneItem[]) =>
    items
      .flatMap((item) => (item.kind === "cluster" ? [item.label] : item.kind === "plaque" ? [item.title] : item.kind === "workshop-plate" ? [item.sign.name] : []))
      .filter((text) => /^[^·]+ · \d+$/.test(text));
  const views = [-400, 0, 400].flatMap((x) => [-400, 0, 400].map((y) => [x, y] as const));
  const view = (zoom: number, hour: number, [x, y]: readonly [number, number]) => listAt({ x, y, zoom }, hour, crowded);

  for (const hour of [12, 22]) {
    for (const zoom of [0.35, 0.5, 0.78, 1.6]) {
      test(`at ${hour}h and zoom ${zoom} no plate or badge overlaps another, wherever the camera looks`, () => {
        for (const at of views) {
          const { plates } = view(zoom, hour, at).picks;
          for (let i = 0; i < plates.length; i++) for (let j = i + 1; j < plates.length; j++) expect(overlap(plates[i]!, plates[j]!)).toBe(false);
        }
      });
    }

    test(`at ${hour}h and zoom 0.35 the site badges are few, and each crowd it counts is at or past its site's rule`, () => {
      let seen = 0;
      for (const at of views) {
        const { items, picks } = view(0.35, hour, at);
        const badges = badgesIn(items);
        seen += badges.length;
        expect(badges.length).toBeLessThanOrEqual(18);
        for (const { target } of picks.plates) {
          if (target?.kind !== "cluster" || target.label.startsWith(labels.road)) continue;
          const sites = new Set(target.ids.map((id) => crowded.apprentices.find((a) => a.id === id)?.work?.site));
          const [site] = sites;
          if (sites.size !== 1 || site === undefined || kindOfSite(site) === undefined) continue;
          expect(target.ids.length).toBeGreaterThanOrEqual(BADGE_AT[kindOfSite(site)!]);
        }
      }
      expect(seen).toBeGreaterThan(0);
    });
  }
});

describe("a workshop's flag", () => {
  const shop = village.workshops.find((w) => !w.inForge)!;
  const flagsAt = (open: number) => {
    const marks = listAt({ x: 0, y: 0, zoom: 0.5 }, 12, village, { open: new Map([[shop.project, open]]) }).items.find((item) => item.kind === "marks");
    if (marks?.kind !== "marks") throw new Error("no marks in the list");
    return marks.marks.filter((m) => m.kind === "flag");
  };

  test("fades as its roof opens and is gone once the roof is", () => {
    const shut = flagsAt(0);
    const half = flagsAt(0.5);
    const open = flagsAt(1);
    const depth = buildingDepth(shop);
    expect(half.length).toBe(shut.length);
    expect(half.find((m) => m.depth === depth)!.alpha).toBeCloseTo(0.5);
    expect(open.length).toBe(shut.length - 1);
  });
});

describe("what the pointer hits comes from the list", () => {
  const tool = (project: string, i: number): Workshop => ({ project, name: project, plot: forgePlot(i), inForge: true, tier: "cabin" });
  const tools = ["anvil", "bellows", "tongs"].map(tool);
  const forged: Village = {
    ...village,
    workshops: [...village.workshops, ...tools],
    apprentices: [...village.apprentices, ...tools.map((w) => ({ id: `${w.project}-0`, project: w.project, place: "workshop" as const, nameplate: w.project, facts: { ended: false, waitingForHuman: false } }))],
  };
  const covered = (plates: readonly PlateHit[], at: Pt) => plates.some((p) => within(p, at));

  test("the person standing at an apprentice's feet is that apprentice", () => {
    const { items, picks } = list(1.6);
    expect(picks.people.length).toBe(items.filter((item) => item.kind === "apprentice").length);
    let checked = 0;
    picks.people.forEach((person, i) => {
      const feet: Pt = [(person.left + person.right) / 2, person.bottom - 6];
      const later = picks.people.slice(i + 1).some((p) => feet[0] >= p.left && feet[0] <= p.right && feet[1] >= p.top && feet[1] <= p.bottom);
      if (later || covered(picks.plates, feet)) return;
      checked++;
      expect(pick(...feet, picks)).toEqual({ kind: "apprentice", apprentice: person.apprentice });
    });
    expect(checked).toBeGreaterThan(0);
  });

  test("a workshop's floor in the middle of its outline picks that workshop", () => {
    for (const zoom of [0.5, 1.6]) {
      const { picks } = list(zoom);
      let checked = 0;
      for (const shop of village.workshops.filter((w) => !w.inForge)) {
        const f = footprintOf(shop);
        const at = toScreen({ x: 0, y: 0, zoom }, iso(f.x + f.w / 2, f.y + f.d / 2), SIZE);
        const person = picks.people.some((p) => at[0] >= p.left && at[0] <= p.right && at[1] >= p.top && at[1] <= p.bottom);
        if (person || covered(picks.plates, at)) continue;
        checked++;
        expect(pick(...at, picks)).toEqual({ kind: "workshop", workshop: shop });
      }
      expect(checked).toBeGreaterThan(0);
    }
  });

  test("each placed plate picks what it names", () => {
    const { picks } = list(1.6);
    const kinds = new Set<string>();
    for (const plate of picks.plates) {
      kinds.add(plate.target.kind);
      expect(pick(...middle(plate), picks)).toEqual(plate.target);
    }
    expect([...kinds].sort()).toEqual(["apprentice", "workshop"]);
  });

  test("a station's pill on the Forge's plaque opens that workshop, through the Forge", () => {
    const { picks } = listAt({ x: 0, y: 0, zoom: 1.6 }, 12, forged);
    const pills = picks.plates.filter((p) => p.target.kind === "workshop" && p.target.via === "forge");
    expect(pills.map((p) => p.target.kind === "workshop" && p.target.workshop.project).sort()).toEqual(["anvil", "bellows", "tongs"]);
    for (const pill of pills) expect(pick(...middle(pill), picks)).toEqual(pill.target);
  });
});

describe("a quality step turns decoration off, never information", () => {
  const at = (hour: number, zoom: number, step: number) =>
    sceneList(village, { open: new Map(), now: NOON }, { size: SIZE, camera: { x: 0, y: 0, zoom }, light: skyAt(hour), labels, step }, measure).items;
  const views = [12, 18.6, 23].flatMap((hour) => [0.78, 1.6].map((zoom) => ({ hour, zoom })));
  const DAY_NIGHT = new Set<SceneItem["kind"]>(["night", "tint", "grade"]);

  test("every information item, day/dusk/night included, is drawn at every step", () => {
    for (const { hour, zoom } of views) {
      const full = at(hour, zoom, 0);
      const information = kinds(full.filter((item) => item.role === "information"));
      expect(information.some((kind) => DAY_NIGHT.has(kind))).toBe(true);
      for (const step of [1, 2, 3, 4, 5]) expect(kinds(at(hour, zoom, step).filter((item) => item.role === "information"))).toEqual(information);
    }
  });

  describe("worn paths", () => {
    const shop = village.workshops.find((w) => !w.inForge)!;
    const worn: Village = { ...village, memory: { wear: { [shop.project]: 0.6 }, lastActive: {} } };
    const wearAt = (from: Village, zoom: number, step: number) =>
      sceneList(from, { open: new Map(), now: NOON }, { size: SIZE, camera: { x: 0, y: 0, zoom }, light: skyAt(12), labels, step }, measure).items.filter((item) => item.kind === "path-wear");

    test("are information, drawn at every step", () => {
      for (const step of [0, 1, 2, 3, 4, 5]) {
        const items = wearAt(worn, 0.78, step);
        expect(items.length).toBe(1);
        expect(items[0]!.role).toBe("information");
      }
    });

    test("are absent from a village that remembers no wear", () => {
      expect(wearAt(village, 0.78, 0)).toEqual([]);
      expect(wearAt({ ...village, memory: { wear: {}, lastActive: { [shop.project]: 1 } } }, 0.78, 0)).toEqual([]);
    });

    test("are not repainted across still frames, only when the wear or the look changes", () => {
      const keyOf = (from: Village, zoom: number) => stillKeyOf(wearAt(from, zoom, 0)[0] as Extract<SceneItem, { kind: "path-wear" }>);
      expect(keyOf(worn, 0.78)).toBeDefined();
      expect(keyOf(worn, 0.8)).toBe(keyOf(worn, 0.78)!);
      expect(keyOf(worn, 0.25)).not.toBe(keyOf(worn, 0.78)!);
      expect(keyOf({ ...worn, memory: { wear: { [shop.project]: 1 }, lastActive: {} } }, 0.78)).not.toBe(keyOf(worn, 0.78)!);
    });

    test("drop to the cheap look when zoomed far out", () => {
      const lod = (zoom: number) => (wearAt(worn, zoom, 0)[0] as Extract<SceneItem, { kind: "path-wear" }>).lod;
      expect(lod(0.25)).toBe(true);
      expect(lod(0.78)).toBe(false);
    });
  });

  test("each step drops its own decoration and every earlier step's, in the spec's order", () => {
    for (const { hour, zoom } of views) {
      const full = at(hour, zoom, 0);
      for (const step of [1, 2, 3, 4, 5]) {
        const kept = at(hour, zoom, step).filter((item) => item.role === "decoration");
        expect(kept.every((item) => item.role === "decoration" && item.step > step)).toBe(true);
        expect(kept.length).toBe(full.filter((item) => item.role === "decoration" && item.step > step).length);
      }
      expect(at(hour, zoom, 5).some((item) => item.role === "decoration")).toBe(false);
    }
  });

  test("the textured ground, grass tones, earth and stones, is information and stays whole at every step and zoom", () => {
    for (const zoom of [0.25, 0.78, 3]) {
      const texture = (step: number) => {
        const ground = at(12, zoom, step).find((item) => item.kind === "ground");
        expect(ground?.role).toBe("information");
        return ground?.kind === "ground" ? ground.texture : undefined;
      };
      const full = texture(0)!;
      expect(new Set(full.patches.map((patch) => patch.kind))).toEqual(new Set(["sunlit", "shade", "earth", "gravel"]));
      expect(full.pebbles.length).toBeGreaterThan(0);
      const tiles = full.blades.length / 2;
      expect(tiles).toBeGreaterThan(0);
      expect(full.stones.length / 3 / tiles).toBeGreaterThan(0.08);
      expect(full.stones.length / 3 / tiles).toBeLessThan(0.14);
      expect(full.dots.length / tiles).toBeGreaterThan(0.05);
      expect(full.dots.length / tiles).toBeLessThan(0.09);
      for (const step of [1, 2, 3, 4, 5]) expect(texture(step)).toBe(full);
    }
  });

  test("the full village still carries decoration of every step somewhere, so the drops above are real", () => {
    const steps = new Set(views.flatMap(({ hour, zoom }) => at(hour, zoom, 0).flatMap((item) => (item.role === "decoration" ? [item.step] : []))));
    expect([...steps].sort()).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("the hunting ground's game", () => {
  const ground = [...sitesOf(village).values()].find((s) => s.kind === "hunting")!;
  const [gx, gy] = iso(ground.at.x, ground.at.y);
  const at = (step: number, still = false, zoom = 1.6) =>
    sceneList(village, { open: new Map(), now: NOON, still }, { size: SIZE, camera: { x: gx, y: gy, zoom }, light: skyAt(12), labels, step }, measure).items;

  test("is decoration of step 1, so the first quality step drops every animal", () => {
    const game = spyOn(siteprops, "gameProps");
    at(0);
    const made = game.mock.results.flatMap((r) => r.value as { draw: unknown }[]);
    game.mockRestore();
    expect(made.length).toBeGreaterThan(0);
    const props = (step: number) => at(step).filter((item) => item.kind === "prop" && item.role === "decoration" && item.step === 1).length;
    expect(props(0)).toBeGreaterThanOrEqual(made.length);
    expect(props(1)).toBe(0);
  });

  test("never walks with reduced motion, whatever the clock says", () => {
    const paint = spyOn(wildpaint, "paintBeast").mockImplementation(() => {});
    const sites = [...sitesOf(village).values()];
    const props = siteprops.gameProps(sites, () => true, 123.4, true);
    const { ctx } = recorder();
    for (const prop of props) prop.draw(ctx);
    const poses = paint.mock.calls.map((c) => c[4].kind);
    paint.mockRestore();
    expect(poses.length).toBeGreaterThan(0);
    expect(poses).not.toContain("walk");
  });

  test("is not built at all while the view is zoomed out past the level of detail", () => {
    const game = spyOn(siteprops, "gameProps");
    at(0, false, 0.2);
    const calls = game.mock.calls.length;
    game.mockRestore();
    expect(calls).toBe(0);
  });
});

describe("wind, dust and flags are decoration that moves", () => {
  const at = (step: number, state: Partial<SceneState> = {}, zoom = 1.6) =>
    sceneList(village, { open: new Map(), now: NOON, ...state }, { size: SIZE, camera: { x: 0, y: 0, zoom }, light: skyAt(12), labels, step }, measure).items;
  const walker = village.apprentices[0]!;
  const walks = new Map([[walker.id, { apprentice: walker, color: "#c33", path: [{ x: -3, y: 0 }, { x: 3, y: 0 }], start: NOON - 1500, duration: 6000, leaving: false, dest: "x" }]]);
  const trees = (items: SceneItem[]) => items.flatMap((item) => (item.kind === "wind" ? [item] : []));
  const ground = (items: SceneItem[]) => items.find((item) => item.kind === "ground");

  test("the trees that sway and the dust a walker raises are decoration, dropped from step 1", () => {
    const full = at(0, { walks });
    for (const kind of ["wind", "dust"] as const) {
      const found = full.filter((item) => item.kind === kind);
      expect(found.length).toBeGreaterThan(0);
      for (const item of found) expect(item.role === "decoration" && item.step).toBe(1);
      for (const step of [1, 2, 3, 4, 5]) expect(at(step, { walks }).some((item) => item.kind === kind)).toBe(false);
    }
  });

  test("no quality step changes the ground's key", () => {
    for (const zoom of [0.25, 0.45, 1.6]) {
      for (const state of [{}, { still: true }]) {
        const key = (step: number) => (ground(at(step, state, zoom)) as { key: string }).key;
        for (const step of [1, 2, 3, 4, 5]) expect(key(step)).toBe(key(0));
      }
    }
  });

  test("while the trees sway the ground is the one without them, and from step 1 the one that carries them", () => {
    const carries = (step: number) => (ground(at(step)) as { trees: boolean }).trees;
    expect(carries(0)).toBe(false);
    for (const step of [1, 3, 5]) expect(carries(step)).toBe(true);
  });

  test("a tree leans in the wind, and not at all when the camera is far", () => {
    expect(trees(at(0)).some((item) => item.lean !== 0)).toBe(true);
    expect(trees(at(0, {}, 0.45)).every((item) => item.lean === 0)).toBe(true);
  });

  test("a tree's item changes only when its lean step does", () => {
    const frames = [0, 700, 1300, 2900, 5100, 8300].map((ms) => trees(at(0, { now: NOON + ms })));
    let same = 0;
    let moved = 0;
    for (let i = 0; i < frames[0]!.length; i++) {
      for (const [p, q] of frames.flatMap((a, j) => frames.slice(j + 1).map((b) => [a[i]!, b[i]!] as const))) {
        if (p.lean === q.lean) {
          expect({ ...q, lean: 0 }).toEqual({ ...p, lean: 0 });
          same++;
        } else moved++;
      }
    }
    expect(same).toBeGreaterThan(0);
    expect(moved).toBeGreaterThan(0);
  });

  test("a tree keeps one drawing however it leans, and no other tree shares it", () => {
    const [first, second] = trees(at(0));
    const keys = (item: typeof first) => partsOf(item!).map((part) => part.key);
    const [shade, body] = partsOf({ ...first!, lean: 0.05 });
    expect(keys({ ...first!, lean: 0.05 })).toEqual(keys({ ...first!, tree: { ...first!.tree }, lean: 0 }));
    expect(new Set([...keys(first), ...keys(second)]).size).toBe(4);
    const [x, y] = iso(first!.tree.x, first!.tree.y);
    expect([shade!.turn, body!.turn]).toEqual([undefined, { x, y, angle: 0.05 }]);
  });

  test("under reduced motion the trees stand straight, no dust rises and the flags hang", () => {
    const still = at(0, { walks, still: true });
    expect(trees(still).length).toBeGreaterThan(0);
    expect(trees(still).every((item) => item.lean === 0)).toBe(true);
    expect(still.some((item) => item.kind === "dust")).toBe(false);
    const marks = still.flatMap((item) => (item.kind === "marks" ? item.marks : []));
    expect(marks.length).toBeGreaterThan(0);
    expect(marks.every((mark) => !mark.wave)).toBe(true);
  });

  test("flutter is an attribute of the information item, which stays information at every step", () => {
    for (const step of [0, 5]) {
      const marks = at(step).filter((item) => item.kind === "marks");
      expect(marks.every((item) => item.role === "information")).toBe(true);
    }
    expect(at(0).flatMap((item) => (item.kind === "marks" ? item.marks : [])).some((mark) => mark.wave)).toBe(true);
  });

  test("a lake's reeds are drawn live as decoration of step 1, and baked into the ground from there on", () => {
    const reeds = (items: SceneItem[]) => items.flatMap((item) => (item.kind === "reeds" ? [item] : []));
    const full = reeds(at(0));
    expect(full.length).toBeGreaterThan(0);
    for (const item of full) expect(item.role === "decoration" && item.step).toBe(1);
    for (const step of [1, 2, 3, 4, 5]) expect(reeds(at(step))).toHaveLength(0);
    expect(full.every((item) => item.seconds !== undefined)).toBe(true);
  });

  test("the reeds stand straight when the camera is far or motion is reduced", () => {
    const reeds = (items: SceneItem[]) => items.flatMap((item) => (item.kind === "reeds" ? [item] : []));
    for (const items of [at(0, {}, 0.45), at(0, { still: true })]) {
      expect(reeds(items).length).toBeGreaterThan(0);
      expect(reeds(items).every((item) => item.seconds === undefined)).toBe(true);
    }
  });

  test("a reed standing at the edge of the view is drawn close up, though its stretch runs on out of view", () => {
    const zoom = 3;
    const [w, h] = [SIZE.width / zoom / 2 - 5, SIZE.height / zoom / 2 - 5];
    for (const { p } of riverReedsOf(village).flatMap((stretch) => stretch.reeds)) {
      const [x, y] = iso(p.x, p.y);
      for (const [dx, dy] of [[-w, 0], [w, 0], [0, -h], [0, h]] as const) {
        const { items } = sceneList(village, { open: new Map(), now: NOON }, { size: SIZE, camera: { x: x + dx, y: y + dy, zoom }, light: skyAt(12), labels, step: 0 }, measure);
        expect(items.some((item) => item.kind === "reeds" && item.reeds.some((reed) => reed.p === p))).toBe(true);
      }
    }
  });

  test("a gust pushes the smoke over time, and under reduced motion or from step 1 it hangs at its mean", () => {
    const smokeX = (items: SceneItem[]) => items.flatMap((item) => (item.kind === "smoke" ? item.puffs.map((p) => p.x - item.mouth[0]) : []));
    expect(smokeX(at(0)).length).toBeGreaterThan(0);
    expect(smokeX(at(0))).not.toEqual(smokeX(at(0, { now: NOON + 9000 })));
    expect(smokeX(at(0, { still: true }))).toEqual(smokeX(at(1, { still: true })));
    expect(smokeX(at(1))).toEqual(smokeX(at(1, { now: NOON })));
  });

  test("the bushes lean in the wind, and stand straight under reduced motion, at step 1 or when the camera is far", () => {
    const tilts = (items: SceneItem[]) => {
      let rotated = 0;
      const ctx = new Proxy({} as Record<string, unknown>, {
        get: (target, key) => {
          if (key === "rotate") return () => void rotated++;
          if (typeof key === "string" && key.startsWith("create")) return () => ({ addColorStop() {} });
          return key in target ? target[key as string] : () => {};
        },
        set: (target, key, value) => {
          target[key as string] = value;
          return true;
        },
      });
      for (const item of items) if (item.kind === "prop") item.prop.draw(ctx as unknown as Draw2D);
      return rotated;
    };
    // Far enough out to hold a bush wherever the roads leave one to stand.
    const near = 0.8;
    expect(tilts(at(0, {}, near))).toBeGreaterThan(tilts(at(0, { still: true }, near)));
    expect(tilts(at(1, {}, near))).toBe(tilts(at(0, { still: true }, near)));
    expect(tilts(at(0, {}, 0.45))).toBe(tilts(at(0, { still: true }, 0.45)));
  });

  test("the lake's waves are decoration of step 2", () => {
    const life = at(0).find((item) => item.kind === "lake-life");
    expect(life?.role === "decoration" && life.step).toBe(2);
  });

  test("the river's current is decoration of step 2, shows only from close up, runs with the clock, and stands still under reduced motion", () => {
    const over = (step: number, state: Partial<SceneState> = {}, zoom = 1.6) => {
      const [x, y] = riverFlowOf(village)[2]!.reach[4]!;
      const { items } = sceneList(village, { open: new Map(), now: NOON, ...state }, { size: SIZE, camera: { x, y, zoom }, light: skyAt(12), labels, step }, measure);
      return items.flatMap((item) => (item.kind === "current" ? [item] : []));
    };
    const keys = (items: ReturnType<typeof over>) => items.map((item) => stillKeyOf(item));
    expect(over(0).length).toBeGreaterThan(0);
    for (const item of over(0)) expect(item.role === "decoration" && item.step).toBe(2);
    expect(over(1)).toHaveLength(over(0).length);
    for (const step of [2, 3, 4, 5]) expect(over(step)).toHaveLength(0);
    const fit = fitCamera(islandBounds(islandRadius(village)), SIZE).zoom;
    expect(fit).toBeLessThan(WIND_ZOOM);
    for (const far of [fit, WIND_ZOOM - 0.01]) expect(over(0, {}, far)).toHaveLength(0);
    expect(over(0, {}, WIND_ZOOM).length).toBeGreaterThan(0);
    expect(keys(over(0, { now: NOON + 100 }))).not.toEqual(keys(over(0)));
    expect(keys(over(0))).not.toContain(undefined);
    expect(keys(over(0, { still: true, now: NOON + 100 }))).toEqual(keys(over(0, { still: true })));
  });
});

describe("night lights", () => {
  const sheet: Sheet = new Map([
    ["busy", { forge: false, repo: "o/busy" }],
    ["empty", { forge: false, repo: "o/empty" }],
  ]);
  const sources = { sheet, slots: {}, commits: { "o/busy": 40, "o/empty": 40 }, outside: new Set<string>() };
  const staffed = buildVillage({ sessions: [{ id: "s1", project: "busy" }] }, sources);
  const deserted = buildVillage({ sessions: [] }, sources);
  const camera = { x: 0, y: 0, zoom: 1 };
  const shop = (from: Village, project: string) => from.workshops.find((w) => w.project === project)!;
  const building = (items: SceneItem[], project: string) => {
    const item = items.find((i) => i.kind === "building" && i.workshop.project === project);
    if (item?.kind !== "building") throw new Error(`no building for ${project}`);
    return item;
  };
  const glowsAt = (items: SceneItem[], of: string, points: Pt[]) =>
    items.filter((i) => i.kind === "glow" && i.of === of && points.some(([x, y]) => Math.hypot(i.at[0] - x, i.at[1] - y) < 0.5));
  const windowsOf = (from: Village, project: string) => windowGlows(shop(from, project)).map((p) => toScreen(camera, p, SIZE));
  const doorOf = (from: Village, project: string) => [toScreen(camera, doorGlow(shop(from, project)), SIZE)];

  test("at night a workshop with an agent has lit windows and a lit door, and one without stays dark", () => {
    const { items } = listAt(camera, 22, staffed);
    expect(building(items, "busy").look.lit).toBe(true);
    expect(building(items, "empty").look.lit).toBe(false);
    expect(glowsAt(items, "window", windowsOf(staffed, "busy"))).toHaveLength(2);
    expect(glowsAt(items, "door", doorOf(staffed, "busy"))).toHaveLength(1);
    expect(glowsAt(items, "window", windowsOf(staffed, "empty"))).toHaveLength(0);
    expect(glowsAt(items, "door", doorOf(staffed, "empty"))).toHaveLength(0);
  });

  test("the windows go dark when the last agent leaves", () => {
    const { items } = listAt(camera, 22, deserted);
    expect(building(items, "busy").look.lit).toBe(false);
    expect(glowsAt(items, "window", windowsOf(deserted, "busy"))).toHaveLength(0);
    expect(glowsAt(items, "door", doorOf(deserted, "busy"))).toHaveLength(0);
  });

  test("by day no window is lit, agent or not", () => {
    const { items } = listAt(camera, 12, staffed);
    expect(building(items, "busy").look.lit).toBe(false);
    expect(items.some((i) => i.kind === "glow")).toBe(false);
  });

  test("in the Forge only the bays of members with an agent light their window", () => {
    const smiths: Sheet = new Map(["a", "b", "c", "d", "e", "f"].map((p) => [p, { forge: true, repo: `o/${p}` }]));
    const forge = buildVillage({ sessions: [{ id: "s1", project: "a" }] }, { sheet: smiths, slots: {}, commits: {}, outside: new Set<string>() });
    const crew = forgeMembers(forge.workshops);
    const all = new Set(crew.map((w) => w.project));
    const lit = forgeGlows(crew, new Set(["a"])).windows;
    const dark = forgeGlows(crew, all).windows.filter((p) => !lit.some((q) => q[0] === p[0] && q[1] === p[1]));
    expect(lit.length).toBeGreaterThan(0);
    expect(dark.length).toBeGreaterThan(0);
    const { items } = listAt(camera, 22, forge);
    const screen = (points: Pt[]) => points.map((p) => toScreen(camera, p, SIZE));
    expect(glowsAt(items, "window", screen(lit))).toHaveLength(lit.length);
    expect(glowsAt(items, "window", screen(dark))).toHaveLength(0);
  });

  test("a lit window or door is information, and the lamp posts and lanterns are ambient light, dropped at step 4", () => {
    const { items } = listAt(camera, 22, staffed);
    const roles = new Map<string, unknown>();
    for (const item of items) {
      if (item.kind === "glow") roles.set(item.of, item.role === "information" ? "information" : item.step);
      if (item.kind === "lamps") roles.set("lamps", item.role === "information" ? "information" : item.step);
    }
    expect(Object.fromEntries(["window", "door", "pool", "head", "lamps"].map((of) => [of, roles.get(of)]))).toEqual({
      window: "information",
      door: "information",
      pool: 4,
      head: 4,
      lamps: 4,
    });
  });

  test("at the last quality step the lit window and door are still drawn and the ambient light is gone", () => {
    const { items } = sceneList(staffed, { open: new Map(), now: NOON }, { size: SIZE, camera, light: skyAt(22), labels, step: 5 }, measure);
    expect(glowsAt(items, "window", windowsOf(staffed, "busy"))).toHaveLength(2);
    expect(glowsAt(items, "door", doorOf(staffed, "busy"))).toHaveLength(1);
    expect(items.some((i) => (i.kind === "glow" && (i.of === "pool" || i.of === "head")) || i.kind === "lamps")).toBe(false);
  });
});

describe("the sun's shadows", () => {
  const shadowsAt = (hour: number) => list(0.78, hour).items.filter((item) => item.kind === "shadows");
  const tipAt = (hour: number) => {
    const [shadows] = shadowsAt(hour);
    if (shadows?.kind !== "shadows") throw new Error(`no shadows at ${hour}h`);
    return iso(shadows.sun.dx, shadows.sun.dy);
  };

  test("are one decoration item, the last step dropped, cast by buildings, trees and dwarves", () => {
    for (const hour of [8, 14, 19]) {
      const [shadows, ...more] = shadowsAt(hour);
      expect(more).toEqual([]);
      if (shadows?.kind !== "shadows") throw new Error(`no shadows at ${hour}h`);
      expect(shadows.role === "decoration" && shadows.step).toBe(5);
      const { casters } = shadows;
      const blobs = casters.filter((c) => c.kind === "blob");
      expect(casters.filter((c) => c.kind === "box").length).toBeGreaterThan(0);
      expect(blobs.filter((c) => c.reach === 0.45).length).toBeGreaterThan(0);
      expect(blobs.filter((c) => c.reach === 0.35 && c.half === 6).length).toBeGreaterThan(0);
    }
  });

  test("fall west in the morning, east at dusk, and are shortest in the middle of the day", () => {
    expect(tipAt(8)[0]).toBeLessThan(0);
    expect(tipAt(19)[0]).toBeGreaterThan(0);
    const length = (hour: number) => Math.hypot(...tipAt(hour));
    expect(length(14)).toBeLessThan(length(8));
    expect(length(14)).toBeLessThan(length(19));
  });

  test("are gone at night", () => {
    for (const hour of [22, 3]) expect(shadowsAt(hour)).toEqual([]);
  });
});

describe("a workshop's chimney smokes by the agents working inside", () => {
  const home = village.workshops.find((w) => !w.inForge && styleFor(w).kind !== "hall")!;
  const f = footprintOf(home);
  const mouth = chimneyMouth(f, f.x + f.w * 0.78, f.y + f.d * 0.3);
  const agent = (i: number, facts: { ended: boolean; waitingForHuman: boolean }) => ({ id: `${home.project}-smoke-${i}`, project: home.project, place: "workshop" as const, nameplate: home.project, facts });
  const working = { ended: false, waitingForHuman: false };
  const plumeWith = (crew: ReturnType<typeof agent>[]) => {
    const others = village.apprentices.filter((a) => a.project !== home.project);
    const { items } = listAt({ x: 0, y: 0, zoom: 1 }, 12, { ...village, apprentices: [...others, ...crew] });
    return items.flatMap((item) => (item.kind === "smoke" && item.mouth[0] === mouth[0] && item.mouth[1] === mouth[1] ? [item] : []));
  };

  test("an empty workshop draws no smoke at all", () => {
    expect(plumeWith([])).toEqual([]);
  });

  test("one working agent draws a thread, several a column, both information", () => {
    const [thread] = plumeWith([agent(0, working)]);
    const [column] = plumeWith([agent(0, working), agent(1, working), agent(2, working)]);
    expect(thread!.plume).toBe("thread");
    expect(column!.plume).toBe("column");
    expect(thread!.role).toBe("information");
    expect(column!.role).toBe("information");
  });

  test("a quality step keeps the plume and its shape, and drops only the extra layers", () => {
    const crew = [agent(0, working), agent(1, working)];
    const others = village.apprentices.filter((a) => a.project !== home.project);
    const smokeAt = (step: number) =>
      sceneList({ ...village, apprentices: [...others, ...crew] }, { open: new Map(), now: NOON }, { size: SIZE, camera: { x: 0, y: 0, zoom: 1 }, light: skyAt(22), labels, step }, measure).items.flatMap(
        (item) => (item.kind === "smoke" && item.mouth[0] === mouth[0] && item.mouth[1] === mouth[1] ? [item] : []),
      );
    const [full] = smokeAt(0);
    for (const step of [1, 3, 5]) {
      const [cut] = smokeAt(step);
      expect([cut!.role, cut!.plume, cut!.puffs.length]).toEqual(["information", "column", full!.puffs.length]);
    }
    expect([full!.rich, smokeAt(1)[0]!.rich]).toEqual([true, false]);
  });

  test("by night the plume is lit from the chimney and by day it is shaded instead", () => {
    const crew = [agent(0, working)];
    const others = village.apprentices.filter((a) => a.project !== home.project);
    const lightOf = (hour: number) => {
      const { items } = listAt({ x: 0, y: 0, zoom: 1 }, hour, { ...village, apprentices: [...others, ...crew] });
      const [item] = items.flatMap((i) => (i.kind === "smoke" && i.mouth[0] === mouth[0] && i.mouth[1] === mouth[1] ? [i] : []));
      return { warm: item!.warm, day: item!.day };
    };
    expect(lightOf(12)).toEqual({ warm: 0, day: 1 });
    expect(lightOf(23).warm).toBeGreaterThan(0.5);
    expect(lightOf(23).day).toBeLessThan(0.5);
  });

  test("an agent that waits, or has ended, adds no smoke", () => {
    expect(plumeWith([agent(0, { ended: false, waitingForHuman: true }), agent(1, { ended: true, waitingForHuman: false })])).toEqual([]);
    expect(plumeWith([agent(0, working), agent(1, { ended: false, waitingForHuman: true })])[0]!.plume).toBe("thread");
  });
});

describe("weeds grow on a forgotten workshop", () => {
  const shop = village.workshops.find((w) => !w.inForge)!;
  const quiet = (memory: NonNullable<Village["memory"]>): Village => ({ ...village, memory });
  const weedsAt = (from: Village, step = 0, zoom = 1) =>
    sceneList(from, { open: new Map(), now: NOON }, { size: SIZE, camera: { x: 0, y: 0, zoom }, light: skyAt(12), labels, step }, measure).items.flatMap((item) =>
      item.kind === "weeds" ? [item] : [],
    );
  const idleFor = (weeks: number) => quiet({ wear: {}, lastActive: { [shop.project]: NOON - weeks * WEEK_MS } });

  test("none before 2 weeks, and none for a workshop the village has no clock for", () => {
    expect(weedsAt(idleFor(0))).toEqual([]);
    expect(weedsAt(idleFor(2))).toEqual([]);
    expect(weedsAt(village)).toEqual([]);
    expect(weedsAt(quiet({ wear: {}, lastActive: {} }))).toEqual([]);
  });

  test("grow from 2 weeks to full cover at 4, on that workshop only", () => {
    const cover = (weeks: number) => weedsAt(idleFor(weeks)).map((item) => [item.project, item.cover]);
    expect(cover(2.5)).toEqual([[shop.project, 0.25]]);
    expect(cover(3)).toEqual([[shop.project, 0.5]]);
    expect(cover(4)).toEqual([[shop.project, 1]]);
    expect(cover(9)).toEqual([[shop.project, 1]]);
  });

  test("recede after new activity, over days", () => {
    const back = (days: number) =>
      weedsAt(quiet({ wear: {}, lastActive: { [shop.project]: NOON - days * 86_400_000 }, receding: { [shop.project]: { from: 1, at: NOON - days * 86_400_000 } } })).map((item) => item.cover);
    expect(back(0)).toEqual([1]);
    expect(back(1)).toEqual([0.65]);
    expect(back(RECEDES_MS / 86_400_000 / 2)).toEqual([0.5]);
    expect(back(RECEDES_MS / 86_400_000)).toEqual([]);
  });

  test("are information, drawn at every quality step, in the far view too", () => {
    for (const zoom of [0.25, 1, 1.6]) {
      for (const step of [0, 1, 2, 3, 4, 5]) {
        const [item] = weedsAt(idleFor(3), step, zoom);
        expect(item!.role).toBe("information");
      }
    }
    expect(weedsAt(idleFor(3), 0, 0.25)[0]!.lod).toBe(true);
    expect(weedsAt(idleFor(3), 0, 1)[0]!.lod).toBe(false);
  });

  test("the forge's workshops have no building of their own to overgrow", () => {
    const station: Workshop = { project: "anvil", name: "anvil", plot: forgePlot(0), inForge: true, tier: "cabin" };
    const forged: Village = { ...village, workshops: [...village.workshops, station], memory: { wear: {}, lastActive: { anvil: NOON - 4 * WEEK_MS } } };
    expect(weedsAt(forged)).toEqual([]);
  });
});
