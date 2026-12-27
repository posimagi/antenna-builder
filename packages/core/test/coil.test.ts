import { describe, expect, it } from "vitest";
import { coilFor, coilInductance, compile, dist, evaluate, parseProject, serializeProject, turnsFor, updateBlock } from "../src/index.ts";

/** The complete elliptic integrals by adding up, and not the way the app does it. */
const integral = (fn: (t: number) => number) => { const n = 4000; let s = 0; for (let i = 0; i < n; i++) s += fn(((i + 0.5) / n) * (Math.PI / 2)); return (s * Math.PI) / 2 / n; };
/** Single loops with the same distance between them, added up one by one: Maxwell's formula for two loops, and that for one with its current in its surface. */
function loops(turns: number, diameter: number, length: number, wire: number) {
  const mu = 4e-7 * Math.PI, r = diameter / 2;
  const mutual = (z: number) => { const k = Math.sqrt((4 * r * r) / (4 * r * r + z * z)), K = integral((t) => 1 / Math.sqrt(1 - (k * Math.sin(t)) ** 2)), E = integral((t) => Math.sqrt(1 - (k * Math.sin(t)) ** 2)); return mu * r * ((2 / k - k) * K - (2 / k) * E); };
  let l = turns * mu * r * (Math.log((16 * r) / wire) - 2);
  for (let i = 1; i < turns; i++) l += 2 * (turns - i) * mutual((i * length) / turns);
  return l;
}

describe("a coil given by its size", () => {
  it("has the inductance of its turns added up", () => {
    for (const [turns, diameter, length, wire] of [[1, 0.05, 0.004, 0.002], [5, 0.05, 0.05, 0.002], [10, 0.05, 0.05, 0.002], [30, 0.075, 0.15, 0.0016], [12, 0.1, 0.03, 0.002], [20, 0.0254, 0.0508, 0.001]]) {
      const l = coilInductance({ turns, diameter, length, wire });
      expect(Math.abs(l / loops(turns, diameter, length, wire) - 1), `${turns} turns`).toBeLessThan(0.006);
      if (turns > 1) expect(turnsFor(l, { diameter, length, wire })).toBeCloseTo(turns, 6);
    }
  });
  it("can be wound for any inductance that antennas need", () => {
    for (const l of [2e-8, 1e-7, 1e-6, 1e-5, 1e-4, 1e-3]) {
      const c = coilFor(l);
      expect(coilInductance(c) / l, String(l)).toBeCloseTo(1, 3); expect(c.length).toBeGreaterThan(c.turns * c.wire * 1.9);
      expect(c.length / c.diameter, String(l)).toBeGreaterThan(0.2); expect(c.length / c.diameter, String(l)).toBeLessThan(20);
    }
  });
  const file = (coil: string) => parseProject(`
format: 2
bands: [40m]
ground: free-space
parts:
  mast: {type: mast, on: ground, height: 15 m}
  driven: {type: element, on: mast at top, orientation: across, length: 13 m, fed: center, diameter: 25 mm, material: aluminum}
  one: {on: driven at 3.2 m, ${coil}}
  radio: {type: radio}
connections:
  - radio.antenna.pin to driven.arm1
  - radio.antenna.shield to driven.arm2
`), look = (p: ReturnType<typeof file>) => compile(p, { ground: { kind: "free" }, designMHz: 7.15 });
  it("is written in a file as turns and sizes, and turns that don't fit are pointed out", () => {
    const p = file("type: coil, set by: size, turns: 17, coil diameter: 50 mm, coil length: 60 mm, coil wire: 14 AWG"), c = look(p);
    expect(c.values["one.inductance"]).toBeCloseTo(coilInductance({ turns: 17, diameter: 0.05, length: 0.06, wire: evaluate("#14", "length") }), 12);
    expect(c.parts.find((x) => x.block === "one")).toMatchObject({ load: { kind: "coil", l: c.values["one.inductance"] } });
    expect(parseProject(serializeProject(p))).toEqual(p); expect(serializeProject(p)).toContain("coil diameter: 50 mm");
    const tight = updateBlock(p, "one", { turns: "50" }), said = look(tight).issues.find((i) => i.code === "tight-coil")!;
    expect(said.level).toBe("warn"); expect(look(said.fixes[0].apply(tight)).issues.map((i) => i.code)).not.toContain("tight-coil");
  });
  it("and linear loading is wire that goes along the element and back, from one side of a gap to the other", () => {
    const p = file("type: linear loading, length: 2 m, spacing: 10 cm, diameter: 12 AWG"), c = look(p), s = c.strands.find((x) => x.block === "one")!, at = c.places.one;
    expect(c.ok).toBe(true); expect(s.ends).toEqual(["one.p", "one.q"]);
    expect(dist(s.pieces[0].a, at)).toBeLessThan(1e-9); expect(dist(s.pieces.at(-1)!.b, at)).toBeLessThan(1e-9);
    expect(s.pieces.map((q) => +dist(q.a, q.b).toFixed(6))).toEqual([0.1, 2, 0.1, 2, 0.1]); // equally far from the element and from each other
    const reach = (q: typeof p) => look(q).strands.find((x) => x.block === "one")!.pieces.flatMap((x) => [x.a, x.b]).map((v) => Math.hypot(v[0], v[1]));
    expect(Math.min(...reach(p))).toBeCloseTo(Math.hypot(1.3, 0.05), 3); expect(Math.max(...reach(updateBlock(p, "one", { runs: "out" })))).toBeCloseTo(Math.hypot(5.3, 0.05), 3); // the arm is 6.5 m long
    expect(look(updateBlock(p, "one", { length: "3.4 m" })).issues.find((i) => i.level === "error")?.message).toMatch(/up to 3\.30 m/);
    expect(look(updateBlock(p, "one", { spacing: "5 mm" })).issues.map((i) => i.code)).toContain("touching");
    expect(parseProject(serializeProject(p))).toEqual(p); expect(serializeProject(p)).toContain("type: linear loading");
  });
});
