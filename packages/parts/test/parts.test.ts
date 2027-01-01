import { describe, expect, it } from "vitest";
import { type Block, cableAt, compile, conducts, dist, emptyProject, evaluate, followFeed, LIGHT, mesh, parseProject, ProjectSchema, type Project, removeBlock, removeLine, serializeProject, SPECS, updateBlock, type Vec3 } from "@app/core";
import { addPart, bandFor, bandOf, BANDS, choose, design, designMHz, DESIGNS, duplicatePart, findParts, freeEnd, frequencyIn, groundOf, inFeet, middleOf, PARTS, removePart, sectionsOf, settle, STARTERS } from "../src/index.ts";

const starter = (id: string) => structuredClone(STARTERS.find((s) => s.id === id)!.project);
const look = (p: Project) => compile(p, { ground: groundOf(p), designMHz: designMHz(p) });
const errors = (p: Project) => look(p).issues.filter((i) => i.level === "error").map((i) => i.code);
const len = (b: Block) => evaluate(String(b.length), "length");

describe("segments", () => {
  it("cover every conductor of every starter without gaps, whatever the rules", () => {
    const base = { density: 30, tips: 1 / 32, feeds: 1 / 8, ends: 1 / 8, loads: null, shortest: 1, reach: 1.5, joins: 1e-4 };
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
    expect(sectionsOf(bandOf("20m")).map((s) => [s.label, +middleOf(s).toFixed(4)])).toEqual([["CW/Digital", 14.075], ["Voice", 14.25]]);
    for (const id of ["30m", "60m"]) expect(sectionsOf(bandOf(id))).toEqual([]); // the middle of the band says it all
  });
  it("reads typed frequencies", () => {
    const b = bandOf("20m");
    for (const t of ["14.1", "14,1", " 14.1 MHz", "14100", "14100 kHz", "14,100 kHz", "14,100"]) expect(frequencyIn(b, t), t).toBeCloseTo(14.1, 9);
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
  it("knows cables, soils, and bands in other spellings", () => {
    const cable = (cable: string) => { const { project, notes } = settle(ProjectSchema.parse({ blocks: [{ id: "c", type: "feedline", cable }] })); return notes[0] ?? project.blocks[0].cable; };
    for (const [typed, id] of [["RG58", "RG-58"], ["rg 213/U", "RG-213"], ["window line", "Window line"], ["Open wire", "Open-wire line"], ["tv ribbon", "TV ribbon line"], ["LMR400", "LMR-400"]]) expect(cable(typed)).toBe(id);
    expect(cable("H155")).toBe("This file uses a cable called “H155”, which isn't known here. RG-213 is used instead.");
    const site = (soil: string, bands = ["20m"]) => { const { project, notes } = settle(ProjectSchema.parse({ blocks: [], site: { soil }, bands })); return [project.site.soil, ...project.bands, ...notes]; };
    expect(site("average-soil", ["20 M", "40", "70 cm", "15meters", "20m"])).toEqual(["average", "20m", "40m", "70cm", "15m"]); expect(site("Salt water")).toEqual(["salt-water", "20m"]);
    expect(site("sea-water")).toEqual(["average", "20m", "This file uses a soil called “sea water”, which isn't known here. Average soil is used instead."]);
  });
  it("has nothing to say about files of the app itself", () => {
    const everything = PARTS.reduce((p, part) => addPart(p, part.id).project, emptyProject());
    for (const p of [everything, ...DESIGNS.flatMap((d) => [["20m"], ["40m", "15m"], ["70cm"]].flatMap((bands) => { const p = design(d, bands); return [p, inFeet(p)]; }))]) {
      const said: string[] = [], back = settle(parseProject(serializeProject(p), (note) => said.push(note)));
      expect([...said, ...back.notes], p.name).toEqual([]); expect(serializeProject(back.project), p.name).toBe(serializeProject(p));
    }
  });
  it("leaves good files alone", () => {
    for (const s of STARTERS) expect(settle(s.project)).toEqual({ project: s.project, notes: [] });
    const lost = (bands: string[]) => settle({ ...STARTERS[0].project, bands }).notes[0];
    expect(lost(["11m", "20m"])).toBe("This file uses a band called “11m”, which isn't known here. It is left out."); expect(lost(["11m", "9m"])).toBe("This file uses bands called “11m”, “9m”, which aren't known here. 20 m is used instead."); expect(lost([])).toBe("This file names no band. 20 m is used.");
    expect(settle(file({ material: "steel", diameter: "#12", feed: 3 })).notes).toEqual([]);
  });
});

describe("missing connections", () => {
  const run = (p: Project) => compile(p, { ground: groundOf(p), designMHz: designMHz(p) }), lines = (p: Project) => p.wires.map((w) => [...w].sort().join(" ")).sort();
  const problems = (p: Project) => run(p).issues.filter((i) => i.level !== "info"), designs = DESIGNS.map((d) => ({ id: d.id, p: design(d, ["20m"]) }));
  /** One problem, whose button brings back what was there. */
  const once = (what: string, broken: Project, whole: Project) => {
    const all = problems(broken); expect(all.map((i) => i.message), what).toHaveLength(1); expect(all[0].fixes, `${what}: ${all[0].message}`).not.toHaveLength(0);
    const next = followFeed(broken, all[0].fixes[0].apply(broken)); expect(lines(next), what).toEqual(lines(whole)); expect(problems(next), what).toEqual([]);
  };

  it("are said once, with a button that makes them, for each line of each design", () => {
    for (const { id, p } of designs) p.wires.forEach((w, i) => {
      const doubled = p.wires.some((x) => x !== w && x[0].split(".")[0] === w[0].split(".")[0] && x[1] === w[1]); // two lines from one balun to the same point
      if (!doubled) once(`${id} without ${w.join(" to ")}`, removeLine(p, ...w), p);
      const both = cableAt(p, i); if (both.length === 2) once(`${id} with ${w.join(" to ")} unplugged`, both.map((k) => p.wires[k]).reduce((q, x) => removeLine(q, ...x), p), p);
    });
  });
  it("are said once when nothing is connected to the antenna", () => {
    for (const { id, p } of designs) {
      const at = p.wires.filter((w) => w.some((t) => /\.(arm1|arm2|base|near|far|hub)$/.test(t) && !w.every((x) => /\.(arm1|arm2|base|near|far|hub)$/.test(x)))), stub = p.blocks.some((b) => b.type === "stub");
      if (at.length && !stub) once(`${id} without its feedline`, at.reduce((q, w) => removeLine(q, ...w), p), p);
    }
  });
  it("lead to a working antenna after coax or the radio was removed", () => {
    for (const { id, p } of designs) for (const gone of p.blocks.filter((b) => b.type === "feedline" || b.type === "radio")) {
      if (gone.cable === "450-ohm line" || id === "doublet") continue;
      const broken = removeBlock(p, gone.id), all = problems(broken); expect(all.map((i) => i.message), `${id} without ${gone.id}`).toHaveLength(1);
      expect(problems(all[0].fixes[0].apply(broken)).map((i) => i.message), `${id} without ${gone.id}`).toEqual([]);
    }
  });
  it("offer a second antenna the cable that is there, or doing without", () => {
    const p = designs.find((d) => d.id === "dipole")!.p, two = duplicatePart(p, "driven", "metric").project, [open] = problems(two);
    expect(open.message).toBe("Dipole 2: nothing is connected to the feedpoint."); expect(open.fixes.map((f) => f.label)).toEqual(["Connect to Balun"]); expect(problems(open.fixes[0].apply(two))).toEqual([]);
    const yagi = designs.find((d) => d.id === "yagi")!.p, second = duplicatePart(yagi, "driven", "metric").project, [idle] = problems(second); expect(idle.fixes.map((f) => f.label)).toEqual(["Make it parasitic"]); expect(problems(followFeed(second, idle.fixes[0].apply(second)))).toEqual([]);
    const vertical = designs.find((d) => d.id === "vertical")!.p, parasitic = followFeed(vertical, updateBlock(vertical, "vertical", { fed: false })); expect(problems(parasitic).map((i) => i.message)).toEqual(["Coax: nothing is connected to the antenna end."]);
  });
  it("are the same in whatever order the parts and lines are listed", () => {
    const said = (p: Project) => run(p).issues.map((i) => `${i.level} ${i.code}`).sort(), turned = (p: Project): Project => ({ ...p, blocks: p.blocks.toReversed(), wires: p.wires.toReversed().map(([a, b]) => [b, a]) });
    const same = (p: Project, what: string) => { expect(said(turned(p)), what).toEqual(said(p)); return said(p); };
    for (const { id, p } of designs) {
      for (const q of [p, ...p.blocks.filter((b) => ["wire", "element"].includes(b.type)).map((b) => duplicatePart(p, b.id, "metric").project)]) q.wires.forEach((w, i) => same({ ...q, wires: q.wires.toSpliced(i, 1) }, `${id}, ${q.blocks.at(-1)!.id}, ${w}`));
    }
    // The top wire, the vertical, and a line to the coax: two points, however many ends there are at one of them.
    const tee = designs.find((d) => d.id === "tee-top")!.p;
    expect(same({ ...tee, wires: [...tee.wires, ["vertical.top", "coax.antenna.shield"]] }, "tee").filter((x) => x === "error apart")).toHaveLength(1);
  });
  it("names the part that isn't mounted, and nothing that it carries", () => {
    const yagi = designs.find((d) => d.id === "yagi")!.p; expect(problems(removeBlock(yagi, "mast")).map((i) => i.message)).toEqual(["The radio isn't connected through to the antenna, because Driven element is left out.", "Boom isn't mounted on anything, so it and what it carries are left out."]);
  });
});

describe("coax with its outside included", () => {
  it("finds its way past metal supports, loops, and folded dipoles", () => {
    for (const d of DESIGNS) for (const band of ["80m", "20m", "2m", "70cm", "23cm"]) for (const metal of band.endsWith("cm") ? [false] : [false, true]) { // masts of the usual thickness don't fit into the smallest antennas
      const p = design(d, [band]), all = { ...p, blocks: p.blocks.map((b): Block => (b.type === "feedline" && b.cable !== "450-ohm line" ? { ...b, outside: "include" } : metal && (b.type === "mast" || b.type === "boom") ? { ...b, metal: true } : b)) };
      const c = compile(all, { ground: groundOf(all), designMHz: designMHz(all) }); expect(c.issues.filter((i) => i.level !== "info").map((i) => i.message), `${d.id} on ${band}${metal ? " with metal supports" : ""}`).toEqual([]);
    }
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

describe("searching for a part", () => {
  it.each([["choke", "choke"], ["dipole", "driven"], ["Tower", "mast"], ["pole", "mast"], ["house", "building"], ["monopole", "vertical"], ["EFHW", "wire"], ["long wire", "wire"], ["longwire", "wire"], ["reflector", "parasitic"], ["ATU", "remote-tuner"], ["matchbox", "tuner"],
    ["twin-lead", "feedline"], ["twinlead", "feedline"], ["rg8", "feedline"], ["LMR 400", "feedline"], ["inductor", "coil"], ["t match", "gamma"], ["beta match", "hairpin"], ["49:1", "transformer"], ["rig", "radio"], ["tuner", "tuner"]])("%s", (typed, id) => { expect(findParts(typed)[0]?.id).toBe(id); });
  it("shows all of them before anything is typed, each under its own name first, and none for what there isn't", () => {
    expect(findParts("")).toEqual(PARTS); expect(findParts(" ")).toEqual(PARTS); expect(findParts("rocket")).toEqual([]); for (const p of PARTS) expect(findParts(p.label)[0].id).toBe(p.id);
  });
});
describe("adding", () => {
  const add = (ids: Parameters<typeof addPart>[1][]) => { let p = ProjectSchema.parse({ bands: ["20m"], blocks: [] }); for (const id of ids) p = addPart(p, id).project; return { p, issues: compile(p, { ground: groundOf(p), designMHz: designMHz(p) }).issues }; };
  it.each([["driven", "parasitic", "parasitic"], ["parasitic", "driven", "parasitic"], ["parasitic", "parasitic", "driven"]] as const)("makes a Yagi from elements in any order: %s, %s, %s", (...order) => {
    const { p, issues } = add(["mast", "boom", ...order]), c = compile(p, { ground: groundOf(p), designMHz: designMHz(p) }), long = (name: string) => c.values[`${Object.keys(c.names).find((id) => c.names[id] === name)}.length`];
    expect(issues.filter((i) => i.level === "error").map((i) => i.message)).toEqual(["There is no radio yet, so there is nothing to feed the antenna."]);
    expect(long("Reflector") / long("Driven element")).toBeCloseTo(1.05, 2); expect(long("Director") / long("Driven element")).toBeCloseTo(0.94, 2);
  });
  it("buries radials no deeper than they are long", () => {
    for (const band of ["40m", "2m", "70cm", "13cm", "1.2cm"]) for (const units of ["metric", "feet"] as const) {
      const { project: p, id } = addPart({ ...emptyProject(), bands: [band] }, "radials", { units }), { values } = compile(p, { ground: groundOf(p), designMHz: designMHz(p) });
      expect(values[`${id}.depth`] ?? 0.05, `${band} ${units}`).toBeLessThan(values[`${id}.length`] / 5); expect(values[`${id}.depth`] ?? 0.05).toBeLessThan(0.052);
    }
  });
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
    expect(compile(p, { ground: groundOf(p), designMHz: 14 }).issues.map((i) => i.message)).toContain("Vertical isn't mounted on anything, so it and what it carries are left out.");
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
  it("gives everything in feet and inches if those are selected", () => {
    for (const [id, band] of [["yagi", "20m"], ["vertical", "40m"], ["dipole", "2m"], ["dipole", "23cm"]] as const) for (const part of PARTS) {
      const base = inFeet(design(DESIGNS.find((d) => d.id === id)!, [band])), r = addPart(base, part.id, { units: "feet" }), b = r.project.blocks.find((x) => x.id === r.id)!;
      expect(JSON.stringify(b), `${part.id} on ${id}, ${band}`).not.toMatch(/\d ?(mm|cm|m)\b/); expect(errors(r.project).length, part.id).toBeLessThanOrEqual(errors(addPart(base, part.id).project).length);
    }
    const yagi = inFeet(design(DESIGNS.find((d) => d.id === "yagi")!, ["20m"])), added = (part: Parameters<typeof addPart>[1]) => { const r = addPart(yagi, part, { units: "feet" }); return r.project.blocks.find((x) => x.id === r.id)!; };
    expect([added("mast").height, added("driven").length, added("driven").mount!.at, added("gamma").spacing, added("hairpin").spacing, added("choke").mount!.at]).toEqual(["33 ft", `33' 4"`, `5' 5"`, '5"', '2"', "1'"]);
  });
  it("knows which band a conductor is cut for, if there are several", () => {
    const fan = design(DESIGNS.find((d) => d.id === "fan")!, ["40m", "20m", "15m"]), of = (p: Project, id: string, selected: string) => bandFor(p, id, look(p).values, selected);
    for (const b of fan.blocks.filter((x) => x.type === "element")) for (const shown of fan.bands) expect(of(fan, b.id, shown), `${b.name}, ${shown} shown`).toBe(b.name!.split(" ")[0]);
    expect(of(fan, "radio", "20m")).toBe("20m");
    // One conductor, or several for the same band: whatever is shown.
    const one = { ...design(DESIGNS.find((d) => d.id === "dipole")!, ["20m"]), bands: ["20m", "10m"] }, loose = addPart(one, "driven").project, two = updateBlock(loose, "element", { mount: { on: "mast", at: "top", turn: "45 deg" } });
    for (const p of [one, loose, two]) for (const shown of p.bands) expect(p.blocks.filter((b) => b.type === "element").map((b) => of(p, b.id, shown))).toEqual(p.blocks.filter((b) => b.type === "element").map(() => shown));
    // A gamma match goes by the conductor that it is on, and a trap says that its length isn't what counts.
    const long = fan.blocks.find((b) => b.name === "20m dipole")!.id, gamma = addPart(fan, "gamma", { target: { on: long, at: "center" } });
    expect(of(gamma.project, gamma.id, "40m")).toBe("20m");
    const trapped = addPart(fan, "trap", { target: { on: long, at: "25%" } }).project;
    expect(of(trapped, long, "40m")).toBe("40m");
  });
  it("makes linear loading as long as there is room for, on a side that is free", () => {
    for (const d of DESIGNS) for (const band of ["160m", "20m", "2m", "70cm"]) {
      const p = design(d, [band]), host = p.blocks.find((b) => b.type === "element" && b.fed);
      if (!host || p.blocks.some((b) => b.type === "gamma")) continue;
      const length = `${+(look(p).values[`${host.id}.length`] * 0.75).toPrecision(5)} m`, r = addPart(updateBlock(p, host.id, { length }), "linear");
      expect(errors(r.project), `${d.id} on ${band}`).toEqual([]); expect(r.project.blocks.find((b) => b.id === r.id)!.mount!.on, d.id).toBe(host.id);
    }
  });
  it("leads from any conductor that is added first to a working antenna, with the first button of each check", () => {
    for (const units of ["metric", "feet"] as const) for (const band of ["160m", "80m", "20m", "2m", "70cm"]) for (const part of ["driven", "parasitic", "vertical", "wire"] as const) {
      const start: Project = { ...emptyProject(), bands: [band] }, run = (q: Project) => compile(q, { ground: groundOf(q), designMHz: designMHz(q), units });
      let p = addPart(start, part, { units }).project, c = run(p); const pressed: string[] = [];
      for (let k = 0; k < 6; k++) { const fix = c.issues.find((i) => i.level !== "info" && i.fixes.length)?.fixes[0]; if (!fix) break; pressed.push(fix.label); p = followFeed(p, fix.apply(p)); c = run(p); }
      expect(c.issues.filter((i) => i.level !== "info").map((i) => i.message), `${part} on ${band} in ${units}: ${pressed.join(", ")}`).toEqual([]); expect(c.ok && c.ports.length).toBe(1);
    }
  });

  it("offers to raise the far end of a wire that slopes into the ground", () => {
    const run = (p: Project, units: "metric" | "feet") => compile(p, { ground: groundOf(p), designMHz: designMHz(p), units }), low = (p: Project, units: "metric" | "feet") => run(p, units).issues.find((x) => x.code === "below-ground");
    for (const [units, label, height] of [["metric", "Raise its far end to 2.00 m", 2], ["feet", "Raise its far end to 6'", 1.8288]] as const) {
      const p = updateBlock(addPart(addPart({ ...emptyProject(), bands: ["80m"] }, "mast", { units }).project, "wire", { units }).project, "wire", { slope: "30 deg" }), fixes = low(p, units)!.fixes;
      expect(fixes.map((f) => f.label)).toEqual([label]);
      const q = fixes[0].apply(p), at = run(q, units).strands.find((x) => x.block === "wire")!.pieces.at(-1)!.b; expect(low(q, units)).toBeUndefined(); expect(at[2]).toBeCloseTo(height);
    }
  });

  it("offers a support that carries nothing to what has none, and only takes one radio", () => {
    const says = (p: Project) => compile(p, { ground: groundOf(p), designMHz: designMHz(p) }).issues, yagi = STARTERS.find((s) => s.id === "yagi")!.project;
    const lost = addPart(removeBlock(yagi, "mast"), "tree").project, [issue, ...more] = says(lost).filter((i) => i.code === "unmounted");
    expect(more).toEqual([]); expect(issue.fixes.map((f) => f.label)).toEqual(["Mount it on Tree"]); expect(says(issue.fixes[0].apply(lost)).filter((i) => i.level !== "info")).toEqual([]);
    const bare = removeBlock(yagi, "mast"), mast = says(bare).find((i) => i.code === "unmounted")!.fixes; expect(mast.map((f) => f.label)).toEqual(["Add a mast"]); expect(says(mast[0].apply(bare)).filter((i) => i.level !== "info")).toEqual([]); // there is nothing to put it on
    const two = says(addPart(yagi, "radio").project).find((i) => i.code === "two-radios")!; expect(two.fixes.map((f) => f.label)).toEqual(["Remove Radio 2"]); expect(says(two.fixes[0].apply(addPart(yagi, "radio").project))).toEqual(says(yagi));
  });
  it("gives a metal boom and a folded dipole sizes that suit the band", () => {
    const made = (id: string, band: string) => design(DESIGNS.find((d) => d.id === id)!, [band]), at = (p: Project, id: string, key: string) => p.blocks.find((b) => b.id === id)![key];
    const wrong = (p: Project) => compile(p, { ground: groundOf(p), designMHz: designMHz(p) }).issues.filter((i) => i.level === "error").map((i) => i.message);
    for (const { id: band } of BANDS) {
      expect(wrong(choose(made("yagi", band), "boom", "metal", true)), `a metal boom, ${band}`).toEqual([]);
      for (const id of ["dipole", "yagi"]) expect(wrong(choose(made(id, band), "driven", "folded", true)), `${id}, ${band}`).toEqual([]);
    }
    expect(at(choose(made("yagi", "20m"), "boom", "metal", true), "boom", "diameter")).toBeUndefined(); // the usual 50 mm
    expect(evaluate(String(at(choose(made("yagi", "70cm"), "boom", "metal", true), "boom", "diameter")), "length")).toBeLessThan(0.02);
    expect(at(choose(made("dipole", "70cm"), "driven", "folded", true, "feet"), "driven", "foldSpacing")).toMatch(/"$|in$/);
    const own = updateBlock(made("yagi", "70cm"), "boom", { diameter: "30 mm" }); expect(at(choose(own, "boom", "metal", true), "boom", "diameter")).toBe("30 mm");
  });
  it("lifts a vertical along with what holds its top wire", () => {
    for (const units of ["metric", "feet"] as const) for (const band of ["80m", "20m", "10m"]) for (const id of ["vertical", "inverted-l", "tee-top"]) {
      const p = updateBlock(design(DESIGNS.find((d) => d.id === id)!, [band]), "radials", { placement: "raised" }), says = (q: Project) => compile(q, { ground: groundOf(q), designMHz: designMHz(q), units }).issues;
      const fix = says(p).find((i) => i.code === "raised-at-ground")!.fixes[0]; expect(fix.label).toBe(units === "feet" ? "Raise the base to 7'" : "Raise the base to 2 m");
      expect(says(fix.apply(p)).map((i) => i.message), `${id}, ${band}`).toEqual([]);
    }
  });
  it("leaves a second coax alone, whatever the antenna", () => {
    for (const d of DESIGNS) { const p = design(d, [d.id === "dish" ? "3cm" : "20m"]), q = addPart(p, "feedline"); expect(q.project.wires, d.id).toEqual(p.wires); }
  });
  it("takes a tower with a gamma match as an antenna, also without its radials", () => {
    const says = (p: Project) => compile(p, { ground: groundOf(p), designMHz: designMHz(p) }).issues.map((i) => i.code), p = removePart(design(DESIGNS.find((d) => d.id === "shunt-tower")!, ["80m"]), "radials");
    expect(says(p)).toEqual([]);
    expect(says(removeLine(p, "coax.radio.pin", "radio.antenna.pin"))).toEqual(["open-terminal"]);
    expect(says(removePart(p, "gamma"))).toContain("empty");
    const dish = addPart(emptyProject(), "dish").project; expect(compile(dish, { ground: groundOf(dish), designMHz: designMHz(dish) }).issues.at(-1)!.message).toBe("Add something that radiates: a feedhorn.");
  });
  it("puts a new mast where nothing stands, and makes it high enough", () => {
    const says = (p: Project) => compile(p, { ground: groundOf(p), designMHz: designMHz(p) }).issues, fix = (p: Project, label: RegExp) => says(p).find((i) => i.code === "unmounted")!.fixes.find((f) => label.test(f.label))!.apply(p);
    const poor = (p: Project) => says(p).filter((i) => ["touching", "overlap", "below-ground", "too-short"].includes(i.code)).map((i) => i.message);
    for (const band of ["160m", "80m", "20m", "2m", "70cm"]) {
      const made = (id: string) => design(DESIGNS.find((d) => d.id === id)!, [band]);
      for (const id of ["ground-plane", "vertical", "shunt-tower"]) { const p = addPart(made(id), "wire").project; if (says(p).some((i) => i.code === "unmounted")) expect(poor(fix(p, /mast/)), `a wire beside ${id}, ${band}`).toEqual([]); }
      for (const id of ["efhw", "remote-tuner"]) { const p = removePart(made(id), "near"), q = fix(p, /^Add a mast$/); expect(poor(q), `${id} without its near support, ${band}`).toEqual([]); expect(says(q).some((i) => i.block === "wire"), `${id}, ${band}`).toBe(false); }
      expect(says(removePart(made("delta"), "apex")).find((i) => i.code === "unmounted")!.fixes).toEqual([]);
      for (const id of ["dipole", "inverted-v", "fan"]) expect(poor(fix(removeBlock(made(id), "mast"), /mast/)), `${id}, ${band}`).toEqual([]);
      const p = addPart(addPart(made("vertical"), "wire").project, "building").project, tied = says(p).some((i) => i.code === "unmounted") ? fix(p, /Tie it/) : p; expect(poor(tied), `a wire on a building, ${band}`).toEqual([]);
    }
  });
  it("doesn't offer a wire a boom on the support that holds its other end", () => {
    const p = addPart(removeBlock(design(DESIGNS.find((d) => d.id === "inverted-l")!, ["20m"]), "vertical"), "boom").project;
    expect(p.blocks.find((b) => b.type === "boom")!.mount!.on).toBe("far");
    expect(compile(p, { ground: groundOf(p), designMHz: designMHz(p) }).issues.find((i) => i.code === "unmounted" && i.block === "top")!.fixes.map((f) => f.label)).toEqual(["Add a mast"]);
  });
  it("adds elements to a gamma-matched Yagi, and counterpoises, without running into what is there", () => {
    const poor = (p: Project) => compile(p, { ground: groundOf(p), designMHz: designMHz(p) }).issues.filter((i) => ["touching", "overlap", "below-ground"].includes(i.code)).map((i) => i.message);
    const made = (id: string, band: string) => design(DESIGNS.find((d) => d.id === id)!, [band]);
    for (const band of ["630m", "20m", "2m", "70cm"]) {
      const yagi = made("gamma-yagi", band), director = addPart(yagi, "parasitic");
      expect(director.project.blocks.find((b) => b.id === director.id)!.mount!.bonded, band).toBe(true); // like the others on that boom
      for (const mount of [{ bonded: true }, { bonded: false }]) for (const side of mount.bonded ? ["above", "below"] : ["above", "below", "front", "behind"]) { // in front, it would lie on a boom that is bonded
        const q = updateBlock(director.project, "gamma", { side }), p = updateBlock(q, director.id, { mount: { ...q.blocks.find((b) => b.id === director.id)!.mount, ...mount } });
        expect(poor(p), `${band}, ${side}, ${JSON.stringify(mount)}`).toEqual([]);
      }
      expect(poor(addPart(yagi, "driven").project), band).toEqual([]);
      const raised = ["reflector", "driven", "director"].reduce((q, id) => updateBlock(q, id, { crosses: "top", gap: "5 mm" }), yagi), another = addPart(raised, "parasitic"); expect(another.project.blocks.find((b) => b.id === another.id)).toMatchObject({ crosses: "top", gap: "5 mm" });
      const wooden = made("yagi", band); expect(addPart(updateBlock(wooden, "boom", { metal: false }), "parasitic").project.blocks.at(-1)!.mount!.bonded ?? false).toBe(false);
    }
    // Copies of copies, and several copies of one.
    for (const band of ["160m", "20m", "2m", "70cm"]) for (const [id, part] of [["efhw", "wire"], ["efhw", "counterpoise"], ["remote-tuner", "wire"], ["inverted-l", "top"], ["folded", "driven"], ["delta", "loop"]]) {
      let p = made(id, band); for (let n = 1; n < 4; n++) { p = duplicatePart(p, part).project; expect(poor(p), `${n} copies of ${part}, ${id}, ${band}`).toEqual([]); }
    }
    // A copied dipole turns past a wire that runs where it would go.
    for (const band of ["80m", "20m", "2m"]) {
      const p = made("dipole", band), first = duplicatePart(p, "driven"), turned = compile(first.project, { ground: groundOf(p), designMHz: designMHz(p) }).rails[first.id].points, [x, y, z] = turned.at(-1)!, m = (v: number) => `${v.toFixed(4)} m`;
      const blocked: Project = { ...p, blocks: [...p.blocks, { id: "post", type: "anchor", mount: { on: "ground", offset: [m(x * 0.6 - y * 0.2), m(y * 0.6 + x * 0.2), "0 m"] }, height: m(z) }, { id: "other", type: "anchor", mount: { on: "ground", offset: [m(x * 0.6 + y * 0.2), m(y * 0.6 - x * 0.2), "0 m"] }, height: m(z) },
        { id: "across", type: "wire", from: { on: "post", at: "top" }, to: { on: "other", at: "top" }, setBy: "supports", diameter: "#14", material: "copper" }] as Project["blocks"] };
      expect(poor(blocked), band).toEqual([]); expect(poor(duplicatePart(blocked, "driven").project), band).toEqual([]);
    }
    // A second band on the same tower, and rods that keep their distance on the highest bands.
    for (const band of ["160m", "20m", "2m", "23cm", "3cm"]) for (const id of ["shunt-tower", "dipole", "inverted-v", "vertical", "hairpin-yagi"]) expect(poor(addPart(made(id, band), "gamma").project), `${id}, ${band}`).toEqual([]);
    for (const band of ["2200m", "630m", "80m", "2m"]) for (const id of ["efhw", "remote-tuner"]) { let p = made(id, band); for (let n = 0; n < 3; n++) { p = addPart(p, "counterpoise").project; expect(poor(p), `${id}, ${band}, ${n + 1} more`).toEqual([]); } }
  });
  it("gives every copy of a named part its own name", () => {
    let p = design(DESIGNS.find((d) => d.id === "fan")!, ["40m", "20m"]); const named = p.blocks.find((b) => b.name)!;
    const names = [1, 2, 3].map(() => { const r = duplicatePart(p, named.id); p = r.project; return p.blocks.find((b) => b.id === r.id)!.name; });
    expect(names).toEqual([`${named.name} copy`, `${named.name} copy 2`, `${named.name} copy 3`]);
    const long = updateBlock(p, named.id, { name: "x".repeat(80) }), one = duplicatePart(long, named.id), two = duplicatePart(one.project, named.id);
    expect([one, two].map((r) => r.project.blocks.find((b) => b.id === r.id)!.name)).toEqual([`${"x".repeat(75)} copy`, `${"x".repeat(73)} copy 2`]);
    const again = duplicatePart(p, p.blocks.find((b) => b.name === names[1])!.id); expect(again.project.blocks.find((b) => b.id === again.id)!.name).toBe(`${named.name} copy 4`);
  });
  it("keeps the shape of wires when a support goes away, or when their far end is untied", () => {
    const at = (p: Project, id: string) => look(p).strands.filter((s) => s.block === id).flatMap((s) => s.pieces.flatMap((q) => [q.a, q.b]));
    const near = (p: Project, q: Project, id: string, by: number) => { const a = at(p, id), b = at(q, id); expect(b.length, id).toBe(a.length); a.forEach((v, i) => expect(dist(v, b[i]), `${id}, ${i}`).toBeLessThan(by)); };
    for (const band of ["160m", "20m", "2m", "3cm"]) for (const s of DESIGNS) for (const units of ["metric", "feet"] as const) {
      const p = design(s, [band]), wave = LIGHT / designMHz(p);
      for (const gone of p.blocks) {
        const held = p.blocks.filter((b) => b.type === "wire" && b.id !== gone.id && b.from!.on !== gone.id && (b.to?.on === gone.id || b.via?.some((m) => m.on === gone.id))), q = removePart(p, gone.id, units);
        for (const w of held) near(p, q, w.id, Math.max(0.002, wave / 5000)); // positions are written to the millimeter
        if (held.length && !conducts(gone)) expect(errors(q), `${s.id} on ${band} without ${gone.id}`).toEqual([]);
      }
    }
    const loop = design(DESIGNS.find((d) => d.id === "delta")!, ["20m"]), open = freeEnd(loop, "loop"), w = open.blocks.find((b) => b.id === "loop")!, long = look(loop).values["loop.length"];
    expect(w.to).toBeUndefined(); expect(errors(open)).toEqual([]); expect(len(w)).toBeCloseTo(long, 2); // it is fed where it starts and ends
    const shut = { ...loop, wires: [], blocks: loop.blocks.filter((b) => conducts(b) || b.type === "mast" || b.type === "anchor").map((b) => (b.id === "loop" ? { ...b, to: { ...b.to!, bonded: true } } : b)) }, cut = freeEnd(shut, "loop").blocks.find((b) => b.id === "loop")!;
    expect(len(cut)).toBeCloseTo(long * 0.95, 2); expect(look(freeEnd(shut, "loop")).issues.map((i) => i.code)).not.toContain("open-loop"); // with a gap
    const flat = removeBlock(loop, "south"); expect(look(flat).issues.map((i) => i.message)).toContain("Loop runs back along itself. A loop needs at least two bends.");
  });
  it("includes the outside of the coax when a choke is added, unless the coax lies on the ground", () => {
    const after = (id: string) => { const r = addPart(STARTERS.find((s) => s.id === id)!.project, "choke"); return { line: r.project.blocks.find((b) => b.type === "feedline")!.outside ?? "ignore", choke: r.project.blocks.find((b) => b.id === r.id)! }; };
    expect(after("efhw").line).toBe("include"); expect(after("vertical").line).toBe("ignore");
    expect(after("efhw").choke).toMatchObject({ setBy: "core", core: "FT240" });
  });
  it("puts a second choke where the coax still hangs down", () => {
    const p = [0, 1].reduce((q) => addPart(q, "choke").project, STARTERS.find((s) => s.id === "yagi")!.project), all = { ...p, blocks: p.blocks.map((b): Block => (b.type === "feedline" ? { ...b, outside: "include" } : b)) };
    expect(compile(all, { ground: groundOf(all), designMHz: designMHz(all) }).issues.map((i) => i.code)).not.toContain("choke-past"); expect(p.blocks.filter((b) => b.type === "choke")).toHaveLength(2);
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
  it("gives linear loading and gamma matches a place where they fit, wherever they are dropped", () => {
    for (const id of ["dipole", "inverted-v", "yagi", "efhw", "delta", "off-center"]) for (const band of ["20m", "2m"]) {
      const p = design(DESIGNS.find((d) => d.id === id)!, [band]), host = p.blocks.find((b) => ["element", "wire"].includes(b.type))!;
      for (const part of ["linear", "gamma"] as const) for (const at of ["0%", "8%", "30%", "49.7%", "50%", "50.4%", "92%", "100%"]) {
        const r = addPart(p, part, { target: { on: host.id, at } }), said = compile(r.project, { ground: groundOf(p), designMHz: designMHz(p) }).issues.filter((i) => i.block === r.id && i.code === "long-rod").map((i) => i.message);
        expect(said, `${part} on the ${id} for ${band}, at ${at}`).toEqual([]);
        if (at === "30%") expect(r.project.blocks.find((b) => b.id === r.id)!.mount!.at, `${part} on the ${id} for ${band}`).toBe(at); // where there is room, it stays there
      }
    }
  });
  it("doesn't put what is dropped on a support on top of something, or both ends of a wire at one place", () => {
    const wrong: string[] = [];
    for (const d of DESIGNS) for (const band of d.id === "dish" ? ["3cm"] : ["20m", "2m"]) {
      const p = design(d, [band]), look = (q: Project) => compile(q, { ground: groundOf(q), designMHz: designMHz(q) }), before = new Set(look(p).issues.map((i) => i.message));
      // There is no room between the bent ends of a Moxon, and a level element crosses the arms of an inverted V and the wires of a T.
      const parts = (["driven", "parasitic", "wire"] as const).filter((part) => part === "wire" || !["moxon", "inverted-v", "tee-top"].includes(d.id));
      for (const host of p.blocks.filter((b) => ["mast", "boom"].includes(b.type))) for (const part of parts) for (const at of ["0%", "20%", "45%", "50%", "61%", "100%"]) {
        const r = addPart(p, part, { target: { on: host.id, at } }), bad = look(r.project).issues.filter((i) => !before.has(i.message) && ["overlap", "touching", "no-length"].includes(i.code));
        if (bad.length) wrong.push(`${d.id} ${band}: ${part} on ${host.id} at ${at}: ${bad.map((i) => `${i.code} ${i.message}`).join(" ")}`);
      }
    }
    expect(wrong.join("\n")).toBe("");
    const p = design(DESIGNS.find((d) => d.id === "dipole")!, ["20m"]), at = (place: string) => { const r = addPart(p, "driven", { target: { on: "mast", at: place } }); return r.project.blocks.find((b) => b.id === r.id)!.mount!.at; };
    const upright = addPart(p, "vertical", { target: { on: "mast", at: "5 m" } }).project;
    expect(compile(upright, { ground: groundOf(p), designMHz: designMHz(p) }).issues.filter((i) => i.code === "touching")).toEqual([]); // 5.1 m long, below a dipole at 10 m
    expect(at("5 m")).toBe("5 m"); expect(at("top")).toBe("8.95 m"); // 5% of a wavelength below the one that is there
  });
  it("can still be drawn when a setting can't be used", () => {
    const wrong: string[] = [];
    for (const d of DESIGNS) {
      const p = design(d, [d.id === "dish" ? "3cm" : "20m"]);
      for (const b of p.blocks) for (const { key } of SPECS[b.type].props) for (const value of ["0", "-1", "abc"]) {
        const q = choose(p, b.id, key, value), c = compile(q, { ground: groundOf(q), designMHz: designMHz(q) });
        const drawn = [...c.outlines.flatMap((o) => o.lines), ...c.strands.flatMap((s) => s.pieces.map((x) => [x.a, x.b])), ...c.supports.map((s) => [s.a, s.b]), ...Object.values(c.places).map((x) => [x])].flat(2);
        if (!drawn.every(Number.isFinite)) wrong.push(`${d.id}: ${b.type}.${key} = ${value}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});
