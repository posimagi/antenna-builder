// Bundled engines always precede the programs the user added.

import { join, sep } from "node:path";
import { isNec2, NEC2_VERSION } from "@app/engines";
import { isWire, WIRES } from "@app/engines/shared";
import type { KnownEngine, Settings } from "../shared/protocol.ts";

/** NEC-2 in the folder of the built app. A package keeps it beside its archive, because the threads that run it can't read from that. */
export const included = (dist: string): KnownEngine => ({ path: join(dist, "nec2", "nec2c.wasm").replace(`app.asar${sep}`, `app.asar.unpacked${sep}`), name: "NEC-2", version: `(nec2c ${NEC2_VERSION})`, included: true });

/** What was saved, with this app's NEC-2 in it. Its path changes when the app is moved or updated, and early versions of the app fetched one of their own. */
export function withNec2({ engines, engine }: Pick<Settings, "engines" | "engine">, own: KnownEngine): Pick<Settings, "engines" | "engine"> {
  return { engines: [own, ...WIRES, ...engines.filter((e) => !isNec2(e.path) && !isWire(e.path))], ...(engine && isNec2(engine) ? { engine: own.path } : {}) };
}
