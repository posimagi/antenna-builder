import { describe, expect, it } from "vitest";
import { type Block, compile, evaluate, parseProject, type Project, updateBlock } from "@app/core";
import { addPart, bandOf, BANDS, designMHz, duplicatePart, frequencyIn, groundOf, middleOf, sectionsOf, settle, STARTERS } from "../src/index.ts";

const starter = (id: string) => structuredClone(STARTERS.find((s) => s.id === id)!.project);
const look = (p: Project) => compile(p, { ground: groundOf(p), designMHz: designMHz(p) });
const errors = (p: Project) => look(p).issues.filter((i) => i.level === "error").map((i) => i.code);
const len = (b: Block) => evaluate(String(b.length), "length");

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
  const file = (block: object) => parseProject(JSON.stringify({ format: 1, blocks: [{ id: "wire", type: "element", length: "10 m", ...block }] }));
  it("replaces settings it doesn't know, and says so", () => {
    const { project, notes } = settle(file({ material: "aluminum-6061", insulation: "XLPE", droop: { deg: 3 }, fed: "yes" }));
    expect(notes).toHaveLength(4);
    expect(notes.join(" ")).toContain("aluminum-6061");
    for (const key of ["material", "insulation", "droop", "fed"]) expect(project.blocks[0][key]).toBeUndefined();
  });
  it("leaves good files alone", () => {
    for (const s of STARTERS) expect(settle(s.project)).toEqual({ project: s.project, notes: [] });
    expect(settle(file({ material: "steel", diameter: "#12", feed: 3 })).notes).toEqual([]);
  });
});

describe("duplicating", () => {
  it("never lands on the original", () => {
    for (const s of STARTERS) for (const b of s.project.blocks) {
      const p = starter(s.id), r = duplicatePart(p, b.id);
      const mine = errors(r.project).filter((c) => !["open-terminal", "two-transmitters"].includes(c));
      expect(mine, `${s.id}: ${b.id}`).toEqual([]);
    }
  });
  it("puts a second coil on the other side", () => {
    const base = updateBlock(starter("dipole"), "none", {}), host = base.blocks.find((b) => b.type === "element")!;
    const one = addPart(base, "coil", { target: { on: host.id, at: "25%" } }), two = duplicatePart(one.project, one.id), c = look(two.project);
    expect(c.along[one.id] + c.along[two.id]).toBeCloseTo(c.values[`${host.id}.length`], 1);
  });
  it("keeps a long name within what a file may hold", () => {
    const p = starter("dipole"), id = p.blocks[0].id, r = duplicatePart(updateBlock(p, id, { name: "x".repeat(80) }), id);
    expect(() => parseProject(JSON.stringify(r.project))).not.toThrow();
  });
});

describe("adding", () => {
  it("sizes an element dropped on a boom by its place, in any unit", () => {
    const p = starter("yagi"), boom = p.blocks.find((b) => b.type === "boom")!, driven = len(p.blocks.find((b) => b.fed === true)!);
    const at = (place: string) => { const r = addPart(p, "parasitic", { target: { on: boom.id, at: place } }); return len(r.project.blocks.find((b) => b.id === r.id)!); };
    expect(at("6 in")).toBeGreaterThan(driven);
    expect(at("5 m")).toBeLessThan(driven);
  });
  it("uses wire for an element dropped on a mast, even with a boom around", () => {
    const p = starter("yagi"), mast = p.blocks.find((b) => b.type === "mast")!, r = addPart(p, "driven", { target: { on: mast.id, at: "5 m" } });
    expect(r.project.blocks.find((b) => b.id === r.id)).toMatchObject({ diameter: "#14", material: "copper" });
  });
});
