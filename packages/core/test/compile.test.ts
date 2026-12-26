import { describe, expect, it } from "vitest";
import { compile, type Compiled, type Project, parseProject, ProjectFileError, removeBlock, serializeProject, updateBlock } from "../src/index.ts";
import { addPart, designMHz, groundOf, type PartId, settle, STARTERS } from "@app/parts";

const run = (p: Project) => compile(p, { ground: groundOf(p), designMHz: designMHz(p) });
const starter = (id: string) => structuredClone(STARTERS.find((s) => s.id === id)!.project);
/** The Yagi of docs/ux/prototype.html. */
const prototype = () => {
  let p = updateBlock(starter("yagi"), "reflector", { length: "10.6 m" });
  p = updateBlock(p, "driven", { length: "10.1 m", mount: { on: "boom", at: "2.6 m" } });
  return updateBlock(p, "director", { length: "9.5 m" });
};
const codes = (c: Compiled) => c.issues.map((i) => i.code);
const wires = (c: Compiled, block: string) => c.strands.filter((s) => s.block === block).flatMap((s) => s.pieces);
const near = (a: readonly number[], b: readonly number[]) => a.forEach((x, i) => expect(x).toBeCloseTo(b[i], 6));

describe("placing", () => {
  it("puts the Yagi where the prototype does, with the boom centered on the mast", () => {
    const c = run(prototype());
    expect(c.issues).toEqual([]);
    const r = wires(c, "reflector")[0], d = wires(c, "driven"), x = wires(c, "director")[0];
    near(r.a, [-2.7, -5.3, 12]); near(r.b, [-2.7, 5.3, 12]);
    near(d[0].a, [-0.1, -5.05, 12]); near(d[0].b, [-0.1, 0, 12]); near(d[1].b, [-0.1, 5.05, 12]);
    near(x.a, [2.7, -4.75, 12]);
  });

  it("names elements by where they sit", () => {
    let p = starter("yagi");
    expect(run(p).names).toMatchObject({ reflector: "Reflector", driven: "Driven element", director: "Director" });
    p = updateBlock(p, "reflector", { mount: { on: "boom", at: "4 m" } });
    expect(run(p).names).toMatchObject({ reflector: "Director 1", director: "Director 2" });
  });

  it("raises everything with the mast and changes nothing else", () => {
    const p = starter("yagi"), a = run(p), b = run(updateBlock(p, "mast", { height: "13 m" }));
    a.strands.forEach((s, i) => s.pieces.forEach((q, j) => near(b.strands[i].pieces[j].a, [q.a[0], q.a[1], q.a[2] + 1])));
  });

  it("keeps stored positions when the boom gets shorter, and says what hangs off", () => {
    const p = updateBlock(starter("yagi"), "boom", { length: "4 m" }), c = run(p);
    expect(p.blocks.find((b) => b.id === "director")!.mount!.at).toBe("5.4 m");
    expect(codes(c)).toContain("past-end");
    expect(c.ok).toBe(true);
    const fixed = c.issues.find((i) => i.code === "past-end")!.fixes[0].apply(p);
    expect(codes(run(fixed))).not.toContain("past-end");
  });

  it("reports a mount loop instead of hanging", () => {
    let p = starter("yagi");
    p = { ...p, blocks: [...p.blocks, { id: "w1", type: "wire", from: { on: "w2" } }, { id: "w2", type: "wire", from: { on: "w1" } }] };
    expect(codes(run(p))).toContain("mount-loop");
  });

  it("follows formulas between parts and reports circles", () => {
    let p = updateBlock(prototype(), "reflector", { length: "1.05 * driven.length" });
    expect(run(p).values["reflector.length"]).toBeCloseTo(10.605);
    p = updateBlock(p, "driven", { length: "reflector.length" });
    expect(run(p).issues.find((i) => i.code === "bad-value")!.message).toMatch(/circle/);
  });

  it("works out spacing from length, and length from that spacing", () => {
    const p = starter("efhw"), a = run(p), spacing = a.values["wire.spacing"];
    expect(spacing).toBeCloseTo(Math.sqrt(19.8 ** 2 - 16), 6);
    near(a.places.far, [spacing, 0, 0]);
    const b = run(updateBlock(p, "wire", { setBy: "spacing", spacing: `${spacing} m` }));
    expect(b.values["wire.length"]).toBeCloseTo(19.8, 6);
  });

  it("slopes a wire to a free end", () => {
    const p: Project = { ...starter("dipole"), wires: [], blocks: [{ id: "m", type: "mast", height: "10 m", mount: { on: "ground" } }, { id: "w", type: "wire", from: { on: "m", at: "top" }, setBy: "length+height", length: "10 m", endHeight: "4 m", heading: "90 deg" }] };
    near(wires(run(p), "w")[0].b, [0, -8, 4]); // east is minus west
  });

  it("bends an inverted V at the top", () => {
    const w = wires(run(starter("inverted-v")), "driven");
    near(w[0].b, [0, 0, 12]);
    expect(w[1].b[2]).toBeCloseTo(12 - 10.3 * Math.sin((40 * Math.PI) / 180), 6);
  });

  it("steps tubing from the center outward", () => {
    const q = wires(run(updateBlock(starter("yagi"), "director", { taper: "25 mm x 1.8 m, 19 mm x 1.7 m, 12 mm" })), "director");
    expect(q.map((x) => +(x.radius * 2000).toFixed(1))).toEqual([12, 19, 25, 19, 12]);
    expect(q[2].b[1] - q[2].a[1]).toBeCloseTo(3.6);
  });

  it("includes a metal boom beside the elements, not through them", () => {
    const c = run(updateBlock(starter("yagi"), "boom", { metal: true }));
    expect(c.ok).toBe(true);
    expect(codes(c)).not.toContain("touching");
    expect(wires(c, "boom")[0].a[2]).toBeLessThan(12 - 0.05);
  });
});

describe("feedpoints", () => {
  it("gives a center-fed element one port", () => expect(run(starter("dipole")).ports).toHaveLength(1));
  it("gives an end-fed wire and counterpoise one port", () => expect(run(starter("efhw")).ports).toHaveLength(1));
  it("drives the vertical against its radials", () => {
    const c = run(starter("vertical"));
    expect(c.ports).toHaveLength(1);
    expect(c.strands[c.ports[0].strand].block).toBe("vertical");
  });
  it("uses the shield as a return path", () => {
    const p = removeBlock(starter("efhw"), "counterpoise"), c = run(p);
    const issue = c.issues.find((i) => i.code === "open-terminal")!;
    expect(c.ok).toBe(false);
    expect(issue.fixes.map((f) => f.label)).toEqual(["Add a counterpoise", "Use the coax shield"]);
    for (const f of issue.fixes) {
      const d = run(f.apply(p));
      expect(d.issues.filter((i) => i.level === "error")).toEqual([]);
      expect(d.ports).toHaveLength(1);
    }
  });
  it("keeps wires apart that only share a support", () => {
    let p = starter("efhw");
    p = { ...p, blocks: [...p.blocks, { id: "other", type: "wire", from: { on: "near", at: "top" }, setBy: "length+slope", length: "5 m", slope: "45 deg", heading: "90 deg" }] };
    const c = run(p);
    expect(codes(c)).toEqual(["not-joined"]); // a note, in case it was meant to be connected
    expect(c.ports).toHaveLength(2);
  });
  it("splits a conductor at a trap, and coax at a choke", () => {
    let p = starter("dipole");
    p = { ...p, blocks: [...p.blocks, { id: "t", type: "load", kind: "trap", mount: { on: "driven", at: "2 m" } }, { id: "c", type: "choke", mount: { on: "coax", at: "1 m" } }] };
    expect(run(p).ports).toHaveLength(2);
    expect(codes(run(p))).toContain("idle-choke");
    p = updateBlock(p, "coax", { outside: "include" });
    const c = run(p);
    expect(c.strands.filter((s) => s.block === "coax")).toHaveLength(2);
    expect(c.ports).toHaveLength(4); // feedpoint, isolated shield, trap, choke
  });
});

describe("checks", () => {
  it("rejects a wire that goes underground", () => {
    const c = run(updateBlock(starter("inverted-v"), "mast", { height: "3 m" }));
    expect(c.ok).toBe(false);
    expect(codes(c)).toContain("below-ground");
  });
  it("notices wires that cross, and wires that touch", () => {
    const p = starter("dipole");
    const add = (h: string): Project => ({ ...p, blocks: [...p.blocks, { id: "m2", type: "mast", height: h, mount: { on: "ground", offset: ["-3 m", "2 m", "0 m"] } }, { id: "w", type: "wire", from: { on: "m2", at: "top" }, setBy: "length+slope", length: "6 m", slope: "0 deg", heading: "0 deg" }] });
    expect(codes(run(add("10.05 m")))).toContain("crossing");
    expect(codes(run(add("10 m")))).toContain("touching");
    expect(codes(run(add("11 m")))).toEqual([]);
  });
  it("leaves out what isn't mounted, and says so", () => {
    const c = run(removeBlock(starter("yagi"), "boom"));
    expect(codes(c).filter((x) => x === "unmounted")).toHaveLength(3);
  });
  it("flags raised radials at ground level and offers a way out", () => {
    const p = updateBlock(starter("vertical"), "radials", { placement: "raised" }), c = run(p);
    expect(c.ok).toBe(false);
    for (const f of c.issues.find((i) => i.code === "raised-at-ground")!.fixes) expect(run(f.apply(p)).ok).toBe(true);
  });
  it("notices a feedpoint whose sides are in different places", () => {
    let p = starter("efhw");
    p = updateBlock(p, "counterpoise", { mount: { on: "near", at: "5 m" } });
    expect(codes(run(p))).toContain("apart");
  });
  it("reports bad values where they are, and still draws", () => {
    const c = run(updateBlock(starter("yagi"), "driven", { length: "ten" }));
    expect(c.issues[0]).toMatchObject({ block: "driven", prop: "length", level: "error" });
    expect(c.strands.length).toBeGreaterThan(0);
  });
});

describe("at ground level", () => {
  const lone = (soil: string): Project => ({
    format: 1, name: "t", site: { soil }, bands: ["20m"], wires: [["d.a", "radio.out.hot"], ["d.b", "radio.out.return"]],
    blocks: [
      { id: "m", type: "mast", height: "10 m", mount: { on: "ground" } }, { id: "d", type: "element", fed: true, length: "10 m", mount: { on: "m", at: "top" } },
      { id: "v", type: "element", orientation: "upright", length: "5 m", mount: { on: "ground", offset: ["3 m", "0 m", "0 m"] } }, { id: "radio", type: "transmitter" },
    ],
  });
  it("doesn't let a wire touch the soil by accident", () => {
    for (const soil of ["average", "perfect"]) { const c = run(lone(soil)); expect(wires(c, "v")[0].a[2]).toBeCloseTo(0.0125, 6); expect(codes(c)).toContain("ground-end"); }
    expect(wires(run(lone("free-space")), "v")[0].a[2]).toBe(0);
  });
  it("stops the outside of the coax above the soil", () => {
    const p = updateBlock(starter("dipole"), "coax", { outside: "include" }), ends = wires(run(p), "coax").map((q) => q.b[2]);
    expect(Math.min(...ends)).toBeCloseTo(0.0045, 6);
  });
  it("lays radials on their own insulation, and lifts what stands on them", () => {
    for (const [diameter, insulation, height] of [["2 mm", "none", 0.001], ["2 mm", "pvc", 0.0018], ["1 mm", "thin", 0.0009]] as const) {
      const c = run(updateBlock(starter("vertical"), "radials", { placement: "surface", diameter, insulation })), flat = wires(c, "radials");
      for (const q of flat) { expect(q.a[2]).toBeCloseTo(height, 7); expect(q.b[2]).toBeCloseTo(height, 7); }
      expect(Math.min(...wires(c, "vertical").flatMap((q) => [q.a[2], q.b[2]]))).toBeCloseTo(height, 7);
      expect(codes(c)).not.toContain("ground-end"); expect(c.ports).toHaveLength(1);
    }
  });
  it("keeps two rings on one base together, and refuses to mix them with buried ones", () => {
    const p = updateBlock(starter("vertical"), "radials", { placement: "surface", diameter: "2 mm" });
    const more = (props: object) => run({ ...p, blocks: [...p.blocks, { id: "more", type: "radials", count: "4", length: "5 m", diameter: "4 mm", mount: p.blocks.find((b) => b.id === "radials")!.mount, ...props }] });
    const c = more({ placement: "surface" });
    for (const id of ["radials", "more"]) for (const q of wires(c, id)) { expect(q.a[2]).toBeCloseTo(0.002, 7); expect(q.b[2]).toBeCloseTo(0.002, 7); }
    expect(codes(more({ placement: "buried", depth: "5 cm" }))).toContain("mixed-radials");
  });
  it("leaves a vertical joined to its radials", () => { const c = run(starter("vertical")); expect(codes(c)).not.toContain("ground-end"); expect(c.ports).toHaveLength(1); });
  it("reports a position that makes no sense", () => {
    const p = updateBlock(lone("average"), "v", { mount: { on: "ground", offset: ["5 purple", "0 m", "0 m"] } });
    expect(run(p).issues).toContainEqual(expect.objectContaining({ code: "bad-value", block: "v", prop: "mount" }));
  });
});

describe("building from an empty canvas", () => {
  const build = (parts: PartId[], bands = ["20m"]) => parts.reduce<Project>((p, x) => addPart(p, x).project, { format: 1, name: "t", blocks: [], wires: [], site: { soil: "average" }, bands });
  it("makes a working Yagi by clicking parts, without typing a coordinate", () => {
    const p = build(["mast", "boom", "driven", "parasitic", "parasitic", "transformer", "feedline", "transmitter"]), c = run(p);
    expect(c.issues).toEqual([]);
    expect(Object.values(c.names)).toEqual(expect.arrayContaining(["Reflector", "Director", "Driven element"]));
  });
  it("makes a working end-fed half-wave", () => {
    const p = build(["mast", "anchor", "wire", "transformer", "feedline", "transmitter", "counterpoise"], ["40m"]), c = run(p);
    expect(c.issues.filter((i) => i.level !== "info")).toEqual([]);
    expect(c.ports).toHaveLength(1);
  });
  it("makes a working vertical", () => expect(run(build(["vertical", "radials", "feedline", "transmitter"], ["40m"])).issues).toEqual([]));
  it("splices a balun into an existing feed", () => {
    const p = build(["mast", "driven", "feedline", "transmitter", "transformer"]);
    expect(run(p).issues).toEqual([]);
    expect(p.wires).toHaveLength(4);
  });
  it("works in any order of feed parts", () => {
    expect(run(build(["transmitter", "feedline", "transformer", "mast", "driven"])).issues).toEqual([]);
  });
});

describe("project files", () => {
  it("says when a file uses something unknown, and leaves known files alone", () => {
    const p = updateBlock(starter("dipole"), "coax", { cable: "RG-9000" });
    const s = settle({ ...p, site: { soil: "cheese" }, bands: ["20m", "11m"] });
    expect(s.notes).toHaveLength(3);
    expect(s.project).toMatchObject({ bands: ["20m"], site: { soil: "average" } });
    for (const x of STARTERS) expect(settle(x.project)).toEqual({ project: x.project, notes: [] });
  });
  it("round-trips every starter", () => { for (const s of STARTERS) expect(parseProject(serializeProject(s.project))).toEqual(s.project); });
  it.each(["{", "[]", "{\"format\":1}", "{\"format\":2,\"blocks\":[]}", "{\"format\":1,\"blocks\":[{\"id\":\"a\",\"type\":\"mast\"},{\"id\":\"a\",\"type\":\"mast\"}]}"])("explains a bad file: %s", (t) => {
    expect(() => parseProject(t)).toThrow(ProjectFileError);
  });
});

describe("odd sizes", () => {
  it("takes a wire that hangs straight down", () => {
    const p = parseProject(JSON.stringify({ format: 1, blocks: [
      { id: "mast", type: "mast", height: "12 m", mount: { on: "ground" } },
      { id: "wire", type: "wire", from: { on: "mast", at: "top" }, setBy: "length+height", length: "10 m", endHeight: "2 m" },
    ] })), c = run(p);
    expect(codes(c)).not.toContain("too-short");
    near(wires(c, "wire")[0].b, [0, 0, 2]);
    expect(codes(run(updateBlock(p, "wire", { length: "9.9 m" })))).toContain("too-short");
  });
  it("refuses a conductor that is thicker than it is long", () => {
    expect(codes(run(updateBlock(starter("yagi"), "director", { length: "10 cm", diameter: "20 cm" })))).toContain("thick");
    expect(codes(run(updateBlock(starter("yagi"), "director", { length: "30 cm", diameter: "20 cm" })))).not.toContain("thick");
  });
});

describe("continuing a conductor", () => {
  const pole = (more: object = {}): Project => parseProject(JSON.stringify({ format: 1, bands: ["80m"], blocks: [
    { id: "v", type: "element", fed: true, feed: "base", orientation: "upright", length: "10 m", mount: { on: "ground" }, ...more },
    { id: "r", type: "radials", count: "8", length: "10 m", mount: { on: "v", at: "base" } },
    { id: "far", type: "anchor", height: "10 m", mount: { on: "ground", offset: ["10 m", "0 m", "0 m"] } },
    { id: "radio", type: "transmitter" },
  ], wires: [["radio.out.hot", "v.base"], ["radio.out.return", "r.hub"]] }));

  it("joins a wire dropped on the top of a vertical", () => {
    const { project: p, id } = addPart(pole(), "wire", { target: { on: "v", at: "end" } }), c = run(p);
    expect(p.wires).toContainEqual([`${id}.start`, "v.end"]);
    expect(codes(c)).not.toContain("not-joined");
    expect(c.ports).toHaveLength(1); // one conductor, fed at the bottom
  });
  it("doesn't connect a wire that only shares a support", () => {
    const p = starter("dipole"), r = addPart(p, "wire", { target: { on: "mast", at: "top" } });
    expect(r.project.wires).toEqual(p.wires);
    expect(codes(run(r.project))).not.toContain("not-joined"); // the feedpoint is no place to add a wire
  });
  it("says when ends meet without being connected, and offers to connect them", () => {
    const { project: p, id } = addPart(pole(), "wire", { target: { on: "v", at: "end" } }), cut = { ...p, wires: p.wires.filter((w) => !w.includes("v.end")) }, c = run(cut);
    const i = c.issues.find((x) => x.code === "not-joined")!;
    expect(i.block).toBe(id); expect(c.ports).toHaveLength(2); // kept apart by an open port
    expect(run(i.fixes[0].apply(cut)).ports).toHaveLength(1);
  });
  it("takes 0 m for the base, in any unit", () => {
    for (const feed of ["0", "0 m", "0.0 m", "0.00 ft", "0 ft", '0"', "0%", "0,0 m"]) expect(run(pole({ feed })).issues.filter((i) => i.level === "error"), feed).toEqual([]);
  });
  it("offers the end when the feed distance is the whole length", () => {
    const p = pole({ feed: "10 m" }), i = run(p).issues.find((x) => x.code === "feed-off-end")!;
    expect(i.fixes[0].apply(p).blocks[0].feed).toBe("end");
  });
  it("feeds an element at whichever end is asked for", () => {
    const base = run(pole()), top = run({ ...pole({ feed: "end", mount: { on: "ground", offset: ["0 m", "0 m", "5 m"] } }), wires: [] });
    expect(base.strands.find((s) => s.block === "v")!.ends).toEqual(["v.base", "v.end"]);
    expect(top.strands.find((s) => s.block === "v")!.ends).toEqual(["v.start", "v.base"]);
    expect(run(updateBlock(pole(), "v", { orientation: "across", feed: "start", mount: { on: "far", at: "top" } })).strands.find((s) => s.block === "v")!.ends).toEqual(["v.base", "v.end"]);
  });
});
