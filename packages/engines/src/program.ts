// What NEC-4.2 and NEC-5 have in common: each is a program of its own, which reads one file and writes another. Every process gets a folder, and only a limited
// number run at once.

import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { availableParallelism, tmpdir, totalmem } from "node:os";
import { join } from "node:path";
import type { Compiled, Ground, Issue, Mesh, MeshRules } from "@app/core";
import { Cancelled, type Capabilities, type Engine, EngineBusy, EngineError, type EngineInfo, EngineLost, type FrequencyResult, type Job, type RunStats } from "./types.ts";

export interface ProgramOptions {
  path: string;
  tempDir?: string;
  parallel?: number;
  /** How long one frequency may take, in milliseconds. */
  limit?: (segments: number) => number;
  /** Arguments that come before the names of the files. */
  first?: string[];
}

/** One frequency of a run, and whether it needs a pattern. */
export interface Point { f: number; pattern: false | "rough" | "full" }
/** Work in the folder of a process, just before and just after it. */
export interface Around { before?: (dir: string) => Promise<void>; after?: (dir: string) => Promise<void> }

/** Measured with apps/desktop/test/speed.spec.ts: processes started together slow each other down. */
const HEAD_START = 50; // ms
const SMALL = 150; // segments
/**
 * 5,400 segments take NEC-5 91 s and 460 MB on the development PC with nothing else going on. It is more than twice as
 * long when others run beside it, and longer still on a slow PC.
 */
const patience = (segments: number) => 120_000 + 780_000 * Math.min(1, segments / 6000) ** 2;
/** The engine keeps a square of complex numbers in memory. All of them together may take 40% of what the PC has. */
const atOnce = (segments: number) => Math.max(1, Math.floor((0.4 * totalmem()) / (16 * segments ** 2)));

/** Reads a file again that something else holds for a moment, such as a virus scanner. */
async function insist<T>(read: () => Promise<T>): Promise<T> {
  for (let wait = 20; ; wait *= 2) {
    try { return await read(); } catch (e) {
      if (wait > 400 || !["EBUSY", "EPERM", "EACCES", "UNKNOWN"].includes((e as NodeJS.ErrnoException).code ?? "")) throw e;
      await new Promise((done) => setTimeout(done, wait));
    }
  }
}

export abstract class ProgramEngine implements Engine {
  abstract readonly id: string;
  abstract readonly rules: MeshRules;
  abstract readonly capabilities: Capabilities;
  abstract detect(): Promise<EngineInfo>;
  abstract describe(job: Job): string;
  /** Solves these frequencies in one process. */
  protected abstract batch(mesh: Mesh, points: Point[], signal: AbortSignal): Promise<FrequencyResult[]>;
  /** What to say when the program ended without writing its file. */
  protected abstract failed(said: string): EngineError;
  /** What to type for a program that asks for the names of its files, although it was started with them. */
  protected readonly typed: string | null = null;
  /** The most frequencies that one process may solve. */
  protected readonly together: number = Infinity;

  protected readonly path: string;
  protected readonly limit: (segments: number) => number;
  private readonly first: string[];
  private readonly tempDir: string;
  private readonly parallel: number;
  private root: Promise<string> | null = null;
  private closing = new AbortController();
  private active = new Set<Promise<unknown>>();
  private free: string[] = [];
  private folders = 0;
  private running = 0;
  private waiting: { go: () => void; signal: AbortSignal; stop: () => void }[] = [];

  constructor(o: ProgramOptions) {
    this.path = o.path;
    this.first = o.first ?? [];
    this.tempDir = o.tempDir ?? tmpdir();
    this.parallel = o.parallel ?? Math.min(8, Math.max(1, availableParallelism() - 1));
    this.limit = o.limit ?? patience;
  }

  review(_c: Compiled, m: Mesh, _g: Ground): Issue[] {
    const out: Issue[] = [];
    // The limit on segments belongs to a band, so it is checked where bands are known. With 1,000, the first result takes 4 seconds, and with 3,000 a
    // whole band takes almost two minutes.
    if (m.segments > 1000 && m.segments <= this.capabilities.maxSegments) {
      out.push({ level: "info", code: "engine-slow", message: `This is a big model (${m.segments.toLocaleString("en-US")} segments), so results ${m.segments > 3000 ? "can take several minutes" : "take longer"}.`, fixes: [] });
    }
    return out;
  }

  async run(job: Job, onResult: (r: FrequencyResult) => void, signal: AbortSignal): Promise<RunStats> {
    const t0 = performance.now(), { mesh } = job;
    if (!job.frequencies.length) return { runs: 0, seconds: 0 };
    const points: Point[] = job.frequencies.map((f) => ({ f, pattern: !job.patterns.includes(f) ? false : job.rough === "only" ? "rough" : "full" }));
    // Someone is waiting for the first point, so it goes ahead alone, with a rough pattern when a full one can follow.
    const [first, ...rest] = points, groups: Point[][] = [];
    const ahead: Point = first.pattern && job.rough ? { ...first, pattern: "rough" } : first;
    if (ahead.pattern !== first.pattern) groups.push([first]);
    // Starting a process costs more than solving a small model, so small models use fewer of them.
    const each = Math.max(1, Math.min(this.together, Math.ceil(rest.length / Math.min(mesh.segments < SMALL ? 5 : atOnce(mesh.segments), this.parallel))));
    for (let i = 0; i < rest.length; i += each) groups.push(rest.slice(i, i + each));

    const own = new AbortController(), both = AbortSignal.any([signal, own.signal]);
    try {
      const go = async (group: Point[]) => { for (const r of await this.batch(mesh, group, both)) if (!signal.aborted) onResult(r); };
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
    if (this.root) await rm(await this.root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
    this.root = null; this.free = [];
  }

  // ---------- processes ----------

  private slot(signal: AbortSignal): Promise<void> {
    if (signal.aborted) return Promise.reject(new Cancelled());
    if (this.running < this.parallel) { this.running++; return Promise.resolve(); }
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
    this.root ??= mkdtemp(join(this.tempDir, "nec-")); // NEC-5 allows 140 characters for a path
    const root = await this.root, have = this.free.pop();
    if (have) return have;
    const dir = join(root, String(this.folders++));
    await mkdir(dir, { recursive: true });
    return dir;
  }

  /** Runs the program on this input. The answer is the file that it wrote, and what it said on the way. */
  protected launch(deck: string, signal: AbortSignal, timeout: number, around: Around = {}): Promise<{ text: string; stdout: string }> {
    const job = this.launchNow(deck, around, AbortSignal.any([signal, this.closing.signal]), timeout);
    this.active.add(job);
    const over = () => { this.active.delete(job); };
    job.then(over, over);
    return job;
  }

  private async launchNow(deck: string, around: Around, signal: AbortSignal, timeout: number) {
    await this.slot(signal);
    let dir = "", over = false;
    try {
      dir = await this.prepare(deck, around);
      const stdout = await this.spawn(dir, signal, timeout);
      let text = "";
      try { text = await insist(() => readFile(join(dir, "out.txt"), "latin1")); } catch { throw this.failed(stdout); }
      await around.after?.(dir);
      over = true;
      return { text, stdout };
    } finally {
      if (dir) this.leave(dir, over);
      this.release();
    }
  }

  /** A folder with the input in it. If something still holds a file there, another folder takes its place. */
  private async prepare(deck: string, around: Around): Promise<string> {
    for (let left = 3; ; left--) {
      const dir = await this.folder();
      try {
        await Promise.all([rm(join(dir, "out.txt"), { force: true }), writeFile(join(dir, "in.nec"), deck, "latin1")]);
        await around.before?.(dir);
        return dir;
      } catch (e) {
        this.leave(dir, false);
        if (!left) throw new EngineError("The temporary files for the engine couldn't be written.", String(e));
      }
    }
  }

  /** Windows can hold the files of a program for a moment after it was stopped, so its folder isn't used again. */
  private leave(dir: string, again: boolean) {
    if (again) this.free.push(dir);
    else void rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  }

  private spawn(cwd: string, signal: AbortSignal, timeout: number): Promise<string> {
    return new Promise((resolve, reject) => {
      if (signal.aborted) { reject(new Cancelled()); return; }
      const child = spawn(this.path, [...this.first, "in.nec", "out.txt"], { cwd, stdio: [this.typed === null ? "ignore" : "pipe", "pipe", "pipe"], windowsHide: true });
      let said = "", why: Error | null = null;
      const stop = (e: Error) => { why ??= e; child.kill("SIGKILL"); }; // a script that starts the engine could ignore anything else
      const cancel = () => stop(new Cancelled());
      const timer = setTimeout(() => stop(new EngineBusy(`The engine was still busy after ${Math.round(timeout / 1000)} seconds, so it was stopped.`)), timeout);
      signal.addEventListener("abort", cancel, { once: true });
      const done = () => { clearTimeout(timer); signal.removeEventListener("abort", cancel); };
      child.stdin?.on("error", () => {}); // it may end without having read anything
      child.stdin?.end(this.typed ?? "");
      child.stdout!.on("data", (d: Buffer) => { if (said.length < 1e5) said += d.toString("latin1"); });
      child.stderr!.on("data", (d: Buffer) => { if (said.length < 1e5) said += d.toString("latin1"); });
      child.on("error", (e) => { done(); reject(why ?? new EngineLost("The engine couldn't be started.", e.message)); });
      child.on("exit", () => { if (why) { done(); reject(why); } }); // what a script started can keep the output open long after that
      child.on("close", () => { done(); if (why) reject(why); else resolve(said); }); // NEC-5's exit code is always 0, and nothing is known about others
    });
  }
}
