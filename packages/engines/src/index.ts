import type { Engine } from "./types.ts";
import { Nec2Engine } from "./nec2/engine.ts";
import { isNec2 } from "./nec2/install.ts";
import { Nec5Engine } from "./nec5/engine.ts";

export * from "./types.ts";
export * from "./cards.ts";
export * from "./nec2/deck.ts";
export * from "./nec2/engine.ts";
export * from "./nec2/install.ts";
export * from "./nec2/parse.ts";
export * from "./nec5/engine.ts";
export * from "./nec5/deck.ts";
export * from "./nec5/parse.ts";

/** The engine for a path from the list. `dispose` stops everything it is doing. */
export const openEngine = (path: string, cacheDir?: string): Engine & { dispose(): Promise<void> } => (isNec2(path) ? new Nec2Engine({ path }) : new Nec5Engine({ path, ...(cacheDir ? { cacheDir } : {}) }));
