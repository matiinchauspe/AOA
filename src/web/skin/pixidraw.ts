import { Color, Container, FillGradient, Graphics, GraphicsContext, Matrix, Sprite, Texture } from "pixi.js";
import type { Draw2D } from "./draw2d";
import type { Turn } from "./engine";

type Mat = readonly [a: number, b: number, c: number, d: number, e: number, f: number];
type Paint = string | CanvasGradient | CanvasPattern;

const IDENTITY: Mat = [1, 0, 0, 1, 0, 0];
const UPRIGHT: Turn = { x: 0, y: 0, angle: 0 };
const TAU = Math.PI * 2;

/** How far, in device pixels, a flattened curve may stray from the true one. */
const FLAT = 0.1;

/** A recording copies `pts`: the path stays open across items, so the next one may still extend it. */
interface Sub {
  pts: number[];
  closed: boolean;
}

type Style =
  | { color: number; alpha: number; texture?: undefined; matrix?: undefined }
  | { texture: Texture; matrix: Matrix; textureSpace: "global"; alpha: number; color?: undefined };
type Line = Style & { width: number; cap: CanvasLineCap; join: CanvasLineJoin };

type Cmd =
  | { k: "fill"; polys: number[][]; style: Style }
  | { k: "rect"; rect: [number, number, number, number]; style: Style }
  | { k: "stroke"; polys: number[][]; closed: boolean[]; line: Line };

type Node =
  | { k: "g"; cmds: Cmd[] }
  | { k: "h"; mask: number[][]; evenodd: boolean; kids: Node[] }
  | { k: "s"; texture: Texture; m: number[]; alpha: number }
  | { k: "p"; piece: Piece; m: Mat };

interface Piece {
  context: GraphicsContext;
  frame: number;
}

/** A gradient's colours, baked. Where each item puts them travels in its `matrix`, so items that move share one. */
interface Ramp {
  kind: "linear" | "radial";
  texture: Texture;
  /** From the texture's pixels to a gradient of length, or outer radius, 1. */
  unit: Matrix;
  frame: number;
}

interface Held {
  nodes: Node[];
  root: Container;
  frame: number;
}

interface Memo {
  held: Held;
  flat: number;
  ramps: Ramp[];
  pieces: Piece[];
}

interface Keep {
  /** More frames are coming, so the redraws a flattening step causes may be spread over them. */
  late?: boolean;
  /** Left on auto, Pixi gives a `Graphics` of 200 vertices or more a draw call of its own. */
  batched?: boolean;
  turn?: Turn;
}

export const LATE_REDRAWS = 24;

/** Several times a busy frame's distinct colours, so a steady scene does not empty the cache every frame. */
export const COLOR_LIMIT = 8192;

export const RAMP_LIMIT = 96;

interface Run {
  group: Container;
  roots: Container[];
  frame: number;
}

class StopGradient implements CanvasGradient {
  readonly stops: { offset: number; color: string }[] = [];
  constructor(
    readonly kind: "linear" | "radial",
    readonly args: readonly number[],
  ) {}

  addColorStop(offset: number, color: string) {
    this.stops.push({ offset, color });
  }
}

interface Snapshot {
  m: Mat;
  fillStyle: Paint;
  strokeStyle: Paint;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  lineDashOffset: number;
  dash: number[];
  globalAlpha: number;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  target: Node[] | undefined;
  item: Node[] | undefined;
}

const colors = new Map<string, { color: number; alpha: number }>();
export const heldColors = () => colors.size;

function colorOf(css: string) {
  let held = colors.get(css);
  if (!held) {
    try {
      const c = new Color(css);
      held = { color: c.toNumber(), alpha: c.alpha };
    } catch {
      console.warn(`Pixi painter: unreadable colour ${css}`);
      held = { color: 0, alpha: 1 };
    }
    if (colors.size >= COLOR_LIMIT) colors.clear();
    colors.set(css, held);
  }
  return held;
}

const apply = (m: Mat, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const times = (m: Mat, n: Mat): Mat => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
const scaleOf = (m: Mat) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

function sizeOf(font: string) {
  return Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 10);
}

/**
 * Paths are flattened here, in stage coordinates, so every transform, dash and gradient lives in one
 * place instead of in Pixi's path transforms.
 */
export class PixiDraw implements Draw2D {
  fillStyle: Paint = "#000";
  strokeStyle: Paint = "#000";
  lineWidth = 1;
  lineCap: CanvasLineCap = "butt";
  lineJoin: CanvasLineJoin = "miter";
  lineDashOffset = 0;
  globalAlpha = 1;
  font = "10px sans-serif";
  textAlign: CanvasTextAlign = "start";
  textBaseline: CanvasTextBaseline = "alphabetic";

  private base: Mat = IDENTITY;
  private detail = 1;
  private flat = 1;
  private m: Mat = IDENTITY;
  private dash: number[] = [];
  private stack: Snapshot[] = [];
  private subs: Sub[] = [];
  private cur: Sub | undefined;
  private at: [number, number] | undefined;
  private segment: Container | undefined;
  private item: Node[] | undefined;
  private target: Node[] | undefined;
  private g: Cmd[] | undefined;
  private frame = 0;
  private redrawn = 0;
  private readonly holders = { free: [] as Container[], used: [] as Container[] };
  private readonly held = new Map<number, Held[]>();
  private kept: Container[] = [];
  private readonly runs = new Map<Container, Run>();
  private readonly ramps = new Map<string, Ramp>();
  private readonly spare = { linear: [] as Texture[], radial: [] as Texture[] };
  private readonly words = new Map<string, { texture: Texture; frame: number }>();
  private readonly images = new Map<HTMLCanvasElement, Texture>();
  private readonly memos = new Map<string, Memo>();
  private readonly pieces = new Map<string, Piece>();
  private recording: { ramps: Ramp[]; pieces: Piece[]; volatile: boolean } | undefined;
  private measurer: CanvasRenderingContext2D | undefined;

  begin() {
    this.frame++;
    this.redrawn = 0;
    for (const h of this.holders.used) {
      h.removeFromParent();
      h.removeChildren();
    }
    this.holders.free.push(...this.holders.used.splice(0));
    this.segment = undefined;
    this.kept = [];
  }

  /** A kept item re-asked for its gradients and words when its painter ran, so sweeping here can't drop one it holds. */
  end() {
    this.place();
    for (const [first, run] of this.runs) if (run.frame !== this.frame) run.group.destroy(), this.runs.delete(first);
    for (const [key, memo] of this.memos) if (memo.held.frame !== this.frame) this.memos.delete(key);
    for (const [hash, list] of this.held) {
      const kept = list.filter((h) => h.frame === this.frame || (h.root.destroy({ children: true }), false));
      if (kept.length === 0) this.held.delete(hash);
      else if (kept.length !== list.length) this.held.set(hash, kept);
    }
    for (const [name, piece] of this.pieces) if (piece.frame !== this.frame) piece.context.destroy(), this.pieces.delete(name);
    if (this.words.size > 400) {
      for (const [key, word] of this.words) if (word.frame !== this.frame) word.texture.destroy(true), this.words.delete(key);
    }
    // Set aside, never destroyed: Pixi binds a large `Graphics`'s textures in groups it caches for good.
    if (this.ramps.size > RAMP_LIMIT) {
      for (const [key, ramp] of this.ramps) if (ramp.frame !== this.frame) this.spare[ramp.kind].push(ramp.texture), this.ramps.delete(key);
    }
  }

  /** `base` is the segment's device-pixel transform, which painters reading `getTransform` see. */
  open(base: { scale: number; e: number; f: number }): Container {
    this.place();
    const holder = this.take(this.holders, () => new Container());
    holder.scale.set(base.scale);
    holder.position.set(base.e, base.f);
    this.segment = holder;
    this.base = [base.scale, 0, 0, base.scale, base.e, base.f];
    this.detail = base.scale;
    // Curves flatten to the zoom rounded up to a half octave, so a zoom between two steps redraws nothing.
    this.flat = 2 ** (Math.ceil(Math.log2(base.scale) * 2) / 2);
    this.m = IDENTITY;
    this.stack = [];
    this.dash = [];
    this.fillStyle = this.strokeStyle = "#000";
    this.lineWidth = 1;
    this.lineCap = "butt";
    this.lineJoin = "miter";
    this.lineDashOffset = 0;
    this.globalAlpha = 1;
    this.textAlign = "start";
    this.textBaseline = "alphabetic";
    this.beginPath();
    return holder;
  }

  /**
   * Keeps an item's display objects while it paints the same, so Pixi neither rebuilds nor re-tessellates it.
   * A `key` must name everything the painter reads, since a keyed item may be reused without running the painter.
   */
  paint(draw: (ctx: this) => void, key?: string, { late = false, batched = false, turn }: Keep = {}) {
    const segment = this.into();
    const last = key === undefined ? undefined : this.memos.get(key);
    const memo = last && last.held.frame === this.frame - 1 && !last.held.root.destroyed ? last : undefined;
    const stepOff = late && memo && memo.flat !== this.flat && memo.flat <= this.flat * 1.5 && this.flat <= memo.flat * 1.5;
    if (memo && (memo.flat === this.flat || (stepOff && ++this.redrawn > LATE_REDRAWS))) {
      memo.held.frame = this.frame;
      pose(memo.held.root, turn);
      for (const ramp of memo.ramps) ramp.frame = this.frame;
      for (const piece of memo.pieces) piece.frame = this.frame;
      this.kept.push(memo.held.root);
      return;
    }
    const nodes: Node[] = [];
    this.item = this.target = nodes;
    this.g = undefined;
    const recording = key === undefined ? undefined : { ramps: [], pieces: [], volatile: false };
    this.recording = recording;
    try {
      draw(this);
    } finally {
      this.item = this.target = undefined;
      this.g = undefined;
      this.recording = undefined;
    }
    if (nodes.length === 0) return;
    const hash = hashOf(nodes, 0x811c9dc5);
    let list = this.held.get(hash);
    let held = list?.find((h) => h.frame !== this.frame && same(h.nodes, nodes));
    if (held) {
      held.frame = this.frame;
      this.kept.push(held.root);
    } else {
      const root = new Container();
      build(nodes, root, batched);
      held = { nodes, root, frame: this.frame };
      if (list) list.push(held);
      else this.held.set(hash, [held]);
      this.place();
      segment.addChild(root);
    }
    pose(held.root, turn);
    if (key !== undefined && recording && !recording.volatile) this.memos.set(key, { held, flat: this.flat, ramps: recording.ramps, pieces: recording.pieces });
  }

  /**
   * Pixi re-batches a whole render group whenever one `Graphics` in it changes, and some item moves
   * nearly every frame. Kept items between two changing ones go in a render group of their own, which
   * Pixi leaves batched for as long as the same items, in the same order, fill it.
   */
  private place() {
    const roots = this.kept;
    if (roots.length === 0) return;
    this.kept = [];
    const segment = this.into();
    if (roots.length === 1) {
      segment.addChild(roots[0]!);
      return;
    }
    let run = this.runs.get(roots[0]!);
    if (!run || !sameList(run.roots, roots)) {
      run?.group.destroy();
      const group = new Container({ isRenderGroup: true });
      group.addChild(...roots);
      run = { group, roots, frame: this.frame };
      this.runs.set(roots[0]!, run);
    }
    run.frame = this.frame;
    segment.addChild(run.group);
  }

  destroy() {
    for (const { group } of this.runs.values()) group.destroy();
    this.runs.clear();
    for (const list of this.held.values()) for (const h of list) h.root.destroy({ children: true });
    for (const h of [...this.holders.free, ...this.holders.used]) h.destroy();
    for (const { texture } of this.words.values()) texture.destroy(true);
    for (const texture of this.images.values()) texture.destroy(true);
    this.images.clear();
    for (const { texture } of this.ramps.values()) texture.destroy(true);
    for (const texture of [...this.spare.linear.splice(0), ...this.spare.radial.splice(0)]) texture.destroy(true);
    for (const { context } of this.pieces.values()) context.destroy();
    this.pieces.clear();
    this.held.clear();
    this.words.clear();
    this.ramps.clear();
  }

  save() {
    this.stack.push({
      m: this.m,
      fillStyle: this.fillStyle,
      strokeStyle: this.strokeStyle,
      lineWidth: this.lineWidth,
      lineCap: this.lineCap,
      lineJoin: this.lineJoin,
      lineDashOffset: this.lineDashOffset,
      dash: this.dash,
      globalAlpha: this.globalAlpha,
      font: this.font,
      textAlign: this.textAlign,
      textBaseline: this.textBaseline,
      target: this.target,
      item: this.item,
    });
  }

  restore() {
    const s = this.stack.pop();
    if (!s) return;
    this.m = s.m;
    this.fillStyle = s.fillStyle;
    this.strokeStyle = s.strokeStyle;
    this.lineWidth = s.lineWidth;
    this.lineCap = s.lineCap;
    this.lineJoin = s.lineJoin;
    this.lineDashOffset = s.lineDashOffset;
    this.dash = s.dash;
    this.globalAlpha = s.globalAlpha;
    this.font = s.font;
    this.textAlign = s.textAlign;
    this.textBaseline = s.textBaseline;
    // A save left open by an earlier item points into what that item already painted.
    const target = s.item === this.item ? s.target : this.item;
    if (target !== this.target) {
      this.target = target;
      // What follows the clipped group paints above it, so it cannot go on into an earlier Graphics.
      this.g = undefined;
    }
  }

  piece(key: string, draw: () => void) {
    // Rounded: a turn shifts the scale's last digits, which would name a new piece every frame.
    const scale = Number(scaleOf(this.m).toFixed(4));
    if (scale === 0) return;
    const name = `${key}|${scale}|${this.flat}|${this.lineWidth}|${this.lineCap}|${this.lineJoin}|${this.globalAlpha}`;
    let held = this.pieces.get(name);
    if (!held) {
      held = { context: this.recorded(scale, draw), frame: this.frame };
      this.pieces.set(name, held);
    }
    held.frame = this.frame;
    this.recording?.pieces.push(held);
    this.nodes().push({ k: "p", piece: held, m: times(this.m, [1 / scale, 0, 0, 1 / scale, 0, 0]) });
    this.g = undefined;
  }

  private recorded(scale: number, draw: () => void): GraphicsContext {
    const { item } = this;
    const nodes: Node[] = [];
    this.save();
    this.item = this.target = nodes;
    this.g = undefined;
    this.m = [scale, 0, 0, scale, 0, 0];
    try {
      this.aside(draw);
    } finally {
      this.item = item;
      this.restore();
    }
    const context = new GraphicsContext();
    for (const node of nodes) {
      if (node.k !== "g") throw new Error("PixiDraw keeps only flat paths in a piece");
      trace(node.cmds, context);
    }
    return context;
  }

  translate(x: number, y: number) {
    this.m = times(this.m, [1, 0, 0, 1, x, y]);
  }

  rotate(angle: number) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    this.m = times(this.m, [c, s, -s, c, 0, 0]);
  }

  scale(x: number, y: number) {
    this.m = times(this.m, [x, 0, 0, y, 0, 0]);
  }

  getTransform() {
    if (this.recording) this.recording.volatile = true;
    const [a, b, c, d, e, f] = times(this.base, this.m);
    return new DOMMatrix([a, b, c, d, e, f]);
  }

  setLineDash(segments: Iterable<number>) {
    const dash = [...segments];
    this.dash = dash.length % 2 ? [...dash, ...dash] : dash;
  }

  createLinearGradient(x0: number, y0: number, x1: number, y1: number): CanvasGradient {
    return new StopGradient("linear", [x0, y0, x1, y1]);
  }

  createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): CanvasGradient {
    return new StopGradient("radial", [x0, y0, r0, x1, y1, r1]);
  }

  beginPath() {
    this.subs = [];
    this.cur = undefined;
    this.at = undefined;
  }

  moveTo(x: number, y: number) {
    const [px, py] = apply(this.m, x, y);
    this.start(px, py);
  }

  lineTo(x: number, y: number) {
    const [px, py] = apply(this.m, x, y);
    if (!this.cur) {
      this.start(...(this.at ?? [px, py]));
      if (!this.at) return;
    }
    this.cur!.pts.push(px, py);
    this.at = [px, py];
  }

  closePath() {
    if (!this.cur) return;
    this.cur.closed = true;
    const [x, y] = [this.cur.pts[0]!, this.cur.pts[1]!];
    this.cur = undefined;
    this.at = [x, y];
  }

  quadraticCurveTo(cx: number, cy: number, x: number, y: number) {
    const [qx, qy] = apply(this.m, cx, cy);
    const [px, py] = apply(this.m, x, y);
    const from = this.begun(qx, qy);
    const n = this.steps(Math.hypot(qx - from[0], qy - from[1]) + Math.hypot(px - qx, py - qy));
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const u = 1 - t;
      this.cur!.pts.push(u * u * from[0] + 2 * u * t * qx + t * t * px, u * u * from[1] + 2 * u * t * qy + t * t * py);
    }
    this.at = [px, py];
  }

  bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number) {
    const [ax, ay] = apply(this.m, c1x, c1y);
    const [bx, by] = apply(this.m, c2x, c2y);
    const [px, py] = apply(this.m, x, y);
    const from = this.begun(ax, ay);
    const n = this.steps(Math.hypot(ax - from[0], ay - from[1]) + Math.hypot(bx - ax, by - ay) + Math.hypot(px - bx, py - by));
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const u = 1 - t;
      this.cur!.pts.push(
        u * u * u * from[0] + 3 * u * u * t * ax + 3 * u * t * t * bx + t * t * t * px,
        u * u * u * from[1] + 3 * u * u * t * ay + 3 * u * t * t * by + t * t * t * py,
      );
    }
    this.at = [px, py];
  }

  arc(x: number, y: number, radius: number, from: number, to: number, ccw = false) {
    this.ellipse(x, y, radius, radius, 0, from, to, ccw);
  }

  ellipse(x: number, y: number, rx: number, ry: number, rotation: number, from: number, to: number, ccw = false) {
    let sweep = to - from;
    if (!ccw) sweep = sweep >= TAU ? TAU : ((sweep % TAU) + TAU) % TAU;
    else sweep = sweep <= -TAU ? -TAU : -((((from - to) % TAU) + TAU) % TAU);
    const fresh = !this.cur;
    this.run(x, y, rx, ry, rotation, from, sweep, fresh && Math.abs(sweep) >= TAU);
  }

  rect(x: number, y: number, w: number, h: number) {
    this.moveTo(x, y);
    this.lineTo(x + w, y);
    this.lineTo(x + w, y + h);
    this.lineTo(x, y + h);
    this.closePath();
  }

  roundRect(x: number, y: number, w: number, h: number, radii?: number | DOMPointInit | Iterable<number | DOMPointInit>) {
    if (w < 0) [x, w] = [x + w, -w];
    if (h < 0) [y, h] = [y + h, -h];
    const given = typeof radii === "number" ? [radii] : radii && Symbol.iterator in Object(radii) ? [...(radii as Iterable<number | DOMPointInit>)] : [0];
    const corner = (i: number) => {
      const r = given[given.length === 4 ? i : given.length === 3 ? [0, 1, 2, 1][i]! : given.length === 2 ? i % 2 : 0] ?? 0;
      return Math.min(typeof r === "number" ? r : (r.x ?? 0), w / 2, h / 2);
    };
    const [tl, tr, br, bl] = [corner(0), corner(1), corner(2), corner(3)] as const;
    this.moveTo(x + tl, y);
    this.lineTo(x + w - tr, y);
    this.cornerTo(x + w - tr, y + tr, tr, -Math.PI / 2);
    this.lineTo(x + w, y + h - br);
    this.cornerTo(x + w - br, y + h - br, br, 0);
    this.lineTo(x + bl, y + h);
    this.cornerTo(x + bl, y + h - bl, bl, Math.PI / 2);
    this.lineTo(x, y + tl);
    this.cornerTo(x + tl, y + tl, tl, Math.PI);
    this.closePath();
  }

  /**
   * Pixi fills each subpath on its own, so translucent ones that overlap darken twice. A painter that
   * names a rule is asking for Canvas's single fill of the whole path: the path becomes a stencil
   * over one rect.
   */
  fill(rule?: CanvasFillRule) {
    const shapes = this.subs.filter((s) => s.pts.length >= 6 && s.pts.every(Number.isFinite));
    if (shapes.length === 0) return;
    if (rule === undefined) {
      this.gfx().push({ k: "fill", polys: shapes.map((s) => s.pts.slice()), style: this.styleOf(this.fillStyle) });
      return;
    }
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const { pts } of shapes) {
      for (let i = 0; i < pts.length; i += 2) {
        x0 = Math.min(x0, pts[i]!);
        x1 = Math.max(x1, pts[i]!);
        y0 = Math.min(y0, pts[i + 1]!);
        y1 = Math.max(y1, pts[i + 1]!);
      }
    }
    this.masked(shapes, rule).push({ k: "g", cmds: [{ k: "rect", rect: [x0, y0, x1 - x0, y1 - y0], style: this.styleOf(this.fillStyle) }] });
    this.g = undefined;
  }

  stroke() {
    const scale = scaleOf(this.m);
    const width = this.lineWidth * scale;
    if (!(width > 0)) return;
    const shapes = this.subs.filter((s) => s.pts.length >= 4 && s.pts.every(Number.isFinite));
    if (shapes.length === 0) return;
    const dash = this.dash.map((d) => d * scale);
    const total = dash.reduce((sum, d) => sum + d, 0);
    const polys: number[][] = [];
    const closed: boolean[] = [];
    for (const s of shapes) {
      if (total > 0) for (const run of dashRuns(s, dash, total, this.lineDashOffset * scale)) polys.push(run), closed.push(false);
      else polys.push(s.pts.slice()), closed.push(s.closed);
    }
    this.gfx().push({ k: "stroke", polys, closed, line: { ...this.styleOf(this.strokeStyle), width, cap: this.lineCap, join: this.lineJoin } });
  }

  clip(rule?: CanvasFillRule) {
    this.target = this.masked(
      this.subs.filter((s) => s.pts.length >= 6 && s.pts.every(Number.isFinite)),
      rule,
    );
    this.g = undefined;
  }

  private masked(shapes: readonly Sub[], rule: CanvasFillRule | undefined): Node[] {
    const kids: Node[] = [];
    this.nodes().push({ k: "h", mask: shapes.map((s) => s.pts.slice()), evenodd: rule === "evenodd", kids });
    return kids;
  }

  private into(): Container {
    if (!this.segment) throw new Error("PixiDraw painted outside a segment: open() one first");
    return this.segment;
  }

  private nodes(): Node[] {
    if (!this.target) throw new Error("PixiDraw painted outside an item: paint() it");
    return this.target;
  }

  fillRect(x: number, y: number, w: number, h: number) {
    this.aside(() => {
      this.rect(x, y, w, h);
      this.fill();
    });
  }

  strokeRect(x: number, y: number, w: number, h: number) {
    this.aside(() => {
      this.rect(x, y, w, h);
      this.stroke();
    });
  }

  measureText(text: string) {
    this.measurer ??= document.createElement("canvas").getContext("2d")!;
    this.measurer.font = this.font;
    return this.measurer.measureText(text);
  }

  /** Words are rasterized by a real 2D canvas, so their glyphs and spacing are the browser's own. */
  fillText(text: string, x: number, y: number) {
    this.word(text, x, y, false);
  }

  strokeText(text: string, x: number, y: number) {
    this.word(text, x, y, true);
  }

  private word(text: string, x: number, y: number, outline: boolean) {
    if (this.recording) this.recording.volatile = true;
    const paint = outline ? this.strokeStyle : this.fillStyle;
    if (typeof paint !== "string" || text === "") return;
    const scale = scaleOf(this.m) * this.detail;
    const size = sizeOf(this.font);
    const pad = Math.ceil(size * 0.6 + (outline ? this.lineWidth : 0)) + 2;
    const width = this.measureText(text).width;
    const w = Math.ceil(width + pad * 2);
    const h = Math.ceil(size * 2.4) + 4;
    const ax = pad + (this.textAlign === "center" ? width / 2 : this.textAlign === "right" || this.textAlign === "end" ? width : 0);
    const ay = h / 2;
    const res = Math.round(scale * 100) / 100;
    // An upright word's sprite sits on whole device pixels, since a texture resampled between pixels blurs;
    // the quarter pixel Canvas would place its glyphs at is rasterized into the texture instead.
    const [m, n, o, d] = this.m;
    const upright = m === d && n === 0 && o === 0;
    const [px, py] = upright ? apply(times(this.base, this.m), x, y) : [0, 0];
    const quarter = Math.round(px * 4) / 4;
    const quarterY = Math.round(py * 4) / 4;
    const fx = upright ? quarter - Math.floor(quarter) : 0;
    const fy = upright ? quarterY - Math.floor(quarterY) : 0;
    const [axd, ayd] = [Math.round(ax * res), Math.round(ay * res)];
    const key = `${fx}|${fy}|${this.font}|${this.textAlign}|${this.textBaseline}|${res}|${outline ? `${this.lineWidth}${this.lineJoin}` : ""}|${paint}|${text}`;
    let word = this.words.get(key);
    if (!word) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.ceil(w * res));
      canvas.height = Math.max(1, Math.ceil(h * res));
      // Chrome takes `-webkit-font-smoothing` from the canvas's computed style when its context is made;
      // a detached canvas misses the page's `antialiased` and draws glyphs about 20% heavier than the page's.
      canvas.style.display = "none";
      document.body.append(canvas);
      const g = canvas.getContext("2d")!;
      g.scale(res, res);
      g.font = this.font;
      g.textAlign = this.textAlign;
      g.textBaseline = this.textBaseline;
      if (outline) {
        g.lineWidth = this.lineWidth;
        g.lineJoin = this.lineJoin;
        g.strokeStyle = paint;
        g.strokeText(text, (axd + fx) / res, (ayd + fy) / res);
      } else {
        g.fillStyle = paint;
        g.fillText(text, (axd + fx) / res, (ayd + fy) / res);
      }
      canvas.remove();
      word = { texture: Texture.from(canvas), frame: this.frame };
      this.words.set(key, word);
    }
    word.frame = this.frame;
    const [b, , , , e, f] = this.base;
    const at = upright
      ? [1 / b, 0, 0, 1 / b, (Math.floor(quarter) - axd - e) / b, (Math.floor(quarterY) - ayd - f) / b]
      : [...times(times(this.m, [1, 0, 0, 1, x - axd / res, y - ayd / res]), [1 / res, 0, 0, 1 / res, 0, 0])];
    this.nodes().push({ k: "s", texture: word.texture, m: at, alpha: this.globalAlpha });
    this.g = undefined;
  }

  /** A canvas is uploaded once: pixels changed after its first draw do not show. */
  drawImage(image: HTMLCanvasElement, dx: number, dy: number, dw: number, dh: number) {
    let texture = this.images.get(image);
    if (!texture) this.images.set(image, (texture = Texture.from(image)));
    const at = times(this.m, [dw / image.width, 0, 0, dh / image.height, dx, dy]);
    this.nodes().push({ k: "s", texture, m: [...at], alpha: this.globalAlpha });
    this.g = undefined;
  }

  private start(x: number, y: number) {
    this.cur = { pts: [x, y], closed: false };
    this.subs.push(this.cur);
    this.at = [x, y];
  }

  /** Canvas opens a subpath at a curve's first point when none is begun. */
  private begun(x: number, y: number): [number, number] {
    if (!this.cur) this.start(this.at?.[0] ?? x, this.at?.[1] ?? y);
    return [this.cur!.pts.at(-2)!, this.cur!.pts.at(-1)!];
  }

  private steps(length: number) {
    return Math.max(4, Math.min(48, Math.ceil((length * this.flat) / 3)));
  }

  private cornerTo(cx: number, cy: number, r: number, from: number) {
    if (r > 0) this.run(cx, cy, r, r, 0, from, Math.PI / 2, false);
  }

  private run(x: number, y: number, rx: number, ry: number, rotation: number, from: number, sweep: number, whole: boolean) {
    const device = Math.max(rx, ry) * scaleOf(this.m) * this.flat;
    const step = 2 * Math.acos(Math.max(0, 1 - FLAT / Math.max(device, FLAT)));
    const n = Math.max(4, Math.min(160, Math.ceil(Math.abs(sweep) / Math.max(step, 0.02))));
    const c = Math.cos(rotation);
    const s = Math.sin(rotation);
    const last = whole ? n - 1 : n;
    for (let i = 0; i <= last; i++) {
      const t = from + (sweep * i) / n;
      const lx = rx * Math.cos(t);
      const ly = ry * Math.sin(t);
      const [px, py] = apply(this.m, x + lx * c - ly * s, y + lx * s + ly * c);
      if (i === 0 && !this.cur) this.start(px, py);
      else this.cur!.pts.push(px, py);
    }
    const [lx, ly] = [this.cur!.pts.at(-2)!, this.cur!.pts.at(-1)!];
    if (whole) this.cur!.closed = true;
    this.at = [lx, ly];
  }

  private aside(draw: () => void) {
    const held = [this.subs, this.cur, this.at] as const;
    this.beginPath();
    draw();
    [this.subs, this.cur, this.at] = held;
  }

  private gfx(): Cmd[] {
    if (!this.g) {
      this.g = [];
      this.nodes().push({ k: "g", cmds: this.g });
    }
    return this.g;
  }

  private take<T>(pool: { free: T[]; used: T[] }, make: () => T): T {
    const item = pool.free.pop() ?? make();
    pool.used.push(item);
    return item;
  }

  private styleOf(paint: Paint): Style {
    if (typeof paint === "string") {
      const { color, alpha } = colorOf(paint);
      return { color, alpha: alpha * this.globalAlpha };
    }
    return this.gradientOf(paint as StopGradient);
  }

  private gradientOf({ kind, args, stops }: StopGradient): Style {
    const at = (i: number) => apply(this.m, args[i]!, args[i + 1]!);
    let ramp: Ramp;
    let place: Matrix;
    if (kind === "linear") {
      const [[x0, y0], [x1, y1]] = [at(0), at(2)];
      ramp = this.rampOf(kind, stops);
      place = new Matrix(x1 - x0, y1 - y0, y0 - y1, x1 - x0, x0, y0);
    } else {
      const [[ix, iy], [x, y]] = [at(0), at(3)];
      const r = args[5]! * scaleOf(this.m);
      ramp = this.rampOf(kind, stops, [(ix - x) / r, (iy - y) / r, args[2]! / args[5]!]);
      place = new Matrix(r, 0, 0, r, x, y);
    }
    return { texture: ramp.texture, matrix: place.append(ramp.unit), textureSpace: "global", alpha: this.globalAlpha };
  }

  private rampOf(kind: Ramp["kind"], stops: StopGradient["stops"], inner: readonly [x: number, y: number, r: number] = [0, 0, 0]): Ramp {
    const [x, y, r] = inner.map((v) => Number(v.toFixed(3))) as [number, number, number];
    const key = `${kind}|${x}|${y}|${r}|${stops.map((s) => `${s.offset}${s.color}`).join(";")}`;
    let ramp = this.ramps.get(key);
    if (!ramp) {
      const colorStops = stops.map(({ offset, color }) => ({ offset, color }));
      const baked = new FillGradient(
        kind === "linear"
          ? { type: kind, start: { x: 0, y: 0 }, end: { x: 1, y: 0 }, colorStops, textureSpace: "global" }
          : { type: kind, center: { x, y }, innerRadius: r, outerCenter: { x: 0, y: 0 }, outerRadius: 1, colorStops, textureSpace: "global" },
      );
      baked.buildGradient();
      const unit = baked.transform;
      let { texture } = baked;
      const spare = this.spare[kind].pop();
      if (spare) {
        spare.source.resource = texture.source.resource;
        spare.source.update();
        texture.destroy(true);
        texture = spare;
      }
      ramp = { kind, texture, unit, frame: this.frame };
      this.ramps.set(key, ramp);
    }
    ramp.frame = this.frame;
    this.recording?.ramps.push(ramp);
    return ramp;
  }
}

/** The pattern starts over on every subpath, as Canvas's does, and a dash that crosses a corner stays one stroke. */
function dashRuns({ pts, closed }: Sub, dash: readonly number[], total: number, offset: number): number[][] {
  const runs: number[][] = [];
  const path = closed ? [...pts, pts[0]!, pts[1]!] : pts;
  let index = 0;
  let phase = ((offset % total) + total) % total;
  while (phase >= dash[index]!) {
    phase -= dash[index]!;
    index = (index + 1) % dash.length;
  }
  let left = dash[index]! - phase;
  let run: number[] = [];
  for (let i = 0; i + 3 < path.length; i += 2) {
    const [ax, ay, bx, by] = [path[i]!, path[i + 1]!, path[i + 2]!, path[i + 3]!];
    const len = Math.hypot(bx - ax, by - ay);
    let at = 0;
    while (at < len) {
      const step = Math.min(left, len - at);
      const on = index % 2 === 0;
      if (on) {
        if (run.length === 0) run.push(ax + ((bx - ax) * at) / len, ay + ((by - ay) * at) / len);
        run.push(ax + ((bx - ax) * (at + step)) / len, ay + ((by - ay) * (at + step)) / len);
      }
      at += step;
      left -= step;
      if (left <= 1e-9) {
        if (on && run.length) runs.push(run), (run = []);
        index = (index + 1) % dash.length;
        left = dash[index]!;
        if (left <= 0) left = 1e-6;
      }
    }
  }
  if (run.length) runs.push(run);
  return runs;
}

const mix = (h: number, v: number) => Math.imul(h ^ v, 0x01000193);

function hashOf(nodes: readonly Node[], h: number): number {
  for (const node of nodes) {
    if (node.k === "g") {
      for (const cmd of node.cmds) {
        h = mix(h, cmd.k.length);
        const polys = cmd.k === "rect" ? [cmd.rect] : cmd.polys;
        for (const pts of polys) {
          h = mix(h, pts.length);
          for (const v of pts) h = mix(h, (v * 256) | 0);
        }
      }
    } else if (node.k === "h") {
      h = mix(hashOf(node.kids, mix(h, 7)), node.mask.length);
    } else if (node.k === "p") {
      h = mix(h, node.piece.context.uid);
      for (const v of node.m) h = mix(h, (v * 256) | 0);
    } else {
      h = mix(mix(h, 11), (node.m[4]! * 256) | 0);
    }
  }
  return h;
}

const sameNumbers = (a: readonly number[], b: readonly number[]) => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

const sameList = <T>(a: readonly T[], b: readonly T[]) => a.length === b.length && a.every((x, i) => x === b[i]);

const samePolys = (a: readonly (readonly number[])[], b: readonly (readonly number[])[]) => a.length === b.length && a.every((pts, i) => sameNumbers(pts, b[i]!));

const sameStyle = (a: Style, b: Style) => a.color === b.color && a.alpha === b.alpha && a.texture === b.texture && (a.matrix === b.matrix || (!!a.matrix && !!b.matrix && a.matrix.equals(b.matrix)));

function sameCmd(a: Cmd, b: Cmd): boolean {
  if (a.k === "fill") return b.k === "fill" && sameStyle(a.style, b.style) && samePolys(a.polys, b.polys);
  if (a.k === "rect") return b.k === "rect" && sameStyle(a.style, b.style) && sameNumbers(a.rect, b.rect);
  return (
    b.k === "stroke" &&
    sameStyle(a.line, b.line) &&
    a.line.width === b.line.width &&
    a.line.cap === b.line.cap &&
    a.line.join === b.line.join &&
    sameNumbers(a.closed.map(Number), b.closed.map(Number)) &&
    samePolys(a.polys, b.polys)
  );
}

function same(a: readonly Node[], b: readonly Node[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const [x, y] = [a[i]!, b[i]!];
    if (x.k === "g") {
      if (y.k !== "g" || x.cmds.length !== y.cmds.length || !x.cmds.every((cmd, j) => sameCmd(cmd, y.cmds[j]!))) return false;
    } else if (x.k === "h") {
      if (y.k !== "h" || x.evenodd !== y.evenodd || !samePolys(x.mask, y.mask) || !same(x.kids, y.kids)) return false;
    } else if (x.k === "p") {
      if (y.k !== "p" || x.piece !== y.piece || !sameNumbers(x.m, y.m)) return false;
    } else if (y.k !== "s" || x.texture !== y.texture || x.alpha !== y.alpha || !sameNumbers(x.m, y.m)) return false;
  }
  return true;
}

function pose(root: Container, { x, y, angle }: Turn = UPRIGHT) {
  root.pivot.set(x, y);
  root.position.set(x, y);
  root.rotation = angle;
}

/**
 * Pixi repeats any texture it fills with, unless a `FillGradient` brought it. One handed a baked texture bakes none.
 * The style is copied because Pixi writes into one that brings a gradient, and ours is compared next frame.
 */
function inkOf<S extends Style>(style: S) {
  if (!style.texture) return style;
  const fill = new FillGradient({ textureSpace: style.textureSpace });
  fill.texture = style.texture;
  fill.transform = style.matrix;
  return { ...style, fill };
}

function trace(cmds: readonly Cmd[], g: GraphicsContext) {
  for (const cmd of cmds) {
    if (cmd.k === "fill") {
      for (const pts of cmd.polys) g.poly(pts, true);
      g.fill(inkOf(cmd.style));
    } else if (cmd.k === "rect") {
      g.rect(...cmd.rect).fill(inkOf(cmd.style));
    } else {
      cmd.polys.forEach((pts, i) => g.poly(pts, cmd.closed[i]));
      g.stroke({ ...inkOf(cmd.line), miterLimit: 10 });
    }
  }
}

function build(nodes: readonly Node[], into: Container, batched: boolean) {
  for (const node of nodes) {
    if (node.k === "g") {
      const g = new Graphics();
      if (batched) g.context.batchMode = "batch";
      trace(node.cmds, g.context);
      into.addChild(g);
    } else if (node.k === "p") {
      const g = new Graphics(node.piece.context);
      g.setFromMatrix(new Matrix(...node.m));
      into.addChild(g);
    } else if (node.k === "h") {
      const mask = new Graphics();
      const filled = node.evenodd ? 1 : node.mask.length;
      for (const pts of node.mask.slice(0, filled)) mask.poly(pts, true);
      mask.fill(0xffffff);
      // Every even-odd clip here is one shape with others inside it. Pixi cuts from the last fill, so they follow it.
      const holes = node.mask.slice(filled);
      for (const pts of holes) mask.poly(pts, true);
      if (holes.length) mask.cut();
      const holder = new Container();
      holder.addChild(mask);
      holder.mask = mask;
      build(node.kids, holder, batched);
      into.addChild(holder);
    } else {
      const sprite = new Sprite(node.texture);
      sprite.alpha = node.alpha;
      const [a, b, c, d, e, f] = node.m as [number, number, number, number, number, number];
      sprite.setFromMatrix(new Matrix(a, b, c, d, e, f));
      into.addChild(sprite);
    }
  }
}
