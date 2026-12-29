import { describe, expect, it } from "vitest";
import { type Block, compile, type Compiled, nearby, parseProject, type Project, ProjectSchema, removeBlock, updateBlock } from "../src/index.ts";
import { addPart, designMHz, groundOf, type PartId, settle, STARTERS } from "@app/parts";

const run = (p: Project) => compile(p, { ground: groundOf(p), designMHz: designMHz(p) });
const starter = (id: string) => structuredClone(STARTERS.find((s) => s.id === id)!.project);
/** A Yagi on a mast, with a balun and coax. */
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

  it("calculates the same on a tree, a building, or an anchor point as on a mast", () => {
    const on = (type: string) => { const c = run(parseProject(`format: 2\nbands: [40m]\nparts:\n  a: {type: ${type}, on: ground, height: 12 m}\n  b: {type: ${type}, on: ground, north: 21 m, height: 9 m}\n  w: {type: wire, from: a at top, to: b at 8 m, set by: supports}\n  d: {type: element, on: a at 7 m, length: 10 m, fed: center, orientation: across}\n`)); expect(c.issues.filter((i) => i.level === "error" && i.code !== "no-radio").map((i) => i.block)).toEqual(expect.not.arrayContaining(["a", "b"])); return { pieces: c.strands.map((s) => [s.block, s.pieces]), places: c.places }; };
    const mast = on("mast"); expect(mast.pieces).not.toHaveLength(0);
    for (const type of ["tree", "building", "anchor point"]) expect(on(type)).toEqual(mast);
  });

  it("also has the values of a part that isn't mounted, and says nothing about them", () => {
    const p = starter("dipole"), loose = { ...p, blocks: [...p.blocks, { id: "cp", type: "counterpoise" as const, length: "wavelength / 4", diameter: "#14" }, { id: "bad", type: "counterpoise" as const, length: "abc" }] }, c = run(loose);
    expect(c.values["cp.diameter"]).toBeCloseTo(0.001628, 5); expect(c.values["cp.length"]).toBeGreaterThan(1);
    expect(c.values["bad.length"]).toBeUndefined();
    expect(c.issues.map((i) => i.code).sort()).toEqual(["unmounted", "unmounted"]);
  });
  it("names elements by where they sit", () => {
    let p = starter("yagi");
    expect(run(p).names).toMatchObject({ reflector: "Reflector", driven: "Driven element", director: "Director" });
    p = updateBlock(p, "reflector", { mount: { on: "boom", at: "4 m" } });
    expect(run(p).names).toMatchObject({ reflector: "Director 1", director: "Director 2" });
    // A beam that points to the start of its boom: elements get shorter that way.
    const at = { a: ["0 m", "9 m"], b: ["1.5 m", "9.3 m"], driven: ["3 m", "10 m"], r: ["5 m", "10.5 m"] } as const, boom = starter("yagi");
    const turned: Project = { ...boom, wires: [], blocks: [...boom.blocks.filter((b) => ["mast", "boom"].includes(b.id)), ...Object.entries(at).map(([id, [spot, length]]): Block => ({ id, type: "element", orientation: "across", length, mount: { on: "boom", at: spot }, ...(id === "driven" ? { fed: true } : {}) }))] };
    expect(run(turned).names).toMatchObject({ a: "Director 2", b: "Director 1", driven: "Driven element", r: "Reflector" });
  });

  it("finds elements in formulas and messages by the names in the drawing", () => {
    const boom = starter("yagi"), ids: Record<string, string> = { reflector: "x1", director: "x2" };
    const p: Project = { ...boom, blocks: boom.blocks.map((b) => (ids[b.id] ? { ...b, id: ids[b.id] } : b)) }, more = (length: string, at = "8 m"): Project => ({ ...p, blocks: [...p.blocks, { id: "x3", type: "element", orientation: "across", length, mount: { on: "boom", at } }] });
    const far = run({ ...more("9 m"), blocks: more("9 m").blocks.map((b) => (b.id === "boom" ? { ...b, length: "8 m" } : b)) }); expect(far.names).toMatchObject({ x1: "Reflector", x2: "Director 1", x3: "Director 2" });
    for (const [text, of] of [["0.9 * Reflector.length", "x1"], ["0.95 * Director1.length", "x2"], ["0.9 * DrivenElement.length", "driven"]]) {
      const c = run(more(text)), k = +text.slice(0, text.indexOf(" ")); expect(c.issues.filter((i) => i.code === "bad-value"), text).toEqual([]);
      expect(c.names).toMatchObject({ x1: "Reflector", x2: "Director 1", x3: "Director 2" }); expect(c.values["x3.length"], text).toBeCloseTo(k * c.values[`${of}.length`], 9);
    }
    // What is said about a part before its place is known has its final name as well.
    const said = (q: Project, code: string) => run(q).issues.filter((i) => i.code === code).map((i) => i.message);
    expect(said(updateBlock(p, "x2", { mount: { on: "boom", at: "7 m" } }), "past-end")).toEqual(["Director is 1.60 m past the end of Boom."]);
    expect(said(updateBlock(p, "x1", { length: "5 kg" }), "bad-value")[0]).toMatch(/^(Reflector|Director \d), length: /);
    expect(said(updateBlock(p, "x1", { length: "1e9 m" }), "bad-value")[0]).toContain("at most 5000 m.");
    expect(JSON.stringify(run(updateBlock(p, "x1", { mount: { on: "gone", at: "1 m" } })).issues)).not.toMatch(/[\ue000\ue001]/);
  });

  it("takes a tuner in the shack with a coax to the radio, and still asks for a return path where there is none", () => {
    const shack = `format: 2\nbands: [80m]\nparts:\n  a: {type: mast, on: ground, west: 21 m, height: 14 m}\n  b: {type: mast, on: ground, west: -21 m, height: 9 m}\n  w: {type: wire, from: a at top, to: b at top, set by: supports, fed: FED}\n  line: {type: feedline, cable: LINE, length: 15 m}\n  tuner: {type: tuner}\n  jump: {type: feedline, cable: RG-213, length: 2 m}\n  radio: {type: radio}\nconnections:\n`;
    const end = "  - tuner.radio to jump.antenna\n  - jump.radio to radio.antenna\n", with_ = (cable: string, lines: string[], fed = "center") => run(parseProject(shack.replace("LINE", cable).replace("FED", fed) + lines.map((l) => `  - ${l}\n`).join("") + end));
    for (const [cable, x, y] of [["Window line", "wire1", "wire2"], ["RG-213", "pin", "shield"]]) for (const swap of [false, true]) {
      const c = with_(cable, [`line.antenna.${x} to w.arm1`, `line.antenna.${y} to w.arm2`, `line.radio.${x} to tuner.antenna.${swap ? "shield" : "pin"}`, `line.radio.${y} to tuner.antenna.${swap ? "pin" : "shield"}`]);
      expect(c.issues.filter((i) => i.level === "error").map((i) => i.message), `${cable} ${swap}`).toEqual([]);
      expect(c.outward, `${cable} ${swap}`).toEqual(["jump", "tuner", "line"]); expect(c.turned).toEqual([]);
    }
    const wire = with_("RG-213", ["tuner.antenna.pin to w.near"], "end"); // straight to the end of a wire
    expect(wire.issues.some((i) => i.level === "error" && /return/.test(i.message))).toBe(true);
  });

  it("doesn't call a wire loose that is connected to one end of a loop", () => {
    const loop = (tail: string, close = "") => run(parseProject(`format: 2\nbands: [40m]\nparts:\n  a: {type: mast, on: ground, north: 6 m, west: 6 m, height: 11 m}\n  b: {type: mast, on: ground, north: 6 m, west: -5 m, height: 11 m}\n  c: {type: mast, on: ground, north: -5 m, height: 11 m}\n  w: {type: wire, from: a at top, via: [b at top, c at top], to: "w at near${close}", fed: ${close ? "false" : "end"}}\n  t: {type: wire, from: "w at near${tail}", set by: length+slope, length: 5 m, slope: 40 deg, heading: 45 deg}\n  radio: {type: radio}\nconnections:\n  - radio.antenna.pin to w.near\n  - radio.antenna.shield to w.far\n`)).issues.filter((i) => ["not-joined", "open-loop"].includes(i.code)).map((i) => i.code);
    expect(loop(", bonded")).toEqual([]); expect(loop("")).toEqual(["not-joined"]);
  });

  it("says once that there is no radio, and connects radials that are already there", () => {
    const p = starter("vertical"), bare = { ...p, blocks: p.blocks.filter((b) => b.type !== "radio"), wires: p.wires.filter((w) => !w.some((t) => t.startsWith("radio."))) };
    expect(run(bare).issues.filter((i) => i.level === "error").map((i) => i.code)).toEqual(["no-radio"]);
    const loose = { ...p, wires: p.wires.filter((w) => !w.some((t) => t.startsWith("radials."))) }, open = run(loose).issues.find((i) => i.code === "open-terminal" && i.level === "error")!;
    expect(open.fixes.map((f) => f.label)).toEqual(["Connect to Radials"]); expect(run(open.fixes[0].apply(loose)).ok).toBe(true);
    const none = { ...loose, blocks: loose.blocks.filter((b) => b.type !== "radials") }; expect(run(none).issues.find((i) => i.code === "open-terminal")!.fixes.map((f) => f.label)).toEqual(["Add radials"]);
  });

  it("holds an upright element on a boom in its middle", () => {
    const [q] = wires(run(updateBlock(starter("yagi"), "director", { orientation: "upright" })), "director");
    near([q.a[2], q.b[2]], [12 - 9.37 / 2, 12 + 9.37 / 2]); expect(q.a[0]).toBeCloseTo(q.b[0], 9);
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
    expect(run(p).issues.find((i) => i.code === "bad-value")!.message).toMatch(/Circular reference/);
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
  it("names the parts that are at the same place", () => {
    const p = updateBlock(starter("dipole"), "coax", { outside: "include" }), at = (...parts: Block[]) => { const c = run({ ...p, blocks: [...p.blocks, ...parts] }), i = c.issues.filter((x) => x.code === "crowded"); expect(i).toHaveLength(1); return [i[0].message, i[0].block]; };
    const coil = (id: string, where: string): Block => ({ id, type: "load", kind: "coil", mount: { on: "driven", at: where } }), choke = (id: string, where: string): Block => ({ id, type: "choke", mount: { on: "coax", at: where } });
    expect(at(coil("c1", "50%"))).toEqual(["Coil is at the feedpoint of Dipole. Move it at least 2 cm away.", "c1"]);
    expect(at(coil("c1", "2 m"), coil("c2", "2.01 m"))).toEqual(["Coil 1 and Coil 2 are at the same place on Dipole. Move them at least 2 cm apart.", "c2"]);
    expect(at(choke("k1", "1 m"), choke("k2", "1 m"))).toEqual(["Choke 1 and Choke 2 are at the same place on Coax. Move them at least 2 cm apart.", "k2"]);
  });
  it("connects the shield to the antenna through an unun, but not through a balun", () => {
    const on = (kind?: string) => { const p = starter("efhw"), blocks = p.blocks.map((b): Block => (b.type === "feedline" ? { ...b, outside: "include" } : b.type === "transformer" && kind ? { ...b, kind } : b)); return { ...p, blocks: [...blocks, { id: "c", type: "choke", mount: { on: "coax", at: "1 m" } } as Block] }; };
    const codes = (p: Project) => run(p).issues.map((i) => i.code), tied = (p: Project) => { const c = run(p), t = c.parts.find((x) => x.kind === "transformer")!; return t.kind === "transformer" && t.b === t.ret; };
    expect(tied(on())).toBe(true); expect(tied(on("balun"))).toBe(false); // 49:1 is an unun unless something else is said
    expect(codes(on())).not.toContain("isolated-choke"); expect(codes(on("balun"))).toContain("isolated-choke");
    const bare = on(); expect(codes({ ...bare, blocks: bare.blocks.filter((b) => b.type !== "counterpoise"), wires: bare.wires.filter((w) => !w.some((t) => t.startsWith("counterpoise."))) }).filter((c) => c !== "coax-rest")).toEqual([]); // the coax is the counterpoise
  });
  it("splits a conductor at a trap, and coax at a choke", () => {
    let p = starter("dipole");
    p = { ...p, blocks: [...p.blocks, { id: "t", type: "load", kind: "trap", mount: { on: "driven", at: "2 m" } }, { id: "c", type: "choke", mount: { on: "coax", at: "1 m" } }] };
    expect(run(p).ports).toHaveLength(2);
    const idle = (q: Project) => run(q).issues.find((i) => i.code === "idle-choke")!.fixes.map((f) => f.label);
    expect(idle(p)).toEqual(["Include the outside of the coax"]);
    const low = starter("vertical"); expect(idle({ ...low, blocks: [...low.blocks, { id: "c", type: "choke", mount: { on: "coax", at: "1 m" } }] })).toEqual([]); // from the ground, there is no way down for the coax
    p = updateBlock(p, "coax", { outside: "include" });
    expect(codes(run(updateBlock(starter("dipole"), "coax", { outside: "include", length: "0 m" })))).toEqual([]); // too short to hang down, though the feedpoint is high up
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
  it("finds the same neighbors as a comparison of every pair", () => {
    let seed = 7; const any = () => (seed = (seed * 48271) % 2147483647) / 2147483647, spot = (): [number, number, number] => [any() * 30, any() * 4, any() * 12];
    for (const n of [2, 40, 250]) {
      const all = Array.from({ length: n }, (_, i) => { const a = spot(); return i % 5 ? { a, b: spot() } : { a, b: [a[0], a[1], a[2] + 0.3] as [number, number, number] }; }), found = new Set<string>(), all2 = new Set<string>();
      nearby(all, 0.1, (i, j) => { expect(i).toBeLessThan(j); found.add(`${i} ${j}`); });
      const low = (q: (typeof all)[0], k: number) => Math.min(q.a[k], q.b[k]), high = (q: (typeof all)[0], k: number) => Math.max(q.a[k], q.b[k]);
      all.forEach((p, i) => all.slice(i + 1).forEach((q, k) => { if ([0, 1, 2].every((d) => low(p, d) <= high(q, d) + 0.1 && low(q, d) <= high(p, d) + 0.1)) all2.add(`${i} ${i + 1 + k}`); }));
      expect([...found].sort()).toEqual([...all2].sort());
    }
  });
  it("refuses a file with far more wire than any engine takes, without working on it for long", () => {
    const via = Array.from({ length: 100 }, (_, i) => ({ on: "ground", offset: [`${1 + (i % 2) / 100} m`, `${i / 1000} m`, "5 m"] as [string, string, string] }));
    const wires = Array.from({ length: 300 }, (_, i): Block => ({ id: `w${i}`, type: "wire", from: { on: "ground", offset: ["1 m", "0 m", "5 m"] }, via, to: { on: "ground", offset: ["1 m", "1 m", "5 m"] } })), t = performance.now();
    const c = run({ ...starter("dipole"), blocks: [...starter("dipole").blocks, ...wires] });
    expect(c.ok).toBe(false); expect(codes(c)).toContain("too-many"); expect(performance.now() - t).toBeLessThan(5000);
  });
  it("notices wires that cross, and wires that touch", () => {
    const p = starter("dipole");
    const add = (h: string): Project => ({ ...p, blocks: [...p.blocks, { id: "m2", type: "mast", height: h, mount: { on: "ground", offset: ["-3 m", "2 m", "0 m"] } }, { id: "w", type: "wire", from: { on: "m2", at: "top" }, setBy: "length+slope", length: "6 m", slope: "0 deg", heading: "0 deg" }] });
    expect(codes(run(add("10.05 m")))).toContain("crossing");
    expect(run(add("10 m")).issues.find((i) => i.code === "touching")!.message).toContain("Separate them, or tie one to the other there.");
    expect(codes(run(add("11 m")))).toEqual([]);
    // an element sits on a boom or a mast, so it can't be tied to another one
    const two = run({ ...p, blocks: [...p.blocks, { id: "e2", type: "element", orientation: "across", length: "9 m", mount: { on: "mast", at: "top", turn: "90 deg" } }] });
    expect(two.issues.find((i) => i.code === "touching")!.message).toMatch(/touch where they cross\. Move one of them\.$/);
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
  it("names the parts that a line joins from too far away, and reports a part below ground once", () => {
    const p = starter("yagi"), c = run({ ...p, wires: [...p.wires, ["reflector.end1", "director.end1"]] });
    expect(c.issues.find((i) => i.code === "apart")!.message).toMatch(/^A line joins points on Reflector and Director that are 5\.\d+ m apart\./);
    const low = updateBlock(starter("inverted-v"), "mast", { height: "3 m" }), coil: Block = { id: "coil", type: "load", kind: "coil", mount: { on: "driven", at: "3 m" } };
    const said = run({ ...low, blocks: [...low.blocks, coil] }).issues.filter((i) => i.code === "below-ground"); expect(said).toHaveLength(1);
    expect(said[0].message).toBe(run(low).issues.find((i) => i.code === "below-ground")!.message);
  });
  it("puts ends that count as one point at exactly the same place", () => {
    const c = run(parseProject("format: 2\nbands: [20m]\nparts:\n  a: {type: wire, from: {on: ground, up: 10 m}, to: {on: ground, north: 5 m, up: 10 m}}\n  b: {type: wire, from: {on: ground, north: 5000.6 mm, up: 10 m}, to: {on: ground, north: 5 m, up: 7 m}}\n"));
    expect(wires(c, "b")[0].a).toEqual(wires(c, "a").at(-1)!.b);
  });
  it("reports bad values where they are, and still draws", () => {
    const c = run(updateBlock(starter("yagi"), "driven", { length: "ten" }));
    expect(c.issues[0]).toMatchObject({ block: "driven", prop: "length", level: "error" });
    expect(c.strands.length).toBeGreaterThan(0);
  });
});

describe("at ground level", () => {
  const lone = (soil: string): Project => ({
    name: "t", site: { soil }, bands: ["20m"], wires: [["d.arm1", "radio.antenna.pin"], ["d.arm2", "radio.antenna.shield"]],
    blocks: [
      { id: "m", type: "mast", height: "10 m", mount: { on: "ground" } }, { id: "d", type: "element", fed: true, length: "10 m", mount: { on: "m", at: "top" } },
      { id: "v", type: "element", orientation: "upright", length: "5 m", mount: { on: "ground", offset: ["3 m", "0 m", "0 m"] } }, { id: "radio", type: "radio" },
    ],
  });
  it("doesn't let a wire touch the soil by accident", () => {
    for (const soil of ["average", "perfect"]) { const c = run(lone(soil)); expect(wires(c, "v")[0].a[2]).toBeCloseTo(0.0125, 6); expect(codes(c)).toContain("ground-end"); }
    expect(wires(run(lone("free-space")), "v")[0].a[2]).toBe(0);
    const low = run(updateBlock(lone("average"), "v", { orientation: undefined, type: "wire", from: { on: "ground" }, length: "5 m", slope: "30 deg", setBy: "length+slope", mount: undefined }));
    expect(codes(low)).toContain("below-ground"); expect(codes(low)).not.toContain("ground-end"); // the near end lies on the soil, but that isn't what is wrong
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
  const build = (parts: PartId[], bands = ["20m"]) => parts.reduce<Project>((p, x) => addPart(p, x).project, { name: "t", blocks: [], wires: [], site: { soil: "average" }, bands });
  it("makes a working Yagi by clicking parts, without typing a coordinate", () => {
    const p = build(["mast", "boom", "driven", "parasitic", "parasitic", "transformer", "feedline", "radio"]), c = run(p);
    expect(c.issues).toEqual([]);
    expect(Object.values(c.names)).toEqual(expect.arrayContaining(["Reflector", "Director", "Driven element"]));
  });
  it("makes a working end-fed half-wave", () => {
    const p = build(["mast", "anchor", "wire", "transformer", "feedline", "radio", "counterpoise"], ["40m"]), c = run(p);
    expect(c.issues.filter((i) => i.level !== "info")).toEqual([]);
    expect(c.ports).toHaveLength(1);
  });
  it("makes a working vertical", () => expect(run(build(["vertical", "radials", "feedline", "radio"], ["40m"])).issues).toEqual([]));
  it("splices a balun into an existing feed", () => {
    const p = build(["mast", "driven", "feedline", "radio", "transformer"]);
    expect(run(p).issues).toEqual([]);
    expect(p.wires).toHaveLength(6); // two for each of three connections
  });
  it("works in any order of feed parts", () => {
    expect(run(build(["radio", "feedline", "transformer", "mast", "driven"])).issues).toEqual([]);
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
});

describe("things in each other's way", () => {
  const FEED = "coax: {type: feedline, length: 20 m}\n  radio: {type: radio}";
  const file = (parts: string, lines: string[]) => parseProject(`format: 2\nparts:\n  ${parts}\n  ${FEED}\nconnections:\n${[...lines, "coax.radio to radio.antenna"].map((l) => `  - ${l}`).join("\n")}`);
  const wire = (path: string) => run(file(`a: {type: mast, on: ground, height: 10 m}\n  b: {type: mast, on: ground, north: 12 m, height: 10 m}\n  w: {type: wire, from: a at top, fed: 3 m, ${path}}`, ["coax.antenna.pin to w.arm1", "coax.antenna.shield to w.arm2"]));
  it.each([
    ["out and back", "via: [b at top], to: a at top"], ["halfway back", "via: [b at top], to: {on: a at top, north: 6 m}"], ["back to its own middle", "via: [b at top, {on: b at top, up: -4 m}], to: {on: a at top, north: 5 m}"],
    ["a figure eight", "via: [b at top, {on: b at top, up: -4 m}, {on: a at top, up: 4 m, north: 2 m}], to: w at near"],
  ])("notices a wire that touches itself: %s", (_, path) => expect(codes(wire(path))).toContain("touching"));
  it("allows bends and loops that keep clear", () => {
    expect(wire("via: [b at top, {on: b at top, up: -3 m}], to: {on: a at top, north: 5 m, up: -1 m}").issues).toEqual([]);
    expect(wire("via: [b at top, {on: b at top, up: -4 m}], to: {on: w at near, bonded: true}").issues).toEqual([]);
  });
  it("says when a loop is open at its start, and closes it", () => {
    const p = file("a: {type: mast, on: ground, height: 10 m}\n  w: {type: wire, from: a at top, fed: 3 m, via: [{on: a at top, north: 8 m}, {on: a at top, up: -6 m}], to: w at near}", ["coax.antenna.pin to w.arm1", "coax.antenna.shield to w.arm2"]);
    const open = run(p).issues.find((i) => i.code === "open-loop")!;
    expect(open.level).toBe("warn");
    const closed = run(open.fixes[0].apply(p));
    expect(closed.issues).toEqual([]); expect(closed.ports).toHaveLength(1);
    expect(codes(run(starter("delta")))).toEqual([]); // fed there, so it has to be open
  });

  const plane = (mast: string, radials: string, more = "", lines: string[] = []) =>
    run(file(`m: {type: mast, on: ground, height: 5 m, ${mast}}\n  v: {type: element, on: m at top, orientation: upright, length: 5 m, fed: base}\n  r: {type: radials, on: v at base, placement: raised, length: 5 m, ${radials}}${more}`, ["coax.antenna.pin to v.base", "coax.antenna.shield to r.hub", ...lines]));
  it("keeps a metal mast clear of the radials above it", () => { for (const n of [2, 3, 4, 5, 6, 7, 8]) expect(plane("metal: true", `count: ${n}`).issues, String(n)).toEqual([]); });
  it("notices a wire across a radial", () => {
    const across = (up: string) => plane("metal: false", "count: 8", `\n  s: {type: mast, on: ground, north: 3 m, west: -4 m, height: ${up}}\n  t: {type: mast, on: ground, north: 3 m, west: 4 m, height: ${up}}\n  x: {type: wire, from: s at top, to: t at top}`);
    expect(codes(across("5 m"))).toContain("touching"); expect(across("4.8 m").issues).toEqual([]);
  });
  it("turns a second set of radials, so that none lies on another", () => {
    for (const [n, m, apart] of [[4, 4, 45], [4, 3, 15], [16, 16, 11.25], [8, 4, 22.5]]) {
      const c = plane("metal: false", `count: ${n}`, `\n  s: {type: radials, on: v at base, placement: raised, length: 2.5 m, count: ${m}}`, ["r.hub to s.hub"]);
      expect(c.issues).toEqual([]);
      const [q] = wires(c, "s"), turn = (Math.atan2(q.b[1] - q.a[1], q.b[0] - q.a[0]) * 180) / Math.PI, gaps = Array.from({ length: n * m }, (_, k) => Math.abs((((turn + (360 * (k % m)) / m - (360 * Math.floor(k / m)) / n) % 360) + 540) % 360 - 180));
      expect(Math.min(...gaps), `${n} and ${m}`).toBeCloseTo(apart, 4);
    }
  });
  it("notices when the radials of two verticals cross", () => {
    const two = (length: string) => run(file(`v: {type: element, on: ground, length: 5 m, fed: base}\n  r: {type: radials, on: v at base, length: ${length}}\n  w: {type: element, on: ground, north: 5 m, length: 5 m}\n  q: {type: radials, on: "w at base, bonded", length: ${length}}`, ["coax.antenna.pin to v.base", "coax.antenna.shield to r.hub"]));
    expect(codes(two("5 m"))).toContain("touching"); expect(two("2.4 m").issues).toEqual([]);
  });
  it("leaves the outside of ladder line out, whatever a file says", () => {
    const line = (cable: string) => run(file(`m: {type: mast, on: ground, height: 10 m}\n  d: {type: element, on: m at top, fed: center, diameter: 14 AWG}\n  l: {type: feedline, cable: ${cable}, outside: include, length: 9 m}`, ["l.antenna to d.feedpoint", "l.radio to coax.antenna"]));
    expect(wires(line("RG-213"), "l").length).toBe(1); expect(wires(line("Window line"), "l")).toEqual([]);
  });
});

describe("odd sizes", () => {
  it("copes with a thousand parts that aren't mounted on anything", () => {
    const p = starter("dipole"), loose = Array.from({ length: 1000 }, (_, i): Block => ({ id: `x${i}`, type: "element", orientation: "across", length: "10 m", diameter: "2 mm", ...(i % 2 ? { fed: true } : {}) }));
    const t = performance.now(), c = run({ ...p, blocks: [...p.blocks, ...loose] });
    expect(performance.now() - t).toBeLessThan(3000); // it was 5 s when each part looked through all the others twice
    expect(c.issues.filter((i) => i.code === "unmounted")).toHaveLength(1000); expect(c.ports).toHaveLength(1);
  });
  it("takes a wire that hangs straight down", () => {
    const p = ProjectSchema.parse({ blocks: [
      { id: "mast", type: "mast", height: "12 m", mount: { on: "ground" } },
      { id: "wire", type: "wire", from: { on: "mast", at: "top" }, setBy: "length+height", length: "10 m", endHeight: "2 m" },
    ] }), c = run(p);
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
  const pole = (more: object = {}): Project => ProjectSchema.parse({ bands: ["80m"], blocks: [
    { id: "v", type: "element", fed: true, feed: "base", orientation: "upright", length: "10 m", mount: { on: "ground" }, ...more },
    { id: "r", type: "radials", count: "8", length: "10 m", mount: { on: "v", at: "base" } },
    { id: "far", type: "anchor", height: "10 m", mount: { on: "ground", offset: ["10 m", "0 m", "0 m"] } },
    { id: "radio", type: "radio" },
  ], wires: [["radio.antenna.pin", "v.base"], ["radio.antenna.shield", "r.hub"]] });

  it("joins a wire dropped on the top of a vertical", () => {
    const { project: p, id } = addPart(pole(), "wire", { target: { on: "v", at: "top" } }), c = run(p);
    expect(p.blocks.find((b) => b.id === id)!.from).toEqual({ on: "v", at: "top", bonded: true });
    expect(codes(c)).not.toContain("not-joined");
    expect(c.ports).toHaveLength(1); // one conductor, fed at the bottom
  });
  it("doesn't connect a wire that only shares a support", () => {
    const p = starter("dipole"), r = addPart(p, "wire", { target: { on: "mast", at: "top" } });
    expect(r.project.wires).toEqual(p.wires);
    expect(codes(run(r.project))).not.toContain("not-joined"); // the feedpoint is no place to add a wire
  });
  it("says when ends meet without being connected, and offers to connect them", () => {
    const { project: p, id } = addPart(pole(), "wire", { target: { on: "v", at: "top" } }), cut = updateBlock(p, id, { from: { on: "v", at: "top" } }), c = run(cut);
    const i = c.issues.find((x) => x.code === "not-joined")!;
    expect(i.block).toBe(id); expect(c.ports).toHaveLength(2); // kept apart by an open port
    expect(run(i.fixes[0].apply(cut)).ports).toHaveLength(1);
  });
  it("doesn't offer to connect the two sides of a feedpoint", () => {
    const p = starter("inverted-l"), at = p.blocks.find((b) => b.id === "top")!.from!, low = updateBlock(p, "top", { from: { ...at, at: "base" } }), c = run(low); // the top wire starts at the base now, beside the hub of the radials
    expect(codes(c)).not.toContain("not-joined"); expect(c.ports).not.toHaveLength(0);
    const apart = run(updateBlock(p, "top", { from: { on: at.on, at: "base" } })).issues.filter((i) => i.code === "not-joined"); // not connected to the vertical either, which is worth saying
    expect(apart).toHaveLength(1); expect(apart[0].message).toBe("Top wire is tied to Vertical, but the two aren't connected.");
  });
  it("goes by the highest band for what is too close, whatever the order of the bands", () => {
    const p = (bands: string[]) => parseProject(`format: 2
bands: [${bands.join(", ")}]
parts:
  mast: {type: mast, on: ground, height: 10 m}
  small: {type: element, on: mast at top, orientation: across, length: 14 mm, fed: center, diameter: 0.1 mm}
  coax: {type: feedline, length: 1 m}
  radio: {type: radio}
connections: [coax.antenna.pin to small.arm1, coax.antenna.shield to small.arm2, coax.radio to radio.antenna]
`);
    for (const bands of [["3cm"], ["3cm", "20m"], ["20m", "3cm"]]) expect(run(p(bands)).issues.filter((i) => i.level !== "info"), bands.join()).toEqual([]);
    const point = run(p(["20m"])).issues.filter((i) => i.level === "error"); // on 20 m alone, that is a point, and feeding it somewhere else wouldn't help
    expect(point.map((i) => i.message)).toEqual(["Dipole is too short for its feedpoint. It has to be at least 4 cm long."]); expect(point[0].fixes).toEqual([]);
  });
  it("writes the name of a setting as it is, with its capitals", () => {
    const p = parseProject(`parts:
  mast: {type: mast, on: ground, height: 10 m}
  small: {type: element, on: mast at top, orientation: across, length: 10 m, fed: center}
  coil: {type: coil, on: small at 25%, inductance: 1 uH, q: 0}
`);
    expect(run(p).issues.map((i) => i.message)).toContain("Coil, coil Q: It has to be at least 1.");
  });
  it("says that radials are in the way of the coax, not that the coax touches them", () => {
    const p = parseProject(`format: 2
bands: [20m]
parts:
  mast: {type: mast, on: ground, height: 10 m}
  post: {type: mast, on: ground, west: 2 m, height: 3 m}
  dipole: {type: element, on: mast at top, orientation: across, length: 10 m, fed: center}
  radials: {type: radials, on: post at top, count: 4, length: 5 m, placement: raised}
  coax: {type: feedline, length: 20 m, outside: include}
  radio: {type: radio}
connections: [coax.antenna.pin to dipole.arm1, coax.antenna.shield to dipole.arm2, coax.radio to radio.antenna]
`), found = run(p).issues.filter((i) => i.code === "touching");
    expect(found.map((i) => i.message)).toEqual(["The outside of Coax can't be included, because on its way down it would touch Radials."]);
    expect(run(found[0].fixes[0].apply(p)).issues.filter((i) => i.level === "error")).toEqual([]);
  });
  it("shows examples that suit the field, and round limits", () => {
    const said = (p: Project, units: "metric" | "feet" = "metric") => compile(p, { ground: groundOf(p), designMHz: designMHz(p), units }).issues.filter((i) => i.code === "bad-value").map((i) => i.message.replace(/^.*?: /, ""));
    expect(said(pole({ diameter: "abc" }))).toEqual(["“abc” isn't defined. Enter a value, such as #14 or 25 mm."]); expect(said(pole({ diameter: "abc" }), "feet")).toEqual(["“abc” isn't defined. Enter a value, such as #14 or 1/2 in."]);
    expect(said(pole({ length: "abc" }))[0]).toContain("such as 10.2 m, or a formula, such as 0.95 * Driven.length."); expect(said(pole({ length: "abc" }), "feet")[0]).toContain("such as 33 ft, or a formula, such as 0.95 * Driven.length.");
    const horn = updateBlock(starter("dish"), "horn", { swr: "abc" }); expect(compile(horn, { ground: groundOf(horn), designMHz: designMHz(horn) }).issues.map((i) => i.message)).toContainEqual(expect.stringMatching(/, SWR: “abc” isn't defined\. Enter a value, such as 1\.\d+\.$/));
    const steep = (droop: string) => said(updateBlock(starter("dipole"), "driven", { droop }));
    expect(steep("85 deg")).toEqual([]); expect(steep("86 deg")).toEqual(["It can be at most 85°."]);
  });
  it("takes 0 m for the base, in any unit", () => {
    for (const feed of ["0", "0 m", "0.0 m", "0.00 ft", "0 ft", '0"', "0%", "0,0 m"]) expect(run(pole({ feed })).issues.filter((i) => i.level === "error"), feed).toEqual([]);
  });
  it("offers the end when the feed distance is the whole length", () => {
    const p = pole({ feed: "10 m" }), i = run(p).issues.find((x) => x.code === "feed-off-end")!;
    expect(i.fixes[0].apply(p).blocks[0].feed).toBe("top");
  });
  it("feeds an element at whichever end is asked for", () => {
    const base = run(pole()), top = run({ ...pole({ feed: "end", mount: { on: "ground", offset: ["0 m", "0 m", "5 m"] } }), wires: [] });
    expect(base.strands.find((s) => s.block === "v")!.ends).toEqual(["v.base", "v.top"]);
    expect(top.strands.find((s) => s.block === "v")!.ends).toEqual(["v.base", "v.top"]);
    expect(run(updateBlock(pole(), "v", { orientation: "across", feed: "start", mount: { on: "far", at: "top" } })).strands.find((s) => s.block === "v")!.ends).toEqual(["v.end1", "v.end2"]);
  });
});
