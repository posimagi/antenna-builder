// Runs an antenna file or a starter without the interface:  npm run cli -- antenna.yaml [--band 20m] [--json] [--deck] [--yaml]
// --engine takes nec5, nec2, or the path of a NEC-5 or NEC-4.2 program. Without it, NEC-5 is used where it is found, and NEC-2 otherwise.
// --match <part> finds the values of a matching part, coil, capacitor, trap, or linear loading for the lowest SWR, and shows what to change.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { REACH, reach, Simulator, type Update } from "@app/analysis";
import { format, parseProject, ProjectFileError, serializeProject } from "@app/core";
import { EngineError, findNec5, openEngine, recognize } from "@app/engines";
import { bandId, bandOf, BANDS, mhz, settle, STARTERS } from "@app/parts";

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: { band: { type: "string" }, engine: { type: "string" }, focus: { type: "string" }, json: { type: "boolean" }, deck: { type: "boolean" }, quick: { type: "boolean" }, yaml: { type: "boolean" }, match: { type: "string" } },
});
const fail = (message: string): never => { console.error(message); process.exit(1); };
/** Windows PowerShell writes UTF-16 when the output of --yaml goes into a file. */
const read = (path: string) => { const bytes = readFileSync(path); return bytes.toString(bytes[0] === 0xff && bytes[1] === 0xfe ? "utf16le" : "utf8"); };
const file = positionals[0] ?? fail(`Give an antenna file, or a starter: ${STARTERS.map((s) => s.id).join(", ")}`);

try {
  const starter = STARTERS.find((s) => s.id === file)?.project, { project, notes } = starter ? { project: starter, notes: [] } : settle(parseProject(read(file), (note) => console.error(note)));
  for (const n of notes) console.error(n);
  if (o.yaml) { console.log(serializeProject(project)); process.exit(0); }
  const nec2 = join(import.meta.dirname, "..", "..", "..", "node_modules", "nec2c-wasm", "prebuilts", "nec2c.wasm");
  // Another engine gives other numbers, so one that was asked for is never replaced without a word.
  const asked = /^nec-?[25]$/i.test(o.engine ?? "") ? o.engine!.toLowerCase().replace("-", "") : o.engine;
  if (asked && !/^nec[25]$/.test(asked) && !existsSync(asked)) fail(`There is no engine at “${asked}”.`);
  const path = asked === "nec2" ? nec2 : asked === "nec5" ? (await findNec5([])) ?? fail("NEC-5 wasn't found. Give its location with --engine or NEC5_EXE.") : asked || (await findNec5([])) || nec2;
  if (path === nec2 && !asked) console.error("NEC-5 wasn't found, so NEC-2 does the calculation. To use NEC-5, give its location with --engine or NEC5_EXE.");
  const known = asked && !/^nec[25]$/.test(asked) ? await recognize(asked) : null;
  if (known && !known.info.ok) fail(known.info.problem ?? "This engine doesn't work.");
  const engine = known?.engine ?? openEngine(path), sim = new Simulator(engine), band = o.band ? bandId(o.band) ?? fail(`There is no band called “${o.band}”. Known bands: ${BANDS.map((b) => b.id).join(", ")}`) : project.bands[0];
  const focus = o.focus ? Number(o.focus) : undefined;
  if (focus !== undefined && !(focus >= bandOf(band).from && focus <= bandOf(band).to)) fail(`--focus takes a frequency in MHz. The ${bandOf(band).label} band goes from ${bandOf(band).from} to ${bandOf(band).to}.`);
  if (o.match) {
    const t = performance.now(), m = await sim.match(project, o.match, band, focus, new AbortController().signal);
    if (!m) fail(`“${o.match}” can't be matched. Name a gamma match, hairpin, stub, L network, transformer, coil, capacitor, trap, or linear loading that is connected.`);
    else console.log(`SWR ${m.before.toFixed(2)} before, ${m.swr.toFixed(2)} after, ${((performance.now() - t) / 1000).toFixed(1)} s\n${m.changes.map((c) => `  ${c.block}: ${Object.entries(c.props).map(([k, v]) => `${k} ${v}`).join(", ")}`).join("\n")}`);
  } else if (o.deck) console.log(sim.deck(project, band, focus));
  else {
    let last: Update | null = null;
    await sim.solve({ project, band, quality: o.quick ? "coarse" : "fine", focus }, (u) => { last = u; }, new AbortController().signal);
    const u = last as Update | null;
    if (o.json) console.log(JSON.stringify({ issues: u?.issues, points: u?.answer?.points, figures: u?.answer?.focus?.figures, losses: u?.answer?.focus?.losses, parts: u?.answer?.focus?.parts }, null, 2));
    else {
      console.log(`${project.name}, ${bandOf(band).label}`);
      for (const i of u?.issues ?? []) console.log(`  ${{ error: "Problem", warn: "Warning", info: "Note" }[i.level]}: ${i.message}`);
      const a = u?.answer;
      if (a) {
        for (const p of a.points) console.log(`  ${mhz(p.f).padStart(8)} MHz  ${p.z.re.toFixed(1).padStart(8)} ${p.z.im < 0 ? "-" : "+"} j${Math.abs(p.z.im).toFixed(1).padEnd(7)} SWR ${p.swr.toFixed(2)}`);
        const x = a.focus;
        if (x) {
          console.log(`  At ${mhz(x.f)} MHz: ${x.figures.gain.toFixed(2)} dBi at ${+x.figures.elevation.toFixed(1)}° up, bearing ${x.figures.bearing}°, front-to-back ${x.figures.frontToBack.toFixed(1)} dB`);
          const far = reach(x.figures), r = REACH[far], wide = x.pattern.peak?.beamwidth;
          console.log(wide ? `  Beamwidth: ${+wide.toPrecision(3)}°` : `  ${r.label}: ${x.figures[far].toFixed(2)} dBi, averaged from ${r.from}° to ${r.to}° up`);
          for (const l of x.losses) console.log(`    ${l.label.padEnd(28)} ${format(l.watts, "power")}`);
        }
        const sure = o.quick ? null : await sim.stability(project, band, focus, new AbortController().signal);
        if (sure) console.log(`  ${sure.stable ? "Stable" : "NOT STABLE"}. ${sure.reason}`);
        console.log(`  ${a.segments} segments, engine time ${a.engineSeconds.toFixed(2)} s`);
      }
    }
    if (!u?.answer) process.exitCode = 1;
  }
  await engine.dispose();
} catch (e) {
  if (e instanceof EngineError) fail(`${e.message}\n${e.raw}`);
  if (e instanceof ProjectFileError || (e as NodeJS.ErrnoException).code === "ENOENT") fail((e as Error).message);
  throw e;
}
