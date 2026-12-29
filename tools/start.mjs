// `npm start` opens the desktop app. `npm run web` opens a local preview in the browser.
// In WSL both use Windows Node, where the packages are installed.
//
// Ctrl+C closes the app like its own close button does, so it still asks about unsaved changes. Nothing here goes through a batch file, because
// those answer Ctrl+C with "Terminate batch job (Y/N)?".

import { spawn } from "node:child_process";
import { existsSync, lstatSync, readFileSync, realpathSync, unlinkSync } from "node:fs";
import { createRequire } from "node:module";
import { release } from "node:os";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";

process.chdir(join(dirname(fileURLToPath(import.meta.url)), ".."));
const handedOver = process.argv.includes("--from-wsl");
const web = process.argv.includes("--web");

/** What Ctrl+C does now. It depends on what is running. */
let stop = () => process.exit(130);
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => stop());
// WSL can't pass Ctrl+C on to Windows, so there it arrives as a line of input. The end of the input means that the terminal is gone.
if (handedOver) process.stdin.on("data", () => stop()).on("end", () => stop()).on("error", () => stop());

/** Runs a program to its end, and gives its exit code. */
function run(command, args, options = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ["ignore", "inherit", "inherit"], ...options }); // without input: on Windows it would wait for ours
    stop = () => { child.kill(); process.exit(130); };
    child.on("error", (e) => { console.error(`Couldn't run ${command}: ${e.message}`); resolve(1); });
    child.on("exit", (code) => resolve(code ?? 1));
  });
}

if (process.platform === "linux" && /microsoft/i.test(release())) {
  if (!process.cwd().startsWith("/mnt/")) {
    console.error("The app runs on Windows, so the project has to be in a Windows folder, such as one under /mnt/c.");
    process.exit(1);
  }
  console.log("This is WSL, so the app is started on the Windows side.");
  // Detached, or Ctrl+C would end the connection to Windows before it can carry the message.
  const child = spawn("/mnt/c/Windows/System32/cmd.exe", ["/c", "node tools\\start.mjs --from-wsl" + (web ? " --web" : "")], { stdio: ["pipe", "inherit", "inherit"], detached: true });
  child.stdin.on("error", () => {});
  stop = () => child.stdin.write("stop\n");
  child.on("error", (e) => { console.error(`Couldn't start Windows programs from WSL: ${e.message}`); process.exit(1); });
  child.on("exit", (code) => process.exit(code ?? 1));
} else process.exit(await start());

/** Whether other packages are needed than those that are installed, such as after `git pull`. The ones for other systems only are optional, so they don't count. */
function isOutdated() {
  try {
    const [needed, installed] = ["package-lock.json", join("node_modules", ".package-lock.json")].map((file) => JSON.parse(readFileSync(file, "utf8")).packages);
    return Object.entries(needed).some(([path, p]) => path.startsWith("node_modules/") && !p.link && !p.optional && !p.devOptional && installed[path]?.version !== p.version);
  } catch { return false; } // npm didn't leave a list, so the build says what is missing
}

async function start() {
  // On Windows, npm links the app's own packages by their full path. After the project folder is moved or renamed, those links lead nowhere,
  // and the build fails with a long list of errors that don't say why.
  const links = join("node_modules", "@app"), root = realpathSync.native(".") + sep;
  if (!existsSync(links)) {
    console.error("The packages aren't installed yet. Run this once: npm install");
    return 1;
  }
  const isLost = (link) => { try { return !realpathSync.native(link).startsWith(root); } catch { return true; } };
  const lost = ["core", "parts", "engines", "analysis", "desktop", "cli"].map((name) => join(links, name)).filter(isLost);
  if (lost.length) {
    console.log("The project folder was moved or renamed, so the links between its packages are made again.");
    for (const link of lost) if (lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) unlinkSync(link); // the link only, never what it points to
    if (await run("npm install", [], { shell: true })) return 1;
  } else if (isOutdated()) {
    console.log("The app needs packages that aren't installed yet, so they are installed now.");
    if (await run("npm install", [], { shell: true })) return 1;
  }
  console.log("Building the app…");
  if (web) return run(process.execPath, ["apps/web/build.mjs", "--preview"]);
  const failed = await run(process.execPath, ["build.mjs"], { cwd: join("apps", "desktop") });
  return failed || open();
}

function open() {
  let program;
  try { program = createRequire(import.meta.url)("electron"); } catch (e) { console.error(`${e.message}\nIf Electron is missing, run this once: node node_modules/electron/install.js`); return 1; }
  return new Promise((resolve) => {
    // On its own, so that Ctrl+C reaches only this script. On Windows that also means no console, so its messages are passed on from here.
    const app = spawn(program, [join("apps", "desktop")], { stdio: ["ignore", "pipe", "pipe", "ipc"], detached: true });
    app.stdout.pipe(process.stdout); app.stderr.pipe(process.stderr);
    app.on("error", (e) => { console.error(`Couldn't open the app: ${e.message}`); resolve(1); });
    app.on("exit", (code) => resolve(asked ? 0 : code ?? 1));
    console.log("The app is open. Close its window or press Ctrl+C to stop it.");

    let asked = false;
    stop = () => {
      if (asked) { app.kill("SIGKILL"); return; }
      asked = true;
      app.send("close", (e) => { if (e) app.kill(); }); // see main.ts
      setTimeout(() => console.log("The app is still open, probably because of unsaved changes. Answer in its window, or press Ctrl+C again to close it without saving."), 2500).unref();
    };
  });
}
