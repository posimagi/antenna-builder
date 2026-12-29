// Static files with relative paths so the same folder can be served at any depth.
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build, preview } from "vite";
import react from "@vitejs/plugin-react";
import { licenses } from "../desktop/licenses.mjs";

const root = fileURLToPath(new URL(".", import.meta.url));
const commit = process.env.GITHUB_SHA || (() => {
  try { return execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
  catch { return "main"; }
})();
const result = await build({
  root, base: "./", configFile: false, mode: "web", plugins: [react()],
  define: { "import.meta.env.WEB_COMMIT": JSON.stringify(commit) },
  worker: { format: "es" },
  build: { target: "es2022", chunkSizeWarningLimit: 3000 },
});
const modules = [result].flat().flatMap(r => r.output).flatMap(x => x.moduleIds ?? []);
const list = await licenses(modules, [fileURLToPath(new URL("../../node_modules/nec2c-wasm", import.meta.url))]);
await writeFile(new URL("./dist/licenses.json", import.meta.url), JSON.stringify(list));

if (process.argv.includes("--preview")) {
  const server = await preview({ root, configFile: false, preview: { host: "127.0.0.1", port: 4173, open: true } });
  server.printUrls();
  console.log("Press Ctrl+C to stop the preview.");
}
