import { BRAND } from "../../i18n";
import { drawBuilding, fp, solid } from "./buildings";
import type { Camera, Size } from "./camera";
import type { CloudLayer } from "./clouds";
import { drawFarFigure, drawFigure } from "./figure";
import { drawForge, drawLeanTo, drawPlaque } from "./forge";
import type { GroundBake } from "./ground";
import { iso, type Pt } from "./iso";
import { drawScaffold, drawLevelUpLabel } from "./levelup";
import type { Gate } from "./layout";
import { OUTSKIRTS_HALF } from "./layout";
import { drawMarks } from "./marks";
import { drawOwnerLine, drawOwnerYard } from "./owner";
import { drawArrow, drawCaption, drawCluster, drawTag, drawWorkshopPlate, NEEDS_YOU } from "./plates";
import type { Draw2D } from "./draw2d";
import { isLabel, isStanding, type GroundItem, type Label, type Standing, type WorldEngine, type WorldTransform } from "./engine";
import { drawClearing } from "./props";
import type { Spot } from "./roads";
import { BOARD_FONTS, boardSize, spaceOf, type Labels, type SceneList, type Space, type WorldItem } from "./scenelist";
import { drawShadows } from "./shadows";
import { drawLakeLife } from "./siteprops";
import { paintSkyItem, type SkyPaint } from "./skypaint";
import { drawSmoke } from "./smoke";
import { drawSurface } from "./surface";
import { paintGround, paintSoil } from "./terrain";

type Ctx = CanvasRenderingContext2D;

export interface Painter {
  size: Size;
  dpr: number;
  camera: Camera;
  bake: GroundBake;
  clouds: CloudLayer;
  engine?: WorldEngine;
}

export const SIGN_INK = {
  boardTop: "#8a5c34",
  boardBottom: "#6b4426",
  title: "#f6e6c4",
  subtitle: "#f6e6c4",
  counts: "#f3e3c2",
  countsBg: "#7a5232",
};

const FLOWERS = ["#fff7d6", "#ffd84a", "#f29bb5", "#c6b6ff", "#ff9a6b"];

function polygon(ctx: Ctx, pts: Pt[], fill: string, stroke = "rgba(0,0,0,.28)", lw = 1) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lw;
  ctx.stroke();
}

function blot(ctx: Draw2D, x: number, y: number, rx: number, ry: number, fill: string) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
}

function drawSignpost(ctx: Draw2D, at: Spot) {
  const [px, py] = iso(at.x, at.y);
  ctx.beginPath();
  ctx.ellipse(px + 1, py, 5, 2, 0, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(0,0,0,.3)";
  ctx.fill();
  ctx.fillStyle = "#5a3b24";
  ctx.fillRect(px - 1.3, py - 34, 2.6, 34);
  for (const [dy, dir, color] of [
    [-30, 1, "#8a6440"],
    [-23, -1, "#7a5636"],
  ] as const) {
    ctx.beginPath();
    ctx.moveTo(px, py + dy - 3);
    ctx.lineTo(px + dir * 13, py + dy - 3);
    ctx.lineTo(px + dir * 16, py + dy);
    ctx.lineTo(px + dir * 13, py + dy + 3);
    ctx.lineTo(px, py + dy + 3);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = "rgba(40,25,10,.5)";
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }
}

function drawLantern(ctx: Draw2D, at: Spot, lit: boolean) {
  const [px, py] = iso(at.x, at.y);
  ctx.beginPath();
  ctx.ellipse(px + 1, py, 5, 2, 0, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(0,0,0,.3)";
  ctx.fill();
  ctx.fillStyle = "#5a3b24";
  ctx.fillRect(px - 1.3, py - 34, 2.6, 34);
  ctx.fillStyle = lit ? "#ffd27a" : "#d9c38e";
  ctx.fillRect(px - 3.5, py - 42, 7, 9);
  ctx.strokeStyle = "#2b2520";
  ctx.lineWidth = 1;
  ctx.strokeRect(px - 3.5, py - 42, 7, 9);
}

function drawGate(ctx: Draw2D, gate: Gate) {
  const lerp = (a: Spot, b: Spot, u: number) => ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });
  for (const [a, b] of gate.walls) {
    const n = 7;
    for (let k = 0; k < n; k++) {
      const q = lerp(a, b, k / n);
      solid(ctx, q.x - 0.17, q.y - 0.17, 0, 0.34, 0.34, 10 + (k % 2) * 2, k % 3 ? "#9a8f7c" : "#8b806d");
    }
    for (let k = 0; k < n; k++) {
      const q = lerp(a, b, (k + 0.5) / n);
      const [hx, hy] = iso(q.x, q.y, 12);
      blot(ctx, hx, hy - 2, 5.5, 3.6, k % 2 ? "#3b7631" : "#4a8a3c");
    }
  }
  for (const q of gate.posts) {
    const [px, py] = iso(q.x, q.y);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      blot(ctx, px + Math.cos(a) * 9, py + Math.sin(a) * 4.5, 1.7, 1.3, FLOWERS[i % FLOWERS.length]!);
    }
    solid(ctx, q.x - 0.2, q.y - 0.2, 0, 0.4, 0.4, 66, "#6b4426");
    solid(ctx, q.x - 0.26, q.y - 0.26, 66, 0.52, 0.52, 5, "#5a3820");
    ctx.strokeStyle = "rgba(40,25,10,.45)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let v = 10; v < 62; v += 9) {
      const [x0, y0] = iso(q.x - 0.2, q.y + 0.2, v);
      const [x1, y1] = iso(q.x + 0.2, q.y + 0.2, v + 3);
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
    }
    ctx.stroke();
  }
  const [a, b] = gate.posts;
  fp(ctx, [iso(a.x, a.y, 62), iso(b.x, b.y, 62), iso(b.x, b.y, 57), iso(a.x, a.y, 57)], "#5f3d22", "rgba(30,18,8,.6)");
  fp(ctx, [iso(a.x, a.y, 62), iso(b.x, b.y, 62), iso(b.x - 0.15, b.y - 0.15, 62), iso(a.x - 0.15, a.y - 0.15, 62)], "#7a5232");
  const [cx, cy] = iso(gate.g.x, gate.g.y, 57);
  ctx.strokeStyle = "#2b2520";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (const dx of [-30, 30]) {
    ctx.moveTo(cx + dx, cy);
    ctx.lineTo(cx + dx, cy + 6);
  }
  ctx.stroke();
}

function drawWelcomeBoard(ctx: Ctx, at: Pt, labels: Labels, scale: number, hover: boolean) {
  ctx.save();
  ctx.translate(at[0], at[1]);
  ctx.scale(scale, scale);
  const { tw, w, h, cw, y, y2 } = boardSize(ctx, labels);
  const x = -w / 2;
  ctx.fillStyle = "rgba(0,0,0,.35)";
  ctx.beginPath();
  ctx.roundRect(x + 2, y + 3, w, h, 6);
  ctx.fill();
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, SIGN_INK.boardTop);
  g.addColorStop(1, SIGN_INK.boardBottom);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 6);
  ctx.fill();
  ctx.strokeStyle = "rgba(40,22,10,.45)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const yy of [y + 15, y + 31]) {
    ctx.moveTo(x + 3, yy);
    ctx.lineTo(x + w - 3, yy);
  }
  ctx.stroke();
  ctx.strokeStyle = hover ? "#f5c45e" : "#3b2414";
  ctx.lineWidth = hover ? 2.5 : 1.6;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 6);
  ctx.stroke();
  for (const nx of [x + 6, x + w - 6]) for (const ny of [y + 6, y + h - 6]) blot(ctx, nx, ny, 1.6, 1.6, "#2b2520");
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = SIGN_INK.title;
  ctx.font = BOARD_FONTS.title;
  ctx.fillText(BRAND, 6, y + 18);
  ctx.fillStyle = "#2b2520";
  ctx.fillRect(-tw / 2 - 14, y + 15, 10, 4);
  ctx.fillRect(-tw / 2 - 12, y + 19, 6, 3);
  ctx.fillRect(-tw / 2 - 15, y + 22, 12, 2.5);
  ctx.font = BOARD_FONTS.subtitle;
  ctx.fillStyle = SIGN_INK.subtitle;
  ctx.fillText(labels.subtitle, 0, y + 36);
  ctx.font = BOARD_FONTS.counts;
  ctx.strokeStyle = "#2b2520";
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  for (const side of [-1, 1]) {
    ctx.moveTo(side * (cw / 2 - 10), y + h);
    ctx.lineTo(side * (cw / 2 - 10), y2);
  }
  ctx.stroke();
  ctx.fillStyle = "rgba(0,0,0,.3)";
  ctx.beginPath();
  ctx.roundRect(-cw / 2 + 1.5, y2 + 2, cw, 18, 4);
  ctx.fill();
  ctx.fillStyle = SIGN_INK.countsBg;
  ctx.beginPath();
  ctx.roundRect(-cw / 2, y2, cw, 18, 4);
  ctx.fill();
  ctx.strokeStyle = "#3b2414";
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.fillStyle = SIGN_INK.counts;
  ctx.fillText(labels.counts, 0, y2 + 9.5);
  ctx.restore();
}

export function paintScene(ctx: Ctx, list: SceneList, { size, dpr, camera, bake, clouds, engine }: Painter) {
  const zoom = camera.zoom;
  const world = { dpr: dpr * zoom, e: dpr * (size.width / 2 - camera.x * zoom), f: dpr * (size.height / 2 - camera.y * zoom) };
  const lamps: number[] = [];
  const glows = list.items.some((item) => item.kind === "lamps") ? lamps : undefined;
  const sky: SkyPaint = { size, dpr, lamps, clouds: { layer: clouds, width: size.width, height: size.height, world: [zoom, 0, 0, zoom, world.e / dpr, world.f / dpr] as const } };
  const toPixels = engine && { engine, world: { scale: world.dpr, e: world.e, f: world.f } };
  const { items } = list;
  let space: Space | undefined;
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    const want = spaceOf(item);
    if (want !== space) {
      if (want === "world") ctx.setTransform(world.dpr, 0, 0, world.dpr, world.e, world.f);
      else ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      space = want;
    }
    if ("slot" in item) paintSkyItem(ctx, item, sky);
    else if (item.kind === "ground") paintGroundItem(ctx, item, bake, toPixels);
    else if (toPixels && isStanding(item)) {
      let end = i + 1;
      while (end < items.length && isStanding(items[end]!)) end++;
      const before = glows?.length;
      if (paintRun(ctx, items.slice(i, end) as Standing[], (c, one) => paintStanding(c, one, glows), toPixels.engine, toPixels.world)) i = end - 1;
      else {
        glows?.splice(before ?? 0);
        paintItem(ctx, item, glows);
      }
    } else if (toPixels && isLabel(item)) {
      let end = i + 1;
      while (end < items.length && isLabel(items[end]!)) end++;
      if (paintRun(ctx, items.slice(i, end) as Label[], paintLabel, toPixels.engine, { scale: dpr, e: 0, f: 0 })) i = end - 1;
      else paintItem(ctx, item, glows);
    } else paintItem(ctx, item, glows);
  }
}

function paintRun<T extends Standing | Label>(ctx: Ctx, run: T[], draw: (ctx: Draw2D, item: T) => void, engine: WorldEngine, world: WorldTransform): boolean {
  const painted = engine.paintItems(run, draw, world, ctx.canvas.width, ctx.canvas.height);
  if (!painted) return false;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(painted, 0, 0);
  ctx.restore();
  return true;
}

function paintGroundItem(ctx: Ctx, item: GroundItem, bake: GroundBake, other: { engine: WorldEngine; world: WorldTransform } | undefined) {
  const { key, frame, radius, drawn, village, fields } = item;
  const surface = bake.ensure(key, (g) => paintGround(g, frame, radius, village, fields));
  const painted = other?.engine.paintGround(item, surface && { canvas: surface, version: bake.version }, other.world, ctx.canvas.width, ctx.canvas.height);
  if (surface) ctx.imageSmoothingQuality = "high";
  if (painted) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(painted, 0, 0);
    ctx.restore();
    return;
  }
  if (surface) {
    if (drawn < radius) {
      paintSoil(ctx, drawn);
      ctx.save();
      ctx.beginPath();
      [iso(-drawn, -drawn), iso(drawn, -drawn), iso(drawn, drawn), iso(-drawn, drawn)].forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.closePath();
      ctx.clip();
    }
    ctx.drawImage(surface, frame.x, frame.y, frame.width, frame.height);
  } else {
    polygon(ctx, [iso(-radius, -radius), iso(radius, -radius), iso(radius, radius), iso(-radius, radius)], "#6f9f48", "#4c7a2c", 3);
  }
  drawSurface(ctx, village, item.viewport, item.lod);
  drawClearing(ctx, village.outskirts, OUTSKIRTS_HALF);
  if (surface && drawn < radius) ctx.restore();
}

function paintStanding(ctx: Draw2D, item: Standing, glows: number[] | undefined) {
  switch (item.kind) {
    case "lantern":
      return drawLantern(ctx, item.at, item.lit);
    case "signpost":
      return drawSignpost(ctx, item.at);
    case "gate":
      return drawGate(ctx, item.gate);
    case "owner-yard":
      return drawOwnerYard(ctx, item.owner);
    case "building":
      drawBuilding(ctx, item.workshop, item.look);
      if (item.scaffold) drawScaffold(ctx, item.scaffold.f, item.scaffold.age);
      return;
    case "smoke":
      return drawSmoke(ctx, item.puffs, item.dark, item.warm, item.day);
    case "prop":
      return item.prop.draw(ctx);
    case "forge":
      return drawForge(ctx, item.crew, item.look);
    case "lean-to":
      return drawLeanTo(ctx, item.at, item.hot, item.seconds, item.open);
    case "apprentice": {
      const { at, figure } = item;
      if (item.far) return drawFarFigure(ctx, at, figure.look, figure.color, figure.pose, figure.pit, glows);
      if (item.pulse !== undefined) {
        ctx.beginPath();
        ctx.ellipse(at[0], at[1], 11 + item.pulse * 14, 5.5 + item.pulse * 7, 0, 0, Math.PI * 2);
        ctx.strokeStyle = NEEDS_YOU;
        ctx.globalAlpha = 1 - item.pulse;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      return drawFigure(ctx, at, { ...figure, glows });
    }
  }
}

function paintLabel(ctx: Draw2D, item: Label) {
  switch (item.kind) {
    case "marks":
      return drawMarks(ctx, item.marks, item.occluders, item.scale);
    case "caption":
      return drawCaption(ctx, item.text, item.at[0], item.at[1]);
    case "workshop-plate":
      return drawWorkshopPlate(ctx, item.sign, item.at[0], item.at[1]);
    case "plaque":
      return drawPlaque(ctx, item.stations, item.title, item.at);
    case "tag":
      return drawTag(ctx, item.tag, item.track, item.color, item.waiting, item.at[0], item.at[1]);
    case "cluster":
      return drawCluster(ctx, item.label, item.colors, item.at[0], item.at[1]);
  }
}

function paintItem(ctx: Ctx, item: Exclude<WorldItem, GroundItem>, glows: number[] | undefined) {
  if (isStanding(item)) return paintStanding(ctx, item, glows);
  if (isLabel(item)) return paintLabel(ctx, item);
  switch (item.kind) {
    case "lake-life":
      return drawLakeLife(ctx, item.sites, item.seconds, item.night, item.visible);
    case "shadows":
      return drawShadows(ctx, item.sun, item.casters);
    case "owner-line":
      return drawOwnerLine(ctx, item.from, item.to, item.color, item.seconds);
    case "board":
      return drawWelcomeBoard(ctx, item.at, item.labels, item.scale, item.hover);
    case "rising":
      return drawLevelUpLabel(ctx, item.text, item.at, item.age);
    case "arrow":
      return drawArrow(ctx, item.arrow, item.now, item.still);
  }
}
