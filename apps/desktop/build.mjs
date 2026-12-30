// Builds the app: the interface with Vite, and the main, preload, and solver programs with Rolldown.
//   node build.mjs          one build into dist/
//   node build.mjs --test   the same into dist-test/, so that tests don't take the files away from an app that is open
//   node build.mjs --dev    build, start Electron, and reload the interface as files change
import { spawn } from "node:child_process";
import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { rolldown } from "rolldown";
import { build, createServer } from "vite";
import { licenses } from "./licenses.mjs";

const here = dirname(fileURLToPath(import.meta.url)), dev = process.argv.includes("--dev"), out = join(here, process.argv.includes("--test") ? "dist-test" : "dist");
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
for (const icon of ["icon.ico", "icon.png"]) await copyFile(join(here, "icons", icon), join(out, icon)); // for the window

// NEC-2, with its licenses and the archive that it was published in, which has the source code.
const nec2 = join(here, "../../node_modules/nec2c-wasm"), archive = "nec2c-wasm-0.1.1.tgz";
await mkdir(join(out, "nec2"));
for (const file of ["prebuilts/nec2c.mjs", "prebuilts/nec2c.wasm", "LICENSE", "THIRD-PARTY-NOTICES.md"]) await copyFile(join(nec2, file), join(out, "nec2", basename(file)));
await copyFile(join(here, "../../vendor", archive), join(out, "nec2", archive));

/** Everything that was built, to find out what is in it. */
const made = [];
await mkdir(join(out, "wires"));
for (const file of ["galerkin.wasm", "COPYRIGHT-library.html.gz"])
  await copyFile(join(here, "../../vendor/galerkin", file), join(out, "wires", file));
for (const [name, input] of [["main", "src/main/main.ts"], ["updater", "src/main/updater.ts"], ["preload", "src/preload/preload.ts"], ["solver", "src/solver/solver.ts"], ["wires/worker", "src/solver/wire-worker.ts"]]) {
  const b = await rolldown({ input: join(here, input), platform: "node", external: ["electron", /^node:/] });
  made.push(await b.write({ file: join(out, `${name}.cjs`), format: "cjs", codeSplitting: false }));
  await b.close();
}

const vite = {
  root: join(here, "src/renderer"), base: "./", configFile: false, plugins: [react()], logLevel: "warn",
  build: { outDir: join(out, "renderer"), emptyOutDir: true, chunkSizeWarningLimit: 3000 },
};
if (!dev) made.push(await build(vite));
const modules = made.flat().flatMap((x) => x.output).flatMap((x) => x.moduleIds ?? []);
await writeFile(join(out, "licenses.json"), JSON.stringify(await licenses(modules, [nec2, join(here, "../../node_modules/electron")])));
if (dev) {
  const server = await createServer({ ...vite, server: { port: 5199, strictPort: false } });
  await server.listen();
  const electron = createRequire(import.meta.url)("electron");
  const child = spawn(electron, [here], { stdio: "inherit", env: { ...process.env, APP_DEV_URL: server.resolvedUrls.local[0] } });
  child.on("exit", () => { void server.close().then(() => process.exit()); });
}
