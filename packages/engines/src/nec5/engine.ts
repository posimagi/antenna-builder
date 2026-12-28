// Runs NEC-5, and keeps the ground tables that it makes.

import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { access, copyFile, mkdir, readdir, rename, rm, stat, unlink, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import type { Ground, Mesh, MeshRules } from "@app/core";
import { ProgramEngine, type ProgramOptions } from "../program.ts";
import { EngineBusy, EngineError, type EngineInfo, EngineLost, type FrequencyResult, type Job } from "../types.ts";
import { type DeckPoint, writeDeck } from "./deck.ts";
import { buildMarker, explain, isNec5, parseOutput } from "./parse.ts";

export interface Nec5Options extends ProgramOptions {
  /** Where ground tables are kept between sessions. */
  cacheDir?: string;
}

const CACHE_LIMIT = 1500; // tables, at roughly 200 to 300 kB each
const OLDEST_GOOD = 13;

/**
 * NEC-5 needs short segments at open ends. Beside a feedpoint they matter where the voltage is
 * high, as on an end-fed wire, and do no harm elsewhere. With both, 30 per half wave is better than 80 equal ones.
 * 50 leaves half the error of 30, and takes 5 to 50 ms longer for most antennas.
 */
export const NEC5_RULES: MeshRules = { density: 50, tips: 1 / 32, feeds: 1 / 8, ends: 1 / 8, loads: null, shortest: 1, reach: 1.5, joins: 1e-4 };

export class Nec5Engine extends ProgramEngine {
  readonly id = "nec5";
  readonly rules = NEC5_RULES;
  readonly capabilities = { buriedWires: true, sourceAt: "segment-end" as const, maxSegments: 6000 };
  private cacheDir: string;

  constructor(o: Nec5Options) { super(o); this.cacheDir = o.cacheDir ?? join(o.tempDir ?? tmpdir(), "antenna-builder-ground"); }
  protected failed(said: string) { return explain("", said); }

  async detect(): Promise<EngineInfo> {
    const info: EngineInfo = { id: this.id, name: "NEC-5", path: this.path, version: null, ok: false, rules: this.rules, notes: [] };
    try { await access(this.path, constants.R_OK); } catch { return { ...info, problem: "There is no program at this location." }; }
    const deck = ["CE check", "GW 1 10 0 -5 0 0 5 0 0.001", "GE 0", "FR 0 1 0 0 14.1", "EX 0 1 5 2 1 0", "XQ", "EN", ""].join("\r\n");
    let r: { text: string; stdout: string };
    try { r = await this.launch(deck, AbortSignal.timeout(15_000), 10_000); } catch (e) {
      if (e instanceof EngineLost && process.platform !== "win32" && /\.exe$/i.test(this.path)) return { ...info, problem: "This is a program for Windows, so it can't run here." };
      return { ...info, stranger: !(e instanceof EngineLost || e instanceof EngineBusy), problem: e instanceof EngineError ? e.message : "This program didn't respond like NEC-5." };
    }
    if (!isNec5(r.text)) return { ...info, stranger: true, problem: "This program isn't NEC-5." };
    if (!r.text.includes("ANTENNA INPUT PARAMETERS")) return { ...info, problem: "NEC-5 started but gave no result for a simple test." };
    info.version = buildMarker(r.text);
    info.ok = true;
    if (!info.version || +info.version.slice(1) < OLDEST_GOOD) {
      info.problem = "This NEC-5 build has known errors over real ground. Get the x13 update from LLNL.";
    }
    try {
      await access(join(dirname(this.path), "EZParam.txt"));
      info.notes.push("A file called EZParam.txt beside NEC-5 changes how it treats buried wires. Results may differ from other setups.");
    } catch { /* the usual case */ }
    return info;
  }

  describe(job: Job) {
    return writeDeck(job.mesh, job.frequencies.map((f) => ({ f, pattern: job.patterns.includes(f) ? "full" as const : false as const }))).replace(/\r/g, "");
  }

  protected async batch(mesh: Mesh, points: DeckPoint[], signal: AbortSignal): Promise<FrequencyResult[]> {
    const g = mesh.ground;
    const named = points.map((p, i) => ({ ...p, ...(g.kind === "real" ? { table: `g${i}.nex` } : {}) }));
    const tables = g.kind === "real" ? named.map((p) => ({ name: p.table!, key: tableKey(g, p.f) })) : [];
    let sizes: number[] = [];
    const { text, stdout } = await this.launch(writeDeck(mesh, named), signal, this.limit(mesh.segments) * points.length, {
      before: async (dir) => { sizes = await Promise.all(tables.map((t) => this.fetchTable(t.key, join(dir, t.name)))); },
      after: async (dir) => { await Promise.all(tables.map((t, i) => this.storeTable(t.key, join(dir, t.name), sizes[i]))); },
    });
    return parseOutput(text, mesh, points, stdout);
  }

  // ---------- ground tables ----------
  // Building one takes most of the time of a run over real ground. They depend on the soil and frequency, not on the antenna.

  private ready: Promise<unknown> | null = null;
  private cachePath(key: string) { return join(this.cacheDir, `${key}.nex`); }

  private async fetchTable(key: string, to: string): Promise<number> {
    this.ready ??= mkdir(this.cacheDir, { recursive: true }).then(() => this.trimCache()).catch(() => {});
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
    const names = await readdir(this.cacheDir);
    const stale = names.filter((n) => !n.endsWith(".nex"));
    await Promise.all(stale.map((n) => unlink(join(this.cacheDir, n)).catch(() => {})));
    if (names.length <= CACHE_LIMIT) return;
    const aged = await Promise.all(names.filter((n) => n.endsWith(".nex")).map(async (n) => ({ n, t: (await stat(join(this.cacheDir, n))).mtimeMs })));
    aged.sort((a, b) => a.t - b.t);
    await Promise.all(aged.slice(0, aged.length - CACHE_LIMIT * 0.8).map((x) => unlink(join(this.cacheDir, x.n)).catch(() => {})));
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
