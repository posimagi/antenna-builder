// Runs NEC-4.2, which some people bought before there was NEC-5. Nobody who works on this app has it: everything here comes from public descriptions.
// So it takes no chances where they leave something open, and it says that it hasn't been tried.

import { constants } from "node:fs";
import { access, readdir, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import type { Mesh, MeshRules } from "@app/core";
import { type Around, type Point, ProgramEngine, type ProgramOptions } from "../program.ts";
import { type Dialect, plan, writeNec2 } from "../nec2/deck.ts";
import { NEC2_RULES } from "../nec2/engine.ts";
import { Cancelled, EngineBusy, EngineError, type EngineInfo, EngineLost, type FrequencyResult, type Job } from "../types.ts";
import { explainNec4, impedanceIn, parseNec4, versionOfNec4, type Z } from "./parse.ts";

/** Like NEC-2's, because the two describe the current on a segment in the same way, and place a source in the middle of one. */
export const NEC4_RULES: MeshRules = NEC2_RULES;

/** Ground 3 came with NEC-4.2. Older ones have 2. A ring is written out, because it isn't known whether NEC-4 leaves out resistance as NEC-5 does. */
const dialect = (soil: number): Dialect => ({ rings: false, soil, width: 80 });
const EOL = process.platform === "win32" ? "\r\n" : "\n";
const MOST = 6000; // segments

interface Known extends Z { height: number }
/**
 * What NEC-2 and NEC-5 say about a dipole of 10 m on 14.1 MHz: within 6 ohms of each other. So close to the soil, every other kind of ground gives something
 * else: 0.4 - j64 ohms for a perfect one, and 48 + j362 for NEC-2's approximation. So a version that takes the number of the ground for something else is noticed.
 */
const FREE: Known = { height: 0, re: 65, im: -49 }, LOW: Known = { height: 0.3, re: 93, im: 11 };
const near = (z: Z, to: Z) => Math.hypot(z.re - to.re, z.im - to.im) < 15;
const show = ({ re, im }: Z) => `${re.toFixed(0)} ${im < 0 ? "−" : "+"} j${Math.abs(im).toFixed(0)} Ω`;

export class Nec4Engine extends ProgramEngine {
  readonly id = "nec4";
  readonly rules = NEC4_RULES;
  /** Programs such as nec4d1200.exe have their limit in their name. */
  readonly capabilities: { buriedWires: boolean; sourceAt: "segment-center"; maxSegments: number };
  protected override readonly typed = `in.nec${EOL}out.txt${EOL}`;
  protected override readonly together = 1;
  private soil: Promise<number> | null = null;

  constructor(o: ProgramOptions) {
    super(o);
    this.capabilities = { buriedWires: true, sourceAt: "segment-center", maxSegments: Math.min(MOST, +(/nec4\D{0,3}(\d{3,5})/i.exec(basename(o.path))?.[1] ?? MOST)) };
  }
  protected failed(said: string) { return explainNec4("", said); }

  async detect(): Promise<EngineInfo> {
    const info: EngineInfo = { id: this.id, name: "NEC-4", path: this.path, version: null, ok: false, rules: this.rules, notes: [] };
    try { await access(this.path, constants.R_OK); } catch { return { ...info, problem: "There is no program at this location." }; }
    try {
      const z = await this.test(FREE);
      if (this.title !== null && !near(z, FREE)) return { ...info, problem: `NEC-4 started, but its answer for a test antenna is ${show(z)}, and it should be about ${show(FREE)}.` };
    } catch (e) {
      if (e instanceof EngineLost && process.platform !== "win32" && /\.exe$/i.test(this.path)) return { ...info, problem: "This is a program for Windows, so it can't run here." };
      if (this.title === null) return { ...info, stranger: !(e instanceof EngineLost || e instanceof EngineBusy), problem: e instanceof EngineError ? e.message : "This program didn't respond like NEC-4." };
      return { ...info, problem: "NEC-4 started but gave no result for a simple test." };
    }
    if (this.title === null) return { ...info, stranger: true, problem: "This program isn't NEC-4." };
    try { await this.ground(); } catch (e) { return { ...info, problem: `NEC-4 started but can't calculate with real soil. ${e instanceof EngineError ? e.message : ""}`.trim() }; }
    const name = `NEC-${this.title || 4}`;
    return { ...info, name, version: "", ok: true, notes: [`${name} hasn't been tested with this app. Check its results against NEC-2.`] };
  }

  describe(job: Job) {
    return writeNec4(job.mesh, job.frequencies.map((f) => ({ f, pattern: job.patterns.includes(f) ? "full" as const : false as const })), 3);
  }

  protected async batch(mesh: Mesh, points: Point[], signal: AbortSignal): Promise<FrequencyResult[]> {
    const soil = mesh.ground.kind === "real" ? await this.ground() : 3;
    const { text, stdout } = await this.ask(writeNec4(mesh, points, soil), signal, this.limit(mesh.segments) * points.length);
    return parseNec4(text, mesh, plan(mesh), points, stdout);
  }

  /** Which kind of ground this one has for real soil. It is asked once, and only trusted if the answer is right. */
  private ground(): Promise<number> {
    this.soil ??= (async () => {
      let why: unknown;
      for (const soil of [3, 2]) try {
        const z = await this.test(LOW, soil);
        if (near(z, LOW)) return soil;
        why = new EngineError(`Its answer for a test antenna over average soil is ${show(z)}, and it should be about ${show(LOW)}.`);
      } catch (e) { why = e; if (e instanceof EngineLost || e instanceof Cancelled) break; }
      this.soil = null;
      throw why;
    })();
    return this.soil;
  }

  /** The impedance of a dipole of 10 m on 14.1 MHz, at this height over average soil, or in free space. */
  private async test({ height }: Known, soil?: number): Promise<Z> {
    const deck = ["CE CHECK", `GW 1 11 0 -5 ${height} 0 5 ${height} 0.001`, `GE ${soil ? 1 : 0}`, "FR 0 1 0 0 14.1", ...(soil ? [`GN ${soil} 0 0 0 13 0.005`] : []), "EX 0 1 6 0 1 0", "XQ", "EN"];
    const { text, stdout } = await this.ask(deck.join("\n"), AbortSignal.timeout(60_000), 15_000);
    this.title ??= versionOfNec4(text);
    const z = impedanceIn(text);
    if (!z) throw explainNec4(text, stdout);
    return z;
  }
  private title: string | null = null;

  /** The folder is emptied first: NEC-4 leaves its ground tables there, and must not find those of another soil or frequency. */
  private ask(deck: string, signal: AbortSignal, timeout: number) {
    const around: Around = { before: async (dir) => { for (const name of await readdir(dir)) if (name !== "in.nec") await rm(join(dir, name), { recursive: true, force: true }); } };
    return this.launch(`${deck.trimEnd()}\n`.replace(/\n/g, EOL), signal, timeout, around);
  }
}

/** NEC-4's input is like NEC-2's. Exponents are written with a capital E, as Fortran does. */
export const writeNec4 = (m: Mesh, points: Point[], soil: number) => writeNec2(m, plan(m), points, dialect(soil)).toUpperCase();
