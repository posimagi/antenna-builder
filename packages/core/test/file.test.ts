import { describe, expect, it } from "vitest";
import { blockNames, compile, emptyProject, type Project, parseProject, ProjectFileError, ProjectSchema, serializeProject, UNTITLED } from "../src/index.ts";
import { addPart, designMHz, groundOf, PARTS, STARTERS } from "@app/parts";

const run = (p: Project) => compile(p, { ground: groundOf(p), designMHz: designMHz(p) });
const file = (body: string) => parseProject(`format: 2\nbands: [20m]\n${body}`);

const DIPOLE = `
parts:
  mast: {type: mast, on: ground, height: 10 m}
  driven: {type: element, on: mast at top, fed: center, length: 10.2 m, diameter: 14 AWG}
  coax: {type: feedline, cable: RG-8X, length: 20}
  radio: {type: radio}
connections:
  - coax.antenna.pin to driven.arm1
  - coax.antenna.shield to driven.arm2
  - coax.radio to radio.antenna
`;

describe("antenna files", () => {
  it("come back unchanged", () => {
    for (const s of STARTERS) {
      const text = serializeProject(s.project);
      expect(parseProject(text), s.id).toEqual(s.project);
      expect(serializeProject(parseProject(text)), s.id).toBe(text);
    }
    // Every part there is, and settings that no simple form covers
    const all = PARTS.reduce<Project>((p, x) => addPart(p, x.id).project, emptyProject());
    const odd: Project = { ...all, name: "yes: #1 \"odd\"", site: { soil: "custom", er: 7.5, sigma: 0.0021 }, detail: { segments: 60, tips: false }, canvas: { mast: [12, -3] },
      blocks: all.blocks.map((b, i) => (i ? b : { ...b, name: "007", note: "on: off", later: { deep: [1, { x: true }] } })) };
    const once = parseProject(serializeProject(odd)); // the usual values may be written out, or left out, but nothing changes its meaning
    expect(parseProject(serializeProject(once))).toEqual(once);
    expect({ ...once, blocks: [] }).toEqual({ ...odd, blocks: [] }); expect(once.blocks[0]).toEqual(odd.blocks[0]);
    expect({ ...run(once), issues: [] }).toEqual({ ...run(odd), issues: [] });
    expect(run(once).issues.map((i) => i.message)).toEqual(run(odd).issues.map((i) => i.message));
  });
  it("can be written by hand", () => {
    const p = file(DIPOLE);
    expect(p.blocks[1]).toMatchObject({ id: "driven", fed: true, feed: "center", diameter: "#14", mount: { on: "mast", at: "top" } });
    expect(p.blocks[2].length).toBe("20");
    expect(p.wires).toEqual([["coax.antenna.pin", "driven.arm1"], ["coax.antenna.shield", "driven.arm2"], ["coax.radio.pin", "radio.antenna.pin"], ["coax.radio.shield", "radio.antenna.shield"]]);
    expect(run(p).issues).toEqual([]);
    expect(run(p).ports).toHaveLength(1);
  });
  it("take any usual name for the two sides of a plug, and JSON all the way", () => {
    const other = DIPOLE.replace("coax.antenna.pin to", "coax.antenna.hot to").replace("coax.antenna.shield to driven.arm2", "driven.arm2 to coax.antenna.return");
    expect(run(file(other)).ports).toHaveLength(1);
    const json = JSON.stringify({ format: 2, bands: ["20m"], parts: { mast: { type: "mast", on: "ground", height: "10 m" }, d: { type: "Element", on: { x: 1 } } } });
    expect(() => parseProject(json)).toThrow(/parts\.d\.on/);
    expect(parseProject(json.replace('{"x":1}', '"mast at top"')).blocks).toHaveLength(2);
  });
  it("give each side of a wire its own place", () => {
    const p = file('parts:\n  a: {type: mast, height: 9 m, on: ground}\n  w: {type: wire, from: "a at top, bonded", via: [{on: a, at: 5 m, north: 2 m}], to: {on: ground, west: -3 m, up: 1 m}}');
    expect(p.blocks[1]).toMatchObject({ from: { on: "a", at: "top", bonded: true }, via: [{ on: "a", at: "5 m", offset: ["2 m", "0 m", "0 m"] }], to: { on: "ground", offset: ["0 m", "-3 m", "1 m"] } });
    expect(parseProject(serializeProject(p))).toEqual(p);
    const blank = file('name: " "\nparts:\n  a: {type: mast, on: ground, height: 9 m, name: "  "}'); expect([blank.name, blockNames(blank).a]).toEqual([UNTITLED, "Mast"]);
    expect(file("parts: {a: {type: mast, name: 14 AWG}, b: {type: mast, name: true}}").blocks.map((b) => b.name)).toEqual(["14 AWG", "true"]);
    const both = ["{type: mast, on: ground, north: 2 m}", "{type: mast, on: {on: ground, north: 2 m}}"].map((x) => file(`parts: {a: ${x}}`));
    expect(both[0]).toEqual(both[1]);
  });
  it.each([
    ["{", /damaged/], ["[]", /no list of parts/], ["just words", /no list of parts/], ["format: 2", /no list of parts/], ['{"format":1,"blocks":[]}', /early version/], ["format: 3\nparts: {}", /newer version/],
    ["parts: {a: {type: rocket}}", /parts\.a.*rocket/], ["parts: {a: {height: 3 m}}", /no type/], ["parts:\n  a:\n    type: wire\n    diameter: #14", /parts\.a\.diameter.*empty.*14 AWG/], ["parts: {ground: {type: mast}}", /parts\.ground\.id/], ["parts: {a b: {type: mast}}", /letters, digits/],
    ["parts: {constructor: {type: mast}}", /can't be used/], ["parts: {__proto__: {type: mast}}", /can't be used|no type|early|letters/], ["parts: [1]", /by name/], ["parts: {a: {type: mast}}\nconnections: [a - b]", /a - b/], ["parts: {a: {type: mast}}\nconnections: yes", /list/],
    ["parts:\n  a: {type: mast}\n  a: {type: mast}", /^Line 3 repeats “a”\.$/], ["parts: {a: {type: mast}}\nbands: []", /^“bands” should name at least one band, such as 20m\.$/], ["parts: {a: {type: mast}}\nbands: {a: 1}", /^“bands” should name/], ["parts: {a: {type: mast}}\nbands: false", /^“bands” should name/], ["parts: {a: {type: mast}}\nconnections: false", /list/],
    ["parts: {a: {type: mast}}\ndetail: 60", /^“detail” should look like \{segments: 60, tips: true, feeds: true\}\.$/], ["parts: {a: {type: mast}}\nname: {a: b}", /^“name” should be a single value\.$/],
    ["parts: {a: {type: {}}}", /^“parts\.a” has no type\./], ["parts: {a: {type: mast, name: [b]}}", /^“parts\.a\.name” should be a single value\.$/], [`parts: {a: {type: mast, name: ${"x".repeat(81)}}}`, /^“parts\.a\.name” is too long\.$/], ["parts: {a: {type: mast}}\nground: [wet]", /^“ground” should be a single value\.$/],
    ["parts: {a: {type: mast}}\ndetail: {segments: 5}", /^“detail\.segments” should be a whole number from 10 to 200\.$/], ["parts: {a: {type: mast}}\ndetail: {tips: maybe}", /^“detail\.tips” should be true or false\.$/], ["parts: {a: {type: mast}}\nlayout: {a: 5}", /^“layout\.a” should be two numbers\.$/], ["parts: {a: {type: mast, height: 10,5 m}}", /“parts\.a” has “5 m” without a name.*decimals need a point/], ["parts:\n  a:\n\t\ttype: mast", /^Line 3 is indented with a tab\. Use spaces\.$/], ["parts: {a: {type: mast}}\nground: {dielectric: wet, conductivity: 1}", /number/],
    ["parts: {a: {type: mast}}\nground: {dielectric: 1, conductivity: 0}", /“ground\.conductivity” should be a number from 0\.00001 to 10\./], ["parts: {a: {type: mast}}\nground: {dielectric: 13}", /ground\.conductivity/],
  ])("explain what is wrong: %s", (text, why) => {
    expect(() => parseProject(text)).toThrow(ProjectFileError);
    expect(() => parseProject(text)).toThrow(why);
  });
  const read = (parts: string, lines = "", top = "") => { const said: string[] = [], p = parseProject(`${top}parts:\n  Mast: {type: mast, on: ground, height: 10 m}\n  dipole: {type: element, on: Mast at top, fed: center}\n  coax: {type: feedline}\n${parts}\nconnections:\n${lines || "  - coax.antenna to dipole.feedpoint"}`, (note) => said.push(note)); return { p, said, last: p.blocks.at(-1)! }; };
  it("understand other spellings that can only mean one thing", () => {
    const { p, said } = read("  a: {Type: Coil, ON: DIPOLE at 25 %, Set By: Turns and size}\n  b: {type: element, on: mast at the middle, Bend_Length: 1 m, bend: Bent down, orientation: Horizontal, material: aluminium, insulation: House wire, folded: Yes, fed: no, note: borrowed}\n  c: {type: wire, from: mast at bottom, set by: Length and height, fed: centre}\n  d: {type: transformer, ratio: 4}", "  - Coax.antenna to dipole\n  - dipole.feedpoint to coax.antenna");
    expect(said).toEqual([]); expect(p.wires).toEqual([["coax.antenna.pin", "dipole.arm1"], ["coax.antenna.shield", "dipole.arm2"]]);
    expect(p.blocks.slice(3)).toMatchObject([{ type: "load", setBy: "size", mount: { on: "dipole", at: "25 %" } }, { mount: { on: "Mast", at: "center" }, bendLength: "1 m", bend: "down", orientation: "across", material: "aluminum", insulation: "pvc", folded: true, fed: false, note: "borrowed" }, { from: { on: "Mast", at: "base" }, setBy: "length+height", fed: true, feed: "center" }, { ratio: "4:1" }]);
    expect(read("  a: {type: gamma-match, on: dipole}", "  - coax.antenna to a").last).toMatchObject({ type: "gamma" });
    expect(parseProject("bands: 20 m, 40 meters\nparts: {}").bands).toEqual(["20m", "40meters"]); expect(parseProject("Bands: 40\nParts: {}").bands).toEqual(["40"]);
  });
  it.each([
    ["  a: {type: mast, hight: 12 m}", "", "", "This file sets “hight” of a, which isn't known here. It has no effect."], ["", "", "band: 40m\n", "This file has an entry called “band”, which isn't known here. It has no effect."], ["", "", "layout: here\n", "“layout” isn't a list of places in the drawing. It has no effect."], ["", "", "layout: false\n", "“layout” isn't a list of places in the drawing. It has no effect."], ["", "", "detail: {segment: 60}\n", "This file sets “segment” of detail, which isn't known here. It has no effect."],
    ["  a: {type: wire, set by: guesswork}", "", "", "This file sets “set by” of a to “guesswork”, which isn't known here. “Length and slope” is used instead."],
    ["", "  - coax.antenna to dipol.feedpoint", "", "The connection “coax.antenna to dipol.feedpoint” is left out. There is no part called “dipol” in this file."],
    ["", "  - coax.antenna.pin to dipole.arm3", "", "The connection “coax.antenna.pin to dipole.arm3” is left out. “dipole” has the terminals arm1, arm2, end1, and end2."],
    ["", "  - coax.antenna to dipole.end1", "", "The connection “coax.antenna to dipole.end1” is left out. “coax.antenna” has two terminals, and “dipole.end1” is one."],
    ["", "  - coax to dipole", "", "The connection “coax to dipole” is left out. “coax” has the terminals antenna.pin, antenna.shield, radio.pin, and radio.shield."],
    ["", "  - Mast.top to dipole.arm1", "", "The connection “Mast.top to dipole.arm1” is left out. “Mast” has no terminals."],
  ])("say what has no effect: %s%s%s", (parts, lines, top, note) => expect(read(parts, lines, top).said).toEqual([note]));
  it("don't blow up on YAML that refers to itself", () => {
    const bomb = `a: &a [x,x,x,x,x,x,x,x,x]\n${"bcdefghi".split("").map((c, i) => `${c}: &${c} [${Array(9).fill(`*${"abcdefghi"[i]}`).join(",")}]`).join("\n")}\nparts: {m: {type: mast, height: *i}}`;
    expect(() => parseProject(bomb)).toThrow();
  });
  it("still open with the old name of anchor points", () => {
    const p = file("parts: {tree: {type: Tie point, on: ground, height: 7 m}}");
    expect(p.blocks[0].type).toBe("anchor"); expect(serializeProject(p)).toContain("type: anchor point");
  });
  it("are checked against the same rules as a project in memory", () => {
    expect(ProjectSchema.safeParse({ blocks: [{ id: "a", type: "mast" }, { id: "a", type: "mast" }] }).success).toBe(false);
  });
});
