import { Simulator } from "@app/analysis";
import { Nec2Base, NEC2_VERSION, type EngineInfo, type Reply } from "@app/engines/shared";
import { calculate } from "../../desktop/src/solver/calculate.ts";
import type { FromSolver, ToSolver } from "../../desktop/src/shared/protocol.ts";

class BrowserEngine extends Nec2Base {
  async detect(): Promise<EngineInfo> {
    return { id: this.id, path: this.id, name: "NEC-2", version: "(nec2c " + NEC2_VERSION + ")", rules: this.rules, ok: true, notes: [] };
  }

  protected spawn(reply: (result: Reply) => void, died: (why: string) => void) {
    const worker = new Worker(new URL("./nec2.ts", import.meta.url), { type: "module" });
    worker.onmessage = e => reply(e.data);
    worker.onerror = e => { e.preventDefault(); died(e.message || "The NEC-2 worker couldn't load."); };
    worker.onmessageerror = () => died("The reply from NEC-2 couldn't be read.");
    return worker;
  }
}

const engine = new BrowserEngine(Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)));
const sim = new Simulator(engine);
self.onmessage = ({ ports: [port] }: MessageEvent) => {
  const say = (message: FromSolver) => port.postMessage(message);
  port.onmessage = async ({ data: m }: MessageEvent<ToSolver>) => {
    if (m.t === "engine") say({ t: "engine", path: m.path, info: await engine.detect() });
    else if (m.t === "look") say({ t: "reply", id: m.id, value: null });
    else await calculate(m, sim, say);
  };
};
self.postMessage("ready");
