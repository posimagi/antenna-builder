// Runs in its own process, so that neither the interface nor the window ever waits for the engine or the arithmetic.

import type { MessagePortMain } from "electron";
import { Cancelled, Simulator } from "@app/analysis";
import { EngineError, type EngineInfo, EngineLost, findNec5, openEngine } from "@app/engines";
import type { Channel, FromSolver, ToSolver } from "../shared/protocol.ts";

const cacheDir = process.argv[2] || undefined;
let engine: ReturnType<typeof openEngine> | null = null, sim: Simulator | null = null, info: EngineInfo | null = null;
let ready: Promise<void> = Promise.resolve();
const current: Partial<Record<Channel, AbortController>> = {};
/** The stability check is only worth finishing while nothing changes. */
let checking = new AbortController();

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

/** Connects to the engine at this path, or to none. */
async function useEngine(path?: string) {
  if (path) await allowed(path);
  const next = path ? openEngine(path, cacheDir) : null;
  const seen = next ? await next.detect() : null;
  await engine?.dispose();
  engine = next;
  info = seen;
  sim = next && seen?.ok ? new Simulator(next) : null;
}

/** What is at this path, or without one, NEC-5 in the usual places. The one in use stays in use. */
async function look(path?: string): Promise<EngineInfo | null> {
  const at = path ?? (await findNec5());
  if (!at) return null;
  if (path) await allowed(path); else process.parentPort.postMessage({ t: "found", path: at });
  const other = openEngine(at, cacheDir);
  try { return await other.detect(); } finally { await other.dispose(); }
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

function answerTo(m: Extract<ToSolver, { t: "deck" | "trim" | "match" | "answer" | "stability" }>, sim: Simulator): unknown {
  const never = new AbortController().signal;
  switch (m.t) {
    case "deck": return sim.deck(m.project, m.band, m.focus);
    case "trim": return sim.trim(m.project, m.block, m.prop, m.band, m.focus, never, m.units);
    case "match": return sim.match(m.project, m.block, m.band, m.focus, never, m.units);
    case "answer": return sim.answer(m.q, never);
    case "stability": checking.abort(); checking = new AbortController(); return sim.stability(m.project, m.band, m.focus, checking.signal);
  }
}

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
  if (m.t === "stop") { current[m.ch]?.abort(); return; }
  await ready;
  if (m.t === "solve") {
    if (!sim) return;
    if (m.ch === "main") checking.abort();
    const before = current[m.ch], mine = (current[m.ch] = new AbortController());
    const run = sim.solve(m.q, (u) => {
      if (!mine.signal.aborted) say({ t: "update", ch: m.ch, id: m.id, done: u.done, answer: u.answer, issues: u.issues.map((i) => ({ ...i, fixes: undefined })) });
    }, mine.signal);
    before?.abort(); // after starting the new one, so that they can share engine runs
    try { await run; } catch (e) {
      if (e instanceof Cancelled || mine.signal.aborted) return;
      await checkConnection(e, say);
      say({ t: "failed", ch: m.ch, id: m.id, message: words(e), raw: e instanceof EngineError ? e.raw : e instanceof Error ? e.stack ?? "" : "" });
    }
    return;
  }
  try {
    if (!sim) throw new Error("No engine is connected.");
    say({ t: "reply", id: m.id, value: await answerTo(m, sim) });
  } catch (e) {
    await checkConnection(e, say);
    say(e instanceof Cancelled ? { t: "reply", id: m.id, value: null } : { t: "reply", id: m.id, error: words(e) });
  }
}

process.parentPort.on("message", (e) => {
  if (e.data?.t === "may") { const waiting = asked.get(e.data.path) ?? []; asked.delete(e.data.path); for (const answer of waiting) answer(e.data.yes === true); return; }
  if (e.data === "quit") { void Promise.resolve(engine?.dispose()).finally(() => process.exit(0)); return; }
  const port: MessagePortMain = e.ports[0];
  port.on("message", (x) => { void handle(x.data as ToSolver, (r) => port.postMessage(r)); });
  port.start();
});
