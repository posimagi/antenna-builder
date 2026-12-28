// Runs the real engine. Skipped where NEC-5 isn't installed. Reference values come from earlier runs of the engine by itself.

import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Block, compile, emptyProject, mesh, type Project, swapSides, updateBlock } from "@app/core";
import { Cancelled, EngineError, findNec5, type FrequencyResult, NEC5_RULES, Nec5Engine, writeDeck } from "@app/engines";
import { addPart, bandOf, BANDS, design, groundOf, STARTERS } from "@app/parts";
import { combine, figures, reflection, Simulator, solveFeed, type Update } from "../src/index.ts";

const path = await findNec5();
let engine: Nec5Engine, sim: Simulator, dir: string;

const project = (blocks: Block[], wires: [string, string][], soil: string, band: string): Project => ({ name: "t", blocks, wires, site: { soil }, bands: [band] });
const radio: Block = { id: "radio", type: "radio" };
const never = new AbortController().signal;

/** Equal segments everywhere, as in the runs that the reference values come from. The app's own rules are tested against much finer ones. */
const EQUAL = { ...NEC5_RULES, density: 40, tips: 1, feeds: 1, ends: 1 };
/** Impedance at the radio, at any frequency, with a mesh made for that frequency. */
async function solve(p: Project, f: number, pattern = false, quality: "fine" | "coarse" = "fine", rules = EQUAL, site = p.site) {
  p = { ...p, site };
  const ground = groundOf(p), c = compile(p, { ground, designMHz: f });
  expect(c.issues.filter((i) => i.level === "error")).toEqual([]);
  const m = mesh(c, ground, f, quality, rules);
  let r: FrequencyResult | undefined;
  await engine.run({ mesh: m, frequencies: [f], patterns: pattern ? [f] : [] }, (x) => { r = x; }, never);
  const s = solveFeed(c.parts, c.ports, r!.y, f)!;
  return { ...s, r: r!, c, m, figures: pattern ? figures(combine(r!, s.ports, s.powerIn)!) : null };
}
const close = (z: { re: number; im: number }, re: number, im: number, tol: number) => {
  expect(Math.hypot(z.re - re, z.im - im), `${z.re.toFixed(2)} ${z.im.toFixed(2)}j against ${re} ${im}j`).toBeLessThan(tol);
};
/** A beam on 2 m whose elements cross a boom of wood or metal. `less` shortens them, in meters. */
const beam = (boom: Partial<Block>, bonded: boolean, less: Record<string, number> = {}): Project => {
  const rod = (id: string, at: string, length: number, more: Partial<Block> = {}): Block => ({ id, type: "element", length: `${length - (less[id] ?? 0)} m`, orientation: "across", diameter: "6 mm", material: "aluminum", mount: { on: "boom", at, ...(bonded && !more.fed ? { bonded } : {}) }, ...more });
  return { name: "t", site: { soil: "average" }, bands: ["2m"], wires: [["radio.antenna.pin", "driven.arm1"], ["radio.antenna.shield", "driven.arm2"]], blocks: [
    { id: "mast", type: "mast", height: "10 m", mount: { on: "ground" } }, { id: "boom", type: "boom", length: "1 m", mount: { on: "mast", at: "top" }, ...boom },
    rod("reflector", "0.1 m", 1.01), rod("driven", "0.45 m", 0.96, { fed: true }), rod("director", "0.8 m", 0.9), { id: "radio", type: "radio" }] };
};
/** Whatever is wired to the feedpoint, straight to the radio. */
const direct = (a: string, b: string): [string, string][] => [["radio.antenna.pin", a], ["radio.antenna.shield", b]];

describe.skipIf(!path)("with NEC-5", () => {
  beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), "n5t-")); engine = new Nec5Engine({ path: path!, cacheDir: join(dir, "cache") }); sim = new Simulator(engine); });
  afterAll(async () => { await engine.dispose(); await rm(dir, { recursive: true, force: true }); });

  it("is recognized, with its version", async () => { expect(await engine.detect()).toMatchObject({ ok: true, version: "x13" }); });
  it("says what is wrong with other programs", async () => {
    expect((await new Nec5Engine({ path: process.execPath }).detect()).ok).toBe(false);
    expect((await new Nec5Engine({ path: join(dir, "nothing.exe") }).detect()).problem).toMatch(/no program/);
  });

  const dipole = (soil: string, height = "10 m") => project([
    { id: "m", type: "mast", height, mount: { on: "ground" } },
    { id: "d", type: "element", length: "10.14 m", fed: true, orientation: "across", diameter: "2 mm", material: "perfect", mount: { on: "m" } }, radio,
  ], direct("d.arm1", "d.arm2"), soil, "20m");

  it("matches the free-space dipole", async () => {
    const s = await solve(dipole("free-space"), 14.15, true);
    close(s.z, 68.5, -23.4, 0.4);
    expect(s.figures!.gain).toBeCloseTo(2.13, 1);
    expect(s.figures!.radiated).toBeCloseTo(1, 2);
  });
  it("matches the dipole over average ground, and again from cached ground tables", async () => {
    const a = await solve(dipole("average"), 14.15, true);
    close(a.z, 67.7, -33.7, 0.4);
    expect(a.figures!.gain).toBeCloseTo(7.08, 1);
    const t = performance.now(), b = await solve(dipole("average", "7 m"), 14.15);
    expect(performance.now() - t).toBeLessThan(250);
    expect(b.z.re).toBeGreaterThan(50);
  });

  const vertical = (n: string, soil: string, more: Partial<Block> = {}) => project([
    { id: "v", type: "element", length: "10.134 m", fed: true, orientation: "upright", diameter: "20 mm", material: "perfect", mount: { on: "ground" } },
    { id: "r", type: "radials", count: n, length: "10 m", placement: "buried", diameter: "2 mm", material: "perfect", mount: { on: "v" }, ...more }, radio,
  ], direct("v.base", "r.hub"), soil, "40m");

  it("matches a vertical over perfect ground", async () => {
    const s = await solve(vertical("16", "perfect"), 7.1, true);
    close(s.z, 35.3, -3.2, 0.5);
    expect(s.figures!.gain).toBeCloseTo(5.15, 1);
    expect(s.figures!.radiated).toBeCloseTo(1, 1);
  });
  it.each([["4", 70.31, 7.15, -2.82], ["16", 45.27, 2.57, -0.77], ["60", 35.39, -2.93, 0.11]])("matches %s buried radials, using symmetry", async (n, re, im, gain) => {
    const s = await solve(vertical(n, "average"), 7.1, true);
    expect(s.m.symmetry!.copies).toBe(+n);
    close(s.z, re, im, 1.5);
    expect(Math.abs(s.figures!.gain - gain)).toBeLessThan(0.15);
  });
  it("gets the same answer with and without symmetry, with lossy wire, away from the origin", async () => {
    const p = vertical("8", "average", { material: "steel" }), f = 7.1, ground = groundOf(p), c = compile(p, { ground, designMHz: f }), m = mesh(c, ground, f, "fine", EQUAL);
    const ring = m.wires.slice(0, m.symmetry!.sector), turn = (v: readonly number[], a: number) => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a), v[2]] as const;
    const wires = [...m.wires.slice(m.symmetry!.sector), ...Array.from({ length: 8 }, (_, k) => ring.map((w) => ({ ...w, a: turn(w.a, (k * Math.PI) / 4), b: turn(w.b, (k * Math.PI) / 4) }))).flat()];
    const plain = { ...m, symmetry: null, wires, ports: m.ports.map((q) => ({ ...q, wire: q.wire - ring.length })) };
    let r: FrequencyResult | undefined;
    await engine.run({ mesh: plain, frequencies: [f], patterns: [] }, (x) => { r = x; }, never);
    const moved = updateBlock(p, "v", { mount: { on: "ground", offset: ["30 m", "-12 m", "0 m"] } });
    const s = await solve(moved, f);
    expect(r!.y[0]).toBeCloseTo(s.r.y[0], 5);
    expect(r!.y[1]).toBeCloseTo(s.r.y[1], 5);
  });

  it("takes two sets of four radials on one base for one set of eight", async () => {
    const one = vertical("8", "average"), two = vertical("4", "average"), r = two.blocks.find((b) => b.id === "r")!;
    const both = { ...two, blocks: [...two.blocks, { ...r, id: "s" }], wires: [...two.wires, ["r.hub", "s.hub"] as [string, string]] };
    const a = await solve(one, 7.1, true), b = await solve(both, 7.1, true);
    close(b.z, a.z.re, a.z.im, 0.1);
    expect(b.figures!.gain).toBeCloseTo(a.figures!.gain, 2);
  });

  it("agrees with the engine's own traps", async () => {
    const f = 14.15;
    for (const [uh, pf, re, im] of [[1, 20, 80.74, 98.97], [5, 40, 39.26, -426.53]]) {
      const w = 2 * Math.PI * f * 1e6, q = 50000 / (w * uh * 1e-6); // the experiment put 50 kilohms across the coil
      const p = dipole("free-space");
      p.blocks.push(...["2.535 m", "7.605 m"].map((at, i): Block => ({ id: `t${i}`, type: "load", kind: "trap", inductance: `${uh} uH`, capacitance: `${pf} pF`, q: String(Math.min(q, 5000)), mount: { on: "d", at } })));
      close((await solve(p, f)).z, re, im, im < -400 ? 4 : 1);
    }
  });

  it("agrees with the engine's own phasing lines", async () => {
    const v = (id: string, x: string): Block => ({ id, type: "element", length: "10.134 m", fed: true, orientation: "upright", diameter: "20 mm", material: "perfect", mount: { on: "ground", offset: [x, "0 m", "0 m"] } });
    const r = (id: string, on: string): Block => ({ id, type: "radials", mount: { on } });
    const l = (id: string, length: string): Block => ({ id, type: "feedline", cable: "Lossless 50 ohm", length });
    for (const [a, b, re, im, crossed] of [["8 m", "12 m", 18.67, 5.82], ["5 m", "14.5 m", 14.21, 4.4], ["8 m", "12 m", 66.34, -33.01, true], ["5 m", "14.5 m", 57.05, -20.84, true]] as const) {
      const p = project([v("v1", "0 m"), v("v2", "10 m"), r("r1", "v1"), r("r2", "v2"), l("l1", a), l("l2", b), radio], [
        ["l1.antenna.pin", "v1.base"], ["l1.antenna.shield", "r1.hub"], ["l2.antenna.pin", "v2.base"], ["l2.antenna.shield", "r2.hub"], ["l1.radio", "radio.antenna"], ["l2.radio", "radio.antenna"],
      ], "perfect", "40m");
      close((await solve(crossed ? swapSides(p, "l2.antenna") : p, 7.1)).z, re, im, 0.3);
    }
  });

  // The feed system is solved outside the engine, so these two compare it with the engine's own lines and loads.
  it("agrees with the engine where three conductors meet, and with coax whose outside is part of the antenna", async () => {
    const f = 14.1, p = dipole("average", "5.3 m"); // a quarter wave of coax, which matters most
    p.blocks.push({ id: "coax", type: "feedline", cable: "Lossless 50 ohm", length: "10 m", outside: "include" });
    p.wires = [["coax.antenna.pin", "d.arm1"], ["coax.antenna.shield", "d.arm2"], ["coax.radio", "radio.antenna"]];
    const s = await solve(p, f);
    // The engine alone: the same three wires joined at one point, one source on the first arm. Then remove our 10 m of line.
    expect(s.c.ports).toHaveLength(1);
    const load = s.parts.coax.z!;
    const bare = { ...p, blocks: p.blocks.map((b) => (b.id === "coax" ? { ...b, length: "10 m" } : b)) };
    // An isolating balun leaves the shield unconnected, so that junction has two ports and the shield's own current is free.
    const balun = structuredClone(bare);
    balun.blocks.push({ id: "xf", type: "transformer" });
    balun.wires = [["xf.antenna.pin", "d.arm1"], ["xf.antenna.shield", "d.arm2"], ["xf.radio", "coax.antenna"], ["coax.radio", "radio.antenna"], ["d.arm2", "coax.antenna.shield"]];
    const t = await solve(balun, f);
    close(t.parts.coax.z!, load.re, load.im, 0.05); // joined by hand, it is the same antenna
    balun.wires.pop();
    const u = await solve(balun, f);
    expect(u.c.ports).toHaveLength(2);
    expect(Math.hypot(u.parts.coax.z!.re - load.re, u.parts.coax.z!.im - load.im)).toBeGreaterThan(5); // and now it isn't
    for (const x of [s, u]) for (let r = 0; r < x.r.ports; r++) for (let c = 0; c < x.r.ports; c++) {
      expect(x.r.y[(r * x.r.ports + c) * 2]).toBeCloseTo(x.r.y[(c * x.r.ports + r) * 2], 6);
    }
  });
  it("doesn't connect the coax to the soil it hangs down to", async () => {
    // Ending a wire at exactly z = 0 makes the engine bond it to the soil: 65.5 + j37.9 here instead of 50.9 + j19.9.
    let p = STARTERS.find((s) => s.id === "efhw")!.project;
    p = updateBlock(p, "coax", { outside: "include" });
    p = { ...p, blocks: p.blocks.filter((b) => b.type !== "counterpoise"), wires: [...p.wires.filter((w) => !w.some((t) => t.startsWith("counterpoise"))), ["unun.antenna.shield", "coax.antenna.shield"]] };
    const s = await solve(p, 7.15);
    close(s.z, 50.9, 19.9, 1);
  });
  it("a big choke does what disconnecting the shield does", async () => {
    const f = 14.1, p = dipole("average", "5.3 m"); // a quarter wave of coax, which matters most
    p.blocks.push({ id: "coax", type: "feedline", cable: "Lossless 50 ohm", length: "10 m", outside: "include" }, { id: "k", type: "choke", impedance: "1000000 ohm", mount: { on: "coax", at: "0 m" } });
    p.wires = [["coax.antenna.pin", "d.arm1"], ["coax.antenna.shield", "d.arm2"], ["coax.radio", "radio.antenna"]];
    const choked = await solve(p, f);
    p.blocks = p.blocks.filter((b) => b.id !== "k");
    p.blocks.push({ id: "xf", type: "transformer" });
    p.wires = [["xf.antenna.pin", "d.arm1"], ["xf.antenna.shield", "d.arm2"], ["xf.radio", "coax.antenna"], ["coax.radio", "radio.antenna"]];
    const balun = await solve(p, f);
    close(choked.parts.coax.z!, balun.parts.coax.z!.re, balun.parts.coax.z!.im, 0.5);
  });

  it("detunes insulated wire like the experiment did", async () => {
    const p = updateBlock(dipole("free-space"), "d", { insulation: "pvc" });
    expect((await solve(p, 14.15)).z.im).toBeGreaterThan(0); // bare wire gives -23
  });

  it("gives every starter a sensible answer", async () => {
    for (const s of STARTERS.filter((x) => x.id !== "dish")) { // which no engine calculates
      let last: Update | null = null;
      await sim.solve({ project: s.project, band: s.project.bands[0], quality: "fine" }, (u) => { last = u; }, never);
      const a = (last as Update | null)!.answer!;
      expect(a.points).toHaveLength(21);
      expect(Math.min(...a.points.map((p) => p.swr)), s.id).toBeLessThan(2); // usable without a tuner somewhere in its first band
      expect(a.focus!.currents!.amps.length).toBe(a.segments);
      const { losses, power, figures: f } = a.focus!, watts = (kind: string) => losses.filter((l) => l.kind === kind).reduce((t, l) => t + l.watts, 0);
      expect(losses.reduce((t, l) => t + l.watts, 0) / power, s.id).toBeCloseTo(1, 2);
      expect(watts("radiated") / power, s.id).toBeCloseTo(f.radiated, 6); // one number for it, everywhere
      expect(watts("wire"), s.id).toBeGreaterThan(0); expect(watts("ground"), s.id).toBeGreaterThan(watts("wire")); expect(watts("error"), s.id).toBe(0);
    }
  });
  it("puts every watt somewhere: into the wire in free space, and into the soil only where there is some", async () => {
    const answer = async (p: Project) => { let last: Update | null = null; await sim.solve({ project: p, band: "40m", quality: "fine" }, (u) => { last = u; }, never); return (last as Update | null)!.answer!.focus!; };
    const start = STARTERS.find((s) => s.id === "inverted-v")!.project, share = (f: Awaited<ReturnType<typeof answer>>, kind: string) => (f.losses.find((l) => l.kind === kind)?.watts ?? 0) / f.power;
    for (const material of ["copper", "stainless"]) for (const soil of ["free-space", "perfect"]) {
      const f = await answer({ ...updateBlock(start, start.blocks.find((b) => b.type === "element")!.id, { material }), site: { soil } });
      expect(share(f, "ground")).toBe(0); expect(share(f, "error"), `${material}, ${soil}`).toBeLessThan(0.01); // with nothing else to blame, the wire explains the rest
      expect(share(f, "wire")).toBeGreaterThan(material === "copper" ? 0.015 : 0.1);
    }
  });
  it("counts the wire outside a ring of radials, which NEC-5 would leave out", async () => {
    const start = STARTERS.find((s) => s.id === "remote-tuner")!.project, wire = start.blocks.find((b) => b.type === "wire")!.id;
    const run = async (props: Record<string, unknown>) => {
      const p = updateBlock(start, wire, props), ground = groundOf(p), c = compile(p, { ground, designMHz: 14.175 }), m = mesh(c, ground, 14.35, "fine", engine.rules);
      let r: FrequencyResult | undefined;
      await engine.run({ mesh: m, frequencies: [14.175], patterns: [] }, (x) => { r = x; }, never);
      return { deck: engine.describe({ mesh: m, frequencies: [14.175], patterns: [] }), x: -r!.y[1] / (r!.y[0] ** 2 + r!.y[1] ** 2), m };
    };
    const bare = await run({ material: "perfect" }), pvc = await run({ material: "perfect", insulation: "pvc" });
    expect(bare.deck).toMatch(/^GR 0 4/m); expect(pvc.deck).not.toMatch(/^GR/m); // nothing to lose, and something to lose
    expect(pvc.deck.match(/^GW/gm)!.length).toBe(bare.deck.match(/^GW/gm)!.length + 3 * bare.m.symmetry!.sector);
    expect(pvc.x - bare.x).toBeGreaterThan(60); // the insulation makes the wire longer electrically
  });
  it("makes elements on a metal boom act as if they were shorter, whether they are connected to it or not", async () => {
    const on = (p: Project) => solve(p, 145, true, "fine", NEC5_RULES), wood = await on(beam({}, false));
    for (const [bonded, diameter] of [[true, "25 mm"], [false, "25 mm"], [true, "40 mm"]] as const) {
      const metal = await on(beam({ metal: true, diameter }, bonded)), short = await on(beam({}, false, metal.c.shorter));
      expect(Object.keys(metal.c.shorter)).toHaveLength(3); close(metal.z, short.z.re, short.z.im, 2.5);
      expect(metal.figures!.gain).toBeCloseTo(short.figures!.gain, 0); expect(Math.abs(metal.figures!.frontToBack! - short.figures!.frontToBack!)).toBeLessThan(1.2);
      expect(metal.figures!.frontToBack!).toBeLessThan(wood.figures!.frontToBack! - 2); // so leaving it out would be wrong by more than that
    }
  });
  it("handles a dipole made from parts on every band, from 136 kHz to 250 GHz", async () => {
    for (const b of BANDS) {
      const p = (["mast", "driven", "feedline", "radio"] as const).reduce<Project>((q, x) => addPart(q, x).project, { ...emptyProject(), bands: [b.id], site: { soil: "free-space" } });
      const direct = updateBlock(p, "coax", { length: "0 m" });
      let last: Update | null = null;
      await sim.solve({ project: direct, band: b.id, quality: "fine" }, (u) => { last = u; }, never);
      const { issues, answer } = last as unknown as Update;
      expect(issues, b.id).toEqual([]);
      expect(answer!.points.length, b.id).toBeGreaterThanOrEqual(21);
      expect(Math.min(...answer!.points.map((x) => x.swr)), b.id).toBeLessThan(b.from < 1 ? 1.7 : 1.6);
      expect(answer!.focus!.figures.gain, b.id).toBeGreaterThan(b.from < 1 ? 1 : 1.9); // a kilometer of thin wire has some resistance
    }
  });
  it("finds the values of matching parts", async () => {
    for (const [id, part] of [["gamma-yagi", "gamma"], ["hairpin-yagi", "hairpin"], ["shunt-tower", "gamma"], ["tee-top", "match"]]) {
      const p = STARTERS.find((s) => s.id === id)!.project, b = p.bands[0], f = bandOf(b).from + 0.05;
      const m = (await sim.match(p, part, b, f, never))!;
      expect(m.swr, id).toBeLessThan(1.05); expect(m.before, id).toBeGreaterThan(m.swr);
      const q = m.changes.reduce((x, c) => updateBlock(x, c.block, c.props), p); // what is written down gives what is promised
      expect((await sim.answer({ project: q, band: b, quality: "fine", focus: f }, never))!.focus!.swr, id).toBeCloseTo(m.swr, 2);
    }
  });
  it("matches a ZS6BKW on the bands it is known for", async () => { // published dimensions: 28.4 m of wire, 12.2 m of 400 ohm line
    const p = STARTERS.find((s) => s.id === "doublet")!.project;
    for (const band of ["40m", "20m", "17m", "12m", "10m"]) {
      let last: Update | null = null;
      await sim.solve({ project: p, band, quality: "coarse" }, (u) => { last = u; }, never);
      expect(Math.min(...(last as Update | null)!.answer!.points.map((x) => x.swr)), band).toBeLessThan(1.8);
    }
  });
  it("answers a feed change without running the engine", async () => {
    const p = structuredClone(STARTERS[0].project), q = { project: p, band: "20m", quality: "fine" as const };
    await sim.solve(q, () => {}, never);
    const run = engine.run;
    engine.run = () => { throw new Error("ran"); };
    try {
      const updates: Update[] = [], t = performance.now();
      await sim.solve({ ...q, project: updateBlock(p, "coax", { length: "31 m" }) }, (u) => updates.push(u), never);
      expect(updates).toHaveLength(1);
      expect(updates[0].done).toBe(true);
      expect(performance.now() - t).toBeLessThan(50);
    } finally { engine.run = run; }
  });
  it("shares a running sweep between requests that differ only in the feed", async () => {
    const p = updateBlock(STARTERS[0].project, "mast", { height: "9 m" }), run = engine.run.bind(engine), jobs: number[] = [];
    engine.run = (j, r, s) => { jobs.push(j.frequencies.length); return run(j, r, s); };
    try {
      const first = new AbortController(), q = { band: "20m", quality: "fine" as const };
      const a = sim.solve({ ...q, project: p }, () => {}, first.signal);
      let last: Update | null = null;
      const b = sim.solve({ ...q, project: updateBlock(p, "coax", { length: "5 m" }) }, (u) => { last = u; }, never);
      first.abort();
      await expect(a).rejects.toBeInstanceOf(Cancelled);
      await b;
      expect((last as Update | null)!.answer!.points).toHaveLength(21);
      expect(jobs).toEqual([21]);
    } finally { engine.run = run; }
  });
  it("trims a length for the lowest SWR", async () => {
    const p = updateBlock(STARTERS[0].project, "driven", { length: "11 m" });
    const t = (await sim.trim(p, "driven", "length", "20m", undefined, never))!;
    expect(t.swr).toBeLessThan(t.before);
    expect(parseFloat(t.value)).toBeGreaterThan(9.7);
    expect(parseFloat(t.value)).toBeLessThan(10.5);
    for (const length of ["14 m", "7 m"]) expect(parseFloat((await sim.trim(updateBlock(p, "driven", { length }), "driven", "length", "20m", undefined, never))!.value), length).toBeCloseTo(parseFloat(t.value), 1); // from far away too
  });
  it("trims for exactly the frequency asked for, and shows results there", async () => {
    const p = STARTERS[0].project, at = async (f: number) => (await sim.trim(p, "driven", "length", "20m", f, never))!;
    const cw = await at(14.075), voice = await at(14.25);
    expect(parseFloat(cw.value)).toBeGreaterThan(parseFloat(voice.value) + 0.06); // 1.2% lower in frequency is 1.2% longer
    const a = (await sim.answer({ project: updateBlock(p, "driven", { length: cw.value }), band: "20m", quality: "fine", focus: 14.075 }, never))!;
    expect(a.focus!.f).toBe(14.075); expect(a.focus!.swr).toBeCloseTo(cw.swr, 3);
    expect(a.points).toHaveLength(22); expect(a.points.every((x, i) => !i || x.f > a.points[i - 1].f)).toBe(true);
  });
  it("stops quickly when cancelled", async () => {
    const stop = new AbortController(), t = performance.now();
    const run = sim.solve({ project: updateBlock(STARTERS[2].project, "radials", { count: "120" }), band: "40m", quality: "fine" }, () => {}, stop.signal);
    setTimeout(() => stop.abort(), 100);
    await expect(run).rejects.toBeInstanceOf(Cancelled);
    expect(performance.now() - t).toBeLessThan(1500);
  });

  it("stops a run that takes far too long, and says so", async () => {
    const hasty = new Nec5Engine({ path: path!, cacheDir: join(dir, "cache"), limit: () => 1 });
    await expect(new Simulator(hasty).solve({ project: updateBlock(STARTERS[2].project, "radials", { count: "120" }), band: "40m", quality: "fine" }, () => {}, never)).rejects.toThrow(/still busy after 0 seconds/);
    await hasty.dispose();
  });

  it("stops its runs and cleans up when it is replaced", async () => {
    const mine = await mkdtemp(join(tmpdir(), "n5d-")), old = new Nec5Engine({ path: path!, cacheDir: join(mine, "cache"), tempDir: mine });
    const p = dipole("average"), run = new Simulator(old).solve({ project: p, band: "20m", quality: "fine" }, () => {}, never);
    const end = expect(run).rejects.toBeInstanceOf(Cancelled);
    await new Promise((go) => setTimeout(go, 60));
    await old.dispose(); await end;
    expect((await readdir(mine)).filter((n) => n.startsWith("n5-"))).toEqual([]);
    await rm(mine, { recursive: true, force: true });
  });

  it("saves segments on radials in salt water without changing the answer", async () => {
    const p = updateBlock(STARTERS.find((s) => s.id === "vertical")!.project, "radials", { count: "4" }), ground = groundOf({ ...p, site: { soil: "salt-water" } });
    const c = compile(p, { ground, designMHz: 7.15 }), out: { re: number; im: number }[] = [], sizes: number[] = [];
    for (const reach of [Infinity, NEC5_RULES.reach]) { // short segments all the way, and as the app does it
      const m = mesh(c, ground, 7.3, "fine", { ...NEC5_RULES, reach });
      let r: FrequencyResult | undefined;
      await engine.run({ mesh: m, frequencies: [7.15], patterns: [] }, (x) => { r = x; }, never);
      out.push(solveFeed(c.parts, c.ports, r!.y, 7.15)!.z); sizes.push(m.segments);
    }
    expect(sizes[1]).toBeLessThan(sizes[0] / 3);
    close(out[1], out[0].re, out[0].im, 0.05);
  });

  const loaded = (loads: Partial<Block>[], more: Partial<Block> = {}, band = "40m") => project([
    { id: "m", type: "mast", height: "15 m", mount: { on: "ground" } },
    { id: "d", type: "element", length: "13 m", fed: true, orientation: "across", diameter: "2 mm", material: "copper", mount: { on: "m" }, ...more },
    ...loads.map((l, i): Block => ({ id: `l${i}`, type: "load", mount: { on: "d", at: i ? "9.8 m" : "3.2 m" }, ...l })), radio], direct("d.arm1", "d.arm2"), "free-space", band);
  const twice = (l: Partial<Block>) => [l, { ...l }];

  it("agrees with NEC-2 about linear loading, where NEC-2 is good at it", async () => {
    // NEC-2 with aligned segments and conductors of the same thickness, without losses
    for (const [length, spacing, re, im] of [["1.5 m", "5 cm", 22.3, -412.5], ["3 m", "10 cm", 21, -63.4], ["1.5 m", "20 cm", 22.7, -286.9]] as const) {
      const s = await solve(loaded(twice({ kind: "linear", length, spacing, diameter: "2 mm" })), 7.15, false, "fine", NEC5_RULES);
      close(s.z, re + 1.5, im, 8);
    }
  });

  it("finds the coils, the turns, and the folded wires that a short dipole needs", async () => {
    for (const l of [{ kind: "coil", inductance: "3 uH" }, { kind: "coil", setBy: "size", turns: "9", coilDiameter: "50 mm", coilLength: "80 mm", coilWire: "#14" }, { kind: "linear", length: "1 m", spacing: "10 cm", diameter: "2 mm" }]) {
      const p = loaded(twice(l), { diameter: "25 mm" }), m = (await sim.match(p, "l0", "40m", 7.15, never))!;
      expect(m.changes.map((c) => c.block)).toEqual(["l0", "l1"]); expect(m.changes[1].props).toEqual(m.changes[0].props); // both sides together
      expect(Object.keys(m.changes[0].props)).toEqual([l.setBy ? "turns" : l.kind === "coil" ? "inductance" : "length"]);
      expect(m.swr).toBeLessThan(1.8); expect(m.before).toBeGreaterThan(20);
      const s = await solve(m.changes.reduce((q, c) => updateBlock(q, c.block, c.props), p), 7.15, false, "fine", NEC5_RULES);
      expect(Math.abs(s.z.im), JSON.stringify(m.changes)).toBeLessThan(3); // resonant
    }
    const uneven = loaded([{ kind: "coil", inductance: "3 uH" }, { kind: "coil", inductance: "8 uH" }]);
    expect((await sim.match(uneven, "l0", "40m", 7.15, never))!.changes.map((c) => c.block)).toEqual(["l0"]); // not a pair
  });

  it("makes a loaded reflector resonant, and a trap for a frequency", async () => {
    const beam = loaded(twice({ kind: "coil", inductance: "3 uH" }), { fed: false, diameter: "25 mm" });
    beam.blocks.push({ id: "e", type: "element", length: "20 m", fed: true, orientation: "across", diameter: "25 mm", mount: { on: "ground", offset: ["6 m", "0 m", "15 m"] } }); beam.wires = direct("e.arm1", "e.arm2");
    const m = (await sim.match(beam, "l0", "40m", 7.15, never))!, l = parseFloat(m.changes[0].props.inductance);
    expect(m.resonant).toBe(true); expect(m.changes).toHaveLength(2);
    // Alone, the same dipole needs about the same coils.
    expect(l).toBeGreaterThan(7.5); expect(l).toBeLessThan(10);
    const trap = (await sim.match(loaded(twice({ kind: "trap", inductance: "5 uH", capacitance: "10 pF" })), "l0", "20m", 14.1, never))!;
    expect(trap.changes[0].props.capacitance).toBe("25.5 pF"); expect(trap.changes).toHaveLength(2);
    // Folded wire on a reflector has no resonance that the circuit can show, and the SWR would say nothing about it.
    const fold = beam.blocks.map((b) => (b.type === "load" ? { ...b, kind: "linear", length: "1 m" } : b));
    expect(await sim.match({ ...beam, blocks: fold }, "l0", "40m", 7.15, never)).toBeNull();
    expect(await sim.match(loaded([{ kind: "resistor", resistance: "100 ohm" }]), "l0", "40m", 7.15, never)).toBeNull();
  });

  it("finds the ratio of a transformer", async () => {
    const p = structuredClone(STARTERS.find((s) => s.id === "folded")!.project), balun = p.blocks.find((b) => b.type === "transformer")!.id, m = (await sim.match(updateBlock(p, balun, { ratio: "1:1" }), balun, "40m", 7.15, never))!;
    expect(["6:1", "9:1"]).toContain(m.changes[0].props.ratio); expect(m.swr).toBeLessThan(2); expect(m.before).toBeGreaterThan(4);
    expect((await sim.match(updateBlock(p, balun, m.changes[0].props), balun, "40m", 7.15, never))!.changes).toEqual([]);
  });

  it("loads a short vertical at its base", async () => {
    const short = (more: Block[] = []) => project([
      { id: "v", type: "element", fed: true, feed: "base", orientation: "upright", length: "5 m", diameter: "25 mm", mount: { on: "ground" } },
      { id: "r", type: "radials", count: "16", length: "10 m", mount: { on: "v", at: "base" } }, ...more, radio,
    ], direct("v.base", "r.hub"), "average", "40m");
    const bare = await solve(short(), 7.15);
    for (const at of ["base", "0 m", "start"]) { // a coil right at the feedpoint just adds its own impedance
      const coil = await solve(short([{ id: "coil", type: "load", kind: "coil", inductance: "5 uH", q: "200", mount: { on: "v", at } }]), 7.15), x = 2 * Math.PI * 7.15 * 5;
      close(coil.z, bare.z.re + x / 200, bare.z.im + x, 0.01);
    }
    const higher = await solve(short([{ id: "coil", type: "load", kind: "coil", inductance: "5 uH", q: "200", mount: { on: "v", at: "2.5 m" } }]), 7.15);
    expect(higher.z.im).toBeGreaterThan(bare.z.im + 50); // still helps, but less
    expect(higher.z.im).toBeLessThan(bare.z.im + 220);
    expect(higher.z.re).toBeGreaterThan(bare.z.re + 1); // more current higher up
  });

  it("gets with short segments at the tips what takes many times more without", async () => {
    const rod = updateBlock(dipole("free-space"), "d", { length: "0.95 m", diameter: "6 mm" }), tube = updateBlock(dipole("average"), "d", { diameter: "25 mm" });
    const beam = structuredClone(STARTERS.find((s) => s.id === "yagi-2m")!.project), raised = structuredClone(STARTERS.find((s) => s.id === "ground-plane")!.project);
    for (const [name, p, f] of [["wire", dipole("free-space"), 14.15], ["rod", rod, 146], ["tube over ground", tube, 14.15], ["2 m Yagi", beam, 146], ["ground plane", raised, 14.175], ["end-fed", structuredClone(STARTERS.find((s) => s.id === "efhw")!.project), 7.15]] as const) {
      const best = await solve(p, f, false, "fine", { ...EQUAL, density: 320 }), ours = await solve(p, f, false, "fine", NEC5_RULES), before = await solve(p, f);
      const off = (s: typeof best) => { const a = reflection(s.z, 50), b = reflection(best.z, 50); return Math.hypot(a.re - b.re, a.im - b.im); };
      expect(off(ours), name).toBeLessThan(0.02); // the app warns when half the detail changes it by 0.1
      expect(off(ours), `${name}, against equal segments`).toBeLessThan(off(before) / 2.5);
      expect(ours.m.segments).toBeLessThan(best.m.segments / 4);
    }
  });
  it("runs again when only the way an element crosses a metal boom changes", async () => {
    const beam = STARTERS.find((s) => s.id === "gamma-yagi-2m")!.project, both = (values: Record<string, string>) => ["reflector", "director"].reduce((q, id) => updateBlock(q, id, values), beam);
    const loose = { ...beam, blocks: beam.blocks.map((b) => (["reflector", "director"].includes(b.id) ? { ...b, mount: { ...b.mount!, bonded: false } } : b)) };
    const swr = async (q: Project) => (await sim.answer({ project: q, band: "2m", quality: "fine" }, never))!.focus!.swr, seen = [await swr(beam), await swr(both({ crosses: "top" })), await swr(both({ crosses: "top", gap: "20 mm" })), await swr(loose), await swr(updateBlock(loose, "boom", { wall: "6 mm" }))];
    expect(new Set(seen.map((x) => x.toFixed(3))).size, seen.join(" ")).toBe(5); expect(await swr(beam)).toBe(seen[0]);
  });
  it("warns of a cable that is used above its highest frequency", () => {
    const p = design(STARTERS.find((s) => s.id === "dipole")!, ["3cm"]), found = (q: Project, band = "3cm") => sim.prepare(q, band, "fine").issues.find((i) => i.code === "cable-too-thick");
    expect(found(p)).toBeUndefined(); const heliax = updateBlock(p, "coax", { cable: "LDF4-50A" }), i = found(heliax)!;
    expect(i).toMatchObject({ level: "warn", block: "coax", prop: "cable" }); expect(i.message).toBe("Coax can't be used on 3 cm. LDF4-50A works up to 8.8 GHz.");
    expect(i.fixes.map((x) => x.label)).toEqual(["Use LMR-400"]); expect(found(i.fixes[0].apply(heliax))).toBeUndefined();
    expect(found({ ...heliax, bands: ["3cm", "5cm"] }, "5cm")).toBeUndefined(); // each band by itself
    expect(found(updateBlock(p, "coax", { cable: "LMR-600" }))?.message).toBe("Coax can't be used on all of 3 cm. LMR-600 works up to 10.3 GHz.");
    for (const band of BANDS) expect(found(design(STARTERS.find((s) => s.id === "dipole")!, [band.id]), band.id), band.id).toBeUndefined();
  });
  it("lets a project and a part decide on their segments", async () => {
    const p = STARTERS[0].project, count = async (q: Project) => (await sim.answer({ project: q, band: "20m", quality: "fine" }, never))!.segments;
    const usual = await count(p), plain = await count({ ...p, detail: { tips: false } }), many = await count({ ...p, detail: { segments: 100, tips: false } });
    expect(usual).toBeGreaterThan(plain); expect(many).toBeGreaterThan(plain + 40); // 50 more on the wire, and the same few at the feedpoint
    expect(await count(updateBlock(p, "driven", { segments: "30" }))).toBe(30);
  });
  it("doesn't call an answer stable because one segment can't be halved", async () => {
    // One or two segments give SWR 9.4 instead of 1.43 here, and half of that gives the same two segments.
    const p = STARTERS[0].project, ask = async (segments: string) => (await sim.stability(updateBlock(p, "driven", { segments }), "20m", undefined, never))!;
    for (const n of ["1", "2"]) expect(await ask(n), n).toMatchObject({ stable: false, reason: expect.stringMatching(/half the usual detail gives SWR 1\.4\d instead of 9.*may be too low/) });
    expect((await ask("60")).stable).toBe(true);
    expect((await ask("")).reason).toContain("with half the detail");
  });

  it("shows what was measured with a few radials on the ground: shorter ones work better", async () => {
    // R. Severns, N6LF, QEX January/February 2009, table 2 and figure 1: four insulated #18 radials, 34 ft vertical of 1 inch tube, 7.2 MHz, measured soil.
    // Shortening from 33 to 21 ft took the feedpoint from 135 + j28 to 60 + j22 ohms, and gained about 2.8 dB. Radials 1 cm up show none of that.
    const at = (length: string) => solve(project([
      { id: "v", type: "element", orientation: "upright", fed: true, length: "34 ft", diameter: "1 in", mount: { on: "ground" } },
      { id: "r", type: "radials", count: "4", length, placement: "surface", diameter: "#18", insulation: "thin", mount: { on: "v", at: "base" } }, radio,
    ], [["v.base", "radio.antenna.pin"], ["r.hub", "radio.antenna.shield"]], "average", "40m"), 7.2, true, "fine", NEC5_RULES, { soil: "custom", sigma: 0.015, er: 30 });
    const long = await at("33 ft"), short = await at("21 ft");
    expect(long.z.re).toBeGreaterThan(80); expect(long.z.re).toBeLessThan(160); close(short.z, 60, 22, 35);
    expect(short.figures!.gain - long.figures!.gain).toBeGreaterThan(1.2); expect(short.figures!.gain - long.figures!.gain).toBeLessThan(4);
  });

  it("settles for thick tubes", async () => { // 0.94 m of 25 mm tube: 70 - j8 when converged
    const p = dipole("free-space"), q = updateBlock(p, "d", { length: "0.94 m", diameter: "25 mm" });
    close((await solve(q, 146)).z, 70, -8, 4);
  });

  describe("bad models", () => {
    const base = () => { const p = dipole("free-space"), g = groundOf(p), c = compile(p, { ground: g, designMHz: 14.15 }); return mesh(c, g, bandOf("20m").to, "fine", NEC5_RULES); };
    const attempt = (m: ReturnType<typeof base>) => engine.run({ mesh: m, frequencies: [14.15], patterns: [] }, () => {}, never);
    it("reports overlapping wires", async () => { const m = base(); m.wires.push({ ...m.wires[0] }); await expect(attempt(m)).rejects.toThrow(/on top of each other/); });
    it("reports a source at an open end", async () => { const m = base(); m.ports[0] = { wire: 0, end: 0 }; await expect(attempt(m)).rejects.toThrow(/open end/); });
    it("reports a wire without length", async () => { const m = base(); m.wires.push({ ...m.wires[0], b: m.wires[0].a }); await expect(attempt(m)).rejects.toThrow(/no length/); });
    it("keeps the engine's own words", async () => {
      const m = base(); m.ports[0] = { wire: 0, end: 0 };
      await expect(attempt(m)).rejects.toSatisfy((e) => e instanceof EngineError && /ERROR/.test(e.raw));
    });
    it("doesn't mistake no output for success", async () => { const m = base(); m.ports = []; await expect(attempt(m).then(() => "ok")).resolves.toBe("ok"); expect(writeDeck(m, [{ f: 14, pattern: false }])).not.toContain("EX"); });
  });
});
