// Runs NEC-5 as a separate program: one short job folder per process, a ground-table cache, and a limited number at once.

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { access, copyFile, mkdir, mkdtemp, readdir, readFile, rename, rm, stat, unlink, utimes, writeFile } from "node:fs/promises";
import { availableParallelism, tmpdir, totalmem } from "node:os";
import { basename, dirname, join } from "node:path";
import type { Compiled, Ground, Issue, Mesh, MeshRules } from "@app/core";
import { Cancelled, type Engine, EngineError, type EngineInfo, EngineLost, type FrequencyResult, type Job, type RunStats } from "../types.ts";
import { type DeckPoint, writeDeck } from "./deck.ts";
import { buildMarker, explain, isNec5, parseOutput } from "./parse.ts";

export interface Nec5Options {
  path: string;
  /** Where ground tables are kept between sessions. */
  cacheDir?: string;
  tempDir?: string;
  parallel?: number;
  /** How long one frequency may take, in milliseconds. */
  limit?: (segments: number) => number;
}

const CACHE_LIMIT = 1500; // tables, at roughly 200 to 300 kB each
const OLDEST_GOOD = 13;
/** Measured with apps/desktop/test/speed.spec.ts: processes started together slow each other down. */
const HEAD_START = 50; // ms
const SMALL = 150; // segments
/**
 * 5,400 segments take 91 s and 460 MB on the development PC with nothing else going on (research/scripts/big_models.ts). It is more than twice as
 * long when others run beside it, and longer still on a slow PC.
 */
const patience = (segments: number) => 120_000 + 780_000 * Math.min(1, segments / 6000) ** 2;
/** The engine keeps a square of complex numbers in memory. All of them together may take 40% of what the PC has. */
const atOnce = (segments: number) => Math.max(1, Math.floor((0.4 * totalmem()) / (16 * segments ** 2)));

/**
 * NEC-5 needs short segments at open ends (`near_ends` in research/scripts/experiments.py). Beside a feedpoint they matter where the voltage is
 * high, as on an end-fed wire, and do no harm elsewhere. With both, 30 per half wave is better than 80 equal ones
 * (research/scripts/rules_density.ts).
 */
export const NEC5_RULES: MeshRules = { density: 30, tips: 1 / 32, feeds: 1 / 8, ends: 1 / 8, loads: null, shortest: 1, reach: 1.5, joins: 1e-4 };

export class Nec5Engine implements Engine {
  readonly id = "nec5";
  readonly rules = NEC5_RULES;
  readonly capabilities = { buriedWires: true, sourceAt: "segment-end" as const, maxSegments: 6000 };
  private o: Required<Nec5Options>;
  private root: Promise<string> | null = null;
  private closing = new AbortController();
  private active = new Set<Promise<unknown>>();
  private free: string[] = [];
  private folders = 0;
  private running = 0;
  private waiting: { go: () => void; signal: AbortSignal; stop: () => void }[] = [];

  constructor(o: Nec5Options) {
    const temp = o.tempDir ?? tmpdir();
    this.o = { cacheDir: join(temp, "antenna-builder-ground"), tempDir: temp, parallel: Math.min(8, Math.max(1, availableParallelism() - 1)), limit: patience, ...o };
  }

  async detect(): Promise<EngineInfo> {
    const info: EngineInfo = { id: this.id, name: "NEC-5", path: this.o.path, version: null, ok: false, rules: this.rules, notes: [] };
    try { await access(this.o.path, constants.R_OK); } catch { return { ...info, problem: "There is no program at this location." }; }
    const deck = ["CE check", "GW 1 10 0 -5 0 0 5 0 0.001", "GE 0", "FR 0 1 0 0 14.1", "EX 0 1 5 2 1 0", "XQ", "EN", ""].join("\r\n");
    let r: { text: string; stdout: string };
    try { r = await this.launch(deck, [], AbortSignal.timeout(15_000), 10_000); } catch (e) {
      if (e instanceof EngineLost && process.platform !== "win32" && /\.exe$/i.test(this.o.path)) return { ...info, problem: "This is a program for Windows, so it can't run here." };
      return { ...info, problem: e instanceof EngineError ? e.message : "This program didn't respond like NEC-5." };
    }
    if (!isNec5(r.text)) return { ...info, problem: "This program isn't NEC-5." };
    if (!r.text.includes("ANTENNA INPUT PARAMETERS")) return { ...info, problem: "NEC-5 started but gave no result for a simple test." };
    info.version = buildMarker(r.text);
    info.ok = true;
    if (!info.version || +info.version.slice(1) < OLDEST_GOOD) {
      info.problem = "This NEC-5 build has known errors over real ground. Get the x13 update from LLNL.";
    }
    try {
      await access(join(dirname(this.o.path), "EZParam.txt"));
      info.notes.push("A file called EZParam.txt beside NEC-5 changes how it treats buried wires. Results may differ from other setups.");
    } catch { /* the usual case */ }
    return info;
  }

  review(_c: Compiled, m: Mesh, _g: Ground): Issue[] {
    const out: Issue[] = [];
    // The limit on segments belongs to a band, so it is checked where bands are known. With 1,000, the first result takes 4 seconds, and with 3,000 a
    // whole band takes almost two minutes (research/results/big-models-2026-12-27.txt).
    if (m.segments > 1000 && m.segments <= this.capabilities.maxSegments) {
      out.push({ level: "info", code: "engine-slow", message: `This is a big model (${m.segments.toLocaleString("en-US")} segments), so results ${m.segments > 3000 ? "can take several minutes" : "take longer"}.`, fixes: [] });
    }
    return out;
  }

  describe(job: Job) {
    return writeDeck(job.mesh, job.frequencies.map((f) => ({ f, pattern: job.patterns.includes(f) ? "full" as const : false as const }))).replace(/\r/g, "");
  }

  async run(job: Job, onResult: (r: FrequencyResult) => void, signal: AbortSignal): Promise<RunStats> {
    const t0 = performance.now(), { mesh } = job;
    if (!job.frequencies.length) return { runs: 0, seconds: 0 };
    const points: DeckPoint[] = job.frequencies.map((f) => ({ f, pattern: !job.patterns.includes(f) ? false : job.rough === "only" ? "rough" : "full" }));
    // Someone is waiting for the first point, so it goes ahead alone, with a rough pattern when a full one can follow.
    const [first, ...rest] = points, groups: DeckPoint[][] = [];
    const ahead: DeckPoint = first.pattern && job.rough ? { ...first, pattern: "rough" } : first;
    if (ahead.pattern !== first.pattern) groups.push([first]);
    // Starting a process costs more than solving a small model, so small models use fewer of them.
    const each = Math.max(1, Math.ceil(rest.length / Math.min(mesh.segments < SMALL ? 5 : atOnce(mesh.segments), this.o.parallel)));
    for (let i = 0; i < rest.length; i += each) groups.push(rest.slice(i, i + each));

    const own = new AbortController(), both = AbortSignal.any([signal, own.signal]);
    try {
      const go = async (group: DeckPoint[]) => { for (const r of await this.batch(mesh, group, both)) if (!signal.aborted) onResult(r); };
      const lead = go([ahead]);
      if (groups.length) await Promise.race([lead, new Promise((done) => setTimeout(done, HEAD_START))]);
      await Promise.all([lead, ...groups.map(go)]);
    } catch (e) {
      own.abort(); // one failure means that the others would fail too
      throw signal.aborted || this.closing.signal.aborted ? new Cancelled() : e;
    }
    return { runs: groups.length + 1, seconds: (performance.now() - t0) / 1000 };
  }

  /** Stop everything that is running, and remove temporary folders. The engine can't be used after this. */
  async dispose() {
    this.closing.abort();
    await Promise.allSettled(this.active);
    if (this.root) await rm(await this.root, { recursive: true, force: true }).catch(() => {});
    this.root = null; this.free = [];
  }

  private async batch(mesh: Mesh, points: DeckPoint[], signal: AbortSignal): Promise<FrequencyResult[]> {
    const g = mesh.ground;
    const named = points.map((p, i) => ({ ...p, ...(g.kind === "real" ? { table: `g${i}.nex` } : {}) }));
    const tables = g.kind === "real" ? named.map((p) => ({ name: p.table!, key: tableKey(g, p.f) })) : [];
    const { text, stdout } = await this.launch(writeDeck(mesh, named), tables, signal, this.o.limit(mesh.segments) * points.length);
    return parseOutput(text, mesh, points, stdout);
  }

  // ---------- processes ----------

  private slot(signal: AbortSignal): Promise<void> {
    if (signal.aborted) return Promise.reject(new Cancelled());
    if (this.running < this.o.parallel) { this.running++; return Promise.resolve(); }
    return new Promise((resolve, reject) => {
      const w = { go: resolve, signal, stop: () => { this.waiting = this.waiting.filter((x) => x !== w); reject(new Cancelled()); } };
      signal.addEventListener("abort", w.stop, { once: true });
      this.waiting.push(w);
    });
  }
  private release() {
    const next = this.waiting.shift();
    if (!next) { this.running--; return; }
    next.signal.removeEventListener("abort", next.stop);
    next.go();
  }

  private async folder() {
    this.root ??= mkdtemp(join(this.o.tempDir, "n5-")); // the engine allows 140 characters for a path
    const root = await this.root, have = this.free.pop();
    if (have) return have;
    const dir = join(root, String(this.folders++));
    await mkdir(dir, { recursive: true });
    return dir;
  }

  private launch(deck: string, tables: { name: string; key: string }[], signal: AbortSignal, timeout: number) {
    const job = this.launchNow(deck, tables, AbortSignal.any([signal, this.closing.signal]), timeout);
    this.active.add(job);
    const over = () => { this.active.delete(job); };
    job.then(over, over);
    return job;
  }

  private async launchNow(deck: string, tables: { name: string; key: string }[], signal: AbortSignal, timeout: number) {
    await this.slot(signal);
    let dir = "";
    try {
      dir = await this.folder();
      const input = join(dir, "in.nec"), output = join(dir, "out.txt");
      await Promise.all([rm(output, { force: true }), writeFile(input, deck, "latin1")]);
      const before = await Promise.all(tables.map((t) => this.fetchTable(t.key, join(dir, t.name))));
      const stdout = await this.spawn(dir, signal, timeout);
      let text = "";
      try { text = await readFile(output, "latin1"); } catch { throw explain("", stdout); }
      await Promise.all(tables.map((t, i) => this.storeTable(t.key, join(dir, t.name), before[i])));
      return { text, stdout };
    } finally {
      if (dir) this.free.push(dir);
      this.release();
    }
  }

  private spawn(cwd: string, signal: AbortSignal, timeout: number): Promise<string> {
    return new Promise((resolve, reject) => {
      if (signal.aborted) { reject(new Cancelled()); return; }
      const child = spawn(this.o.path, ["in.nec", "out.txt"], { cwd, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
      let said = "", why: Error | null = null;
      const stop = (e: Error) => { why ??= e; child.kill(); };
      const cancel = () => stop(new Cancelled());
      const timer = setTimeout(() => stop(new EngineError(`The engine was still busy after ${Math.round(timeout / 1000)} seconds, so it was stopped.`)), timeout);
      signal.addEventListener("abort", cancel, { once: true });
      const done = () => { clearTimeout(timer); signal.removeEventListener("abort", cancel); };
      child.stdout.on("data", (d: Buffer) => { if (said.length < 1e5) said += d.toString("latin1"); });
      child.stderr.on("data", (d: Buffer) => { if (said.length < 1e5) said += d.toString("latin1"); });
      child.on("error", (e) => { done(); reject(why ?? new EngineLost("The engine couldn't be started.", e.message)); });
      child.on("close", () => { done(); if (why) reject(why); else resolve(said); }); // the exit code is always 0
    });
  }

  // ---------- ground tables ----------
  // Building one takes most of the time of a run over real ground. They depend on the soil and frequency, not on the antenna.

  private ready: Promise<unknown> | null = null;
  private cachePath(key: string) { return join(this.o.cacheDir, `${key}.nex`); }

  private async fetchTable(key: string, to: string): Promise<number> {
    this.ready ??= mkdir(this.o.cacheDir, { recursive: true }).then(() => this.trimCache()).catch(() => {});
    await this.ready;
    await rm(to, { force: true });
    try {
      const from = this.cachePath(key);
      await copyFile(from, to);
      void utimes(from, new Date(), new Date()).catch(() => {});
      return (await stat(to)).size;
    } catch { return 0; }
  }

  /** The engine adds to a table when a model needs a larger range, so keep whichever is bigger. One at a time for each table. */
  private async storeTable(key: string, from: string, before: number) {
    const turn = (this.storing.get(key) ?? Promise.resolve()).then(() => this.keepBigger(this.cachePath(key), from, before));
    this.storing.set(key, turn);
    await turn;
    if (this.storing.get(key) === turn) this.storing.delete(key);
  }
  private storing = new Map<string, Promise<void>>();

  private async keepBigger(cached: string, from: string, before: number) {
    try {
      const size = (await stat(from)).size;
      if (size <= before || size <= (await stat(cached).then((s) => s.size, () => 0))) return;
      const temp = `${cached}.${process.pid}.${Math.random().toString(36).slice(2)}`;
      await copyFile(from, temp);
      await rename(temp, cached).catch(() => unlink(temp).catch(() => {}));
    } catch { /* a missing cache only costs time */ }
  }

  private async trimCache() {
    const names = await readdir(this.o.cacheDir);
    const stale = names.filter((n) => !n.endsWith(".nex"));
    await Promise.all(stale.map((n) => unlink(join(this.o.cacheDir, n)).catch(() => {})));
    if (names.length <= CACHE_LIMIT) return;
    const aged = await Promise.all(names.filter((n) => n.endsWith(".nex")).map(async (n) => ({ n, t: (await stat(join(this.o.cacheDir, n))).mtimeMs })));
    aged.sort((a, b) => a.t - b.t);
    await Promise.all(aged.slice(0, aged.length - CACHE_LIMIT * 0.8).map((x) => unlink(join(this.o.cacheDir, x.n)).catch(() => {})));
  }
}

const tableKey = (g: Extract<Ground, { kind: "real" }>, f: number) =>
  createHash("sha1").update(`${g.er}|${g.sigma}|${f.toFixed(6)}`).digest("hex").slice(0, 20);

/** Where NEC-5 is usually found. The newest-looking build wins. */
export async function findNec5(extra: (string | undefined)[] = []): Promise<string | null> {
  for (const p of [...extra, process.env.NEC5_EXE]) {
    if (!p) continue;
    try { await access(p); return p; } catch { /* keep looking */ }
  }
  const win = process.platform === "win32", drive = win ? "C:\\" : "/mnt/c/";
  const roots = [drive, ...["Applications", "Program Files", "Program Files (x86)", "Tools", "Ham", "Radio"].map((d) => join(drive, d))];
  const found: string[] = [];
  const look = async (dir: string, depth: number, inside: boolean): Promise<void> => {
    let list;
    try { list = await readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const match = /nec-?\s?5/i.test(e.name);
      if (e.isFile() && /^nec5(cl|x64).*\.exe$/i.test(e.name) && !/32/.test(e.name)) found.push(join(dir, e.name));
      else if (e.isDirectory() && depth > 0 && (inside || match) && !/source/i.test(e.name)) await look(join(dir, e.name), depth - 1, true);
    }
  };
  for (const r of roots) await look(r, 3, false);
  const score = (p: string) => +(/x(\d+)\.exe$/i.exec(basename(p))?.[1] ?? 0) % 64; // x13 beats a plain build, x64 isn't a version
  return found.sort((a, b) => score(b) - score(a))[0] ?? null;
}
