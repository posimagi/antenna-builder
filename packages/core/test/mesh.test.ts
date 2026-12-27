import { describe, expect, it } from "vitest";
import { type Block, compile, dist, type Ground, mesh, type MeshRules, type Project, runs, withDetail } from "../src/index.ts";

const RULES: MeshRules = { density: 40, tips: 1 / 8, feeds: 1, ends: 1, loads: null, shortest: 2, reach: 1.5, joins: 1e-4 };
const make = (blocks: Block[], wires: [string, string][] = []): Project => ({ name: "t", blocks, wires, site: { soil: "free-space" }, bands: ["20m"] });
const look = (p: Project, rules = RULES, ground: Ground = { kind: "free" }) => { const c = compile(p, { ground, designMHz: 14.175 }); return { c, m: mesh(c, ground, 14.35, "fine", rules) }; };
const mast: Block = { id: "m", type: "mast", height: "10 m", mount: { on: "ground" } }, radio: Block = { id: "radio", type: "radio" };
const rod = (id: string, more: object = {}): Block => ({ id, type: "element", length: "10 m", diameter: "2 mm", orientation: "across", mount: { on: "m" }, ...more });
const sizes = (m: ReturnType<typeof mesh>, block: string) => m.wires.filter((w) => w.block === block).flatMap((w) => Array.from({ length: w.segments }, () => dist(w.a, w.b) / w.segments));

describe("segments", () => {
  it("halve toward an end and still add up", () => {
    expect(runs(10, 5, 0, 0)).toEqual([{ from: 0, to: 10, segments: 5 }]);
    expect(runs(10, 5, 0, 2)).toEqual([{ from: 0, to: 8, segments: 4 }, { from: 8, to: 9, segments: 1 }, { from: 9, to: 10, segments: 2 }]);
    expect(runs(10, 2, 1, 1)).toEqual([{ from: 0, to: 5, segments: 2 }, { from: 5, to: 10, segments: 2 }]);
    expect(runs(3, 1, 4, 4)).toEqual([{ from: 0, to: 3, segments: 1 }]); // one segment can't get shorter toward both ends
    for (const [n, a, b] of [[1, 3, 0], [1, 0, 5], [7, 5, 5], [2, 1, 4]]) {
      const all = runs(7.3, n, a, b);
      expect(all[0].from).toBe(0); expect(all.at(-1)!.to).toBe(7.3);
      all.forEach((x, i) => { expect(x.to).toBeGreaterThan(x.from); if (i) expect(x.from).toBe(all[i - 1].to); });
      expect(all.reduce((t, x) => t + x.segments, 0)).toBe(n + a + b);
    }
  });
  it("are short at open ends only, and never next to one of a very different length", () => {
    const { m } = look(make([mast, rod("d", { fed: true }), radio], [["radio.antenna.pin", "d.arm1"], ["radio.antenna.shield", "d.arm2"]])), s = sizes(m, "d").sort((a, b) => a - b);
    expect(s[0]).toBeCloseTo(s.at(-1)! / 8, 6);
    for (const p of m.ports) { const w = m.wires[p.wire], feed = p.end ? w.b : w.a; expect(dist(w.a, w.b) / w.segments).toBeCloseTo(s.at(-1)!, 6); expect(feed[1]).toBeCloseTo(0, 6); }
    for (const strand of [0, 1]) {
      const run = m.wires.filter((w) => w.strand === strand).flatMap((w) => Array.from({ length: w.segments }, () => dist(w.a, w.b) / w.segments));
      run.forEach((x, i) => { if (i) expect(Math.max(x / run[i - 1], run[i - 1] / x)).toBeLessThan(2.001); });
      m.wires.filter((w) => w.strand === strand).forEach((w, i, all) => { if (i) expect(w.a).toEqual(all[i - 1].b); });
    }
  });
  it("stay the same where conductors meet, touch the ground, or are thick", () => {
    const far: Block = { id: "far", type: "mast", height: "10 m", mount: { on: "ground", offset: ["8 m", "0 m", "0 m"] } };
    const bent = make([mast, far, { id: "v", type: "element", orientation: "upright", length: "10 m", diameter: "2 mm", mount: { on: "ground", offset: ["0 m", "0 m", "0 m"] } }, { id: "w", type: "wire", from: { on: "v", at: "top" }, to: { on: "far", at: "top" }, setBy: "supports", diameter: "2 mm" }], [["v.top", "w.near"]]);
    const { m } = look(bent), at = (z: number, x: number) => m.wires.filter((w) => [w.a, w.b].some((v) => Math.abs(v[0] - x) < 1e-6 && Math.abs(v[2] - z) < 1e-6)).map((w) => dist(w.a, w.b) / w.segments);
    for (const s of at(10, 0)) expect(s).toBeGreaterThan(0.2); // the corner
    expect(Math.min(...at(10, 8))).toBeLessThan(0.05); // the far end is open
    const thick = sizes(look(make([mast, rod("d", { diameter: "120 mm" })])).m, "d");
    expect(Math.min(...thick)).toBeGreaterThanOrEqual(0.12 - 1e-9); // two radii
  });
  it("are short and even all along a conductor with a coil in it, if the engine asks for that", () => {
    const equal: MeshRules = { ...RULES, tips: 1 }, rules: MeshRules = { ...equal, loads: { density: 320, shortest: 3, joined: 8 } }, load = (at: string, more: object = {}): Block => ({ id: "x", type: "load", kind: "coil", inductance: "5 uH", mount: { on: "d", at }, ...more });
    const each = (d: Block, x: Block, r = rules, quality: "fine" | "coarse" = "fine") => { const p = make([mast, d, x]), c = compile(p, { ground: { kind: "free" }, designMHz: 14.175 }); return sizes(mesh(c, { kind: "free" }, 14.35, quality, r), "d"); };
    const even = (s: number[], size: number) => { for (const x of s) expect(Math.abs(x / size - 1)).toBeLessThan(0.06); };
    const half = 299.792458 / 14.35 / 2;
    even(each(rod("d", { length: "3 m" }), load("25%")), half / 320);
    even(each(rod("d", { length: "3 m" }), load("25%"), rules, "coarse"), half / 160);
    even(each(rod("d"), load("25%")), 10 / 300); // no more than 300 in all
    even(each(rod("d", { length: "3 m", diameter: "30 mm" }), load("25%")), 3 * 0.015); // never shorter than three radii
    even(each(rod("d"), load("25%"), equal), half / 40); even(each(rod("d"), load("25%", { kind: "linear", length: "1 m", spacing: "100 mm" })), half / 40);
    expect(each(rod("d", { segments: "40" }), load("25%"))).toHaveLength(40); // what someone set stays
    // A wire that is joined to such a conductor has short ones toward it, and the usual ones at its other end.
    const far: Block = { id: "far", type: "mast", height: "10 m", mount: { on: "ground", offset: ["8 m", "0 m", "0 m"] } }, wire = make([mast, far, rod("d", { orientation: "upright", mount: { on: "ground" } }), load("50%"), { id: "w", type: "wire", from: { on: "d", at: "top", bonded: true }, to: { on: "far", at: "top" }, diameter: "2 mm" }]);
    const { m } = look(wire, rules), w = m.wires.filter((q) => q.block === "w"), size = (q: (typeof w)[number]) => dist(q.a, q.b) / q.segments;
    expect(size(w[0])).toBeLessThan(0.05); expect(size(w.at(-1)!)).toBeGreaterThan(0.2);
    // Where it meets radials, they get no shorter than eight radii, and a resistor changes nothing if those are thinner. The arms of a dipole don't count as something else.
    const whip = (more: object, wire = "2 mm") => { const p = make([rod("d", { length: "3 m", orientation: "upright", diameter: "30 mm", fed: "base", mount: { on: "ground", offset: ["0 m", "0 m", "5 m"] } }), load("50%", more), { id: "r", type: "radials", placement: "raised", count: 4, length: "2 m", diameter: wire, mount: { on: "d", at: "base" } }]), c = compile(p, { ground: { kind: "free" }, designMHz: 14.175 }); return sizes(mesh(c, { kind: "free" }, 14.35, "fine", rules), "d"); };
    even(whip({}), 8 * 0.015); even(whip({ kind: "resistor", resistance: "300 ohm" }), half / 40); even(whip({ kind: "resistor", resistance: "300 ohm" }, "30 mm"), 8 * 0.015);
    const arms = (more: object) => { const p = make([mast, rod("d", { length: "3 m", diameter: "30 mm", fed: true }), load("25%", more), radio], [["radio.antenna.pin", "d.arm1"], ["radio.antenna.shield", "d.arm2"]]), c = compile(p, { ground: { kind: "free" }, designMHz: 14.175 }); return sizes(mesh(c, { kind: "free" }, 14.35, "fine", rules), "d"); };
    even(arms({}), 3 * 0.015); even(arms({ kind: "resistor", resistance: "300 ohm" }), 3 * 0.015);
  });
  it("can be set for a part, and for a whole project", () => {
    expect(sizes(look(make([mast, rod("d", { segments: "21" })])).m, "d")).toHaveLength(21);
    const fed = look(make([mast, rod("d", { fed: true, feed: "2 m", segments: "20" }), radio], [["radio.antenna.pin", "d.arm1"], ["radio.antenna.shield", "d.arm2"]])).m;
    expect(fed.wires.map((w) => w.segments)).toEqual([4, 16]);
    expect(withDetail(RULES)).toEqual(RULES); expect(withDetail(RULES, { segments: 60, tips: false })).toEqual({ ...RULES, density: 60, tips: 1 });
    const equal = { ...RULES, tips: 1, feeds: 1, ends: 1 }; // an engine that shortens nothing by itself
    expect(withDetail(equal, { tips: true, feeds: true })).toMatchObject({ tips: 1 / 32, feeds: 1 / 8 }); expect(withDetail(RULES, { tips: true })).toEqual(RULES);
    expect(new Set(sizes(look(make([mast, rod("d")]), withDetail(RULES, { tips: false })).m, "d").map((x) => x.toFixed(6))).size).toBe(1);
    expect(look(make([mast, rod("d", { segments: "many" })])).c.issues.map((i) => i.code)).toContain("bad-value");
  });
});
