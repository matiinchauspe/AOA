import { describe, expect, test } from "bun:test";
import { skyAt } from "./daylight";
import { iso } from "./iso";
import { boxShadow, hull, shadowShapes, type BoxCaster } from "./shadows";

const box: BoxCaster = { kind: "box", x: 0, y: 0, w: 2, d: 1, reach: 1.5 };

describe("hull", () => {
  test("drops interior points and keeps the outline", () => {
    expect(hull([[0, 0], [4, 0], [4, 4], [0, 4], [2, 2]]).length).toBe(4);
  });
});

describe("cast shadows follow the sun", () => {
  test("a box shadow reaches further from the footprint when the sun is low", () => {
    const reach = (hour: number) => {
      const xs = boxShadow(box, skyAt(hour).sun).map((p) => p[0]);
      return Math.max(...xs) - Math.min(...xs);
    };
    expect(reach(8)).toBeGreaterThan(reach(12));
  });

  test("a box shadow covers every corner of its own footprint", () => {
    const poly = boxShadow(box, skyAt(9).sun);
    const side = (a: [number, number], b: [number, number], p: [number, number]) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    const corners: [number, number][] = [[0, 0], [2, 0], [2, 1], [0, 1]].map(([x, y]) => iso(x!, y!));
    for (const corner of corners) {
      const signs = poly.map((a, i) => side(a, poly[(i + 1) % poly.length]!, corner));
      expect(signs.every((v) => v >= -1e-9) || signs.every((v) => v <= 1e-9)).toBe(true);
    }
  });

  test("a blob's outline runs from its foot toward where the sun throws it", () => {
    const sun = skyAt(8).sun;
    const [outline] = shadowShapes([{ kind: "blob", x: 1, y: 1, reach: 1, half: 3 }], sun);
    const foot = iso(1, 1);
    const tip = iso(1 + sun.dx, 1 + sun.dy);
    const xs = outline!.map((p) => p[0]);
    expect(Math.min(...xs)).toBeLessThanOrEqual(Math.min(foot[0], tip[0]));
    expect(Math.max(...xs)).toBeGreaterThanOrEqual(Math.max(foot[0], tip[0]));
  });

  test("every caster gives one outline, a box its hull and a blob a closed ring", () => {
    const shapes = shadowShapes([box, { kind: "blob", x: 4, y: 4, reach: 0.5, half: 3 }], skyAt(10).sun);
    expect(shapes.length).toBe(2);
    expect(shapes[0]).toEqual(boxShadow(box, skyAt(10).sun));
    expect(shapes[1]!.length).toBeGreaterThan(8);
  });

  test("at night there is no sun to cast from", () => {
    expect(skyAt(23).sun.strength).toBe(0);
  });
});
