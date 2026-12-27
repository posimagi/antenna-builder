// Stands in for NEC-4 in tests, because nobody here has it. It is NEC-2 with what is known about NEC-4 around it: how it gets the names of its files, its
// own numbers for real soil, and its title. Arguments that start with -- say how this one behaves:
//   --asks    ignores the names in the arguments, and reads them from its input, as the programs on LLNL's CD do
//   --old     an older version, which only knows ground 2
//   --odd     takes ground 3 for something else, without a word
//   --worse   takes 2 and 3 for something else
//   --title=  another title

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";

const how = process.argv.slice(2).filter((a) => a.startsWith("--")), names = process.argv.slice(2).filter((a) => !a.startsWith("--")), has = (x) => how.includes(x);
const [input, output] = has("--asks") ? readFileSync(0, "latin1").split(/\r?\n/) : names;
const deck = readFileSync(input, "latin1"), title = how.find((a) => a.startsWith("--title="))?.slice(8) ?? (has("--old") ? "NEC-4.1" : "NEC-4.2");
const quit = (why) => { writeFileSync(output, ` NUMERICAL ELECTROMAGNETICS CODE (${title})\n\n ***** ${why}\n`); process.exit(0); };
// Each run gets an empty folder, so nothing can come from the run before it.
if (readdirSync(".").some((f) => f !== input)) quit("ERROR - THE FOLDER ISN'T EMPTY");
if (deck.split(/\r?\n/).some((l) => l.length > 80)) quit("ERROR - A LINE HAS MORE THAN 80 CHARACTERS");
if (/^GR/m.test(deck)) quit("ERROR - GR");
if (has("--old") && /^GN 3/m.test(deck)) quit("FAULTY DATA CARD LABEL");
const odd = has("--worse") ? /^GN [23].*$/gm : has("--odd") ? /^GN 3.*$/gm : null;
const { default: make } = await import("../../../node_modules/nec2c-wasm/prebuilts/nec2c.mjs");
let text = "";
const nec = await make({ noInitialRun: true, print: () => {}, printErr: () => {} });
nec.FS.writeFile("in.nec", deck.replace(/\r/g, "").replace(odd ?? "", odd ? "GN 0 0 0 0 13 0.005" : "").replace(/^GN 3/gm, "GN 2").replace(/^GE -1/m, "GE 1"));
try { nec.callMain(["-i", "in.nec", "-o", "out.txt"]); } catch { /* it says why in its file */ }
if (nec.FS.analyzePath("out.txt").exists) text = nec.FS.readFile("out.txt", { encoding: "utf8" });
if (existsSync(output)) process.exit(1);
writeFileSync(output, text.replace(/NUMERICAL ELECTROMAGNETICS CODE \([^)]*\)/, `NUMERICAL ELECTROMAGNETICS CODE (${title})`).replace(/\n/g, process.platform === "win32" ? "\r\n" : "\n"));
writeFileSync("SOMD.NEC", "left behind");
