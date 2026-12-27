import type { Engine, EngineInfo } from "./types.ts";
import { Nec2Engine } from "./nec2/engine.ts";
import { isNec2 } from "./nec2/files.ts";
import { Nec4Engine } from "./nec4/engine.ts";
import { Nec5Engine } from "./nec5/engine.ts";

export * from "./types.ts";
export * from "./cards.ts";
export * from "./nec2/deck.ts";
export * from "./nec2/engine.ts";
export * from "./nec2/files.ts";
export * from "./nec2/parse.ts";
export * from "./nec4/engine.ts";
export * from "./nec4/parse.ts";
export * from "./nec5/engine.ts";
export * from "./nec5/deck.ts";
export * from "./nec5/parse.ts";

/** `dispose` stops everything that it is doing. */
export type OpenEngine = Engine & { dispose(): Promise<void> };

/** The engines that a program at this path can be, the likeliest first. Only the name of the file says something about it. */
function guesses(path: string, cacheDir?: string): OpenEngine[] {
  if (isNec2(path)) return [new Nec2Engine({ path })];
  const both = [new Nec5Engine({ path, ...(cacheDir ? { cacheDir } : {}) }), new Nec4Engine({ path })];
  return /nec[-_ ]?4/i.test(path.split(/[\\/]/).pop()!) ? both.reverse() : both;
}

/** The engine at this path, going by the name of the file. */
export const openEngine = (path: string, cacheDir?: string): OpenEngine => guesses(path, cacheDir)[0];

/** Finds out which engine is at this path by trying it, and what there is to say about it. */
export const recognize = (path: string, cacheDir?: string) => firstKnown(guesses(path, cacheDir));

export async function firstKnown(tries: OpenEngine[]): Promise<{ engine: OpenEngine; info: EngineInfo }> {
  const seen: { engine: OpenEngine; info: EngineInfo }[] = [];
  for (const engine of tries) {
    const info = await engine.detect();
    seen.push({ engine, info });
    if (!info.stranger) break;
  }
  const last = seen[seen.length - 1], best = last.info.stranger ? seen[0] : last;
  await Promise.all(tries.map((e) => (e === best.engine ? null : e.dispose())));
  return best === last || !best.info.stranger ? best : { engine: best.engine, info: { ...best.info, problem: "This program isn't NEC-5 or NEC-4.2." } };
}
