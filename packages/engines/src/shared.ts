// Browser-safe entry point. No filesystem or process adapters.
export * from "./types.ts";
export * from "./wire.ts";
export { NEC5_RULES, writeDeck } from "./nec5/deck.ts";
export { isNec5, buildMarker, parseOutput } from "./nec5/parse.ts";
export { writeNec4 } from "./nec4/deck.ts";
export { parseNec4, versionOfNec4 } from "./nec4/parse.ts";
export { plan } from "./nec2/deck.ts";
export * from "./cards.ts";
export * from "./nec2/base.ts";
export * from "./nec2/files.ts";
