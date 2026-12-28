import { describe, expect, it } from "vitest";
import { compile, dist, emptyProject, evaluate, lerp, liftRadialsFix, mesh, parseProject, type Project, serializeProject, withDetail } from "@app/core";
import { NEC2_RULES, NEC5_RULES } from "@app/engines";
import { addPart, bandOf, BANDS, cableOf, design, DESIGNS, designMHz, groundOf, inFeet, middleOf, settle, STARTERS } from "../src/index.ts";
import { resonantLoop } from "../src/create.ts";

const look = (p: Project) => compile(p, { ground: groundOf(p), designMHz: designMHz(p) }), of = (id: string) => DESIGNS.find((d) => d.id === id)!;
/** The bands that a design is for. A dish is only offered from 70 cm up. */
const bandsOf = (s: (typeof DESIGNS)[number]) => BANDS.filter((b) => !s.from || b.to >= s.from);
const size = (p: Project, id: string, key: string) => evaluate(String(p.blocks.find((b) => b.id === id)![key]), "length");

describe("a design for a band", () => {
  it("is the starter itself on the bands it was written for", () => {
    for (const s of DESIGNS) { const p = design(s, s.project.bands); expect(serializeProject({ ...p, bands: s.project.bands }), s.id).toBe(serializeProject(s.project)); }
  });
  it("has nothing wrong with it on any band, from 2200 m to 1 mm", () => {
    for (const s of DESIGNS) for (const b of bandsOf(s)) expect(look(design(s, [b.id])).issues.filter((i) => i.level !== "info").map((i) => i.message), `${s.id}, ${b.id}`).toEqual([]);
  });
  it("has segments that no engine joins by itself, whatever the bands", () => {
    // Ends that are closer than a share of a segment become one point, without a word.
    for (const s of DESIGNS) for (const bands of [["2200m"], ["2200m", "70cm"], ["80m", "1mm"], ["20m"], ["1mm"]]) {
      const p = design(s, bands), c = look(p);
      for (const rules of [NEC2_RULES, NEC5_RULES]) {
        const m = mesh(c, groundOf(p), bandOf(bands[0]).to, "fine", withDetail(rules));
        const nodes = m.wires.flatMap((w) => Array.from({ length: w.segments + 1 }, (_, i) => ({ at: i === w.segments ? w.b : lerp(w.a, w.b, i / w.segments), reach: (dist(w.a, w.b) / w.segments) * rules.joins })));
        const close = nodes.some((x, i) => nodes.some((y, j) => { const d = j > i ? dist(x.at, y.at) : 0; return d > 1e-9 && d < Math.max(x.reach, y.reach); }));
        expect(close, `${s.id}, ${bands}, ${rules.joins}`).toBe(false);
      }
    }
  });
  it("can have its radials raised for NEC-2, whatever they stand on", () => {
    const wet = (p: Project) => { const c = look(p); return c.ok ? mesh(c, groundOf(p), bandOf(p.bands[0]).to, "fine", withDetail(NEC2_RULES)).wires.filter((w) => w.buried).map((w) => w.block) : c.issues.map((i) => i.message); };
    const check = (what: string, p: Project) => { for (const r of p.blocks) if (r.type === "radials" && r.placement !== "raised") for (const units of ["metric", "feet"] as const) expect(wet(liftRadialsFix(r.id, p, units).apply(p)).filter((x) => x === r.id || x.includes(" ")), `${what} ${r.id} ${units}`).toEqual([]); };
    for (const s of DESIGNS) for (const b of ["40m", "2m", "3cm"]) { const p = design(s, [b]); check(`${s.id} ${b}`, p); check(`${s.id} ${b}, one more`, addPart(p, "radials").project); }
    const wire = "  a: {type: anchor point, on: ground, north: 8 m, height: 7 m}\n  w: {type: wire, from: ", file = (parts: string, live: string) => settle(parseProject(`format: 2\nbands: [40m]\nparts:\n${parts}\n  coax: {type: feedline, length: 10 m}\n  radio: {type: radio}\nconnections:\n  - coax.radio to radio.antenna\n  - coax.antenna.pin to ${live}\n  - coax.antenna.shield to r.hub`)).project;
    check("beside a vertical", file("  v: {type: element, on: ground, north: 5 m, orientation: upright, length: 10 m, fed: base}\n  r: {type: radials, on: ground, north: 5000 mm}", "v.base"));
    check("on a wire", file(`${wire}{on: ground}, to: a at top, fed: near}\n  r: {type: radials, on: w at near}`, "w.near"));
    check("at the far end of a wire", file(`${wire}a at top, to: {on: ground}, fed: far}\n  r: {type: radials, on: w at far}`, "w.far"));
    check("beside a wire", file(`${wire}{on: ground}, to: a at top, fed: near}\n  r: {type: radials, on: ground}`, "w.near"));
    check("on a wire from a low support", file(`  b: {type: anchor point, on: ground, height: 1 cm}\n${wire}b at top, to: a at top, fed: near}\n  r: {type: radials, on: w at near}`, "w.near"));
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
    for (const s of DESIGNS) for (const { id, from, to } of bandsOf(s)) {
      const p = design(s, [id]), f = (from + to) / 2, places = look(p).places;
      for (const b of p.blocks.filter((x) => x.type === "feedline" && cableOf(String(x.cable)).coax)) {
        expect(lost(p, b.id, f), `${s.id}, ${id}: ${b.length} of ${b.cable}`).toBeLessThan(from < 2000 ? 2 : 0.75);
        if (from < 2000 && places[b.id]) expect(size(p, b.id, "length"), `${s.id}, ${id}`).toBeGreaterThanOrEqual(places[b.id][2]);
      }
    }
    const coax = (d: string, bands: string[]) => { const b = design(of(d), bands).blocks.find((x) => x.id === "coax")!; return `${b.length} of ${b.cable}`; };
    expect(coax("dipole", ["20m"])).toBe("20 m of RG-8X"); expect(coax("dipole", ["70cm"])).toBe("15 m of LMR-400"); expect(coax("dipole", ["23cm"])).toBe("15 m of LMR-600"); expect(coax("dipole", ["3cm"])).toBe("0.3 m of LMR-240"); expect(coax("dipole", ["1.2cm"])).toBe("0.1 m of 0.141 semi-rigid");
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
    for (const s of DESIGNS) for (const { id } of bandsOf(s)) {
      const p = design(s, [id]), q = inFeet(p), a = look(p), b = look(q), c = { a: 0, b: 0 };
      expect(serializeProject(q), `${s.id}, ${id}`).not.toMatch(/: -?[\d.]+ (m|cm|mm)( - .*)?$/m); expect(b.issues.filter((i) => i.level !== "info"), `${s.id}, ${id}`).toEqual([]);
      a.strands.forEach((x, i) => { const long = (y: typeof x) => y.pieces.reduce((n, z) => n + Math.hypot(...z.a.map((v, k) => v - z.b[k])), 0); c.a = long(x); c.b = long(b.strands[i]); expect(Math.abs(c.b / c.a - 1), `${s.id}, ${id}, ${x.block}`).toBeLessThan(0.005); });
    }
  });
  it("has a round length of coax in feet, however short", () => {
    const coax = (band: string) => { const p = inFeet(design(of("dipole"), [band])); return p.blocks.find((b) => b.type === "feedline")!.length; };
    expect(["20m", "2m", "5cm", "3cm", "1.2cm"].map(coax)).toEqual(["65 ft", "50 ft", "3 ft", "1 ft", "4 in"]);
    const added = (band: string) => { const p = addPart({ ...emptyProject(), bands: [band] }, "feedline", { units: "feet" }).project; return p.blocks[0].length; };
    expect(["5cm", "3cm", "1.2cm", "1mm"].map(added)).toEqual(["3 ft", "1 ft", "4 in", "4 in"]);
  });
  it("keeps the shape of a loop that is much smaller than its height", () => {
    for (const id of ["10m", "2m", "70cm", "23cm", "3cm", "1mm"]) {
      const p = design(of("delta"), [id]), { strands, issues } = look(p), wave = 299.792 / designMHz(p), { pieces } = strands.find((x) => x.block === "loop")!, long = pieces.reduce((n, z) => n + Math.hypot(...z.a.map((v, k) => v - z.b[k])), 0);
      expect(issues, id).toEqual([]); expect(Math.abs(long / resonantLoop(wave, pieces[0].radius * 2) - 1), id).toBeLessThan(0.01);
    }
    for (const id of ["160m", "80m"]) { const { strands } = look(design(of("delta"), [id])), long = strands.find((x) => x.block === "loop")!.pieces.reduce((n, z) => n + Math.hypot(...z.a.map((v, k) => v - z.b[k])), 0); expect(long / (299.792 / middleOf(bandOf(id))), id).toBeCloseTo(1.034, 2); } // nearer the ground, and thinner
    expect(design(of("delta"), ["3cm"]).blocks.find((b) => b.id === "south")!.height).toMatch(/^15 m - [\d.]+ mm$/);
  });
  it("starts from the version closest to the band", () => {
    for (const [id, band] of [["yagi", "2m"], ["gamma-yagi", "2m"], ["gamma-yagi", "70cm"], ["hairpin-yagi", "2m"], ["hairpin-yagi", "70cm"]]) {
      expect(DESIGNS.map((d) => d.id)).not.toContain(`${id}-${band}`);
      expect(serializeProject(design(of(id), [band])), `${id} on ${band}`).toBe(serializeProject(STARTERS.find((s) => s.id === `${id}-${band}`)!.project));
    }
  });
  it("carries the band in its name, whichever version it starts from", () => {
    const said = (name: string) => name.match(/\d[\d.]* ?[cm]?m\b/g) ?? [];
    for (const d of DESIGNS) for (const { id, label } of BANDS) { const { name } = design(d, [id]); expect(said(name), `${d.id}: ${name}`).toEqual(said(d.project.name).length ? [label.replace(" ", "")] : []); }
  });
});
