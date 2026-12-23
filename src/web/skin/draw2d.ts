/** A painter typed against this runs on a canvas or on `PixiDraw`, and the compiler rejects a call `PixiDraw` lacks. */
export type Draw2D = Pick<
  CanvasRenderingContext2D,
  | "fillStyle"
  | "strokeStyle"
  | "lineWidth"
  | "lineCap"
  | "lineJoin"
  | "lineDashOffset"
  | "globalAlpha"
  | "font"
  | "textAlign"
  | "textBaseline"
  | "save"
  | "restore"
  | "translate"
  | "rotate"
  | "scale"
  | "getTransform"
  | "beginPath"
  | "closePath"
  | "moveTo"
  | "lineTo"
  | "quadraticCurveTo"
  | "bezierCurveTo"
  | "arc"
  | "ellipse"
  | "rect"
  | "roundRect"
  | "stroke"
  | "fillRect"
  | "strokeRect"
  | "setLineDash"
  | "createLinearGradient"
  | "createRadialGradient"
  | "fillText"
  | "strokeText"
  | "measureText"
> & {
  /** One stretch of a baked canvas, which `PixiDraw` keeps as a texture for as long as the canvas lives. */
  drawImage(image: HTMLCanvasElement, dx: number, dy: number, dw: number, dh: number): void;
  fill(rule?: CanvasFillRule): void;
  clip(rule?: CanvasFillRule): void;
  /** Only `PixiDraw` has it. Call it through `piece`. */
  piece?(key: string, draw: () => void): void;
};

/**
 * Paints a rigid part, which `PixiDraw` keeps and only moves, turns or scales from then on.
 * `key` names everything `draw` reads, because a kept part is reused without calling it. `draw` paints flat colours
 * only and does not read `getTransform`. The styles it sets do not outlive it.
 */
export function piece(ctx: Draw2D, key: string, draw: () => void) {
  if (ctx.piece) return ctx.piece(key, draw);
  ctx.save();
  draw();
  ctx.restore();
}
