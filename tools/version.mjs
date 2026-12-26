// Raises the version by 0.0.1 and prints it. Run by .github/workflows/release.yml after each push to main.
// Prints nothing and changes nothing when the version was just set by hand, such as 0.2.0 or 1.0.0: those come with a build.
//   node tools/version.mjs             raise it
//   node tools/version.mjs 0.2.0       set it by hand

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const file = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url)), read = (path) => JSON.parse(readFileSync(file(path), "utf8"));
const write = (path, json) => writeFileSync(file(path), `${JSON.stringify(json, null, 2)}\n`);

const app = read("apps/desktop/package.json"), lock = read("package-lock.json"), [major, minor, patch] = app.version.split(".").map(Number);
const wanted = process.argv[2];
if (wanted !== undefined && !/^\d+\.\d+\.\d+$/.test(wanted)) { console.error("A version looks like this: 0.2.0"); process.exit(1); }

const released = execFileSync("git", ["tag", "--list", `v${app.version}`], { cwd: file("."), encoding: "utf8" }).trim() !== "";
const byHand = patch === 0 && !released && app.version !== "0.0.0"; // 0.0.0 is what the project started from
if (wanted || !byHand) {
  app.version = lock.packages["apps/desktop"].version = wanted ?? `${major}.${minor}.${patch + 1}`;
  write("apps/desktop/package.json", app);
  write("package-lock.json", lock);
  console.log(app.version);
}
