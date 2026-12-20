import type { Draw2D } from "./draw2d";
import type { Pt } from "./iso";
import { ANTLER_FOLLOW, hareRig, quadRig, type HareRig, type Heading, type L, type Pose, type QuadRig, type Species } from "./wildlife";

type Ctx = Draw2D;

/** The rig is drawn about twice the size of the village's people, so the whole animal is scaled down. */
export const GAME_SCALE = 0.6;
/** Outlines are drawn in rig pixels, and the scale thins them, so they start thicker. */
const OUTLINE = 1.2;
const OUT = "#2e1c10";

interface Pal {
  back: string;
  mid: string;
  light: string;
  belly: string;
  leg: string;
  legFar: string;
  hoof: string;
  muzzle: string;
  rump: string;
  antler: string;
  ear: string;
}

const DEER: Pal = { back: "#73462a", mid: "#a26a3a", light: "#c8945c", belly: "#ead8b2", leg: "#8a5430", legFar: "#5c3820", hoof: "#2b1d13", muzzle: "#3a2418", rump: "#efe3c8", antler: "#e2d0a8", ear: "#d4a07e" };
const DOE: Pal = { ...DEER, mid: "#a8754a", light: "#c9a070", back: "#7a5032" };
const FAWN: Pal = { ...DEER, mid: "#b06e36", light: "#d29a5c", back: "#86502a" };
const BOAR: Pal = { back: "#33271f", mid: "#54423a", light: "#74604f", belly: "#6c5a4a", leg: "#3e3029", legFar: "#2a201a", hoof: "#151010", muzzle: "#b58b7d", rump: "#54423a", antler: "#f2ead6", ear: "#3a2c24" };
const HARE: Pal = { back: "#7a6446", mid: "#a28866", light: "#c3a982", belly: "#ece2cc", leg: "#94795a", legFar: "#6e5a40", hoof: "#5a4a36", muzzle: "#d8c8ae", rump: "#f5f0e4", antler: "", ear: "#22180f" };

const PAL: Record<Species, Pal> = { stag: DEER, doe: DOE, fawn: FAWN, boar: BOAR, hare: HARE };

/** Half-plane clip in the part's own coordinates: a shape is clipped before it is projected, since `PixiDraw` pays a stencil mask for every `clip()`. */
function cut(pts: L[], side: (p: L) => number): L[] {
  const out: L[] = [];
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length]!;
    const sa = side(a);
    const sb = side(b);
    if (sa >= 0) out.push(a);
    if (sa >= 0 !== sb >= 0) {
      const t = sa / (sa - sb);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  });
  return out;
}

function fillPts(ctx: Ctx, pts: Pt[], fill: string) {
  if (pts.length < 3) return;
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function dot(ctx: Ctx, p: Pt, r: number, fill: string, ry = r) {
  ctx.beginPath();
  ctx.ellipse(p[0], p[1], r, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
}

function line(ctx: Ctx, pts: Pt[], w: number, color: string) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.lineWidth = w;
  ctx.strokeStyle = color;
  ctx.stroke();
}

type Shape = { kind: "shape"; pts: Pt[]; fill: string; detail?: () => void; inner?: boolean };
type Limb = { kind: "limb"; pts: Pt[]; w: number[]; colors: string[] };
type Part = Shape | Limb;

function render(ctx: Ctx, parts: Part[]) {
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  for (const p of parts) {
    if (p.kind === "limb") {
      for (let i = 0; i + 1 < p.pts.length; i++) line(ctx, [p.pts[i]!, p.pts[i + 1]!], p.w[i]! + OUTLINE * 1.4, OUT);
      for (let i = 0; i + 1 < p.pts.length; i++) line(ctx, [p.pts[i]!, p.pts[i + 1]!], p.w[i]!, p.colors[i] ?? p.colors[0]!);
      continue;
    }
    fillPts(ctx, p.pts, p.fill);
    p.detail?.();
    ctx.beginPath();
    p.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.lineWidth = p.inner ? OUTLINE * 0.75 : OUTLINE;
    ctx.strokeStyle = p.inner ? "rgba(36,20,10,.5)" : OUT;
    ctx.stroke();
  }
}

function shadow(ctx: Ctx, P: (u: number, h: number, d?: number) => Pt, len: number, wide: number, c = 0) {
  const pts: Pt[] = [];
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    pts.push(P(c + Math.cos(a) * len, 0, Math.sin(a) * wide));
  }
  fillPts(ctx, pts, "rgba(20,12,6,.26)");
}

function earPts(r: QuadRig, base: L, angDeg: number, len: number, wide: number, d: number): Pt[] {
  const a = (angDeg * Math.PI) / 180;
  const dir: L = [Math.cos(a), Math.sin(a)];
  const per: L = [-dir[1], dir[0]];
  const at = (s: number, w: number): Pt => r.R(base[0] + dir[0] * s + per[0] * w, base[1] + dir[1] * s + per[1] * w, d);
  return [at(0, wide * 0.3), at(len * 0.45, wide * 0.55), at(len * 0.85, wide * 0.25), at(len, 0), at(len * 0.6, -wide * 0.45), at(0, -wide * 0.3)];
}

function antler(ctx: Ctx, r: QuadRig, pal: Pal, d: number, far: boolean) {
  const s = 0.8;
  const at = ([u, h]: L): Pt => r.R(0.2 + u * s, 0.8 + h * s, d * (0.6 + h * 0.32), ANTLER_FOLLOW);
  const beam: L[] = [[0, 0], [-1.2, 2.4], [-2, 5], [-1.4, 7.6], [0.2, 9.6]];
  const tines: [L, L][] = [[[-0.8, 1.6], [1.6, 2.6]], [[-1.9, 5.6], [-0.3, 7.4]], [[-0.8, 8.6], [-2.5, 10.4]]];
  const col = far ? "#c2ae86" : pal.antler;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  line(ctx, beam.map(at), 0.85 + OUTLINE, OUT);
  for (const [p, q] of tines) line(ctx, [at(p), at(q)], 0.65 + OUTLINE, OUT);
  line(ctx, beam.map(at), 0.85, col);
  for (const [p, q] of tines) line(ctx, [at(p), at(q)], 0.65, col);
}

const EAR_ANGLE = { stand: 128, walk: 138, graze: 135, alert: 100 };

function paintQuad(ctx: Ctx, r: QuadRig) {
  const pal = PAL[r.sp];
  const boar = r.sp === "boar";
  const fawn = r.sp === "fawn";
  const stag = r.sp === "stag";
  const hs = 1.2 * (fawn ? 1.15 : boar ? 1.2 : 1);
  const H = (a: number, b: number, d = 0) => r.H(a, b, d, hs);
  const B = r.B;
  const k = r.q.k;
  const off = (p: Pt, du: number, dh: number): Pt => [p[0] + du * r.f.F[0] * k, p[1] + du * r.f.F[1] * k - dh * k];

  const legParts = (near: boolean): Part[] =>
    r.legs
      .filter((l) => l.near === near)
      .flatMap((l): Part[] => {
        const thick = boar ? (l.front ? [2.3, 1.6] : [2.6, 1.7]) : l.front ? [1.9, 1.1] : [2.3, 1.15];
        const col = near ? pal.leg : pal.legFar;
        const toe = boar ? 0.9 : 0.75;
        const hoof: Pt[] = [off(l.foot, -toe, 0), off(l.foot, toe + 0.2, 0), off(l.foot, toe - 0.1, 1.2), off(l.foot, -toe + 0.1, 1.2)];
        return [
          { kind: "limb", pts: [l.hip, l.knee, l.foot], w: thick, colors: [col, col] },
          { kind: "shape", pts: hoof, fill: pal.hoof },
        ];
      });

  const bodyUH = r.q.body;
  const mid = r.q.mid;
  const bodyW = r.q.bodyW;
  const proj = ([u, h]: L): Pt => B(u, h, -Math.max(-1, Math.min(1, (h - mid) / 3)) * bodyW);
  const piece = (side: (p: L) => number): Pt[] => cut(bodyUH, side).map(proj);
  const top = boar ? 13.6 : 17;
  const lit = boar ? 11.3 : 14.8;
  const dark = boar ? 6.6 : 11.4;

  const bodyDetail = () => {
    // Deer are darker on the back and cream underneath; the boar is lit from above and shaded below.
    fillPts(ctx, piece(([, h]) => h - lit), boar ? pal.light : pal.back);
    fillPts(ctx, piece(([, h]) => dark - h), boar ? pal.back : pal.belly);
    fillPts(ctx, piece(([u]) => -4 - u), "rgba(30,15,5,.16)");
    fillPts(ctx, piece(([u]) => u - 3), "rgba(255,240,210,.14)");
    if (!boar) fillPts(ctx, piece(([u]) => -8.4 - u), pal.rump);
    if (boar) fillPts(ctx, piece(([, h]) => h - 11), pal.back);
    if (fawn) {
      for (let row = 0; row < 3; row++) {
        for (let u = -7 + (row % 2) * 0.9; u < 5; u += 1.9) {
          const h = 15 - row * 1.5 + 1.6;
          dot(ctx, B(u, h), 0.8 * k, "#f8f0dc", 0.6 * k);
        }
      }
    }
  };

  const tailPts = (): Pt[] => {
    if (boar) return [];
    const [tu, th] = r.q.tail;
    if (r.pose.kind === "alert") return [B(tu + 0.2, th + 0.6), B(tu - 2.2, th + 1.8), B(tu - 2.6, th + 0.6), B(tu - 0.2, th - 0.8)];
    return [B(tu + 0.2, th + 0.6), B(tu - 1.1, th + 0.2), B(tu - 1.3, th - 2.2), B(tu - 0.2, th - 1.8)];
  };

  const neck: Pt[] = boar
    ? [B(r.q.neckTop[0], r.q.neckTop[1], -1), H(-0.8, 2.8), H(1.2, -3.2), B(r.q.neckBot[0], r.q.neckBot[1], 0.8)]
    : [B(r.q.neckTop[0], r.q.neckTop[1], -0.8), H(-0.7, 0.7), H(1.4, -2), B(r.q.neckBot[0], r.q.neckBot[1], 0.6)];
  const headUH: L[] = boar
    ? [[-0.8, 2.8], [1.6, 3.1], [4.2, 2.0], [6.4, 1.25], [7.1, 1.3], [7.3, -1.1], [6.4, -1.4], [4.6, -2.2], [2.4, -3.4], [-0.2, -3]]
    : [[-0.8, 0.9], [0.4, 1.5], [2.2, 1.25], [4.2, 0.75], [5.4, 0.45], [5.8, -0.3], [5.3, -0.95], [3.8, -1.0], [2, -1.5], [0.6, -2.1], [-0.7, -1.3]];
  const headPiece = (side: (p: L) => number): Pt[] => cut(headUH, side).map(([a, b]) => H(a, b));

  const headDetail = () => {
    if (boar) {
      fillPts(ctx, headPiece(([a]) => a - 6.5), pal.muzzle);
      dot(ctx, H(7.2, 0.35), 0.22 * hs, "#3a2420");
      dot(ctx, H(7.2, -0.4), 0.22 * hs, "#3a2420");
      fillPts(ctx, headPiece(([, b]) => -0.6 - b), "rgba(20,10,5,.22)");
    } else {
      fillPts(ctx, headPiece(([a]) => a - 4.3), pal.muzzle);
      fillPts(ctx, headPiece(([a, b]) => Math.min(a - 4.1, -0.55 - b)), "#f1ead8");
      dot(ctx, H(5.5, 0.05), 0.42 * hs, "#120c08");
      fillPts(ctx, headPiece(([a, b]) => Math.min(4.2 - a, -0.3 - b)), "rgba(30,15,5,.18)");
    }
    const eye = boar ? H(2.9, 0.85) : H(2.2, 0.5);
    const er = (boar ? 0.32 : 0.45) * hs;
    dot(ctx, eye, er, "#140d08");
    dot(ctx, [eye[0] - 0.12, eye[1] - 0.15], er * 0.35, "rgba(255,255,255,.75)");
  };

  const ears = (d: number, far: boolean): Shape => {
    const base: L = boar ? [-0.2, 1.6] : [-0.7, 0.5];
    const len = boar ? 2.4 : r.sp === "doe" ? 3.6 : fawn ? 4.2 : 3.1;
    const wide = boar ? 1.6 : 1.7;
    const ang = boar ? 118 : EAR_ANGLE[r.pose.kind];
    return {
      kind: "shape",
      pts: earPts(r, base, ang - (far ? 8 : 0), len * (fawn ? 1.1 : 1), wide, d),
      fill: far ? pal.back : pal.mid,
      detail: far || boar ? undefined : () => fillPts(ctx, earPts(r, base, ang, len * 0.8, wide * 0.55, d + 0.1), pal.ear),
    };
  };

  const body: Shape = { kind: "shape", pts: bodyUH.map(proj), fill: pal.mid, detail: bodyDetail };
  const neckS: Shape = { kind: "shape", pts: neck, fill: pal.mid, detail: () => fillPts(ctx, [neck[0]!, neck[1]!, [(neck[1]![0] + neck[2]![0]) / 2, (neck[1]![1] + neck[2]![1]) / 2], [(neck[0]![0] + neck[3]![0]) / 2, (neck[0]![1] + neck[3]![1]) / 2]], "rgba(255,240,210,.12)") };
  const headS: Shape = { kind: "shape", pts: headUH.map(([a, b]) => H(a, b)), fill: pal.mid, detail: headDetail, inner: true };
  const tail = tailPts();
  const tailS: Part[] = tail.length ? [{ kind: "shape", pts: tail, fill: r.pose.kind === "alert" ? pal.rump : pal.back }] : [];
  const head: Part[] = [ears(-0.9, true), neckS, headS, ears(0.9, false)];

  shadow(ctx, r.f.P, 9.5, boar ? 3.4 : 3.2);
  render(ctx, [...legParts(false), ...(r.f.away ? [] : tailS), ...legParts(true), ...(r.f.away ? tailS : [])]);

  const tusk = () => {
    const a = H(6.1, -1.1);
    const b = H(6.7, -0.4 + 0.5);
    const c = H(5.7, 0.2 + 1.1);
    line(ctx, [a, b, c], 0.7 + OUTLINE, OUT);
    line(ctx, [a, b, c], 0.7, pal.antler);
  };

  if (r.f.away && boar) {
    // Seen from behind the head would hide inside the body, so it is raised and outlined over it.
    render(ctx, [body]);
    ctx.save();
    ctx.translate(0, -1.2 * k);
    render(ctx, head);
    tusk();
    ctx.restore();
  } else if (r.f.away) {
    if (stag) antler(ctx, r, pal, -1, true);
    render(ctx, head);
    if (stag) antler(ctx, r, pal, 1, false);
    render(ctx, [body]);
  } else {
    render(ctx, [body]);
    if (stag) antler(ctx, r, pal, -1, true);
    render(ctx, head);
    if (boar) tusk();
  }
  if (boar && !r.f.away) {
    const t = [r.B(-9, 9.6), r.B(-10.2, 9.2), r.B(-10.6, 7.8), r.B(-10.2, 6.6)];
    line(ctx, t, 1.4 + OUTLINE * 0.5, OUT);
    line(ctx, t, 0.6, pal.back);
  }
  if (stag && !r.f.away) antler(ctx, r, pal, 1, false);
}

function paintHare(ctx: Ctx, r: HareRig) {
  const pal = HARE;
  const { h } = r;
  const P = r.f.P;
  const rad = Math.PI / 180;
  shadow(ctx, P, 4.6, 1.8, 0.2);
  const ellUH = (c: L, ru: number, rh: number, tiltDeg: number, n: number): L[] => {
    const a = tiltDeg * rad;
    return Array.from({ length: n }, (_, i): L => {
      const t = (i / n) * Math.PI * 2;
      const u = Math.cos(t) * ru;
      const w = Math.sin(t) * rh;
      return [c[0] + u * Math.cos(a) - w * Math.sin(a), c[1] + u * Math.sin(a) + w * Math.cos(a)];
    });
  };
  const at = (pts: L[], d = 0): Pt[] => pts.map(([u, hh]) => P(u, hh, d));
  const along = (c: L, ang: number, s: number, w: number): L => [c[0] + Math.cos(ang * rad) * s - Math.sin(ang * rad) * w, c[1] + Math.sin(ang * rad) * s + Math.cos(ang * rad) * w];
  const earLen = h.earLen;
  const earBase = along(h.head, h.muzzle, -0.9 * 1.2, 0.9 * 1.2);
  const ear = (d: number, spread: number, far: boolean): Shape => {
    const ang = h.ear + spread;
    const pt = (s: number, w: number) => {
      const p = along(earBase, ang, s, w);
      return P(p[0], p[1], d);
    };
    const wide = 1.05;
    return {
      kind: "shape",
      pts: [pt(0, wide * 0.5), pt(earLen * 0.5, wide * 0.62), pt(earLen * 0.92, wide * 0.3), pt(earLen, 0), pt(earLen * 0.9, -wide * 0.35), pt(earLen * 0.5, -wide * 0.55), pt(0, -wide * 0.5)],
      fill: far ? pal.back : pal.mid,
      detail: () => {
        if (!far) fillPts(ctx, [pt(0.4, wide * 0.15), pt(earLen * 0.5, wide * 0.25), pt(earLen * 0.7, 0), pt(earLen * 0.5, -wide * 0.25), pt(0.4, -wide * 0.15)], "#d8b8a0");
        fillPts(ctx, [pt(earLen * 0.74, wide * 0.52), pt(earLen * 0.92, wide * 0.3), pt(earLen, 0), pt(earLen * 0.9, -wide * 0.35), pt(earLen * 0.74, -wide * 0.5)], pal.ear);
      },
    };
  };
  const bodyUH = ellUH(h.c, h.ru, h.rh, h.tilt, 9);
  const body: Shape = {
    kind: "shape",
    pts: at(bodyUH),
    fill: pal.mid,
    detail: () => {
      fillPts(ctx, at(cut(bodyUH, ([, hh]) => hh - (h.c[1] + 0.8))), pal.light);
      fillPts(ctx, at(cut(bodyUH, ([, hh]) => h.c[1] - 1.2 - hh)), pal.belly);
    },
  };
  const hauUH = ellUH(h.haunch, h.hr * 1.1, h.hr, h.tilt, 8);
  const haunch: Shape = { kind: "shape", pts: at(hauUH, 0.4), fill: pal.mid, inner: true, detail: () => fillPts(ctx, at(cut(hauUH, ([, hh]) => h.haunch[1] - 0.6 - hh), 0.4), pal.back) };
  const foot = (d: number, far: boolean): Part => ({ kind: "limb", pts: [P(h.hind[0][0], h.hind[0][1], d), P(h.hind[1][0], h.hind[1][1], d)], w: [1.0], colors: [far ? pal.legFar : pal.leg] });
  const fleg = (d: number, far: boolean): Part => ({ kind: "limb", pts: [P(h.front[0][0], h.front[0][1], d), P(h.front[1][0], h.front[1][1], d)], w: [0.7], colors: [far ? pal.legFar : pal.leg] });
  const tailC = along(h.c, h.tilt, -h.ru * 0.98, 0.5);
  const tail: Shape = { kind: "shape", pts: at(ellUH(tailC, 0.8, 0.7, 0, 10), 0.2), fill: pal.rump };
  const headPts: L[] = Array.from({ length: 14 }, (_, i): L => {
    const t = (i / 14) * Math.PI * 2;
    const s = Math.cos(t) * 2.28 * (Math.cos(t) > 0 ? 1.05 : 0.85);
    return along([h.head[0] - 0.24, h.head[1]], h.muzzle, s, Math.sin(t) * 1.74);
  });
  const head: Shape = {
    kind: "shape",
    pts: at(headPts),
    fill: pal.mid,
    inner: true,
    detail: () => {
      const hs = 1.2;
      const m = along(h.head, h.muzzle, 1.25 * hs, -0.35 * hs);
      dot(ctx, P(m[0], m[1]), 0.8 * hs, pal.muzzle, 0.6 * hs);
      const n = along(h.head, h.muzzle, 1.8 * hs, 0.05);
      dot(ctx, P(n[0], n[1]), 0.28 * hs, "#4a2a22");
      const e = along(h.head, h.muzzle, 0.1 * hs, 0.45 * hs);
      const ep = P(e[0], e[1]);
      const er = 0.48 * hs;
      dot(ctx, ep, er * 1.15, "#2a1a10");
      dot(ctx, ep, er * 0.6, "#120a06");
      dot(ctx, [ep[0] - 0.15, ep[1] - 0.15], er * 0.25, "rgba(255,255,255,.8)");
    },
  };
  render(ctx, [ear(-0.6, -8, true), foot(-0.9, true), fleg(-0.7, true), ...(r.f.away ? [] : [tail]), foot(0.9, false), fleg(0.7, false), body, haunch, ...(r.f.away ? [tail] : []), head, ear(0.6, 6, false)]);
}

/** One animal standing at screen point `at`; the rig is built at the origin and the whole drawing scaled. */
export function paintBeast(ctx: Ctx, sp: Species, at: Pt, heading: Heading, pose: Pose) {
  ctx.save();
  ctx.translate(at[0], at[1]);
  ctx.scale(GAME_SCALE, GAME_SCALE);
  if (sp === "hare") paintHare(ctx, hareRig([0, 0], heading, pose));
  else paintQuad(ctx, quadRig(sp, [0, 0], heading, pose));
  ctx.restore();
}
