import { describe, expect, it } from "vitest";
import { compile, evaluate, type Project, serializeProject } from "@app/core";
import { BANDS, cableOf, design, DESIGNS, designMHz, groundOf, inFeet, STARTERS } from "../src/index.ts";

const look = (p: Project) => compile(p, { ground: groundOf(p), designMHz: designMHz(p) }), of = (id: string) => DESIGNS.find((d) => d.id === id)!;
const size = (p: Project, id: string, key: string) => evaluate(String(p.blocks.find((b) => b.id === id)![key]), "length");

describe("a design for a band", () => {
  it("is the starter itself on the bands it was written for", () => {
    for (const s of DESIGNS) { const p = design(s, s.project.bands); expect(serializeProject({ ...p, bands: s.project.bands }), s.id).toBe(serializeProject(s.project)); }
  });
  it("has nothing wrong with it on any band, from 2200 m to 1 mm", () => {
    for (const s of DESIGNS) for (const b of BANDS) expect(look(design(s, [b.id])).issues.filter((i) => i.level !== "info").map((i) => i.message), `${s.id}, ${b.id}`).toEqual([]);
  });
  it("is cut for the lowest band, whatever the order", () => {
    const p = design(of("dipole"), ["20m", "80m", "40m"]);
    expect(p.bands).toEqual(["80m", "40m", "20m"]); expect(p.name).toBe("80m dipole");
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
  it("has coax that suits the band, and reaches down from the feedpoint", () => {
    const lost = (p: Project, id: string, f: number) => { const b = p.blocks.find((x) => x.id === id)!, k = cableOf(String(b.cable)); return ((k.k1 * Math.sqrt(f) + k.k2 * f) * size(p, id, "length")) / 30.48; };
    for (const s of DESIGNS) for (const { id, from, to } of BANDS) {
      const p = design(s, [id]), f = (from + to) / 2, places = look(p).places;
      for (const b of p.blocks.filter((x) => x.type === "feedline" && cableOf(String(x.cable)).coax)) {
        expect(lost(p, b.id, f), `${s.id}, ${id}: ${b.length} of ${b.cable}`).toBeLessThan(from < 2000 ? 2 : 0.75);
        if (from < 2000 && places[b.id]) expect(size(p, b.id, "length"), `${s.id}, ${id}`).toBeGreaterThanOrEqual(places[b.id][2]);
      }
    }
    const coax = (d: string, bands: string[]) => { const b = design(of(d), bands).blocks.find((x) => x.id === "coax")!; return `${b.length} of ${b.cable}`; };
    expect(coax("dipole", ["20m"])).toBe("20 m of RG-8X"); expect(coax("dipole", ["70cm"])).toBe("15 m of LMR-400"); expect(coax("dipole", ["23cm"])).toBe("15 m of LMR-600"); expect(coax("dipole", ["3cm"])).toBe("0.3 m of LMR-240");
    expect(coax("fan", ["20m", "2m"])).toContain("LMR-400"); // the band with the most loss decides
    expect(coax("dipole", ["20m", "3cm"])).toBe("15 m of LMR-600"); // it still has to reach the shack
  });
  it("gives a fan dipole one dipole for each band, none on top of another", () => {
    const p = design(of("fan"), ["10m", "40m", "20m", "15m"]), arms = p.blocks.filter((b) => b.type === "element");
    expect(arms.map((b) => b.name)).toEqual(["40m dipole", "20m dipole", "15m dipole", "10m dipole"]);
    expect(new Set(arms.map((b) => b.mount?.turn ?? "0")).size).toBe(4);
    expect(p.wires.filter((w) => w.some((t) => t.startsWith("balun.antenna"))).length).toBe(8);
    expect(design(of("fan"), ["40m", "20m", "10m"]).name).toBe("40m, 20m, and 10m fan dipole");
  });
  it("can be in feet and inches, and is the same antenna then", () => {
    const m = design(of("yagi"), ["20m"]), f = inFeet(m), at = (p: Project, id: string) => p.blocks.find((b) => b.id === id)!;
    expect(at(f, "driven").length).toMatch(/^\d+' [\d.]+"$/); expect(at(f, "mast").height).toBe("39 ft"); expect(at(f, "coax").length).toBe("80 ft"); expect(at(f, "driven").mount!.at).toContain("'");
    for (const s of DESIGNS) for (const { id } of BANDS) {
      const p = design(s, [id]), q = inFeet(p), a = look(p), b = look(q), c = { a: 0, b: 0 };
      expect(serializeProject(q), `${s.id}, ${id}`).not.toMatch(/: -?[\d.]+ (m|cm|mm)( - .*)?$/m); expect(b.issues.filter((i) => i.level !== "info"), `${s.id}, ${id}`).toEqual([]);
      a.strands.forEach((x, i) => { const long = (y: typeof x) => y.pieces.reduce((n, z) => n + Math.hypot(...z.a.map((v, k) => v - z.b[k])), 0); c.a = long(x); c.b = long(b.strands[i]); expect(Math.abs(c.b / c.a - 1), `${s.id}, ${id}, ${x.block}`).toBeLessThan(0.004); });
    }
  });
  it("keeps the shape of a loop that is much smaller than its height", () => {
    for (const id of ["10m", "2m", "70cm", "23cm", "3cm", "1mm"]) {
      const p = design(of("delta"), [id]), { strands, issues } = look(p), wave = 299.792 / designMHz(p), long = strands.find((x) => x.block === "loop")!.pieces.reduce((n, z) => n + Math.hypot(...z.a.map((v, k) => v - z.b[k])), 0);
      expect(issues, id).toEqual([]); expect(long / wave, id).toBeGreaterThan(1.02); expect(long / wave, id).toBeLessThan(1.07);
    }
    expect(design(of("delta"), ["3cm"]).blocks.find((b) => b.id === "south")!.height).toMatch(/^15 m - [\d.]+ mm$/);
  });
  it("starts from the version closest to the band", () => {
    expect(DESIGNS.map((d) => d.id)).not.toContain("yagi-2m");
    expect(serializeProject(design(of("yagi"), ["2m"]))).toBe(serializeProject(STARTERS.find((s) => s.id === "yagi-2m")!.project));
  });
});
