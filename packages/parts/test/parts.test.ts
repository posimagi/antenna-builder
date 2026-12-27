import { describe, expect, it } from "vitest";
import { type Block, compile, dist, evaluate, mesh, parseProject, ProjectSchema, type Project, serializeProject, updateBlock, type Vec3 } from "@app/core";
import { addPart, bandOf, BANDS, designMHz, duplicatePart, frequencyIn, groundOf, middleOf, sectionsOf, settle, STARTERS } from "../src/index.ts";

const starter = (id: string) => structuredClone(STARTERS.find((s) => s.id === id)!.project);
const look = (p: Project) => compile(p, { ground: groundOf(p), designMHz: designMHz(p) });
const errors = (p: Project) => look(p).issues.filter((i) => i.level === "error").map((i) => i.code);
const len = (b: Block) => evaluate(String(b.length), "length");

describe("segments", () => {
  it("cover every conductor of every starter without gaps, whatever the rules", () => {
    const base = { density: 30, tips: 1 / 32, feeds: 1 / 8, ends: 1 / 8, shortest: 1, reach: 1.5, joins: 1e-4 };
    for (const s of STARTERS) for (const soil of ["average", "free-space", "perfect", "salt-water"]) for (const own of [undefined, "1", "7"]) for (const rules of [base, { ...base, tips: 1, feeds: 1, ends: 1, shortest: 8 }, { ...base, density: 200 }, { ...base, density: 10 }]) {
      const p = own ? s.project.blocks.reduce((q, b) => (["element", "wire", "radials"].includes(b.type) ? updateBlock(q, b.id, { segments: own }) : q), { ...s.project, site: { soil } }) : { ...s.project, site: { soil } };
      const c = look(p), ground = groundOf(p), where = `${s.id}, ${soil}, ${own}, ${JSON.stringify(rules)}`;
      if (!c.ok) continue;
      const m = mesh(c, ground, 14.35, "coarse", rules), back = (v: readonly number[]) => [v[0] - m.shift[0], v[1] - m.shift[1], v[2]] as Vec3;
      for (const w of m.wires) { expect(Number.isInteger(w.segments) && w.segments > 0, where).toBe(true); expect(dist(w.a, w.b) / w.segments, where).toBeGreaterThan(Math.min(w.radius * 0.99, 1e-3)); }
      c.strands.forEach((x, i) => {
        const run = m.wires.filter((w) => w.strand === i).slice(0, x.copies && m.wires[0].strand !== i ? m.wires.filter((w) => w.strand === i).length / x.copies.count : undefined);
        expect(dist(back(run[0].a), x.pieces[0].a), where).toBeLessThan(1e-9); expect(dist(back(run.at(-1)!.b), x.pieces.at(-1)!.b), where).toBeLessThan(1e-9);
        run.forEach((w, k) => { if (k) expect(w.a, where).toEqual(run[k - 1].b); });
      });
      m.ports.forEach((q, i) => { const x = c.strands[c.ports[i].strand], w = m.wires[q.wire]; expect(dist(back(q.end ? w.b : w.a), q.end ? x.pieces.at(-1)!.b : x.pieces[0].a), where).toBeLessThan(1e-9); });
      expect(m.segments, where).toBe(m.wires.reduce((n, w, i) => n + w.segments * (m.symmetry && i < m.symmetry.sector ? m.symmetry.copies : 1), 0));
    }
  });
});

describe("bands", () => {
  it("has sections that lie inside their band, in order", () => {
    for (const b of BANDS) {
      const s = sectionsOf(b);
      s.forEach((x, i) => { expect(x.from).toBeGreaterThanOrEqual(i ? s[i - 1].to : b.from); expect(x.to).toBeGreaterThan(x.from); expect(x.to).toBeLessThanOrEqual(b.to); });
    }
    expect(sectionsOf(bandOf("20m")).map((s) => [s.label, +middleOf(s).toFixed(4)])).toEqual([["CW/digital", 14.075], ["Voice", 14.25]]);
    for (const id of ["30m", "60m"]) expect(sectionsOf(bandOf(id))).toEqual([]); // the middle of the band says it all
  });
  it("reads typed frequencies", () => {
    const b = bandOf("20m");
    for (const t of ["14.1", "14,1", " 14.1 MHz", "14100", "14100 kHz"]) expect(frequencyIn(b, t), t).toBeCloseTo(14.1, 9);
    for (const t of ["14", "14.35"]) expect(frequencyIn(b, t), t).toBe(Number(t));
    for (const t of ["", "7.1", "14.36", "fourteen", "14.1 m", "14100 MHz", "-14.1"]) expect(frequencyIn(b, t), t).toBeNull();
  });
});

describe("files from elsewhere", () => {
  const file = (block: object) => ProjectSchema.parse({ blocks: [{ id: "wire", type: "element", length: "10 m", ...block }] });
  it("replaces settings it doesn't know, and says so", () => {
    const { project, notes } = settle(file({ material: "aluminum-6061", insulation: "XLPE", droop: { deg: 3 }, fed: "yes" }));
    expect(notes).toHaveLength(4);
    expect(notes.join(" ")).toContain("aluminum-6061");
    for (const key of ["material", "insulation", "droop", "fed"]) expect(project.blocks[0][key]).toBeUndefined();
  });
  it("leaves good files alone", () => {
    for (const s of STARTERS) expect(settle(s.project)).toEqual({ project: s.project, notes: [] });
    const lost = (bands: string[]) => settle({ ...STARTERS[0].project, bands }).notes[0];
    expect(lost(["11m", "20m"])).toBe("This file uses a band called “11m”, which isn't known here. It is left out."); expect(lost(["11m", "9m"])).toBe("This file uses bands called “11m”, “9m”, which aren't known here. 20 m is used instead."); expect(lost([])).toBe("This file names no band. 20 m is used.");
    expect(settle(file({ material: "steel", diameter: "#12", feed: 3 })).notes).toEqual([]);
  });
});

describe("duplicating", () => {
  it("never lands on the original", () => {
    for (const s of STARTERS) for (const b of s.project.blocks) {
      const p = starter(s.id), r = duplicatePart(p, b.id);
      const mine = errors(r.project).filter((c) => !["open-terminal", "two-radios"].includes(c));
      // Between two elements that bend toward each other there is no room for a third, and the message says so.
      expect(mine.filter((c) => !(b.bend && c === "touching")), `${s.id}: ${b.id}`).toEqual([]);
    }
  });
  it("puts a second coil on the other side", () => {
    const base = updateBlock(starter("dipole"), "none", {}), host = base.blocks.find((b) => b.type === "element")!;
    const one = addPart(base, "coil", { target: { on: host.id, at: "25%" } }), two = duplicatePart(one.project, one.id), c = look(two.project);
    expect(c.along[one.id] + c.along[two.id]).toBeCloseTo(c.values[`${host.id}.length`], 1);
  });
  it("keeps a long name within what a file may hold", () => {
    const p = starter("dipole"), id = p.blocks[0].id, r = duplicatePart(updateBlock(p, id, { name: "x".repeat(80) }), id);
    expect(parseProject(serializeProject(r.project))).toEqual(r.project);
  });
});

describe("adding", () => {
  const add = (ids: Parameters<typeof addPart>[1][]) => { let p = ProjectSchema.parse({ bands: ["20m"], blocks: [] }); for (const id of ids) p = addPart(p, id).project; return { p, issues: compile(p, { ground: groundOf(p), designMHz: designMHz(p) }).issues }; };
  it("connects radials that were there before the vertical, and nothing that is somewhere else", () => {
    const { p, issues } = add(["feedline", "radio", "radials", "vertical"]);
    expect(issues.filter((i) => i.level === "error").map((i) => i.message)).toEqual([]);
    expect(p.wires.some((w) => w.includes("radials.hub"))).toBe(true);
    expect(p.blocks.find((b) => b.id === "radials")!.mount!.on).toBe(p.blocks.find((b) => b.type === "element")!.id); // so that they move along with it
    expect(add(["vertical", "radials", "radials", "feedline", "radio"]).issues.filter((i) => i.level === "error").map((i) => i.message)).toEqual([]); // two sets, connected to each other
    const [open] = add(["mast", "wire", "wire", "feedline", "radio"]).issues.filter((i) => i.level === "error");
    expect(open.fixes.map((f) => f.label)).toEqual(["Connect to Wire 2"]);
    const far = add(["feedline", "radio", "vertical", "mast", "wire", "counterpoise"]);
    expect(far.issues.filter((i) => i.code === "apart").map((i) => i.message)).toEqual([]);
  });
  it("puts parts where nothing is in the way", () => {
    const hits = (ids: Parameters<typeof add>[0], band = "80m") => { let p = ProjectSchema.parse({ bands: [band], blocks: [] }); for (const id of ids) p = addPart(p, id).project; return compile(p, { ground: groundOf(p), designMHz: designMHz(p) }).issues.filter((i) => ["touching", "overlap", "two-hubs", "below-ground"].includes(i.code)).map((i) => i.message); };
    for (const ids of [["mast", "wire"], ["mast", "wire", "wire", "wire"], ["mast", "mast", "wire", "wire"], ["vertical", "vertical", "radials", "radials"], ["tree", "wire", "vertical"], ["mast", "wire", "driven"], ["vertical", "mast", "driven"], ["radials", "radials"], ["vertical", "gamma", "radials"], ["vertical", "radials", "gamma"]] as Parameters<typeof add>[0][])
      for (const band of ["160m", "80m", "20m", "2m"]) expect(hits(ids, band), `${ids} on ${band}`).toEqual([]);
  });
  it("says why the radio isn't connected to an antenna, and speaks of radials in the plural", () => {
    const text = (ids: Parameters<typeof add>[0]) => add(ids).issues.map((i) => i.message);
    expect(text(["radio", "feedline", "driven"])).toContain("The radio isn't connected through to the antenna, because Dipole is left out.");
    const p = parseProject("format: 2\nbands: [20m]\nparts:\n  v: {type: element, orientation: upright, length: 5 m, fed: base}\n  r: {type: radials, on: v at base, count: 4, length: 5 m}\n");
    expect(compile(p, { ground: groundOf(p), designMHz: 14 }).issues.map((i) => i.message)).toContain("Radials are on Vertical, which is left out, so they are left out too.");
  });

  it("sizes an element dropped on a boom by its place, in any unit", () => {
    const p = starter("yagi"), boom = p.blocks.find((b) => b.type === "boom")!, driven = len(p.blocks.find((b) => b.fed === true)!);
    const at = (place: string) => { const r = addPart(p, "parasitic", { target: { on: boom.id, at: place } }); return len(r.project.blocks.find((b) => b.id === r.id)!); };
    expect(at("6 in")).toBeGreaterThan(driven);
    expect(at("5 m")).toBeLessThan(driven);
  });
  it("finds a free place for coils, traps, and chokes, on the driven element first", () => {
    for (const s of ["dipole", "yagi", "efhw", "inverted-l"]) {
      let p = starter(s);
      for (const part of ["coil", "trap", "coil", "resistor", "choke", "choke", "choke"] as const) p = addPart(p, part).project;
      expect(errors(p), s).toEqual([]);
      expect(new Set(p.blocks.filter((b) => b.type === "load").map((b) => b.mount!.on)).size).toBe(1);
      if (s === "yagi") expect(p.blocks.find((b) => b.type === "load")!.mount!.on).toBe("driven");
    }
  });
  it("starts coils and traps with values that suit the band, and tunes traps to it", () => {
    const made = (band: string, part: "coil" | "trap") => { const p = { ...starter("dipole"), bands: [band] }, b = addPart(p, part).project.blocks.find((x) => x.type === "load")!; return { f: designMHz(p) * 1e6, l: evaluate(String(b.inductance), "inductance"), c: part === "trap" ? evaluate(String(b.capacitance), "capacitance") : 0 }; };
    for (const part of ["coil", "trap"] as const) { const [a, b] = [made("40m", part), made("2m", part)]; expect((a.l * a.f) / (b.l * b.f)).toBeCloseTo(1, 1); }
    for (const band of ["40m", "2m"]) { const t = made(band, "trap"); expect(1 / (2 * Math.PI * Math.sqrt(t.l * t.c)) / t.f).toBeCloseTo(1, 2); }
  });
  it("connects a second and a third set of radials to the first", () => {
    for (const s of ["vertical", "ground-plane"]) {
      const p = addPart(addPart(starter(s), "radials").project, "radials").project, rings = p.blocks.filter((b) => b.type === "radials");
      expect(rings).toHaveLength(3); expect(look(p).issues, s).toEqual([]); expect(look(p).ports).toHaveLength(1);
    }
  });
  it("adds coax that suits the band and the height of the feedpoint", () => {
    const add = (bands: string[], height: string, units?: "metric" | "feet") => {
      let p: Project = { ...parseProject(`format: 2\nbands: [${bands.join(", ")}]\nparts:\n  mast: {type: mast, on: ground, height: ${height}}\n`) };
      p = addPart(p, "driven", { target: { on: "mast", at: "top" } }).project;
      const r = addPart(p, "feedline", units ? { units } : {}), b = r.project.blocks.find((x) => x.id === r.id)!, fixed = look(p).issues.flatMap((x) => x.fixes).find((x) => /through coax/.test(x.label))!.apply(p).blocks.find((x) => x.type === "feedline")!;
      if (!units) expect([fixed.cable, fixed.length]).toEqual([b.cable, b.length]); // the fix does the same
      return `${b.length} of ${b.cable}`;
    };
    expect(add(["20m"], "10 m")).toBe("20 m of RG-213"); expect(add(["40m"], "25 m")).toBe("35 m of RG-213"); expect(add(["70cm"], "8 m")).toBe("13 m of LMR-400"); expect(add(["20m", "2m"], "10 m")).toBe("15 m of LMR-400");
    expect(add(["20m"], "10 m", "feet")).toBe("65 ft of RG-213"); expect(add(["13cm"], "10 m", "feet")).toBe("3 ft of LMR-400");
  });
  it("uses wire for an element dropped on a mast, even with a boom around", () => {
    const p = starter("yagi"), mast = p.blocks.find((b) => b.type === "mast")!, r = addPart(p, "driven", { target: { on: mast.id, at: "5 m" } });
    expect(r.project.blocks.find((b) => b.id === r.id)).toMatchObject({ diameter: "#14", material: "copper" });
  });
});
