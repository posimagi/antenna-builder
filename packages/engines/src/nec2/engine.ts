// Runs NEC-2: nec2c, compiled to WebAssembly. It works on every system and can't reach any files. Each worker thread solves one frequency at a time.

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { basename, dirname, join } from "node:path";
import { Worker } from "node:worker_threads";
import { type Compiled, dist, type Ground, type Issue, liftFor, LIGHT, type Mesh, type MeshRules, type Piece, soilWavelength, type Strand, type UnitSystem, type Vec3 } from "@app/core";
import { Cancelled, type Currents, type Engine, EngineError, type EngineInfo, EngineLost, type FrequencyResult, type Job, type RunStats } from "../types.ts";
import { type Nec2Point, plan, writeNec2 } from "./deck.ts";
import { NEC2_FILES, NEC2_VERSION } from "./files.ts";
import { parseNec2 } from "./parse.ts";

/**
 * NEC-2 wants a source segment with neighbors of the same length, and segments much longer than they are thick, so little is shortened by itself.
 * Only a long wire that is fed at its end needs it.
 * A wire near the soil needs short ones, or NEC-2 connects it to the soil.
 */
export const NEC2_RULES: MeshRules = { density: 40, tips: 1, feeds: 1, ends: 1 / 8, loads: { density: 320, shortest: 3, joined: 8 }, shortest: 8, reach: 1.5, joins: 1e-3 };
const BIG = 300; // segments, where a full pattern takes long enough to show a rough one first
/** How long one frequency may take, in milliseconds. 2,900 segments took 20 s on the development PC with nothing else going on. */
const patience = (segments: number) => 30_000 + 270_000 * Math.min(1, segments / 3000) ** 3;

/** Runs in each worker. The program keeps its state between runs, so every run gets a fresh copy of it. */
const WORKER = `
const { parentPort, workerData } = require("node:worker_threads"), { readFileSync } = require("node:fs"), { pathToFileURL } = require("node:url");
const ready = Promise.all([import(pathToFileURL(workerData.glue).href), WebAssembly.compile(readFileSync(workerData.program))]);
ready.catch(() => {});
parentPort.on("message", async (deck) => {
  const said = [], print = (line) => said.push(line);
  let text = "", code = 0, parts;
  try { parts = await ready; } catch (e) { parentPort.postMessage({ lost: String(e) }); return; }
  try {
    const nec = await parts[0].default({ noInitialRun: true, print, printErr: print, onExit: (c) => { code = c; },
      instantiateWasm: (imports, done) => { WebAssembly.instantiate(parts[1], imports).then((x) => done(x, parts[1])); return {}; } });
    nec.FS.writeFile("in.nec", deck);
    const back = nec.callMain(["-i", "in.nec", "-o", "out.txt"]);
    if (typeof back === "number") code = back;
    try { text = nec.FS.readFile("out.txt", { encoding: "utf8" }); } catch { /* it stopped before writing anything */ }
  } catch (e) { code = code || 1; print(String(e)); }
  parentPort.postMessage({ text, code, said: said.join("\\n") });
});`;

interface Reply { text: string; code: number; said: string; lost?: string }
interface Task { deck: string; signal: AbortSignal; limit: number; resolve: (r: Reply) => void; reject: (e: Error) => void; stop: () => void; worker?: Worker; timer?: ReturnType<typeof setTimeout> }

export class Nec2Engine implements Engine {
  readonly id = "nec2";
  readonly rules = NEC2_RULES;
  readonly leaks = true as const;
  readonly capabilities = { buriedWires: false, sourceAt: "segment-center" as const, maxSegments: 3000 };
  private path: string;
  private parallel: number;
  private idle: Worker[] = [];
  private busy = new Map<Worker, Task>();
  private waiting: Task[] = [];
  private closed = false;

  private limit: (segments: number) => number;
  constructor(o: { path: string; parallel?: number; limit?: (segments: number) => number }) { this.path = o.path; this.limit = o.limit ?? patience; this.parallel = o.parallel ?? Math.min(8, Math.max(1, availableParallelism() - 1)); }

  async detect(): Promise<EngineInfo> {
    const info: EngineInfo = { id: this.id, name: "NEC-2", path: this.path, version: `(nec2c ${NEC2_VERSION})`, ok: false, rules: this.rules, notes: [] };
    for (const { name, sha256 } of NEC2_FILES) {
      const bytes = await readFile(join(dirname(this.path), name)).catch(() => null);
      if (!bytes || createHash("sha256").update(bytes).digest("hex") !== sha256) return { ...info, problem: `The file ${name}, which comes with the app, is ${bytes ? "damaged" : "missing"}. Install the app again.` };
    }
    try {
      const { text } = await this.ask("CE check\nGW 1 11 0 -5 0 0 5 0 0.001\nGE 0\nFR 0 1 0 0 14.1\nEX 0 1 6 0 1 0\nXQ\nEN\n", AbortSignal.timeout(15_000));
      if (!text.includes("ANTENNA INPUT PARAMETERS")) return { ...info, problem: "NEC-2 started but gave no result for a simple test." };
    } catch (e) { return { ...info, problem: e instanceof EngineError ? e.message : "NEC-2 didn't respond." }; }
    return { ...info, ok: true };
  }

  review(c: Compiled, m: Mesh, ground: Ground, mhz: number, units?: UnitSystem): Issue[] {
    const out: Issue[] = [], name = (b: string) => c.names[b] ?? b;
    const say = (level: Issue["level"], code: string, message: string, block?: string) => out.push({ level, code: `engine-${code}`, message, fixes: [], ...(block ? { block } : {}) });
    for (const block of new Set(m.wires.filter((w) => w.buried).map((w) => w.block))) say("error", "buried", `${name(block)} can't be calculated by NEC-2, because it can't handle wires in the soil.`, block);
    if (ground.kind === "real") {
      const lying = c.strands.find((s) => s.copies && s.copies.count > 1 && s.pieces.every((q) => Math.min(q.a[2], q.b[2]) > 0 && Math.max(q.a[2], q.b[2]) < Math.min(0.03, LIGHT / mhz / 60)));
      if (lying) say("warn", "lying", `${name(lying.block)} lie on the ground, and NEC-2 gets the impedance of such an antenna wrong. Raise them by at least ${liftFor(mhz, units)}.`, lying.block);
    }
    if (m.segments > this.capabilities.maxSegments || out.some((i) => i.level === "error")) return out; // too many segments are reported where the band is known
    const fold = c.strands.find((s) => s.ends[0] === `${s.block}.p` && s.ends[1] === `${s.block}.q`);
    if (fold) say("warn", "fold", `NEC-2 isn't exact for linear loading. With ${name(fold.block)}, the SWR can be far off.`, fold.block);
    const rods = new Set(c.strands.filter((s) => s.ends[0].startsWith(`${s.block}.rod`)).map((s) => s.block)); // of any thickness
    for (const block of rods) say("warn", "rod", `NEC-2 isn't exact for gamma, omega, and T matches. With ${name(block)}, SWR and gain can both be far off.`, block);
    // What it says about rods covers the rest.
    const met = rods.size ? [] : joints(c, mhz).sort((a, b) => b.ratio - a.ratio), worst = met.find((x) => x.far && x.ratio >= 4) ?? met[0];
    if (worst?.ratio >= 4) say("warn", "thick", `NEC-2 isn't exact where thin wire meets thick tubing, as at ${worst.a === worst.b ? name(worst.a) : `${name(worst.a)} and ${name(worst.b)}`}. ${worst.far ? "SWR and gain can both be far off." : "The gain can be about 0.5 dB off, and the resonant frequency slightly."}`, worst.a);
    else if (worst?.ratio >= 1.2) say("info", "tapered", `NEC-2 isn't exact ${worst.a === worst.b ? `for tubing of several diameters, as in ${name(worst.a)}` : `where different diameters meet, as at ${name(worst.a)} and ${name(worst.b)}`}. The resonant frequency may be slightly off.`, worst.a);
    if (m.segments > 1200) say("info", "slow", `This is a big model (${m.segments.toLocaleString("en-US")} segments), so results take longer.`);
    return out;
  }

  /**
   * NEC-2 leaves something out where current flows from a conductor into real soil, and the lower the soil's refractive index, the more that matters. In 112 cases
   * with a metal mast, it was up to 0.26 away from NEC-5 in reflection and 2.7 dB in gain where the share divided by the index was 0.033 or more, and close to it at 0.019 or less.
   */
  doubts(c: Compiled, { ends, amps, blocks }: Currents, ground: Ground, mhz: number): Issue[] {
    if (ground.kind !== "real") return [];
    let most = 0, foot = 0, block = "";
    for (let k = 0; k < amps.length; k++) {
      most = Math.max(most, amps[k]);
      if (Math.min(ends[k * 6 + 2], ends[k * 6 + 5]) < 1e-6 && amps[k] > foot) { foot = amps[k]; block = blocks[k]; }
    }
    if (!(foot / most > 0.025 * (LIGHT / mhz / soilWavelength(ground, mhz)))) return [];
    return [{ level: "warn", code: "engine-soil-current", message: `NEC-2 isn't exact where current flows from a metal mast into the soil. With ${c.names[block] ?? block}, SWR and gain can both be far off.`, block, fixes: [] }];
  }

  describe(job: Job) { return writeNec2(job.mesh, plan(job.mesh), job.frequencies.map((f) => ({ f, pattern: job.patterns.includes(f) ? "full" as const : false as const }))); }

  async run(job: Job, onResult: (r: FrequencyResult) => void, signal: AbortSignal): Promise<RunStats> {
    const t0 = performance.now(), { mesh } = job, p = plan(mesh), own = new AbortController(), both = AbortSignal.any([signal, own.signal]);
    const points = job.frequencies.flatMap((f): Nec2Point[] => (!job.patterns.includes(f) ? [{ f, pattern: false }] : job.rough === "only" ? [{ f, pattern: "rough" }] : job.rough && mesh.segments > BIG ? [{ f, pattern: "rough" }, { f, pattern: "full" }] : [{ f, pattern: "full" }]));
    try {
      await Promise.all(points.map(async (point) => {
        const { text, code, said } = await this.ask(writeNec2(mesh, p, [point]), both, this.limit(mesh.segments));
        const [r] = parseNec2(code ? "" : text, mesh, p, [point], `${code ? text.slice(-2000) : ""}\n${said}`);
        if (!signal.aborted) onResult(r);
      }));
    } catch (e) {
      own.abort(); // one failure means that the others would fail too
      throw signal.aborted || this.closed ? new Cancelled() : e;
    }
    return { runs: points.length, seconds: (performance.now() - t0) / 1000 };
  }

  /** Stop everything that is running. The engine can't be used after this. */
  async dispose() {
    this.closed = true;
    for (const t of [...this.waiting, ...this.busy.values()]) t.reject(new Cancelled());
    const all = [...this.idle, ...this.busy.keys()];
    this.waiting = []; this.idle = []; this.busy.clear();
    await Promise.all(all.map((w) => w.terminate()));
  }

  // ---------- workers ----------

  private ask(deck: string, signal: AbortSignal, limit = 30_000): Promise<Reply> {
    if (signal.aborted || this.closed) return Promise.reject(new Cancelled());
    return new Promise<Reply>((resolve, reject) => {
      const over = () => { clearTimeout(t.timer); signal.removeEventListener("abort", t.stop); };
      const t: Task = {
        deck, signal, limit, resolve: (r) => { over(); resolve(r); }, reject: (e) => { over(); reject(e); },
        stop: () => {
          this.waiting = this.waiting.filter((x) => x !== t);
          if (t.worker) this.drop(t.worker); // it can't be interrupted, only ended
          t.reject(new Cancelled());
          this.next();
        },
      };
      signal.addEventListener("abort", t.stop, { once: true });
      this.waiting.push(t);
      this.next();
    });
  }
  private drop(w: Worker) { this.busy.delete(w); this.idle = this.idle.filter((x) => x !== w); void w.terminate(); }
  private next() {
    while (this.waiting.length && !this.closed && (this.idle.length || this.busy.size < this.parallel)) {
      const t = this.waiting.shift()!;
      if (t.signal.aborted) continue; // its own turn to stop comes next
      const w = this.idle.pop() ?? this.start();
      t.worker = w;
      this.busy.set(w, t);
      w.ref(); // the process may end while it is idle, but not while it calculates
      t.timer = setTimeout(() => { this.drop(w); t.reject(new EngineError(`The engine was still busy after ${Math.round(t.limit / 1000)} seconds, so it was stopped.`)); this.next(); }, t.limit);
      w.postMessage(t.deck);
    }
  }
  private start(): Worker {
    const w = new Worker(WORKER, { eval: true, workerData: { program: this.path, glue: join(dirname(this.path), basename(this.path).replace(/\.wasm$/i, ".mjs")) } });
    w.unref();
    w.on("message", (r: Reply) => {
      const t = this.busy.get(w);
      if (!t) return; // canceled after it had answered, so it is about to end
      if (r.lost) { this.drop(w); t.reject(new EngineLost("NEC-2 couldn't be started.", r.lost)); } else { this.busy.delete(w); this.idle.push(w); w.unref(); t.resolve(r); }
      this.next();
    });
    const died = (why: string) => { const t = this.busy.get(w); this.drop(w); t?.reject(new EngineError("NEC-2 stopped while it was calculating.", why)); this.next(); };
    w.on("error", (e) => died(e instanceof Error ? e.message : String(e)));
    w.on("exit", (code) => died(`The worker ended with code ${code}.`)); // does nothing for one that was dropped on purpose
    return w;
  }
}

/** A place where conductors of different diameters meet, the thinner one first. `far` is set where NEC-2 can be wrong by a lot. */
interface Joint { a: string; b: string; ratio: number; far: boolean }

/** All such places that matter. How far off NEC-2 is depends on the kind of place. */
function joints(c: Compiled, mhz: number): Joint[] {
  const same = (a: Vec3, b: Vec3) => dist(a, b) < c.same, length = (s: Piece[]) => s.reduce((t, q) => t + dist(q.a, q.b), 0), first = (s: Strand) => s.pieces[0].a, last = (s: Strand) => s.pieces[s.pieces.length - 1].b;
  const ports = c.ports.map((p) => (p.end ? last : first)(c.strands[p.strand])), fed = (at: Vec3) => ports.some((p) => same(p, at)), live = new Set(c.strands.filter((s) => fed(first(s)) || fed(last(s))).map((s) => s.block));
  const ends = c.strands.flatMap((s) => s.pieces.flatMap((q, k) => [{ s, at: q.a, r: q.radius, on: length(s.pieces.slice(k)), to: last(s) }, { s, at: q.b, r: q.radius, on: length(s.pieces.slice(0, k + 1)), to: first(s) }])), out: Joint[] = [];
  /** Is this the middle of a conductor other than the one named? Then no current flows from there into a boom or a mast. */
  const middle = (at: Vec3, not: string) => { const here = ends.filter((e) => e.s.block !== not && same(e.at, at)); return here.length === 2 && here[0].s.block === here[1].s.block && Math.abs(here[0].on - here[1].on) < 0.05 * here[0].on; };
  ends.forEach((x, i) => {
    for (const y of ends.slice(i + 1)) if (x.r !== y.r && same(x.at, y.at)) {
      const [a, b] = x.r < y.r ? [x, y] : [y, x];
      if (!live.has(b.s.block) && (middle(a.at, b.s.block) || (a.s.block === b.s.block && middle(a.to, b.s.block)))) continue; // the second is a clamp between the two
      const through = !fed(a.at) && (fed(a.to) || (live.has(a.s.block) && !live.has(b.s.block))), long = Math.max(length(a.s.pieces), length(b.s.pieces)) > (0.4 * LIGHT) / mhz;
      out.push({ a: a.s.block, b: b.s.block, ratio: b.r / a.r, far: through || (long && (live.has(a.s.block) || live.has(b.s.block))) });
    }
  });
  return out;
}
