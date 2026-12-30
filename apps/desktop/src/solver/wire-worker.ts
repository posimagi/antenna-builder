import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parentPort } from "node:worker_threads";
import { wireRuntime } from "@app/engines/wire-runtime";
import type { WireTask } from "@app/engines/shared";

const solve = wireRuntime(readFileSync(join(__dirname, "galerkin.wasm")));
parentPort!.on("message", (task: WireTask) => parentPort!.postMessage(solve(task)));
