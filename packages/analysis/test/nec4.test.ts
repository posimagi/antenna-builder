// Tests what can be tested of NEC-4 without having it. A stand-in takes its place: see nec4-standin.mjs. What this can't show is whether NEC-4 itself
// understands what the app writes.

import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compile, mesh, type Project, updateBlock } from "@app/core";
import { type EngineInfo, firstKnown, type FrequencyResult, NEC4_RULES, Nec2Engine, Nec4Engine, Nec5Engine, openEngine, recognize, versionOfNec4, writeNec4 } from "@app/engines";
import { bandOf, design, DESIGNS, designMHz, groundOf, middleOf, STARTERS } from "@app/parts";
import { combine, figures, Simulator, solveFeed, type Update } from "../src/index.ts";

const here = fileURLToPath(new URL(".", import.meta.url)), nec2 = join(here, "../../../node_modules/nec2c-wasm/prebuilts/nec2c.wasm"), never = new AbortController().signal;
let dir: string;
const open: Nec4Engine[] = [];
const standIn = (...how: string[]) => { const e = new Nec4Engine({ path: process.execPath, first: [join(here, "nec4-standin.mjs"), ...how], tempDir: dir }); open.push(e); return e; };
beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), "n4t-")); });
afterAll(async () => { await Promise.all(open.map((e) => e.dispose())); await rm(dir, { recursive: true, force: true }); });

const starter = (id: string) => structuredClone(STARTERS.find((s) => s.id === id)!.project), made = (id: string, ...bands: string[]) => design(DESIGNS.find((d) => d.id === id)!, bands);
function prepare(p: Project, band = p.bands[0]) {
  const ground = groundOf(p), c = compile(p, { ground, designMHz: designMHz(p) });
  return { c, m: mesh(c, ground, bandOf(band).to, "fine", NEC4_RULES), f: middleOf(bandOf(band)) };
}
async function solve(engine: { run: Nec4Engine["run"] }, p: Project, band = p.bands[0]) {
  const { c, m, f } = prepare(p, band);
  let r: FrequencyResult | undefined;
  await engine.run({ mesh: m, frequencies: [f], patterns: [f] }, (x) => { r = x; }, never);
  const s = solveFeed(c.parts, c.ports, r!.y, f)!;
  return { r: r!, figures: figures(combine(r!, s.ports, s.powerIn)!) };
}

describe("NEC-4", () => {
  it("is recognized by its title, whether it takes the names of its files as arguments or asks for them", async () => {
    for (const how of [[], ["--asks"]]) expect(await standIn(...how).detect()).toMatchObject({ ok: true, id: "nec4", name: "NEC-4.2", version: "" });
    expect(await standIn("--old").detect()).toMatchObject({ ok: true, name: "NEC-4.1" });
    expect(await standIn("--title=NEC").detect()).toMatchObject({ ok: true, name: "NEC-4" });
    expect(await standIn("--title=NEC-2").detect()).toMatchObject({ ok: false, stranger: true, problem: "This program isn't NEC-4." });
    expect((await new Nec4Engine({ path: join(dir, "nothing.exe") }).detect()).problem).toBe("There is no program at this location.");
    expect(["(NEC-4.2)", "(NEC-4D)", "NEC4", "(NEC-5)", "(NEC-2D)", ""].map((t) => versionOfNec4(`  NUMERICAL ELECTROMAGNETICS CODE ${t}\n`))).toEqual(["4.2", "", "", null, null, ""]);
    expect(versionOfNec4("something else")).toBe(null);
  });

  it("isn't used if its answer over soil is wrong with every number for the ground", async () => {
    expect((await standIn("--odd").detect()).ok).toBe(true); // 2 is right
    const info = await standIn("--worse").detect();
    expect(info.ok).toBe(false);
    expect(info.problem).toMatch(/^NEC-4 started but can't calculate with real soil\. Its answer for a test antenna over average soil is .* Ω, and it should be about 93 \+ j11 Ω\.$/);
  });

  it("is tried when a program isn't NEC-5, and first if its name says so", async () => {
    const as = (id: string, info: Partial<EngineInfo>) => { const calls: string[] = []; return { id, calls, detect: async () => { calls.push("detect"); return { id, ok: false, ...info } as EngineInfo; }, dispose: async () => { calls.push("dispose"); } }; };
    const pick = async (...all: ReturnType<typeof as>[]) => { const { engine, info } = await firstKnown(all as never); return [engine.id, info.ok, info.problem, ...all.map((e) => e.calls.join(" "))]; };
    expect(await pick(as("a", { stranger: true, problem: "no" }), as("b", { ok: true }))).toEqual(["b", true, undefined, "detect dispose", "detect"]);
    expect(await pick(as("a", { ok: true }), as("b", { ok: true }))).toEqual(["a", true, undefined, "detect", "dispose"]);
    expect(await pick(as("a", { problem: "It is gone." }), as("b", { ok: true }))).toEqual(["a", false, "It is gone.", "detect", "dispose"]);
    expect(await pick(as("a", { stranger: true, problem: "no" }), as("b", { stranger: true, problem: "no" }))).toEqual(["a", false, "This program isn't NEC-5 or NEC-4.2.", "detect", "detect dispose"]);
    expect(["C:\\NEC\\nec4d1200.exe", "/Applications/nec4d42", "C:\\nec4\\NEC5CL_x13.exe", "C:\\other.exe", nec2].map((p) => openEngine(p).id)).toEqual(["nec4", "nec4", "nec5", "nec5", "nec2"]);
    expect((await recognize(process.execPath)).info).toMatchObject({ ok: false, problem: "This program isn't NEC-5 or NEC-4.2." });
  });

  it("knows how many segments the programs can handle that have it in their name", () => {
    expect(["nec4d600.exe", "NEC4D7500.EXE", "nec4d.exe", "nec4d42", "Nec4CL_2000.exe"].map((x) => new Nec4Engine({ path: join(dir, x) }).capabilities.maxSegments)).toEqual([600, 6000, 6000, 6000, 2000]);
  });

  it.each([["dipole"], ["off-center"], ["yagi"], ["ground-plane"], ["fan"]])("gives NEC-2's results for the design %s, through its own input and output", async (id) => {
    const two = new Nec2Engine({ path: nec2 }), p = made(id, ...(id === "fan" ? ["40m", "20m"] : ["20m"])), a = await solve(standIn(), p), b = await solve(two, p);
    await two.dispose();
    a.r.y.forEach((v, i) => expect(Math.abs(v - b.r.y[i])).toBeLessThan(1e-3 * Math.hypot(...b.r.y)));
    expect(a.figures.gain).toBeCloseTo(b.figures.gain, 1);
    expect(a.r.currents?.length).toBe(b.r.currents!.length);
    a.r.currents!.forEach((v, i) => expect(Math.abs(v - b.r.currents![i])).toBeLessThan(1e-4));
  });

  it("solves a whole band, one frequency for each process", async () => {
    const seen: Update[] = [];
    await new Simulator(standIn("--asks")).solve({ project: starter("dipole"), band: "20m", quality: "coarse" }, (u) => { seen.push(u); }, never);
    expect(seen.at(-1)!.answer!.points.length).toBeGreaterThan(5);
    expect(seen.at(-1)!.answer!.focus!.figures!.gain).toBeGreaterThan(5);
  });

  it("gets radials in the soil written out, and lines of at most 80 characters", () => {
    let p = made("vertical", "20m");
    const radials = Object.values(p.blocks).find((b) => b.type === "radials")!.id;
    p = updateBlock(p, radials, { placement: "buried", height: "-0.05 m", count: 7 });
    const { m, f } = prepare(p), deck = writeNec4(m, [{ f, pattern: "full" }], 3), lines = deck.split("\n");
    expect(m.touchesSoil).toBe(true);
    expect(lines).toContain("GE -1");
    expect(lines.some((l) => l.startsWith("GN 3 0 0 0 "))).toBe(true);
    expect(lines.some((l) => l.startsWith("GR"))).toBe(false);
    expect(Math.max(...lines.map((l) => l.length))).toBeLessThanOrEqual(80);
    expect(deck).toBe(deck.toUpperCase());
    const wires = lines.filter((l) => l.startsWith("GW")).map((l) => l.split(" ").slice(3).map(Number));
    expect(wires.length).toBe(m.wires.length + m.symmetry!.sector * (m.symmetry!.copies - 1));
    // Every radial starts where the others do, to the last digit.
    const starts = wires.filter((w) => w[2] <= 0 || w[5] <= 0).map((w) => w.slice(0, 3).join());
    expect(new Set(starts.filter((s) => s.startsWith("0,0"))).size).toBe(1);
    // Nothing goes through the surface: a wire ends there.
    for (const w of wires) expect(w[2] * w[5]).toBeGreaterThanOrEqual(0);
  });

  it("says what went wrong, and leaves nothing behind", async () => {
    const e = standIn(), { m, f } = prepare(starter("dipole"));
    // The stand-in is NEC-2, so it refuses radials in the soil. NEC-4 doesn't.
    await expect(solve(e, starter("vertical"))).rejects.toMatchObject({ message: "One of the wires has a size that the engine can't use.", raw: expect.stringContaining("BELOW GROUND") });
    const gone = new AbortController(), run = e.run({ mesh: m, frequencies: [f], patterns: [f] }, () => {}, gone.signal);
    gone.abort();
    await expect(run).rejects.toThrow("Cancelled");
    const own = await mkdtemp(join(dir, "own-")), other = new Nec4Engine({ path: process.execPath, first: [join(here, "nec4-standin.mjs")], tempDir: own });
    await other.detect(); await other.dispose();
    expect(await readdir(own)).toEqual([]);
  });

  it("takes another folder where files are held, or where a run was stopped", async () => {
    const own = await mkdtemp(join(dir, "own-")), e = new Nec4Engine({ path: process.execPath, first: [join(here, "nec4-standin.mjs")], tempDir: own, parallel: 1 }), { m, f } = prepare(starter("dipole"));
    open.push(e);
    const run = (signal = never) => e.run({ mesh: m, frequencies: [f], patterns: [f] }, () => {}, signal), folders = async () => (await readdir(join(own, (await readdir(own))[0]))).sort();
    await run(); expect(await folders()).toEqual(["0"]);
    await run(); expect(await folders()).toEqual(["0"]); // the same one again
    const held = join(own, (await readdir(own))[0], "0", "in.nec"); await rm(held); await mkdir(held); // now nothing can be written there
    await run(); expect(await folders()).toContain("1");
    const stop = new AbortController(), stopped = run(stop.signal); setTimeout(() => stop.abort(), 60);
    await expect(stopped).rejects.toThrow("Cancelled");
    await run(); expect(await folders()).toContain("2");
  });

  it("can't start a program that isn't there any more", async () => {
    const e = new Nec4Engine({ path: join(dir, "gone.exe") }), { m, f } = prepare({ ...starter("dipole"), site: { soil: "free-space" } } as Project);
    await expect(e.run({ mesh: m, frequencies: [f], patterns: [] }, () => {}, never)).rejects.toThrow("The engine couldn't be started.");
    expect(new Nec5Engine({ path: "x" }).id).toBe("nec5");
  });
});
