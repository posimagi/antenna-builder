// Runs NEC-2: nec2c, compiled to WebAssembly. It works on every system and can't reach any files. Each worker thread solves one frequency at a time.

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { basename, dirname, join } from "node:path";
import { Worker } from "node:worker_threads";
import { EngineError, type EngineInfo } from "../types.ts";
import { Nec2Base, type Reply } from "./base.ts";
import { NEC2_FILES, NEC2_VERSION } from "./files.ts";
export { NEC2_RULES } from "./base.ts";

/** Runs in each worker. The program keeps its state between runs, so every run gets a fresh copy of it. */
const WORKER = `
const { parentPort, workerData } = require("node:worker_threads"), { readFileSync } = require("node:fs"), { pathToFileURL } = require("node:url");
const ready = Promise.all([import(pathToFileURL(workerData.glue).href), WebAssembly.compile(readFileSync(workerData.program))]);
ready.catch(() => {});
parentPort.on("message", async (deck) => {
  const said = [], print = (line) => said.push(line);
  let text = "", code = 0, parts;
  try { parts = await ready; } catch (e) { parentPort.postMessage({ lost: String(e) }); return; }
  try {
    const nec = await parts[0].default({ noInitialRun: true, print, printErr: print, onExit: (c) => { code = c; },
      instantiateWasm: (imports, done) => { WebAssembly.instantiate(parts[1], imports).then((x) => done(x, parts[1])); return {}; } });
    nec.FS.writeFile("in.nec", deck);
    const back = nec.callMain(["-i", "in.nec", "-o", "out.txt"]);
    if (typeof back === "number") code = back;
    try { text = nec.FS.readFile("out.txt", { encoding: "utf8" }); } catch { /* it stopped before writing anything */ }
  } catch (e) { code = code || 1; print(String(e)); }
  parentPort.postMessage({ text, code, said: said.join("\\n") });
});`;

export class Nec2Engine extends Nec2Base {
  private path: string;
  constructor(o: { path: string; parallel?: number; limit?: (segments: number) => number }) {
    super(o.parallel ?? Math.min(8, Math.max(1, availableParallelism() - 1)), o.limit);
    this.path = o.path;
  }

  async detect(): Promise<EngineInfo> {
    const info: EngineInfo = { id: this.id, name: "NEC-2", path: this.path, version: `(nec2c ${NEC2_VERSION})`, ok: false, rules: this.rules, notes: [] };
    for (const { name, sha256 } of NEC2_FILES) {
      const bytes = await readFile(join(dirname(this.path), name)).catch(() => null);
      if (!bytes || createHash("sha256").update(bytes).digest("hex") !== sha256) return { ...info, problem: `The file ${name}, which comes with the app, is ${bytes ? "damaged" : "missing"}. Install the app again.` };
    }
    try {
      const { text } = await this.ask("CE check\nGW 1 11 0 -5 0 0 5 0 0.001\nGE 0\nFR 0 1 0 0 14.1\nEX 0 1 6 0 1 0\nXQ\nEN\n", AbortSignal.timeout(15_000));
      if (!text.includes("ANTENNA INPUT PARAMETERS")) return { ...info, problem: "NEC-2 started but gave no result for a simple test." };
    } catch (e) { return { ...info, problem: e instanceof EngineError ? e.message : "NEC-2 didn't respond." }; }
    return { ...info, ok: true };
  }

  protected spawn(reply: (result: Reply) => void, died: (why: string) => void) {
    const w = new Worker(WORKER, { eval: true, workerData: { program: this.path, glue: join(dirname(this.path), basename(this.path).replace(/\.wasm$/i, ".mjs")) } });
    w.unref();
    w.on("message", reply);
    w.on("error", (e) => died(e instanceof Error ? e.message : String(e)));
    w.on("exit", (code) => died(`The worker ended with code ${code}.`)); // does nothing for one that was dropped on purpose
    return w;
  }
}
