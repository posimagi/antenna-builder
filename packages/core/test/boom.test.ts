// The effect of a metal boom, against the exact solution of the field and against published measurements.

import { describe, expect, it } from "vitest";
import { compile, type Crossing, mesh, type MeshRules, parseProject, shorterBy, takenBy, updateBlock } from "../src/index.ts";

const mm = 1e-3, nH = 1e-9, ENDLESS: [number, number] = [1e6, 1e6];
const taken = (boom: number, element: number, more: Partial<Crossing> = {}) => takenBy({ boom: boom * mm, element: element * mm, wall: (boom * mm) / 20, gap: null, bonded: true, ends: ENDLESS, ...more }) / nH;
/** What is added to an element so that it acts like one of this length without a boom, in millimeters. */
const added = (mhz: number, length: number, boom: number, element: number, more: Partial<Crossing> = {}) => shorterBy(taken(boom, element, more) * nH, length * mm, element * mm, 299.792458 / mhz) / mm;

describe("a metal boom", () => {
  it("takes as much inductance as the exact solution says", () => {
    // Computed by numerical integration of the field, per millimeter of the boom's diameter.
    for (const [share, exact] of [[0.05, 0.751], [0.1, 0.612], [0.2, 0.475], [0.3, 0.395], [0.5, 0.297], [0.8, 0.213]]) expect(taken(20, 20 * share) / 20).toBeCloseTo(exact, 2);
    // On top of the boom, by the share that its radius has of the distance between the axes.
    for (const [share, exact] of [[0.05, 0.2357], [0.3, 1.4431], [0.5, 2.5262], [0.8, 4.8073], [0.95, 7.1815]]) expect(taken(20, 0.002, { gap: (10 / share - 10 - 0.001) * mm }) / exact).toBeCloseTo(1, 2);
    // Any size, with everything in proportion
    expect(taken(200, 60)).toBeCloseTo(10 * taken(20, 6), 3); expect(taken(200, 60, { bonded: false })).toBeCloseTo(10 * taken(20, 6, { bonded: false }), 3);
  });

  it("agrees with published measurements", () => {
    // Bonded, through the boom, at 144, 432, and 1296 MHz (VK2KU, QEX January/February 2000): length without a boom, boom, element, measured
    for (const [mhz, length, boom, element, measured] of [[144.2, 930, 32, 6.35, 15.3], [144.2, 941.9, 32, 6.35, 15.6], [432.2, 299.45, 20.2, 4.76, 9.15], [432.2, 303.2, 20.2, 4.76, 9.4], [1296.2, 94.8, 16.2, 4.76, 8.9], [1296.2, 97.5, 16.2, 4.76, 10]]) {
      const x = added(mhz, length, boom, element) / measured; expect(x).toBeGreaterThan(0.95); expect(x).toBeLessThan(1.17);
    }
    // Insulated, through the boom, 144 MHz (SM5BSZ, a fit to 238 measurements): boom, wall, element, measured
    for (const [boom, wall, element, measured] of [[20, 1.5, 6, 3.53], [40, 1.5, 6, 6.92], [50, 2, 6, 8.81], [40, 3, 6, 8.19]]) { const x = added(144.2, 880, boom, element, { bonded: false, wall: wall * mm }) / measured; expect(x).toBeGreaterThan(0.9); expect(x).toBeLessThan(1.12); }
    // On top of a square boom (DG7YBN): side, element, gap, measured
    for (const [side, element, gap, measured] of [[15, 8, 3.7, 2.7], [20, 8, 3.1, 3.9], [25, 8, 1.7, 7.6]]) { const x = added(144.2, 915, side * 1.18, element, { gap: (gap - side * 0.09) * mm }) / measured; expect(x).toBeGreaterThan(0.9); expect(x).toBeLessThan(1.2); }
  });

  it("does less at its ends, half of it at most", () => {
    const whole = taken(40, 6), at = (d: number) => taken(40, 6, { ends: [d, 1e6] }) / whole;
    // SM5BSZ measured the part that is missing with the end 50 mm and 100 mm away.
    expect(1 - at(0.05)).toBeGreaterThan(0.05); expect(1 - at(0.05)).toBeLessThan(0.2); expect(at(0.1)).toBeGreaterThan(at(0.05)); expect(at(0)).toBe(at(0.02)); expect(at(0)).toBeGreaterThan(0.5);
    expect(taken(40, 6, { ends: [0, 0] })).toBeGreaterThan(0); expect(taken(40, 6, { gap: 0, ends: [0, 0] })).toBeGreaterThan(0);
  });

  it("gives a number for everything that can be typed in", () => {
    for (const boom of [0.001, 1, 25, 2000]) for (const element of [1e-4, 1, 24.9, 25, 26, 2000]) for (const bonded of [true, false]) for (const wall of [0.001, 1, 1000]) for (const gap of [null, 0, 1]) {
      const x = taken(boom, element, { bonded, wall: wall * mm, gap });
      expect(Number.isFinite(x) && x >= 0).toBe(true);
    }
    // A thicker boom always does more
    for (const more of [{}, { bonded: false }, { gap: 2 * mm }]) for (let b = 5; b < 80; b += 0.5) expect(taken(b + 0.5, 6, more)).toBeGreaterThan(taken(b, 6, more));
  });

  const YAGI = (boom: string, element = "") => parseProject(`
name: Beam
bands: [2m]
parts:
  mast: {type: mast, on: ground, height: 10 m}
  boom: {type: boom, on: mast at top, length: 1 m, ${boom}}
  reflector: {type: element, on: "boom at 0.1 m, bonded", orientation: across, length: 1 m, diameter: 6 mm${element}}
  driven: {type: element, on: boom at 0.5 m, orientation: across, length: 0.96 m, diameter: 6 mm, fed: center${element}}
`), RULES: MeshRules = { density: 30, tips: 1 / 32, feeds: 1 / 8, ends: 1 / 8, loads: null, shortest: 1, reach: 1.5, joins: 1e-4 };
  const made = (p: ReturnType<typeof YAGI>) => compile(p, { ground: { kind: "free" }, designMHz: 145 });

  it("changes the elements on it for the engine, and nothing else", () => {
    const wood = made(YAGI("metal: false")), c = made(YAGI("metal: true, diameter: 25 mm"));
    expect(wood.shorter).toEqual({}); expect(wood.strands.some((s) => s.boom)).toBe(false);
    expect(c.rails.reflector.length).toBe(1); expect(Object.keys(c.shorter)).toEqual(["reflector", "driven"]); expect(c.shorter.reflector).toBeGreaterThan(c.shorter.driven); // that one is insulated
    for (const id of ["reflector", "driven"]) {
      const all = c.strands.filter((s) => s.block === id), m = mesh(c, { kind: "free" }, 148, "fine", RULES), wires = m.wires.filter((w) => w.block === id && w.boom);
      expect(all.map((s) => s.boom?.henries)).toEqual([all[0].boom!.henries, all[0].boom!.henries]); // each half has half of it, right beside the boom
      expect(wires.flatMap((w) => w.boom!).reduce((t, x) => t + x.henries, 0)).toBeCloseTo(2 * all[0].boom!.henries, 15);
      for (const w of wires) for (const x of w.boom!) { const y = w.a[1] + ((w.b[1] - w.a[1]) * (x.segment - 0.5)) / w.segments; expect(Math.abs(y)).toBeLessThan(0.03); }
    }
    expect(m2(c)).toBe(m2(made(YAGI("metal: true, diameter: 25 mm", ", crosses: top, gap: 1 m"))));
  });
  /** The boom's effect takes no segments of its own. */
  const m2 = (c: ReturnType<typeof made>) => mesh(c, { kind: "free" }, 148, "fine", RULES).segments;

  it("knows elements on top of it, folded ones, and those past its end", () => {
    const p = YAGI("metal: true, diameter: 25 mm"), top = made(updateBlock(p, "reflector", { crosses: "top" })), high = made(updateBlock(p, "reflector", { crosses: "top", gap: "10 mm" }));
    expect(top.shorter.reflector).toBeLessThan(made(p).shorter.reflector); expect(high.shorter.reflector).toBeLessThan(top.shorter.reflector);
    expect(made(updateBlock(p, "driven", { folded: true })).shorter.driven).toBeUndefined();
    expect(made(updateBlock(p, "driven", { mount: { on: "boom", at: "1.5 m" } })).shorter.driven).toBeUndefined();
    // The wall only matters for what goes through insulated
    const thick = updateBlock(p, "boom", { wall: "4 mm" }); expect(made(thick).shorter.driven).toBeGreaterThan(made(p).shorter.driven); expect(made(thick).shorter.reflector).toBe(made(p).shorter.reflector);
  });
});
