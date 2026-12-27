import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { app, BrowserWindow, dialog, ipcMain, Menu, MessageChannelMain, nativeTheme, net, shell, utilityProcess, type UtilityProcess } from "electron";
import { installNec2 } from "@app/engines";
import { APP_FOLDER, APP_NAME } from "../shared/name.ts";
import type { KnownEngine, Settings, UpdateCheck } from "../shared/protocol.ts";

const testing = process.env.APP_TEST === "1"; // tests keep the window off the screen and use their own settings folder
app.setName(APP_NAME);
app.setPath("userData", process.env.APP_DATA ?? join(app.getPath("appData"), APP_FOLDER));

let win: BrowserWindow | null = null, solver: UtilityProcess | null = null, unsaved = false, closing = false, quitting = false;
/** Files the user picked in a dialog. The interface can't write anywhere else. */
const allowed = new Set<string>();
/** When the solver last stopped on its own, so that one that can't run isn't started forever. */
const exits: number[] = [];

// ---------- settings ----------

const defaults: Settings = { engines: [], units: "metric", theme: "system", region: "us", started: false, autoUpdate: false };
const settingsFile = () => join(app.getPath("userData"), "settings.local.json");
let settings: Settings | null = null;

function readSettings(): Settings {
  if (settings) return settings;
  let saved: Partial<Settings> = {};
  try { saved = { ...(JSON.parse(readFileSync(settingsFile(), "utf8")) as Partial<Settings>) }; } catch { /* first start */ }
  const engines = Array.isArray(saved.engines) ? saved.engines.filter((e: KnownEngine | null) => typeof e?.path === "string" && typeof e.name === "string") : [];
  settings = { ...defaults, ...saved, engines };
  return settings;
}
function writeSettings(patch: Partial<Settings>) {
  settings = { ...readSettings(), ...patch };
  mkdirSync(app.getPath("userData"), { recursive: true });
  writeFileSync(`${settingsFile()}.new`, JSON.stringify(settings, null, 2));
  renameSync(`${settingsFile()}.new`, settingsFile());
  nativeTheme.themeSource = settings.theme;
}

// ---------- solver ----------

function startSolver(): UtilityProcess {
  const child = utilityProcess.fork(join(__dirname, "solver.cjs"), [join(app.getPath("userData"), "ground-tables")], { serviceName: "Antenna solver", stdio: "inherit" });
  child.on("exit", () => {
    if (solver === child) solver = null;
    if (quitting || !win) return;
    const now = Date.now();
    while (exits.length && now - exits[0] > 30_000) exits.shift();
    if (exits.push(now) <= 3) connectSolver(); // start again, and let the interface repeat its question
    else win.webContents.send("solver-gone");
  });
  return child;
}
function connectSolver() {
  if (!win) return;
  solver ??= startSolver();
  const { port1, port2 } = new MessageChannelMain();
  solver.postMessage("connect", [port1]);
  win.webContents.postMessage("solver-port", null, [port2]);
}

// ---------- files ----------

/** Files are YAML, and JSON is a form of YAML. `.antenna` is what early versions used. */
const FILTERS = (...extensions: string[]) => [{ name: "Antenna", extensions }, { name: "All files", extensions: ["*"] }];
/** Where the open and save dialogs start: the folder used last, as long as it exists. At first, Documents, or the home folder on Linux. */
function folder(): string {
  const last = readSettings().folder;
  return last && existsSync(last) ? last : app.getPath(process.platform === "linux" ? "home" : "documents");
}
function remember(path: string) {
  if (dirname(path) !== readSettings().folder) writeSettings({ folder: dirname(path) });
}
const fileName = (name: string, extension: string) => join(folder(), `${name.replace(/[\\/:*?"<>|]/g, "-")}.${extension}`);
async function write(path: string, text: string) {
  await writeFile(`${path}.saving`, text, "utf8"); // never leave half a file behind
  await rename(`${path}.saving`, path);
}

ipcMain.handle("settings", () => readSettings());
/** What the interface may change. */
const ITS_OWN = ["engines", "engine", "units", "theme", "region", "started", "autoUpdate"] as const;
ipcMain.handle("save-settings", (_e, patch: Partial<Settings>) => writeSettings(Object.fromEntries(ITS_OWN.filter((k) => k in patch).map((k) => [k, patch[k]]))));
// Nothing is asked over the network yet. When this is built, `autoUpdate` decides whether it also runs at the start. Only versions with a build
// count (0.1.0, 0.2.0, 1.0.0), which is what GitHub gives as the latest release: the ones in between are marked as pre-releases.
ipcMain.handle("check-updates", (): UpdateCheck => ({ state: "unsupported" }));
ipcMain.handle("browse-engine", async () => {
  const r = await dialog.showOpenDialog(win!, { title: "Choose the NEC-5 program", properties: ["openFile"], filters: [{ name: "Programs", extensions: ["exe"] }, { name: "All files", extensions: ["*"] }] });
  return r.filePaths[0] ?? null;
});
ipcMain.handle("open-file", async () => {
  const r = await dialog.showOpenDialog(win!, { defaultPath: folder(), properties: ["openFile"], filters: FILTERS("yaml", "yml", "json", "antenna") });
  const path = r.filePaths[0];
  if (!path) return null;
  remember(path);
  allowed.add(path);
  return { path, text: await readFile(path, "utf8") };
});
ipcMain.handle("save-file", async (_e, path: string | null, text: string, name: string) => {
  let to = path && allowed.has(path) && !/\.json$/i.test(path) ? path : null; // what is written is no longer JSON
  if (!to) {
    const r = await dialog.showSaveDialog(win!, { defaultPath: fileName(name, "yaml"), filters: FILTERS("yaml", "yml") });
    if (r.canceled || !r.filePath) return null;
    to = r.filePath;
    remember(to);
    allowed.add(to);
  }
  await write(to, text);
  return to;
});
ipcMain.handle("export-text", async (_e, text: string, name: string, extension: string) => {
  const r = await dialog.showSaveDialog(win!, { defaultPath: fileName(name, extension) });
  if (r.canceled || !r.filePath) return null;
  remember(r.filePath);
  await write(r.filePath, text);
  return r.filePath;
});
ipcMain.on("title", (_e, title: string, dirty: boolean) => { unsaved = dirty; win?.setTitle(`${dirty ? "• " : ""}${title}`); });
ipcMain.on("connect-solver", connectSolver);
let installing: Promise<{ path: string } | { problem: string }> | null = null;
ipcMain.handle("install-nec2", () => {
  // Nothing about the user, the computer, or this app goes along with the request.
  const get = (url: string) => net.fetch(url, { headers: { "User-Agent": "Mozilla/5.0" }, credentials: "omit", signal: AbortSignal.timeout(60_000) });
  installing ??= installNec2(join(app.getPath("userData"), "engines"), get).then((path) => ({ path }), (e: Error) => ({ problem: e.message })).finally(() => { installing = null; });
  return installing;
});
process.on("message", (m) => { if (m === "close") { if (win) win.close(); else app.quit(); } }); // Ctrl+C in tools/start.mjs
ipcMain.on("exit", () => win?.close()); // as with its close button, so unsaved changes come up first
ipcMain.on("close-now", () => { closing = true; win?.close(); });

// ---------- window ----------

function createWindow() {
  const w = new BrowserWindow({
    width: 1480, height: 920, minWidth: 1000, minHeight: 640, show: false, title: APP_NAME,
    ...(testing ? { x: -4000, y: 0, skipTaskbar: true } : {}),
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#151a18" : "#f3f4f1",
    webPreferences: { preload: join(__dirname, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false, ...(testing ? { backgroundThrottling: false } : {}) },
  });
  win = w;
  w.once("ready-to-show", () => { if (testing) w.showInactive(); else w.show(); });
  const page = join(__dirname, "renderer", "index.html"), dev = process.env.APP_DEV_URL;
  // This window only ever shows the app itself.
  w.webContents.on("will-navigate", (e, url) => { if (!(dev && url.startsWith(dev)) && url !== pathToFileURL(page).href) e.preventDefault(); });
  w.webContents.setWindowOpenHandler(({ url }) => { if (url.startsWith("https://")) void shell.openExternal(url); return { action: "deny" }; });
  let stuck = false; // the window can't ask by itself then
  w.on("unresponsive", () => { stuck = true; }); w.on("responsive", () => { stuck = false; }); w.webContents.on("render-process-gone", () => { stuck = true; });
  w.on("close", (e) => {
    if (closing || !unsaved || (testing && !process.env.APP_TEST_CLOSE)) return;
    e.preventDefault();
    if (!stuck) { w.webContents.send("closing"); return; }
    const choice = dialog.showMessageBoxSync(w, { type: "warning", message: "The app doesn't respond. Close it and lose the changes to this antenna?", buttons: ["Wait", "Close"], defaultId: 0, cancelId: 0, noLink: true });
    if (choice === 1) { closing = true; w.destroy(); }
  });
  w.on("closed", () => { win = null; });
  if (dev) void w.loadURL(dev); else void w.loadFile(page);
}

if (!testing && !app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => { if (win?.isMinimized()) win.restore(); win?.focus(); });
  void app.whenReady().then(() => {
    if (!existsSync(join(__dirname, "renderer", "index.html")) && !process.env.APP_DEV_URL) { dialog.showErrorBox(APP_NAME, "The app hasn't been built. Run: npm run build"); app.quit(); return; }
    nativeTheme.themeSource = readSettings().theme;
    Menu.setApplicationMenu(null); // the menu bar is part of the page, where it follows the theme
    createWindow();
  });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", () => { quitting = true; });
  app.on("will-quit", (e) => {
    if (!solver) return;
    e.preventDefault(); // let the solver clean up its temporary folder first
    const s = solver, done = () => { solver = null; app.quit(); };
    const timer = setTimeout(() => { s.kill(); done(); }, 2000);
    s.once("exit", () => { clearTimeout(timer); done(); });
    s.postMessage("quit");
  });
}
