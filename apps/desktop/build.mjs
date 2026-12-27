// Builds the app: the interface with Vite, and the main, preload, and solver programs with Rolldown.
//   node build.mjs          one build into dist/
//   node build.mjs --test   the same into dist-test/, so that tests don't take the files away from an app that is open
//   node build.mjs --dev    build, start Electron, and reload the interface as files change
import { spawn } from "node:child_process";
import { copyFile, mkdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { rolldown } from "rolldown";
import { build, createServer } from "vite";

const here = dirname(fileURLToPath(import.meta.url)), dev = process.argv.includes("--dev"), out = join(here, process.argv.includes("--test") ? "dist-test" : "dist");
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
for (const icon of ["icon.ico", "icon.png"]) await copyFile(join(here, "icons", icon), join(out, icon)); // for the window

for (const [name, input] of [["main", "src/main/main.ts"], ["preload", "src/preload/preload.ts"], ["solver", "src/solver/solver.ts"]]) {
  const b = await rolldown({ input: join(here, input), platform: "node", external: ["electron", /^node:/] });
  await b.write({ file: join(out, `${name}.cjs`), format: "cjs", codeSplitting: false });
  await b.close();
}

const vite = {
  root: join(here, "src/renderer"), base: "./", configFile: false, plugins: [react()], logLevel: "warn",
  build: { outDir: join(out, "renderer"), emptyOutDir: true, chunkSizeWarningLimit: 3000 },
};
if (!dev) await build(vite);
else {
  const server = await createServer({ ...vite, server: { port: 5199, strictPort: false } });
  await server.listen();
  const electron = createRequire(import.meta.url)("electron");
  const child = spawn(electron, [here], { stdio: "inherit", env: { ...process.env, APP_DEV_URL: server.resolvedUrls.local[0] } });
  child.on("exit", () => { void server.close().then(() => process.exit()); });
}
