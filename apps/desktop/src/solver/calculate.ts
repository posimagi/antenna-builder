// Shared by the desktop solver process and the browser solver worker.
import { Cancelled, type Simulator } from "@app/analysis";
import { EngineError } from "@app/engines/shared";
import type { Channel, FromSolver, ToSolver } from "../shared/protocol.ts";

const current: Partial<Record<Channel, AbortController>> = {};
/** The stability check is only worth finishing while nothing changes. */
let checking = new AbortController();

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

type Calculation = Exclude<ToSolver, { t: "look" | "engine" }>;
export async function calculate(m: Calculation, sim: Simulator | null, say: (r: FromSolver) => void, checkConnection?: (error: unknown, say: (r: FromSolver) => void) => Promise<void>) {
  if (m.t === "stop") { current[m.ch]?.abort(); return; }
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
      await checkConnection?.(e, say);
      say({ t: "failed", ch: m.ch, id: m.id, message: words(e), raw: e instanceof EngineError ? e.raw : e instanceof Error ? e.stack ?? "" : "" });
    }
    return;
  }
  try {
    if (!sim) throw new Error("No engine is connected.");
    say({ t: "reply", id: m.id, value: await answerTo(m, sim) });
  } catch (e) {
    await checkConnection?.(e, say);
    say({ t: "reply", id: m.id, ...(e instanceof Cancelled ? { stopped: true } : { error: words(e) }) });
  }
}
