// The interface and the solver process together, with an engine that is only played: it answers after a while, needs a moment to stop, and sometimes
// fails or disappears. Whatever happens, every band has to end up with results, or with a reason for having none. For more of it, or something else:
// `set ROUNDS=1000&& set SEED=7&& npx vitest run apps/desktop/src/renderer/live.test.ts`

import { MessageChannel, type MessagePort as NodePort } from "node:worker_threads";
import { expect, it, vi } from "vitest";
import { type Project, updateBlock } from "@app/core";
import { Cancelled, type Engine, EngineError, type EngineInfo, EngineLost, type FrequencyResult, gridFor, type Job, NEC5_RULES } from "@app/engines";
import { bandOf, STARTERS } from "@app/parts";
import type { ToSolver } from "../shared/protocol.ts";
import { beginGesture, edit, endGesture, load, redo, setBand, setFocus, undo, useApp } from "./store.ts";

let seed = +(process.env.SEED ?? 5), gone = false;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647, upTo = (n: number) => Math.floor(random() * n), pick = <T,>(a: readonly T[]) => a[upTo(a.length)];
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Every antenna has 50 ohms and radiates the same everywhere. */
class Played implements Engine {
  readonly id = "nec5"; readonly rules = NEC5_RULES; readonly capabilities = { buriedWires: true, sourceAt: "segment-end" as const, maxSegments: 6000 };
  private path: string; private closed = false;
  constructor(path: string) { this.path = path; }
  async detect(): Promise<EngineInfo> { await pause(upTo(5)); return { id: this.id, name: "NEC-5", path: this.path, version: "x13", ok: !gone, rules: this.rules, notes: [] }; }
  review() { return []; }
  describe() { return ""; }
  async run({ mesh, frequencies, patterns, rough }: Job, on: (r: FrequencyResult) => void, signal: AbortSignal) {
    const ports = mesh.ports.length, y = new Float64Array(2 * ports * ports);
    for (let i = 0; i < ports; i++) y[2 * i * (ports + 1)] = 0.02;
    if (gone) throw new EngineLost("The engine couldn't be started.");
    if (random() < 0.02) throw new EngineError("The engine stopped.");
    for (const f of frequencies) {
      if (random() < 0.4) await pause(upTo(6));
      if (signal.aborted || this.closed) { await pause(upTo(25)); throw new Cancelled(); } // about as long as a process takes to end
      const grid = gridFor(mesh, f, rough === "only"), full = { grid, rough: rough === "only", fields: new Float32Array(ports * grid.thetas * grid.phis * 4).fill(0.1), currents: new Float32Array(ports * mesh.segments * 2).fill(0.01) };
      on({ f, ports, y, ...(patterns.includes(f) ? full : {}) });
    }
    return { runs: 1, seconds: 0 };
  }
  async dispose() { this.closed = true; await pause(upTo(10)); }
}
vi.mock("@app/engines", async (original) => ({ ...(await original<typeof import("@app/engines")>()), recognize: async (path: string) => { const engine = new Played(path); return { engine, info: await engine.detect() }; } }));

it("ends up with results for every band, whatever happens on the way", async () => {
  // The solver process, and the main process that starts it and allows any engine.
  const heard: ((e: unknown) => void)[] = [], tell = (data: unknown, ports: unknown[] = []) => { for (const f of heard) f({ data, ports }); }, { port1, port2 } = new MessageChannel();
  const its = (p: NodePort) => ({ on: (_: string, f: (e: unknown) => void) => { p.on("message", (data) => f({ data })); }, start() {}, postMessage: (m: unknown) => p.postMessage(m) });
  Object.defineProperty(process, "parentPort", { configurable: true, value: { on: (_: string, f: (e: unknown) => void) => { heard.push(f); }, postMessage: (m: { t: string }) => { if (m.t === "may") tell({ ...m, yes: true }); } } });
  await import("../solver/solver.ts");
  tell({}, [its(port2)]);

  let ready: ((e: unknown) => void) | undefined;
  vi.stubGlobal("window", { addEventListener: (_: string, f: (e: unknown) => void) => { ready = f; }, app: { connectSolver: () => {} } });
  const { compareWithDipole, connect, startSolver, trim } = await import("./solver.ts"), mine = { postMessage: (m: ToSolver) => port1.postMessage(m), onmessage: null as ((e: { data: unknown }) => void) | null };
  port1.on("message", (data) => mine.onmessage?.({ data }));
  startSolver(); ready!({ source: window, data: "solver-port", ports: [mine] });

  const get = useApp.getState, bands = (p: Project, list: string[]) => ({ ...p, bands: list }), starters = ["dipole", "efhw", "off-center", "fan"].map((id) => STARTERS.find((s) => s.id === id)!.project);
  const coax = () => edit((p) => updateBlock(p, "coax", { length: `${5 + upTo(20)} m` })), mast = () => edit((p) => updateBlock(p, p.blocks.find((b) => b.type === "mast")!.id, { height: `${8 + upTo(5)} m` }));
  const band = () => {
    const b = pick(["40m", "20m", "15m", "10m"]), have = get().project.bands;
    if (!have.includes(b)) { edit((p) => bands(p, [...p.bands, b])); setBand(b); } else if (have.length > 1) edit((p) => bands(p, p.bands.filter((x) => x !== b)));
  };
  const several = async (dragging: boolean, change: () => void) => { beginGesture(dragging); for (let k = 0; k < 4; k++) { change(); await pause(upTo(8)); } endGesture(random() < 0.8); };
  const actions: Record<string, () => unknown> = {
    coax, mast, band, undo, redo, "band again": band, "undo again": undo, look: () => setBand(pick(get().project.bands)), focus: () => { const b = bandOf(get().band); setFocus(b.from + (b.to - b.from) * pick([0.25, 0.5, 0.333])); },
    drag: () => several(true, mast), type: () => several(false, coax), cut: () => edit((p) => ({ ...p, wires: p.wires.slice(1) })), dipole: () => void compareWithDipole(), lose: () => { gone = true; },
    trim: () => { const d = get().project.blocks.find((b) => b.type === "element"); if (d) void trim(d.id, "length").catch(() => {}); },
  };
  /** What is still open. */
  const missing = () => {
    const s = get(), none = (b: string) => !s.answers[b]?.focus && !s.unfit[b];
    if (!s.engine?.ok) return "engine";
    if (s.busy) return "end of the calculation";
    if (!s.compiled.ok) return null;
    return (!s.fresh && !s.unfit[s.band] ? "fresh results" : s.project.bands.find(none)) ?? (s.stability || !s.fresh ? null : "stability");
  };

  load(structuredClone(starters[0]), null); connect("one");
  for (let n = 0; n < +(process.env.ROUNDS ?? 60); n++) {
    const did: string[] = [];
    if (random() < 0.1) { load(structuredClone(pick(starters)), null); did.push("open"); }
    if (random() < 0.05) { connect(pick(["one", "two"])); did.push("engine"); }
    for (let k = 1 + upTo(5); k > 0; k--) { const name = pick(Object.keys(actions)), wait = random() < 0.5 ? upTo(30) : 0; did.push(`${name}, ${wait} ms`); await actions[name](); if (wait) await pause(wait); }
    if (gone) { await pause(20); gone = false; connect(pick(["one", "two"])); }
    const t0 = performance.now(); while (missing() && performance.now() - t0 < 5000) await pause(2);
    expect(missing(), `round ${n}: ${did.join("; ")}. ${get().project.bands} at ${get().band}. ${JSON.stringify(get().unfit)}`).toBeNull();
  }
  port1.close(); port2.close(); vi.unstubAllGlobals();
}, 900_000);
