// Runs in its own process, so that neither the interface nor the window ever waits for the engine or the arithmetic.

import { join, sep } from "node:path";
import { Worker } from "node:worker_threads";
import { WireEngine, isWire } from "@app/engines/shared";
import type { MessagePortMain } from "electron";
import { calculate } from "./calculate.ts";
import { Simulator } from "@app/analysis";
import { EngineError, type EngineInfo, EngineLost, findNec5, type OpenEngine, recognize } from "@app/engines";
import type { FromSolver, ToSolver } from "../shared/protocol.ts";

const cacheDir = process.argv[2] || undefined;
let engine: OpenEngine | null = null, sim: Simulator | null = null, info: EngineInfo | null = null;
let ready: Promise<void> = Promise.resolve();
/** Questions to the main process, by path. */
const asked = new Map<string, ((yes: boolean) => void)[]>();
/** Only starts programs that the user chose or that were found here. The main process knows them, so the interface can't have another one started. */
async function allowed(path: string): Promise<void> {
  const yes = await new Promise<boolean>((answer) => {
    const waiting = asked.get(path);
    if (waiting) { waiting.push(answer); return; }
    asked.set(path, [answer]);
    process.parentPort.postMessage({ t: "may", path });
  });
  if (!yes) throw new EngineError("This program wasn't chosen as an engine.");
}

async function identify(path: string) {
  if (!isWire(path)) return recognize(path, cacheDir);
  const engine = new WireEngine(path, (reply, died) => {
    const file = join(__dirname, "wires", "worker.cjs").replace(`app.asar${sep}`, `app.asar.unpacked${sep}`);
    const worker = new Worker(file);
    worker.on("message", reply);
    worker.on("error", e => died(String(e)));
    worker.on("exit", code => died("Worker stopped (" + code + ")."));
    return worker;
  });
  return { engine, info: await engine.detect() };
}

/** Connects to the engine at this path, or to none. */
async function useEngine(path?: string) {
  if (path) await allowed(path);
  const next = path ? await identify(path) : null;
  await engine?.dispose();
  engine = next?.engine ?? null;
  info = next?.info ?? null;
  sim = next?.info.ok ? new Simulator(next.engine) : null;
}

/** What is at this path, or without one, NEC-5 in the usual places. The one in use stays in use. */
async function look(path?: string): Promise<EngineInfo | null> {
  const at = path ?? (await findNec5());
  if (!at) return null;
  if (path) await allowed(path); else process.parentPort.postMessage({ t: "found", path: at });
  const other = await identify(at);
  await other.engine.dispose();
  return other.info;
}

/** After a failure, finds out whether the engine is still there at all, and says so when it isn't. */
async function checkConnection(e: unknown, say: (r: FromSolver) => void) {
  const mine = engine;
  if (!(e instanceof EngineLost) || !mine) return;
  const seen = await mine.detect();
  if (seen.ok || engine !== mine) return;
  info = seen; sim = null;
  say({ t: "engine", path: seen.path, info });
}

const words = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function handle(m: ToSolver, say: (r: FromSolver) => void) {
  if (m.t === "engine") {
    ready = ready.then(() => useEngine(m.path)).catch(() => { info = null; sim = null; });
    await ready;
    say({ t: "engine", path: m.path, info });
    return;
  }
  if (m.t === "look") {
    try { say({ t: "reply", id: m.id, value: await look(m.path) }); } catch (e) { say({ t: "reply", id: m.id, error: words(e) }); }
    return;
  }
  if (m.t !== "stop") await ready;
  await calculate(m, sim, say, checkConnection);
}

process.parentPort.on("message", (e) => {
  if (e.data?.t === "may") { const waiting = asked.get(e.data.path) ?? []; asked.delete(e.data.path); for (const answer of waiting) answer(e.data.yes === true); return; }
  if (e.data === "quit") { void Promise.resolve(engine?.dispose()).finally(() => process.exit(0)); return; }
  const port: MessagePortMain = e.ports[0];
  port.on("message", (x) => { void handle(x.data as ToSolver, (r) => port.postMessage(r)); });
  port.start();
});
