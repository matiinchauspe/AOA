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
};
