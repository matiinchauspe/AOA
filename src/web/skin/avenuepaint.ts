import { noise } from "./colors";
import { AVENUE_HALF, KERB_OUT, type Mouth, type Plan } from "./roadplan";
import { at, fitted, lengthOf, polyOp, ribbon, soften, Stones, trim, type TilePt } from "./roadshapes";
import { onPaving } from "./squarepaving";
import type { SurfaceOp } from "./surface";

const SLAB_TONES = ["#b9b09d", "#a79f8e", "#c7bfac", "#b3a68e", "#9d978a"];
const KERB_TONES = ["#c9c1ae", "#bab19e", "#d3ccba"];
const COLUMNS = 6;
const SLAB = { deep: 0.21, joint: 0.014 };
/** Rows by columns a slab may take, largest first. */
const SIZES = [[2, 3], [3, 2], [2, 2], [1, 3], [2, 2], [1, 2], [2, 1], [1, 1]] as const;

/** Slabs of several sizes laid into one grid, so no course runs right across. */
function slabs(plan: Plan, stones: Stones): void {
  const { avenue, radius } = plan;
  const wide = (AVENUE_HALF * 2) / COLUMNS;
  const jog = (r: number, c: number, q: number): TilePt => ({
    x: (r + (noise(r * 3.3 + c * 8.9 + q) - 0.5) * 0.24) * SLAB.deep,
    y: -AVENUE_HALF + (c + (c === 0 || c === COLUMNS ? 0 : (noise(r * 5.1 + c * 2.3 + q + 4) - 0.5) * 0.26)) * wide,
  });
  const taken = new Set<number>();
  for (let row = 0; row * SLAB.deep < lengthOf(avenue); row++) {
    for (let col = 0; col < COLUMNS; col++) {
      if (taken.has(row * COLUMNS + col)) continue;
      const seed = row * 9.7 + col * 3.1;
      const fits = SIZES.filter(([, w]) => col + w <= COLUMNS && Array.from({ length: w }, (_, k) => k).every((k) => !taken.has(row * COLUMNS + col + k)));
      const [h, w] = fits[Math.min(fits.length - 1, Math.floor(noise(seed) ** 1.2 * fits.length))]!;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) taken.add((row + y) * COLUMNS + col + x);
      const middle = at(avenue, (row + h / 2) * SLAB.deep, -AVENUE_HALF + (col + w / 2) * wide);
      if (onPaving(middle) || Math.max(middle.x, middle.y) > radius + 0.3) continue;
      const j = SLAB.joint;
      const [a, b, c, d] = [jog(row, col, 0), jog(row + h, col, 0), jog(row + h, col + w, 0), jog(row, col + w, 0)];
      const shape = [{ x: a.x + j, y: a.y + j }, { x: b.x - j, y: b.y + j }, { x: c.x - j, y: c.y - j }, { x: d.x + j, y: d.y - j }];
      stones.add(soften(shape, 0.1).map((p) => at(avenue, p.x, p.y)), noise(seed + 9));
    }
  }
}

const SILL = 0.24;

/** A course of larger stones along the island's edge, where the avenue runs off it. */
function sill(plan: Plan, stones: Stones): void {
  for (const flip of [false, true]) {
    for (let s = flip ? 0.03 : SILL + 0.03, k = flip ? 50 : 0; s < 1; k++) {
      const long = SILL * (1.2 + noise(k * 3.1) * 0.9);
      const [a, b, near, far] = [plan.radius - s, plan.radius - s - long + 0.025, plan.radius - 0.02, plan.radius - SILL * (0.95 + noise(k * 1.7) * 0.2)];
      const box = [{ x: a, y: near }, { x: b, y: near }, { x: b, y: far }, { x: a, y: far }];
      stones.add(soften(flip ? box.map((p) => ({ x: p.y, y: p.x })) : box, 0.12), noise(k * 2.3), 1.6);
      s += long;
    }
  }
}

/** A lane comes in over a sunken sill of small setts, flush with the slabs, so its earth stops at the kerb line. */
function thresholds(plan: Plan, stones: Stones): void {
  for (const { s, side, half } of plan.mouths) {
    for (const f of fitted(half * 2, (KERB_OUT - AVENUE_HALF) / 2 + 0.01, 0.11, 2, 0.022, s * 7 + side)) {
      if (f.s > half * 2) continue;
      const shape = f.poly.map((q) => at(plan.avenue, s - half + Math.max(0, Math.min(half * 2, q.x)), side * ((AVENUE_HALF + KERB_OUT) / 2 + q.y)));
      stones.add(shape, noise(f.seed));
    }
  }
}

/** The stretches of one side's kerb, broken where a lane comes in. */
function kerbRuns(mouths: readonly Mouth[], side: -1 | 1, length: number): [number, number][] {
  const runs: [number, number][] = [];
  let from = 0;
  for (const m of mouths.filter((m) => m.side === side).sort((a, b) => a.s - b.s)) {
    if (m.s - m.half > from) runs.push([from, m.s - m.half]);
    from = Math.max(from, m.s + m.half);
  }
  if (length > from) runs.push([from, length]);
  return runs;
}

/** Cut stone along both sides, with a taller, squarer stone turned at each side of an opening. */
export function kerb(plan: Plan): Stones {
  const { avenue, mouths, radius } = plan;
  const stones: { depth: number; poly: TilePt[]; pick: number; rise: number }[] = [];
  const lay = (s0: number, s1: number, side: -1 | 1, inner: number, outer: number, rise: number, pick: number) => {
    const mid = at(avenue, (s0 + s1) / 2, side * inner);
    if (onPaving(mid)) return;
    const shape = [{ x: s0, y: side * inner }, { x: s1, y: side * inner }, { x: s1, y: side * outer }, { x: s0, y: side * outer }];
    // The kerb butts against the sill along the island's edge.
    const short = radius - SILL * 1.1;
    const poly = trim(trim(soften(shape, 0.08).map((q) => at(avenue, q.x, q.y)), 1, 0, short), 0, 1, short);
    if (poly.length < 3) return;
    stones.push({ depth: mid.x + mid.y, poly, pick, rise });
  };
  const length = lengthOf(avenue);
  const jamb = 0.19;
  for (const side of [-1, 1] as const) {
    for (const [from, to] of kerbRuns(mouths, side, length)) {
      const [head, tail] = [from > 0, to < length];
      if (head) lay(from, from + jamb, side, AVENUE_HALF - 0.02, KERB_OUT + 0.08, 4.2, 0.9);
      if (tail) lay(Math.max(from, to - jamb), to, side, AVENUE_HALF - 0.02, KERB_OUT + 0.08, 4.2, 0.9);
      const end = tail ? to - jamb : to;
      for (let s = head ? from + jamb : from, k = 0; s < end - 0.05; k++) {
        let long = 0.42 + noise(s * 3.3 + side) * 0.3;
        // A sliver left over joins the stone before it.
        if (end - s - long < 0.2) long = end - s;
        lay(s + 0.012, s + long - 0.012, side, AVENUE_HALF + 0.01, KERB_OUT - 0.01, 2.6, noise(k * 5.1 + side));
        s += long;
      }
    }
  }
  const out = new Stones(KERB_TONES, radius, "#7a7161");
  for (const { poly, pick, rise } of stones.sort((a, b) => a.depth - b.depth)) out.add(poly, pick, rise);
  return out;
}

export function avenueOps(plan: Plan, lod: boolean): SurfaceOp[] {
  const { avenue, radius } = plan;
  const paving = new Stones(SLAB_TONES, radius);
  slabs(plan, paving);
  const setts = new Stones(["#a2957c", "#948873", "#b1a48a"], radius);
  thresholds(plan, setts);
  const edge = new Stones(SLAB_TONES, radius, "#6f6656");
  sill(plan, edge);
  const bed = ribbon(avenue, 0, avenue.pts.length, () => KERB_OUT, radius);
  return [polyOp(bed, "#6e6350"), ...paving.ops(lod), ...setts.ops(lod), ...edge.ops(lod), ...kerb(plan).ops(lod)];
}
