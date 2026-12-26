// `npm start`: builds the app and opens it. In WSL it hands over to Windows, where the packages, Electron, and NEC-5 belong.

import { spawnSync } from "node:child_process";
import { release } from "node:os";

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
const npm = (script) => run(process.execPath, [process.env.npm_execpath, "run", script]);
process.exit(npm("build") || npm("launch"));
