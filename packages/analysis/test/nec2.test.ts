// Runs NEC-2 from the development package, so this works everywhere, on GitHub too. The numbers to compare with are NEC-5's.

import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Block, compile, connect, liftRadialsFix, mesh, removeLine, parseProject, type Project, updateBlock, withDetail } from "@app/core";
import { Cancelled, EngineError, type FrequencyResult, gridFor, isNec2, NEC2_FILES, NEC2_RULES, Nec2Engine, plan } from "@app/engines";
import { addPart, bandOf, design, DESIGNS, designMHz, groundOf, middleOf, STARTERS } from "@app/parts";
import { combine, figures, Simulator, solveFeed, type Update } from "../src/index.ts";

const files = join(dirname(fileURLToPath(import.meta.url)), "../../../node_modules/nec2c-wasm/prebuilts"), path = join(files, "nec2c.wasm");
const never = new AbortController().signal, starter = (id: string) => structuredClone(STARTERS.find((s) => s.id === id)!.project);
let engine: Nec2Engine, dir: string;
beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), "n2t-")); engine = new Nec2Engine({ path }); });
afterAll(async () => { await engine.dispose(); await rm(dir, { recursive: true, force: true }); });

function prepare(p: Project, band: string) {
  const ground = groundOf(p), c = compile(p, { ground, designMHz: designMHz(p) });
  return { c, ground, m: mesh(c, ground, bandOf(band).to, "fine", withDetail(NEC2_RULES)) };
}
async function solve(p: Project, band = p.bands[0]) {
  const { c, ground, m } = prepare(p, band), f = middleOf(bandOf(band));
  let r: FrequencyResult | undefined;
  await engine.run({ mesh: m, frequencies: [f], patterns: [f] }, (x) => { r = x; }, never);
  const s = solveFeed(c.parts, c.ports, r!.y, f)!, d = r!.y[0] ** 2 + r!.y[1] ** 2;
  return { c, m, r: r!, issues: engine.review(c, m, ground, f), z: { re: r!.y[0] / d, im: -r!.y[1] / d }, figures: figures(combine(r!, s.ports, s.powerIn)!) };
}

/** A beam on 2 m whose elements cross a boom of wood or metal. `less` shortens them, in meters. */
const beam = (boom: Partial<Block>, bonded: boolean, less: Record<string, number> = {}): Project => {
  const rod = (id: string, at: string, length: number, more: Partial<Block> = {}): Block => ({ id, type: "element", length: `${length - (less[id] ?? 0)} m`, orientation: "across", diameter: "6 mm", material: "aluminum", mount: { on: "boom", at, ...(bonded && !more.fed ? { bonded } : {}) }, ...more });
  return { name: "t", site: { soil: "average" }, bands: ["2m"], wires: [["radio.antenna.pin", "driven.arm1"], ["radio.antenna.shield", "driven.arm2"]], blocks: [
    { id: "mast", type: "mast", height: "10 m", mount: { on: "ground" } }, { id: "boom", type: "boom", length: "1 m", mount: { on: "mast", at: "top" }, ...boom },
    rod("reflector", "0.1 m", 1.01), rod("driven", "0.45 m", 0.96, { fed: true }), rod("director", "0.8 m", 0.9), { id: "radio", type: "radio" }] };
};

describe("NEC-2", () => {
  it("is recognized, and refuses files that were changed or are missing", async () => {
    expect(await engine.detect()).toMatchObject({ ok: true, id: "nec2", name: "NEC-2" });
    const other = join(dir, "changed"); await mkdir(other);
    for (const { name } of NEC2_FILES) await cp(join(files, name), join(other, name));
    await writeFile(join(other, "nec2c.mjs"), `${await readFile(join(files, "nec2c.mjs"), "utf8")}\n`);
    expect((await new Nec2Engine({ path: join(other, "nec2c.wasm") }).detect()).problem).toBe("The file nec2c.mjs, which comes with the app, is damaged. Install the app again.");
    expect((await new Nec2Engine({ path: join(dir, "nothing", "nec2c.wasm") }).detect()).problem).toMatch(/nec2c.mjs, .* is missing/);
    expect([isNec2(path), isNec2("C:\\NEC5\\NEC5CL_x13.exe")]).toEqual([true, false]);
  });

  it.each([
    ["dipole", "20m", 72, -14, 3], ["yagi", "20m", 50, 1, 3], ["hairpin-yagi", "20m", 26, -25, 3], ["moxon", "10m", 75, 16, 3], ["inverted-v", "40m", 59, 5, 3],
    ["off-center", "40m", 123, 55, 6], ["delta", "40m", 125, -12, 8], ["folded", "40m", 361, 68, 20], ["efhw", "20m", 854, 365, 20], ["efhw", "10m", 505, 464, 15],
  ])("comes close to NEC-5 for the starter %s on %s", async (id, band, re, im, tol) => {
    const { z } = await solve(starter(id), band);
    expect(Math.hypot(z.re - re, z.im - im), `${z.re.toFixed(1)} ${z.im.toFixed(1)}j`).toBeLessThan(tol);
  });

  it("gets wires right that are longer than a wavelength and near the ground", async () => {
    // nec2c 1.3.2 says 85 + j840 here. NEC-5's answer is 82 - j60.
    const p = updateBlock(design(DESIGNS.find((d) => d.id === "dipole")!, ["160m"]), "driven", { length: "230.6 m" }), { z } = await solve(p);
    expect(Math.hypot(z.re - 82, z.im + 60), `${z.re.toFixed(1)} ${z.im.toFixed(1)}j`).toBeLessThan(6);
  });

  it("gets short segments where a long wire is fed at its end, with any number of wires there, but not for the arms of dipoles", () => {
    // With a second wire beside it, an end-fed wire is 1.10 from NEC-5 in reflection without them, and 0.25 with them. A fan dipole is 0.036 from it without them, and 0.049 with them.
    const made = (id: string, ...bands: string[]) => design(DESIGNS.find((d) => d.id === id)!, bands), long = made("efhw", "40m");
    const more = (p: Project, band: string) => { const { c, ground, m } = prepare(p, band); return m.segments > mesh(c, ground, bandOf(band).to, "fine", { ...NEC2_RULES, ends: 1 }).segments; };
    expect([more(long, "40m"), more(addPart(long, "wire").project, "40m")]).toEqual([true, true]);
    expect(["40m", "20m", "15m"].map((band) => more(made("fan", "40m", "20m", "15m"), band))).toEqual([false, false, false]);
  });

  it("gives the gain and the power balance that theory asks for", async () => {
    const p = { ...starter("dipole"), site: { soil: "free-space" } };
    const wire = p.blocks.find((b) => b.type === "element")!.id;
    p.blocks = p.blocks.filter((b) => b.type !== "feedline").map((b) => (b.id === wire ? { ...b, material: "perfect" } : b));
    p.wires = [["radio.antenna.pin", `${wire}.arm1`], ["radio.antenna.shield", `${wire}.arm2`]]; // no coax, so no loss
    const s = await solve(p);
    expect(s.figures.gain).toBeCloseTo(2.13, 1); expect(s.figures.radiated).toBeCloseTo(1, 2);
  });

  it("puts currents on the wires they belong to, also where a wire was laid across the feedpoint", async () => {
    const { m, r } = await solve(starter("dipole")), p = plan(m);
    expect(p.wires.length).toBe(m.wires.length + 1); expect(r.currents!.length).toBe(m.segments * 2);
    const size = Array.from({ length: m.segments }, (_, i) => Math.hypot(r.currents![i * 2], r.currents![i * 2 + 1])), port = Math.hypot(r.y[0], r.y[1]);
    expect(Math.max(...size)).toBeGreaterThan(port * 0.97); expect(Math.max(...size)).toBeLessThan(port * 1.03);
    let at = 0;
    for (const w of m.wires) { // strongest at the feedpoint, weakest at the open end
      const own = size.slice(at, at += w.segments), q = m.ports[0], from = Math.hypot(...w.a.map((v, i) => v - (q.end ? m.wires[q.wire].b : m.wires[q.wire].a)[i])) < 1e-6;
      expect(from ? own[0] : own.at(-1)!).toBe(Math.max(...own)); expect(from ? own.at(-1)! : own[0]).toBeLessThan(port * 0.15);
    }
  });

  it("makes elements on a metal boom act as if they were shorter", async () => {
    const metal = beam({ metal: true, diameter: "25 mm" }, true), a = await solve(metal), b = await solve(beam({}, false, a.c.shorter)), wood = await solve(beam({}, false));
    expect(Math.hypot(a.z.re - b.z.re, a.z.im - b.z.im)).toBeLessThan(2.5); expect(Math.abs(a.figures.frontToBack! - b.figures.frontToBack!)).toBeLessThan(1.2); expect(a.figures.frontToBack!).toBeLessThan(wood.figures.frontToBack! - 3);
    // The segment across the feedpoint gets what the boom takes from both sides of it.
    const all = plan(a.m).wires, sum = (list: typeof all) => list.flatMap((w) => w.boom ?? []).reduce((t, x) => t + x.henries, 0), own = all.filter((w) => w.block === "driven");
    expect(own.filter((w) => w.boom?.length)).toEqual([own.at(-1)]); expect(own.at(-1)!.segments).toBe(1); expect(sum(all)).toBeCloseTo(sum(a.m.wires), 15);
  });
  it("refuses buried radials, and the offered fix brings a result", async () => {
    const p = starter("vertical"), a = prepare(p, "40m");
    expect(engine.review(a.c, a.m, a.ground, 7.15)).toContainEqual(expect.objectContaining({ level: "error", code: "engine-buried", block: "radials" }));
    const lifted = liftRadialsFix("radials", p).apply(p), s = await solve(lifted);
    expect(s.c.issues.filter((i) => i.level === "error")).toEqual([]); expect(s.issues.filter((i) => i.level === "error")).toEqual([]);
    expect(lifted.blocks.find((b) => b.id === "radials")).toMatchObject({ placement: "raised" });
    expect(s.z.re).toBeGreaterThan(25); expect(s.z.re).toBeLessThan(60);
  });

  it("warns about radials on the ground, thin wire on thick tubing, and every gamma match", async () => {
    const p = starter("vertical"), lying = { ...p, blocks: p.blocks.map((b) => (b.id === "radials" ? { ...b, placement: "surface" } : b)) };
    const codes = (q: Project, band: string) => { const x = prepare(q, band); return engine.review(x.c, x.m, x.ground, middleOf(bandOf(band))).filter((i) => i.level === "warn").map((i) => i.code); };
    const folded = { ...starter("dipole"), blocks: [...starter("dipole").blocks, { id: "fold", type: "load" as const, kind: "linear", length: "1 m", mount: { on: "driven", at: "2 m" } }] };
    expect(codes(folded, "20m")).toContain("engine-fold");
    expect(codes(lying, "40m")).toContain("engine-lying"); expect(codes(starter("gamma-yagi"), "20m")).toEqual(["engine-rod"]); expect(codes(starter("yagi"), "20m")).toEqual([]);
    const made = (id: string, band: string) => codes(design(DESIGNS.find((d) => d.id === id)!, [band]), band);
    expect(made("gamma-yagi", "160m")).toEqual(["engine-rod"]); expect(made("ground-plane", "20m")).toEqual(["engine-thick"]); // rod and element are nearly as thick on 160 m
  });

  it("says how far off it can be where thin wire meets thick tubing", () => {
    // Each of these is measured, with NEC-5 beside it.
    const says = (p: Project, band = p.bands[0]) => { const x = prepare(p, band); expect(x.c.issues.filter((i) => i.level === "error")).toEqual([]); return engine.review(x.c, x.m, x.ground, middleOf(bandOf(band))).map((i) => i.message).join(" "); };
    const plane = { ...design(DESIGNS.find((d) => d.id === "ground-plane")!, ["40m"]), bands: ["40m", "20m"] };
    expect(says(plane)).toContain("about 0.5 dB off"); expect(says(plane)).not.toContain("far off"); expect(says(plane, "20m")).toContain("SWR and gain can both be far off."); expect(says(plane, "20m")).not.toContain("0.5 dB");
    const feed = "  coax: {type: feedline, cable: RG-213, length: 20 m}\n  radio: {type: radio}\nconnections:\n  - coax.radio to radio.antenna\n";
    const yagi = (rest: string) => parseProject(`name: a\nbands: [20m]\nparts:\n  mast: {type: mast, on: ground, height: 15 m}\n  boom: {type: boom, on: mast at top, length: 5 m, metal: true, diameter: 60 mm}\n  driven: {type: element, on: boom at 2 m, orientation: across, length: 10.1 m, fed: center, diameter: 12 mm}\n  director: {type: element, on: "boom at 5 m, bonded", orientation: across, length: 9.6 m, diameter: 12 mm}\n${rest}${feed}  - coax.antenna.pin to driven.arm1\n  - coax.antenna.shield to driven.arm2\n`);
    const mild = design(DESIGNS.find((d) => d.id === "ground-plane")!, ["2m"]); expect(says({ ...mild, blocks: mild.blocks.map((b) => (b.id === "vertical" ? { ...b, diameter: "4 mm" } : b)) })).toContain("where different diameters meet, as at Radials and Vertical.");
    expect(says(yagi(""))).toBe(""); // no current flows from the middle of an element into the boom
    const tower = (to: string) => parseProject(`name: b\nbands: [80m]\nparts:\n  tower: {type: element, name: Tower, orientation: vertical, on: ground, up: 0.1 m, length: 18 m, diameter: 250 mm}\n  radials: {type: radials, on: ground, up: 0.1 m, count: 8, length: 20 m, placement: raised, diameter: 2 mm}\n  post: {type: anchor point, on: ground, north: 0.8 m, height: 0.3 m}\n  shunt: {type: wire, from: tower at 0 m, via: [post at top], to: "${to}", diameter: 2 mm}\n${feed}  - radials.hub to tower.base\n  - coax.antenna.pin to shunt.near\n  - coax.antenna.shield to radials.hub\n`);
    for (const to of ["tower at 9 m, bonded", "tower at top, bonded"]) expect(says(tower(to))).toContain("as at Wire and Tower. SWR and gain can both be far off.");
  });

  it("says so where a metal mast carries current into the soil, and only there", async () => {
    // For these end-fed wires, NEC-2 is 0.13 to 0.26 away from NEC-5 in reflection with a metal mast on soil. Lifted by 5 cm, on salt water, or under a balanced antenna, both agree.
    const says = async (id: string, block: string, set: Record<string, unknown>, soil = "average") => {
      const p = design(DESIGNS.find((d) => d.id === id)!, ["20m"]), sim = new Simulator(engine); let last: Update | undefined;
      await sim.solve({ project: { ...updateBlock(p, block, set), site: { ...p.site, soil } }, band: "20m", quality: "fine" }, (u) => { last = u; }, never);
      return last!.issues.filter((i) => i.code === "engine-soil-current").map((i) => i.message);
    };
    const warning = ["NEC-2 isn't exact where current flows from a metal mast into the soil. With Near support, SWR and gain can both be far off."];
    expect(await says("efhw", "near", { metal: true, height: "5 m" })).toEqual(warning); expect(await says("efhw", "near", { metal: true, height: "5 m" }, "very-poor")).toEqual(warning);
    expect(await says("efhw", "near", { height: "5 m" })).toEqual([]); expect(await says("efhw", "near", { metal: true, height: "5 m" }, "salt-water")).toEqual([]);
    expect(await says("efhw", "near", { metal: true, height: "4.95 m", mount: { on: "ground", offset: ["0 m", "0 m", "5 cm"] } })).toEqual([]);
    for (const [id, mast] of [["dipole", "mast"], ["yagi", "mast"], ["doublet", "mast"], ["delta", "apex"]]) expect(await says(id, mast, { metal: true, height: "5 m" }), id).toEqual([]);
  });

  it("calculates right after a job was canceled, even if its answer was already on the way", async () => {
    const { m } = prepare(starter("dipole"), "20m"), all = Array.from({ length: 21 }, (_, i) => 14 + i * 0.0175);
    for (let k = 0; k < 20; k++) {
      const stop = new AbortController(), job = expect(engine.run({ mesh: m, frequencies: all, patterns: [] }, () => {}, stop.signal)).rejects.toBeInstanceOf(Cancelled);
      await new Promise((done) => setTimeout(done, k));
      const until = performance.now() + 60; while (performance.now() < until); // busy, so that nothing arrives before the job is canceled
      stop.abort();
      const seen: number[] = []; await engine.run({ mesh: m, frequencies: all, patterns: [] }, (r) => { seen.push(r.f); }, never); // more than there are workers, so that some have to wait
      expect(seen).toHaveLength(21); await job;
    }
  }, 60_000);

  it("answers a whole band through the simulator, and stops when it is told to", async () => {
    const sim = new Simulator(engine), seen: Update[] = [];
    await sim.solve({ project: starter("yagi"), band: "20m", quality: "fine" }, (u) => seen.push(u), never);
    const { answer, done } = seen.at(-1)!; expect(seen[0]).toEqual({ issues: seen.at(-1)!.issues, answer: null, done: false }); // before the engine starts
    expect(done).toBe(true); expect(answer!.focus!.figures.gain).toBeCloseTo(11.3, 0);
    const stop = new AbortController(), m = prepare(starter("off-center"), "10m").m, t0 = performance.now(), run = engine.run({ mesh: m, frequencies: [28.1, 28.2, 28.3, 28.4, 28.5, 28.6, 28.7, 28.8, 28.9, 29], patterns: [28.1] }, () => {}, stop.signal);
    setTimeout(() => stop.abort(), 30);
    await expect(run).rejects.toBeInstanceOf(Cancelled); expect(performance.now() - t0).toBeLessThan(3000); // ten frequencies would take longer
    expect((await solve(starter("dipole"))).z.re).toBeGreaterThan(60); // and it still works
  });

  it("starts again with what was just stopped, while that is still ending", async () => {
    const run = engine.run.bind(engine);
    engine.run = (job, on, signal) => run(job, on, signal).catch(async (e) => { await new Promise((done) => setTimeout(done, 50)); throw e; }); // NEC-5 is a process, which takes a moment to end
    try {
      const sim = new Simulator(engine), project = starter("dipole"), q = { band: "20m", quality: "fine" as const }, stop = new AbortController(), all: Update[] = [];
      const first = expect(sim.solve({ ...q, project }, () => {}, stop.signal)).rejects.toBeInstanceOf(Cancelled);
      stop.abort(); await first;
      await sim.solve({ ...q, project: updateBlock(project, "coax", { length: "5 m" }) }, (u) => all.push(u), never);
      expect(all.at(-1)!.done).toBe(true); expect(all.at(-1)!.answer!.points).toHaveLength(21);
    } finally { engine.run = run; }
  });

  it("keeps what is still being calculated, however many antennas come in between", async () => {
    const run = engine.run.bind(engine), project = starter("dipole"), q = { band: "20m", quality: "coarse" as const }, real = new Map<number, FrequencyResult>(), all: Update[] = [];
    let go = () => {}, first = true; const held = new Promise<void>((done) => { go = done; }), sim = new Simulator(engine);
    engine.run = (job, on, signal) => run(job, (r) => { real.set(r.f, r); on(r); }, signal);
    try {
      await new Simulator(engine).solve({ ...q, project }, () => {}, never);
      engine.run = async (job, on) => { if (first) { first = false; await held; } for (const f of job.frequencies) on(real.get(f)!); return { runs: 1, seconds: 0 }; };
      const slow = sim.solve({ ...q, project }, () => {}, never);
      for (let i = 0; i < 100; i++) await sim.solve({ ...q, project: updateBlock(project, "mast", { height: `${9 + i / 100} m` }) }, () => {}, never); // as "Match it" does
      const same = sim.solve({ ...q, project: updateBlock(project, "coax", { length: "5 m" }) }, (u) => all.push(u), never);
      go(); await slow; await same;
      expect(all.at(-1)!.answer!.focus).not.toBeNull(); expect(all.at(-1)!.issues).toEqual([]);
    } finally { engine.run = run; }
  });

  it("says so when almost no power reaches the antenna", async () => {
    let p = design(DESIGNS[0], ["20m"]); const all: Update[] = [], sim = new Simulator(engine);
    p = connect(p, "balun.antenna.shield", "coax.antenna.pin"); p = connect(p, "driven.end2", "balun.radio.pin"); p = removeLine(p, "coax.antenna.pin", "balun.radio.pin"); // no way through the balun
    expect(compile(p, { ground: groundOf(p), designMHz: designMHz(p) }).issues).toEqual([]);
    await sim.solve({ project: p, band: "20m", quality: "coarse" }, (u) => all.push(u), never);
    expect(all.at(-1)!.answer!.focus!.figures.radiated).toBeLessThan(1e-6); expect(all.at(-1)!.issues.map((i) => i.code)).toEqual(["engine-no-power"]);
    expect(await sim.stability(p, "20m", undefined, never)).toMatchObject({ stable: true });
    // It says which cable takes it, and why: an antenna that is far too short for the band, or too much cable.
    const short = design(DESIGNS[0], ["20m"]), said = async (q: Project, band: string) => { const out: Update[] = []; await sim.solve({ project: { ...q, bands: [band] }, band, quality: "coarse" }, (u) => out.push(u), never); return out.at(-1)!.issues.filter((i) => i.code === "engine-no-power").map((i) => [i.message, i.block]); };
    expect(await said(short, "2200m")).toEqual([["Almost no power reaches the antenna. Coax absorbs it, because the SWR at its antenna end is over 100.", "coax"]]); expect(await said(short, "20m")).toEqual([]);
    expect(await said(updateBlock(short, "coax", { length: "900 m" }), "20m")).toEqual([["Almost no power reaches the antenna. Coax absorbs it.", "coax"]]);
  });

  it("lists a loss that is next to nothing if it is a share of the little that is left", async () => {
    const losses = async (length: string) => { let last: Update | undefined; await new Simulator(engine).solve({ project: updateBlock(starter("dipole"), "coax", { length }), band: "20m", quality: "fine" }, (u) => { last = u; }, never); return last!.answer!.focus!.losses; };
    for (const length of ["10 m", "800 m"]) expect((await losses(length)).map((l) => l.kind), length).toEqual(["part", "ground", "wire", "radiated"]);
    expect((await losses("800 m")).find((l) => l.kind === "wire")!.watts).toBeLessThan(0.05);
  });
  it("finds out without soil whether the power adds up, and how far off the gain is", async () => {
    // Over soil, what NEC-2 loses looks like ground loss. NEC-5 has 0.45 dB less gain for the first, 0.87 dB more for the second, and the same for the rest.
    const sim = new Simulator(engine), rate = async (p: Project, band: string) => (await sim.stability(p, band, undefined, never))!, made = (id: string, band: string) => design(DESIGNS.find((d) => d.id === id)!, [band]);
    const high = await rate(made("ground-plane", "20m"), "20m"); expect(high.stable).toBe(false); expect(high.reason).toMatch(/10% more power .* the gain is about 0\.4 dB too high/);
    const low = await rate(addPart(made("remote-tuner", "2m"), "coil").project, "2m"); expect(low.stable).toBe(false); expect(low.reason).toMatch(/loses \d+% of the power .* the gain is about 0\.[789] dB too low/);
    const dipole = made("dipole", "20m"), metal = { ...dipole, blocks: dipole.blocks.map((b) => (b.type === "mast" ? { ...b, metal: true } : b)) };
    for (const p of [dipole, metal, addPart(dipole, "resistor").project]) expect(await rate(p, "20m")).toMatchObject({ stable: true });
  });

  it("doesn't blame the feed system when NEC-2 has power coming out of the antenna", async () => {
    // A rod that touches a thick boom. The coax then gets power from both ends.
    const all: Update[] = [], sim = new Simulator(engine), yagi = design(DESIGNS.find((d) => d.id === "gamma-yagi")!, ["70cm"]), p = { ...yagi, blocks: yagi.blocks.map((b) => (b.type === "boom" ? { ...b, diameter: "40 mm" } : b.type === "gamma" ? { ...b, length: "31.8 mm", series: "3.9 pF" } : b)) };
    await sim.solve({ project: p, band: "70cm", quality: "fine" }, (u) => all.push(u), never);
    expect(all.at(-1)!.answer!.focus).not.toBeNull(); expect(all.at(-1)!.issues.map((i) => i.code)).toEqual(["engine-rod"]);
    expect(await sim.stability(p, "70cm", undefined, never)).toMatchObject({ stable: false, reason: expect.stringContaining("which is impossible") });
  });

  it("says so when the engine can't solve a model", async () => {
    const { m } = prepare(starter("dipole"), "20m"), bad = { ...m, wires: m.wires.map((w) => ({ ...w, radius: 0 })) };
    await expect(engine.run({ mesh: bad, frequencies: [14.1], patterns: [] }, () => {}, never)).rejects.toBeInstanceOf(EngineError);
  });

  it("stops a run that doesn't end", async () => {
    const hasty = new Nec2Engine({ path, limit: () => 1 }), { m } = prepare(starter("off-center"), "10m");
    await expect(hasty.run({ mesh: m, frequencies: [28.1, 28.2], patterns: [28.1] }, () => {}, never)).rejects.toThrow(/still busy after 0 seconds/);
    await hasty.dispose();
  });

  it("keeps wires apart that are close together, and ends together that meet", async () => {
    // NEC-2 joins what is closer than 1/1000 of a segment, which is 7.9 m long on 630 m. It never finished with the first of these.
    const ribbon = design(DESIGNS.find((d) => d.id === "folded")!, ["630m"]), spaced = (mm: number) => ({ ...ribbon, blocks: ribbon.blocks.map((b) => (b.type === "element" ? { ...b, foldSpacing: `${mm} mm` } : b)) });
    const [near, far] = [await solve(spaced(7.5)), await solve(spaced(8.5))];
    expect(Math.hypot(near.z.re - far.z.re, near.z.im - far.z.im)).toBeLessThan(5);
    const vee = (mm: number) => parseProject(`format: 2\nbands: [20m]\nground: free-space\nparts:\n  a: {type: wire, from: {on: ground, up: 10 m}, to: {on: ground, north: 5 m, up: 10 m}, fed: near}\n  b: {type: wire, from: {on: ground, north: ${-mm} mm, up: 10 m}, to: {on: ground, north: -5 m, up: 10 m}}\n  radio: {type: radio}\nconnections:\n  - radio.antenna.pin to a.near\n  - radio.antenna.shield to b.near\n`);
    const [exact, off] = [await solve(vee(0)), await solve(vee(0.7))];
    expect(Math.hypot(exact.z.re - off.z.re, exact.z.im - off.z.im)).toBeLessThan(1);
  });

  it("doesn't wait forever for a worker that ends without a word", async () => {
    const other = join(dir, "quits"); await mkdir(other);
    await cp(path, join(other, "nec2c.wasm")); await writeFile(join(other, "nec2c.mjs"), "export default async () => { process.exit(3); };\n");
    const quits = new Nec2Engine({ path: join(other, "nec2c.wasm") });
    await expect(quits.run({ mesh: prepare(starter("dipole"), "20m").m, frequencies: [14.1, 14.2], patterns: [] }, () => {}, never)).rejects.toThrow("NEC-2 stopped while it was calculating.");
    await quits.dispose();
  });

  it("gives a dipole the same gain and radiated power at every height, with finer steps where the lobes are narrow", async () => {
    const at = async (waves: number) => { const p = { ...starter("dipole"), bands: ["70cm"] }, wave = 299.792458 / 435; p.blocks = p.blocks.map((b) => (b.type === "mast" ? { ...b, height: `${waves * wave} m` } : b.type === "element" ? { ...b, length: "32.8 cm", diameter: "2 mm" } : b)); return solve(p, "70cm"); };
    const [low, high] = [await at(2), await at(14.5)];
    expect([low.r.grid!.dTheta, high.r.grid!.dTheta]).toEqual([2, 0.25]);
    expect(high.figures.radiated / low.figures.radiated).toBeCloseTo(1, 1); expect(Math.abs(high.figures.gain - low.figures.gain)).toBeLessThan(0.6);
    expect(high.figures.elevation).toBeLessThan(4); expect(Math.abs(high.figures.dx)).toBeLessThan(4);
    for (const [up, step] of [[46, 0.25], [95, 0.1], [192, 0.05]] as const) { // as on 23, 13, and 5 cm
      const { r, figures: f } = await at(up); expect(r.grid!.dTheta).toBe(step);
      expect(f.radiated / low.figures.radiated, `${up} up`).toBeCloseTo(1, 1); expect(Math.abs(f.gain - high.figures.gain), `${up} up`).toBeLessThan(0.4); expect(f.elevation, `${up} up`).toBeLessThan(1);
    }
  });
  it("doesn't fall in with the lobes of an antenna thousands of wavelengths up", () => {
    const step = (waves: number) => gridFor({ ground: { kind: "real", er: 13, sigma: 0.005 }, wires: [{ a: [0, 0, waves * 0.002], b: [0.001, 0, waves * 0.002] }] } as never, 299.792458 / 0.002).dTheta;
    expect([200, 229, 573, 800, 11459].map(step)).toEqual([0.05, 0.05, 1 / 18, 0.05, 1 / 18]);
    for (let w = 231; w < 830_000; w += w / 3000) // a mast of 1,000 m on 1 mm
      { const lobes = (step(w) * Math.PI * 2 * w) / 180; for (const n of [lobes, 2 * lobes]) expect(Math.abs(n - Math.round(n)), `${w} wavelengths`).toBeGreaterThan(0.09); }
  });
  it("prints as many directions as the app expects", () => { for (const rough of [true, false]) { const g = gridFor({ ground: { kind: "free" }, wires: [] } as never, 14, rough); expect((g.thetas - 1) * g.dTheta).toBe(180); } });
});

describe("bands that are too much for an engine", () => {
  const sim = () => new Simulator(new Nec2Engine({ path }));
  const wide = (bands: string[], driven: object = {}, detail?: object): Project => { const p = starter("dipole"); return { ...p, bands, ...(detail ? { detail } : {}), blocks: p.blocks.map((b) => (b.id === "driven" ? { ...b, length: "10 m", diameter: "14 AWG", ...driven } : b)) }; };
  const problem = (p: Project, band: string) => sim().prepare(p, band, "fine").issues.find((i) => i.code.startsWith("engine-too") || i.code === "engine-thick-here");
  it("says which band, why, and which ones still work", () => {
    const i = problem(wide(["20m", "10m", "5cm"]), "5cm")!;
    expect(i).toMatchObject({ level: "error", code: "engine-too-big", instead: { band: "5cm", bands: ["20m", "10m"] } });
    expect(i.message).toMatch(/^This antenna is too large to calculate on 5 cm\. Dipole is about 400 half waves long there\. That takes [\d,]+ segments, and the engine can handle 3,000\. The other bands still work\.$/);
    expect(problem(wide(["20m", "10m", "5cm"]), "20m")).toBeUndefined();
    expect(problem(wide(["5cm"]), "5cm")!.instead!.bands).toEqual([]);
  });
  it("offers fewer segments only if that would be enough, and still half of the usual number", () => {
    expect(problem(wide(["23cm"], {}, { segments: 60 }), "23cm")!.instead).toEqual({ band: "23cm", bands: [], segments: 30 });
    expect(problem(wide(["5cm"]), "5cm")!.instead!.segments).toBeUndefined();
    expect(problem(wide(["13cm"]), "13cm")!.instead!.segments).toBeUndefined(); expect(problem(wide(["20m", "13cm"]), "13cm")!.instead!.segments).toBeUndefined();
  });
  it("refuses conductors that are thick for the wavelength, and warns before that", () => {
    const tube = (d: string, band: string) => problem(wide(["20m", band], { diameter: d }), band);
    expect(tube("25 mm", "5cm")).toMatchObject({ level: "error", code: "engine-too-thick", block: "driven", instead: { bands: ["20m"] }, message: "Dipole is 25 mm thick, and that is 49% of a wavelength on 5 cm. The engine can only handle up to 15%. 20 m still works." });
    expect(tube("12 mm", "13cm")).toMatchObject({ level: "warn", code: "engine-thick-here" }); expect(tube("6 mm", "13cm")?.code).not.toBe("engine-thick-here"); expect(tube("25 mm", "70cm")).toBeUndefined();
  });
});
