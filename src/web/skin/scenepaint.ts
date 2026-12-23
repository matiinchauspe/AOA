import { drawBuilding } from "./buildings";
import type { Camera, Size } from "./camera";
import { drawFarFigure, drawFigure } from "./figure";
import { drawForge, drawLeanTo, drawPlaque } from "./forge";
import type { GroundBake } from "./ground";
import { iso } from "./iso";
import { drawLampPost } from "./lamppost";
import { drawScaffold, drawLevelUpLabel } from "./levelup";
import { drawMarks } from "./marks";
import { drawOwnerLine, drawOwnerYard } from "./owner";
import { drawArrow, drawCaption, drawCluster, drawTag, drawWorkshopPlate, NEEDS_YOU } from "./plates";
import type { Draw2D } from "./draw2d";
import { isLabel, isStanding, type GroundItem, type Label, type Part, type Standing, type WorldEngine } from "./engine";
import type { Spot } from "./roads";
import { type SceneList, type WorldItem } from "./scenelist";
import { drawLakeLife } from "./siteprops";
import { drawDust } from "./dust";
import { drawSkyItem } from "./skypaint";
import { drawSmoke } from "./smoke";
import { drawWelcomeBoard } from "./welcomeboard";
import { drawWeeds, patchesOf } from "./weeds";
import { drawReeds } from "./paintwater";
import { drawFlow } from "./riverflow";
import { paintGround, treeBody, treeShade, type Tree } from "./terrain";
import { drawWornPaths, type WornPath } from "./wear";

type Ctx = CanvasRenderingContext2D;

export interface Painter {
  size: Size;
  dpr: number;
  camera: Camera;
  bake: GroundBake;
  /** Absent until Pixi has started. */
  engine?: WorldEngine;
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

const listIds = new WeakMap<readonly unknown[], number>();
let listsSeen = 0;

/** `wornPaths` and the reed plans hand one array to every frame of a village, so the array stands for what it holds. */
function listIdOf(list: readonly unknown[]): number {
  let id = listIds.get(list);
  if (id === undefined) listIds.set(list, (id = ++listsSeen));
  return id;
}

/** Items whose key names all they paint from; the rest repaint each frame. */
export function stillKeyOf(item: Exclude<WorldItem, GroundItem>): string | undefined {
  if (item.kind === "prop") return item.prop.still;
  if (item.kind === "path-wear") return `path-wear|${listIdOf(item.paths)}|${item.lod}`;
  if (item.kind === "reeds") return `reeds|${listIdOf(item.reeds)}|${item.seconds}`;
  if (item.kind === "current") return `current|${listIdOf(item.flow.streaks)}|${item.seconds}|${item.night}`;
  if (item.kind === "lantern") return `lantern|${item.at.x}|${item.at.y}|${item.at.kind}|${item.lit}`;
  if (item.kind === "weeds" && item.open === 0) return `weeds|${JSON.stringify(item.f)}|${item.style.kind}|${item.seed}|${item.cover}|${item.lod}`;
  if (item.kind !== "building" || item.scaffold || item.look.open !== 0) return undefined;
  const { lit, lod, fine, highlight } = item.look;
  return `building|${JSON.stringify(item.workshop)}|${lit}|${lod}|${fine}|${highlight}`;
}

const treeParts = new WeakMap<Tree, { shade: Part; body: Part }>();

/** Only the crown turns with the wind: the shade keeps lying flat, and neither is painted again. */
export function partsOf(item: Extract<WorldItem, { kind: "wind" }>): Part[] {
  const { tree, lean } = item;
  let parts = treeParts.get(tree);
  if (!parts) {
    const id = `${tree.x}|${tree.y}|${tree.size}|${tree.kind}`;
    parts = { shade: { key: `tree-shade|${id}`, draw: (ctx) => treeShade(ctx, tree) }, body: { key: `tree|${id}`, draw: (ctx) => treeBody(ctx, tree) } };
    treeParts.set(tree, parts);
  }
  const [x, y] = iso(tree.x, tree.y);
  const late = lean !== 0;
  return [{ ...parts.shade, late }, { ...parts.body, late, turn: { x, y, angle: lean } }];
}

export function paintScene(ctx: Ctx, list: SceneList, { size, dpr, camera, bake, engine }: Painter) {
  if (!engine) return;
  const zoom = camera.zoom;
  const world = { scale: dpr * zoom, e: dpr * (size.width / 2 - camera.x * zoom), f: dpr * (size.height / 2 - camera.y * zoom) };
  const lamps: number[] = [];
  const glows = list.items.some((item) => item.kind === "lamps") ? lamps : undefined;
  const { items } = list;
  const ground = items.find((item): item is GroundItem => item.kind === "ground");
  const surface = ground && bake.ensure(ground.key, (g) => paintGround(g, ground.frame, ground.radius, ground.village, ground.fields, ground.texture, ground.trees));
  const painted = engine.paintFrame({
    items,
    lamps,
    world,
    dpr,
    size,
    width: ctx.canvas.width,
    height: ctx.canvas.height,
    terrain: surface ? { canvas: surface, version: bake.version } : undefined,
    clouds: [zoom, 0, 0, zoom, world.e / dpr, world.f / dpr],
    draw: (c, item) => ("slot" in item ? drawSkyItem(c, item, size) : paintItem(c, item, glows)),
    keyOf: (item) => ("slot" in item ? undefined : stillKeyOf(item)),
    partsOf: (item) => (item.kind === "wind" ? partsOf(item) : undefined),
  });
  if (!painted) return;
  // A copy, not a blend: the 2D canvas only carries Pixi's frame for hit-testing and readback.
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = "copy";
  ctx.drawImage(painted, 0, 0);
  ctx.restore();
}

function paintStanding(ctx: Draw2D, item: Standing, glows: number[] | undefined) {
  switch (item.kind) {
    case "lantern":
      return drawLampPost(ctx, item.at, item.lit);
    case "signpost":
      return drawSignpost(ctx, item.at);
    case "owner-yard":
      return drawOwnerYard(ctx, item.owner);
    case "building":
      drawBuilding(ctx, item.workshop, item.look);
      if (item.scaffold) drawScaffold(ctx, item.scaffold.f, item.scaffold.age);
      return;
    case "weeds":
      return drawWeeds(ctx, patchesOf(item.f, item.style, item.seed), item.cover, item.open, item.lod);
    case "dust":
      return drawDust(ctx, item.puffs);
    case "smoke":
      return drawSmoke(ctx, item);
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

function paintItem(ctx: Draw2D, item: Exclude<WorldItem, GroundItem>, glows: number[] | undefined) {
  if (isStanding(item)) return paintStanding(ctx, item, glows);
  if (isLabel(item)) return paintLabel(ctx, item);
  switch (item.kind) {
    case "path-wear":
      return drawWornPaths(ctx, item.paths, item.lod);
    case "reeds":
      return drawReeds(ctx, item.reeds, item.seconds);
    case "current":
      return drawFlow(ctx, item.flow, item.seconds, item.night);
    case "lake-life":
      return drawLakeLife(ctx, item.sites, item.seconds, item.night, item.visible);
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
