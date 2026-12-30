// Static files with relative paths so the same folder can be served at any depth.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build, preview } from "vite";
import react from "@vitejs/plugin-react";
import { licenses } from "../desktop/licenses.mjs";

const root = fileURLToPath(new URL(".", import.meta.url));
const nec2 = new URL("../../node_modules/nec2c-wasm/", import.meta.url);
// Check the single-file build of nec2c 1.3.1 before bundling it into the worker.
for (const [path, hash] of Object.entries({
  "prebuilts/nec2c-inline.mjs": "3a93b6bf9f3aee971ada6c069fdbb6b96cdcdc8af5c90ad4c37d5fb81e4e9c38",
  "src/core.mjs": "7cdf59f312756fc5c946fac3bdbdbde27b803ee5b18ba2e5d3ce91f6a84c6014",
  "src/runner-inline.mjs": "d0927aed3da38eab95963ea252c726c78df27dcc94bfaa293689a154ca0a60f9",
})) {
  const bytes = await readFile(new URL(path, nec2));
  if (createHash("sha256").update(bytes).digest("hex") !== hash) throw new Error(`Unexpected NEC-2 file: ${path}. Run npm ci to restore it.`);
}
const commit = process.env.GITHUB_SHA || (() => {
  try { return execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
  catch { return "main"; }
})();
const { version } = JSON.parse(await readFile(new URL("../desktop/package.json", import.meta.url), "utf8"));
const result = await build({
  root, base: "./", configFile: false, mode: "web", plugins: [react()],
  define: { "import.meta.env.WEB_COMMIT": JSON.stringify(commit), "globalThis.process": "undefined" },
  // The inline engine also runs under Node. The browser build removes that branch.
  worker: { format: "es", rolldownOptions: { external: ["node:module"] } },
  build: { target: "es2022", chunkSizeWarningLimit: 3000 },
});
const modules = [result].flat().flatMap(r => r.output).flatMap(x => x.moduleIds ?? []);
const list = JSON.stringify(await licenses(modules, [fileURLToPath(nec2)]));
const index = new URL("./dist/index.html", import.meta.url);
const html = await readFile(index, "utf8");
// The entry page names the hashed assets. Even local builds of the same commit can differ.
const id = createHash("sha256").update(html).update(list).digest("hex").slice(0, 16);
await writeFile(new URL(`./dist/assets/licenses-${id}.json`, import.meta.url), list);
await copyFile(new URL("../../vendor/galerkin/COPYRIGHT-library.html.gz", import.meta.url), new URL("./dist/COPYRIGHT-library.html.gz", import.meta.url));
await writeFile(index, html.replace("WEB_BUILD_ID", id));
await writeFile(new URL("./dist/version.json", import.meta.url), JSON.stringify({ version, commit, id }) + "\n");

if (process.argv.includes("--preview")) {
  const server = await preview({ root, configFile: false, preview: { host: "127.0.0.1", port: 4173, open: true } });
  server.printUrls();
  console.log("Press Ctrl+C to stop the preview.");
}
