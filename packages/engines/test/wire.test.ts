import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type Mesh, type MeshWire, type Vec3 } from "@app/core";
import { Simulator } from "@app/analysis";
import { STARTERS, DESIGNS, design, middleOf, bandOf } from "@app/parts";
import { WireEngine, type WireId } from "@app/engines/shared";
import { wireRuntime } from "@app/engines/wire-runtime";

const bytes = readFileSync(new URL("../../../vendor/galerkin/galerkin.wasm", import.meta.url));
const run = wireRuntime(bytes);
const grid = { thetas: 19, phis: 36, dTheta: 5, dPhi: 10 };
const sim = (id: WireId) => new Simulator(new WireEngine(id, () => { throw new Error("Unexpected worker"); }));
const fan = STARTERS.find(s => s.id === "fan")!.project;
const band = fan.bands[0];

describe("optional wire engines", () => {
  it("solves both ports of a fan and returns a field and current for each excitation", () => {
    const mesh = sim("galerkin").prepare(fan, band, "fine").m!;
    expect(mesh.ports).toHaveLength(2);
    const { result: r, error } = run({ id: "galerkin", mesh, f: middleOf(bandOf(band)), grid, sweep: false });
    expect(error).toBeUndefined();
    expect(r!.y).toHaveLength(8);
    expect(r!.y[2]).toBeCloseTo(r!.y[4], 7);
    expect(r!.y[3]).toBeCloseTo(r!.y[5], 7);
    expect(r!.currents).toHaveLength(4 * mesh.segments);
    expect(r!.fields).toHaveLength(8 * grid.thetas * grid.phis);
  });

  it("keeps the same passive buried junction when wires are reversed or the worker has done a sweep", () => {
    const wires: MeshWire[] = [];
    const wire = (a: Vec3, b: Vec3, segments: number, radius: number) => wires.push({
      a, b, radius, segments, strand: wires.length, block: "wire", insulation: null, conductivity: null, buried: b[2] < 0,
    });
    wire([0,0,0], [0,0,10.134], 20, 0.01);
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      const at = (r: number): Vec3 => [r * Math.cos(a), r * Math.sin(a), -0.05];
      wire([0,0,0], at(0.3), 1, 0.001);
      wire(at(0.3), at(10), 16, 0.001);
    }
    const mesh: Mesh = { wires, segments: 156, ground: { kind: "real", er: 13, sigma: 0.005 }, touchesSoil: true,
      ports: [{ wire: 0, end: 0 }], shift: [0,0,0], symmetry: null };
    const solve = (sweep = false) => {
      const { result, error } = run({ id: "galerkin", mesh, f: 7.1, sweep });
      expect(error).toBeUndefined();
      return result!.y;
    };
    const y = solve();
    expect(y[0]).toBeGreaterThan(0);
    solve(true);
    expect(solve()).toEqual(y);
    mesh.wires.reverse();
    mesh.ports[0].wire = wires.length - 1;
    const reversed = solve();
    expect(reversed[0]).toBeCloseTo(y[0], 9);
    expect(reversed[1]).toBeCloseTo(y[1], 9);
  });

  it("keeps the 160 m inverted L stable when the last ground interpolation knot rounds down", () => {
    const project = design(DESIGNS.find(d => d.id === "inverted-l")!, ["160m"]);
    const mesh = sim("galerkin").prepare(project, "160m", "fine").m!;
    const input = () => {
      const { result, error } = run({ id: "galerkin", mesh, f: middleOf(bandOf("160m")), sweep: false });
      expect(error).toBeUndefined();
      return result!.y;
    };
    const y = input();
    expect(y[0]).toBeCloseTo(0.02431, 4);
    const roundedPoint = ([x,y,z]: Vec3): Vec3 => [+x.toPrecision(12), +y.toPrecision(12), +z.toPrecision(12)];
    for (const wire of mesh.wires) { wire.a = roundedPoint(wire.a); wire.b = roundedPoint(wire.b); }
    const rounded = input();
    expect(rounded[0]).toBeCloseTo(y[0], 4);
    expect(rounded[1]).toBeCloseTo(y[1], 4);
  });

  it("uses Sommerwire's actual sample locations and rejects unsupported feeds and boom loads", () => {
    const s = sim("sommerwire");
    const make = (id: string) => s.prepare(design(DESIGNS.find(d => d.id === id)!, ["20m"]), "20m", "fine");
    expect(s.prepare(fan, band, "fine").issues.map(i => i.code)).toContain("engine-ports");
    expect(make("gamma-yagi").issues.map(i => i.code)).toContain("engine-boom");
    const { result: r, error } = run({ id: "sommerwire", mesh: make("dipole").m!, f: 14.175, grid, sweep: false });
    expect(error).toBeUndefined();
    expect(r!.samples).toHaveLength(r!.currents!.length * 7 / 2);
    expect(r!.power).toHaveLength(grid.thetas * grid.phis);
    expect(Math.max(...r!.power!)).toBeGreaterThan(1);
  });
});
