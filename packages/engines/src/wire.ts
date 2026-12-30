// The optional wire solvers take one frequency per worker, in both apps.
import { type Compiled, type Ground, type Issue, type Mesh, type MeshRules } from "@app/core";
import { NEC5_RULES } from "./nec5/deck.ts";
import { gridFor } from "./cards.ts";
import { Pool, type Runner } from "./pool.ts";
import { Cancelled, type Engine, EngineError, type EngineInfo, type FrequencyResult, type Grid, type Job } from "./types.ts";

export const WIRES = [
  { path: "galerkin", name: "Galerkin", version: "beta", included: true },
  { path: "sommerwire", name: "Sommerwire", version: "beta", included: true },
] as const;
export type WireId = typeof WIRES[number]["path"];
export const isWire = (path?: string): path is WireId => WIRES.some(w => w.path === path);
export interface WireTask { id: WireId; mesh: Mesh; f: number; grid?: Grid; sweep: boolean }
export interface WireReply { result?: FrequencyResult; error?: string; lost?: string }
type Spawn = (reply: (r: WireReply) => void, died: (why: string) => void) => Runner<WireTask>;

const rules: MeshRules = { ...NEC5_RULES, buriedInsulation: true };
const automatic: MeshRules = { ...rules, density: 20, tips: 1, feeds: 1, ends: 1, variableSpacing: true };

export class WireEngine extends Pool<WireTask, WireReply> implements Engine {
  readonly id: WireId;
  readonly rules: MeshRules;
  readonly capabilities;
  readonly leaks = true as const;
  protected name: string;
  private startWorker: Spawn;
  constructor(id: WireId, startWorker: Spawn, parallel = 2) {
    super(parallel);
    this.id = id;
    this.startWorker = startWorker;
    this.name = WIRES.find(w => w.path === id)!.name;
    this.rules = id === "galerkin" ? rules : automatic;
    this.capabilities = { buriedWires: true, sourceAt: "segment-end" as const, maxSegments: id === "galerkin" ? 2000 : 2500 };
  }
  protected spawn(reply: (r: WireReply) => void, died: (why: string) => void) { return this.startWorker(reply, died); }
  async detect(): Promise<EngineInfo> {
    const notes = this.id === "galerkin"
      ? ["Slower on large antennas. This build changes how currents cross the soil surface. Check the result with more segments, especially near ground."]
      : ["Uses automatic wire spacing. For a single antenna port. Check very low wires with another engine."];
    return { id: this.id, path: this.id, name: this.name, version: "beta", rules: this.rules, ok: true, notes };
  }
  review(_c: Compiled, m: Mesh, ground: Ground, mhz: number): Issue[] {
    const out: Issue[] = [];
    const issue = (level: Issue["level"], code: string, message: string) => out.push({ level, code: "engine-" + code, message, fixes: [] });
    if (this.id === "sommerwire") {
      if (m.ports.length !== 1) issue("error", "ports", "Sommerwire needs a single antenna port here. Try Galerkin for more ports.");
      if (m.wires.some(w => w.boom?.length)) issue("error", "boom", "Use Galerkin or NEC-2 to include the effect of this metal boom.");
      if (new Set(m.wires.filter(w => w.insulation).map(w => JSON.stringify(w.insulation))).size > 1)
        issue("error", "material", "This model uses different types of insulation. Use Galerkin to keep them all.");
    }
    if (ground.kind === "real") {
      if (m.touchesSoil) issue("warn", "underground", "Results for buried wires are experimental. Check them against measurements or another engine.");
      if (m.wires.some(w => Math.min(w.a[2], w.b[2]) > 0 && Math.min(w.a[2], w.b[2]) < Math.max(3 * (w.radius + (w.insulation?.thickness ?? 0)), Math.min(0.03, 0.1 / mhz))))
        issue("warn", "clearance", "A wire is very close to the soil. Small changes in height, insulation, or segment length can change the result considerably.");
      if (!m.touchesSoil && m.wires.some(w => Math.min(w.a[2], w.b[2]) < 1e-6))
        issue("error", "contact", "Model the connection to ground with explicit radials or a buried conductor, or lift the end above ground.");
    }
    return out;
  }
  describe(job: Job) { return JSON.stringify({ engine: this.id, ...job }, null, 2); }
  async run(job: Job, onResult: (r: FrequencyResult) => void, signal: AbortSignal) {
    const t = performance.now(), stop = new AbortController(), both = AbortSignal.any([signal, stop.signal]);
    const { mesh, frequencies } = job;
    try {
      await Promise.all(frequencies.map(async (f) => {
        const pattern = job.patterns.includes(f), rough = job.rough === "only";
        const grid = pattern ? gridFor(mesh, f, rough) : undefined;
        const { result, error } = await this.ask({ id: this.id, mesh, f, grid, sweep: !pattern && frequencies.length > 3 }, both, 120_000);
        if (!result) throw new EngineError(error || this.name + " couldn't calculate this antenna.");
        if (!both.aborted) onResult({ ...result, rough });
      }));
    } catch (e) {
      stop.abort();
      throw signal.aborted || this.closed ? new Cancelled() : e;
    }
    return { runs: frequencies.length, seconds: (performance.now() - t) / 1000 };
  }
}
