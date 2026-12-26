// `npm start`: builds the app and opens it. In WSL it hands over to Windows, where the packages, Electron, and NEC-5 belong.

import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, realpathSync, unlinkSync } from "node:fs";
import { release } from "node:os";
import { join, sep } from "node:path";

const run = (command, args) => {
  const r = spawnSync(command, args, { stdio: "inherit" });
  if (r.error) console.error(`Couldn't run ${command}: ${r.error.message}`);
  return r.status ?? 1;
};

if (process.platform === "linux" && /microsoft/i.test(release())) {
  if (!process.cwd().startsWith("/mnt/")) {
    console.error("The app runs on Windows, so the project has to be in a Windows folder, such as one under /mnt/c.");
    process.exit(1);
  }
  console.log("This is WSL, so the app is started on the Windows side.");
  process.exit(run("/mnt/c/Windows/System32/cmd.exe", ["/c", "npm start"]));
}
// npm sets npm_execpath, which avoids going through a shell.
if (!process.env.npm_execpath) {
  console.error("Start the app with: npm start");
  process.exit(1);
}
const npm = (...args) => run(process.execPath, [process.env.npm_execpath, ...args]);

// On Windows, npm links the app's own packages by their full path. After the project folder is moved or renamed, those links lead nowhere,
// and the build fails with a long list of errors that don't say why.
const links = join("node_modules", "@app"), root = realpathSync.native(".") + sep;
if (!existsSync(links)) {
  console.error("The packages aren't installed yet. Run this once: npm install");
  process.exit(1);
}
const isLost = (link) => { try { return !realpathSync.native(link).startsWith(root); } catch { return true; } };
const lost = ["core", "parts", "engines", "analysis", "desktop", "cli"].map((name) => join(links, name)).filter(isLost);
if (lost.length) {
  console.log("The project folder was moved or renamed, so the links between its packages are made again.");
  for (const link of lost) if (lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) unlinkSync(link); // the link only, never what it points to
  if (npm("install")) process.exit(1);
}
process.exit(npm("run", "build") || npm("run", "launch"));
