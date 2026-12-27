import { describe, expect, it } from "vitest";
import { compile, evaluate, type Project, serializeProject } from "@app/core";
import { BANDS, design, DESIGNS, designMHz, groundOf, STARTERS } from "../src/index.ts";

const look = (p: Project) => compile(p, { ground: groundOf(p), designMHz: designMHz(p) }), of = (id: string) => DESIGNS.find((d) => d.id === id)!;
const size = (p: Project, id: string, key: string) => evaluate(String(p.blocks.find((b) => b.id === id)![key]), "length");

describe("a design for a band", () => {
  it("is the starter itself on the bands it was written for", () => {
    for (const s of DESIGNS) { const p = design(s, s.project.bands); expect(serializeProject({ ...p, bands: s.project.bands }), s.id).toBe(serializeProject(s.project)); }
  });
  it("has nothing wrong with it, from 630 m to 33 cm", () => {
    for (const s of DESIGNS) for (const b of BANDS.filter((x) => x.from > 0.4 && x.from < 1000)) expect(look(design(s, [b.id])).issues.filter((i) => i.level !== "info").map((i) => i.message), `${s.id}, ${b.id}`).toEqual([]);
  });
  it("is cut for the lowest band, whatever the order", () => {
    const p = design(of("dipole"), ["20m", "80m", "40m"]);
    expect(p.bands).toEqual(["80m", "40m", "20m"]); expect(p.name).toBe("80 m dipole");
    expect(size(p, "driven", "length")).toBeGreaterThan(38); expect(size(p, "driven", "length")).toBeLessThan(39.5);
    expect(p.blocks.find((b) => b.id === "driven")!.diameter).toBe(of("dipole").project.blocks.find((b) => b.id === "driven")!.diameter); // still ordinary wire
  });
  it("keeps supports to a height that people can put up, and sloping wires off the ground", () => {
    for (const b of ["160m", "80m", "10m", "2m"]) expect(size(design(of("dipole"), [b]), "mast", "height"), b).toBe(b === "160m" || b === "80m" ? 15 : 10);
    for (const s of DESIGNS) for (const b of ["160m", "80m", "60m"]) {
      const c = look(design(s, [b])), sloping = design(s, [b]).blocks.filter((x) => x.droop && x.type === "element").map((x) => x.id);
      for (const id of sloping) expect(Math.min(...c.strands.filter((x) => x.block === id).flatMap((x) => x.pieces.flatMap((y) => [y.a[2], y.b[2]]))), `${s.id}, ${b}`).toBeGreaterThan(2.8);
    }
  });
  it("has coax that reaches a support that had to grow", () => {
    const p = design(of("delta"), ["160m"]);
    expect(size(p, "coax", "length")).toBeGreaterThan(size(p, "apex", "height"));
  });
  it("gives a fan dipole one dipole for each band, none on top of another", () => {
    const p = design(of("fan"), ["10m", "40m", "20m", "15m"]), arms = p.blocks.filter((b) => b.type === "element");
    expect(arms.map((b) => b.name)).toEqual(["40 m dipole", "20 m dipole", "15 m dipole", "10 m dipole"]);
    expect(new Set(arms.map((b) => b.mount?.turn ?? "0")).size).toBe(4);
    expect(p.wires.filter((w) => w.some((t) => t.startsWith("balun.antenna"))).length).toBe(8);
    expect(design(of("fan"), ["40m", "20m", "10m"]).name).toBe("40 m, 20 m, and 10 m fan dipole");
  });
  it("starts from the version closest to the band", () => {
    expect(DESIGNS.map((d) => d.id)).not.toContain("yagi-2m");
    expect(serializeProject(design(of("yagi"), ["2m"]))).toBe(serializeProject(STARTERS.find((s) => s.id === "yagi-2m")!.project));
  });
});
