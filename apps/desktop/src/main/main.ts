import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { open, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, join, normalize } from "node:path";
import { pathToFileURL } from "node:url";
import { app, BrowserWindow, dialog, ipcMain, Menu, MessageChannelMain, nativeTheme, net, screen, shell, utilityProcess, type UtilityProcess } from "electron";
import { APP_NAME } from "../shared/name.ts";
import { LEAST, placeOf, usual } from "./bounds.ts";
import { included, withNec2 } from "./engines.ts";
import { ownFolder, SETTINGS } from "./folder.ts";
import { lookForUpdate, replacesItself } from "./updates.ts";
import { version } from "../../package.json";
import type { KnownEngine, License, Settings, UpdateCheck } from "../shared/protocol.ts";

const testing = process.env.APP_TEST === "1"; // tests keep the window off the screen and use their own settings folder
app.setName(APP_NAME);
/** Windows picks the drawing for each size from its own kind of file. */
const ICON = join(__dirname, process.platform === "win32" ? "icon.ico" : "icon.png");
app.setPath("userData", process.env.APP_DATA ?? ownFolder(app.getPath("appData")));

let win: BrowserWindow | null = null, solver: UtilityProcess | null = null, unsaved = false, closing = false, quitting = false;
/** Files the user picked in a dialog. The interface can't write anywhere else. */
const allowed = new Set<string>();
const plain = (path: string) => (process.platform === "win32" ? normalize(path).toLowerCase() : normalize(path));
const NEC2 = included(__dirname);
/** NEC-2, programs that the user picked in a dialog or had before, and those that the solver found. No others are started. */
const programs = new Set([plain(NEC2.path)]);
const isProgram = (path: unknown) => typeof path === "string" && programs.has(plain(path));
/** When the solver last stopped on its own, so that one that can't run isn't started forever. */
const exits: number[] = [];

// ---------- settings ----------

const defaults: Settings = { engines: [], units: "metric", theme: "system", region: "us", zoom: 1, started: false, autoUpdate: false };
const settingsFile = () => join(app.getPath("userData"), SETTINGS);
let settings: Settings | null = null;

function readSettings(): Settings {
  if (settings) return settings;
  let saved: Partial<Settings> = {};
  try { saved = { ...(JSON.parse(readFileSync(settingsFile(), "utf8")) as Partial<Settings>) }; } catch { /* first start */ }
  const engines = Array.isArray(saved.engines) ? saved.engines.filter((e: KnownEngine | null) => typeof e?.path === "string" && typeof e.name === "string") : [];
  settings = { ...defaults, ...saved, ...withNec2({ engines, engine: typeof saved.engine === "string" ? saved.engine : undefined }, NEC2) };
  if (!["system", "light", "dark"].includes(settings.theme)) settings.theme = defaults.theme; // Electron doesn't start with any other
  for (const path of [...settings.engines.map((e) => e.path), settings.engine]) if (path) programs.add(plain(path));
  return settings;
}
function writeSettings(patch: Partial<Settings>) {
  settings = { ...readSettings(), ...patch };
  mkdirSync(app.getPath("userData"), { recursive: true });
  writeFileSync(`${settingsFile()}.new`, JSON.stringify(settings, null, 2), { flush: true }); // on the disk before it takes the place of the old one, or a power cut can empty both
  renameSync(`${settingsFile()}.new`, settingsFile());
  nativeTheme.themeSource = settings.theme;
  zoom();
}
/** How large everything in the window is. */
function zoom() { const z = readSettings().zoom; win?.webContents.setZoomFactor(Number.isFinite(z) ? Math.min(3, Math.max(0.5, z)) : 1); }

// ---------- solver ----------

function startSolver(): UtilityProcess {
  const child = utilityProcess.fork(join(__dirname, "solver.cjs"), [join(app.getPath("userData"), "ground-tables")], { serviceName: "Antenna solver", stdio: "inherit" });
  child.on("message", (m: { t: "may" | "found"; path: string }) => {
    if (m.t === "found") programs.add(plain(m.path)); else child.postMessage({ t: "may", path: m.path, yes: isProgram(m.path) });
  });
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
  try { if (dirname(path) !== readSettings().folder) writeSettings({ folder: dirname(path) }); } catch { /* the antenna matters more than where the next dialog starts */ }
}
const fileName = (name: string, extension: string) => join(folder(), `${name.replace(/[\\/:*?"<>|]/g, "-")}.${extension}`);
/** What is in a file, or null if it is too long. The largest antenna the app can calculate takes a small part of this. Windows PowerShell writes UTF-16. */
async function readText(path: string, most = 4_000_000): Promise<string | null> {
  const file = await open(path), bytes = Buffer.alloc(most + 1);
  try {
    let n = 0;
    while (n <= most) { const { bytesRead } = await file.read(bytes, n, most + 1 - n); if (!bytesRead) break; n += bytesRead; }
    return n > most ? null : bytes.toString(bytes.readUInt16BE(0) === 0xfffe ? "utf16le" : "utf8", 0, n);
  } finally { await file.close(); }
}
/** Why a file can't be read or written, in words. */
function why(e: unknown): string {
  const { code, message } = e as NodeJS.ErrnoException;
  return code === "ENOSPC" ? "The disk is full." : code === "ENOENT" ? "The file or its folder isn't there anymore." : code && ["EPERM", "EACCES", "EBUSY", "EROFS"].includes(code) ? "Another program is using it, or it is protected." : message;
}
async function write(path: string, text: string) {
  const temp = `${path}.saving`; // the old file stays until the new one is complete, and really on the disk, in case the power goes out
  try { await writeFile(temp, text, { flush: true }); await rename(temp, path); } catch (e) { await unlink(temp).catch(() => {}); throw new Error(why(e)); }
}

/** What was last read from each file, or written to it. A file with something else in it was changed by another program, such as an editor. */
const seen = new Map<string, string>();
async function wasChanged(path: string): Promise<boolean> {
  const known = seen.get(path), now = known === undefined ? undefined : await readText(path).catch(() => undefined); // it may be gone
  return now !== undefined && now !== known;
}

ipcMain.handle("settings", () => readSettings());
/** What the interface may change. */
const ITS_OWN = ["engines", "engine", "units", "theme", "region", "zoom", "started", "autoUpdate", "panes"] as const;
ipcMain.handle("save-settings", (_e, patch: Partial<Settings>) => {
  const mine: Partial<Settings> = Object.fromEntries(ITS_OWN.filter((k) => k in patch).map((k) => [k, patch[k]]));
  if (mine.engines) ({ engines: mine.engines } = withNec2({ engines: mine.engines.filter((e) => isProgram(e.path)) }, NEC2));
  if (mine.engine && !isProgram(mine.engine)) delete mine.engine;
  writeSettings(mine);
});
// The only thing that the app asks the network for by itself, and at the start only if `autoUpdate` is on.
ipcMain.handle("check-updates", (): Promise<UpdateCheck> => lookForUpdate((url, options) => net.fetch(url, options), version, replacesItself(app.isPackaged, process.platform, process.env)));
/** One download at a time, however often it is asked for. */
let update: Promise<void> | null = null;
ipcMain.handle("get-update", () => (update ??= (require(join(__dirname, "updater.cjs")) as typeof import("./updater.ts")).getUpdate((share) => win?.webContents.send("update-share", share)).catch((e: unknown) => { update = null; throw e; })));
ipcMain.handle("licenses", async (): Promise<License[]> => JSON.parse(await readFile(join(__dirname, "licenses.json"), "utf8")));
ipcMain.handle("chromium-licenses", async () => {
  // Beside the program, or on a Mac, beside the app when it runs from source and in its resources when it is a package.
  const at = dirname(process.execPath), file = [at, join(at, "../../.."), process.resourcesPath].map((d) => join(d, "LICENSES.chromium.html")).find((x) => existsSync(x));
  const problem = file ? await shell.openPath(file) : "It is missing.";
  if (problem) throw new Error(problem);
});
ipcMain.handle("browse-engine", async () => {
  const filters = process.platform === "win32" ? [{ name: "Programs", extensions: ["exe"] }, { name: "All files", extensions: ["*"] }] : []; // programs have no ending elsewhere
  const r = await dialog.showOpenDialog(win!, { title: "Choose the program file of NEC-5 or NEC-4.2", properties: ["openFile"], filters });
  if (r.filePaths[0]) programs.add(plain(r.filePaths[0]));
  return r.filePaths[0] ?? null;
});
ipcMain.handle("open-file", async () => {
  const r = await dialog.showOpenDialog(win!, { defaultPath: folder(), properties: ["openFile"], filters: FILTERS("yaml", "yml", "json", "antenna") });
  const path = r.filePaths[0];
  if (!path) return null;
  try {
    const text = await readText(path);
    if (text === null) return { problem: "This file is too big to be an antenna." };
    remember(path);
    allowed.add(path); seen.set(path, text);
    return { path, text };
  } catch (e) { return { problem: `The file couldn't be opened. ${why(e)}` }; }
});
ipcMain.handle("save-file", async (_e, path: string | null, text: string, name: string, replace?: boolean) => {
  let to = path && allowed.has(path) && !/\.json$/i.test(path) ? path : null; // what is written is no longer JSON
  if (!to) {
    const r = await dialog.showSaveDialog(win!, { defaultPath: fileName(name, "yaml"), filters: FILTERS("yaml", "yml") });
    if (r.canceled || !r.filePath) return null;
    to = r.filePath;
    // Linux leaves the ending to the app, and without it, the file wouldn't be in the list when opening one. An existing file isn't replaced without a question.
    if (process.platform === "linux" && !/\.ya?ml$/i.test(to) && !existsSync(`${to}.yaml`)) to += ".yaml";
    remember(to);
    allowed.add(to);
  } else if (!replace && (await wasChanged(to))) return { changed: true };
  await write(to, text); seen.set(to, Buffer.from(text).toString());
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
process.on("message", (m) => { if (m === "close") { if (win) win.close(); else app.quit(); } }); // Ctrl+C in tools/start.mjs
ipcMain.on("exit", () => win?.close()); // as with its close button, so unsaved changes come up first
ipcMain.on("reset-window", () => {
  if (!win) return;
  win.setFullScreen(false); win.unmaximize();
  const { width, height } = usual(area());
  win.setSize(width, height);
  if (!testing) win.center();
  opened = shape(win);
  writeSettings({ window: undefined });
});
ipcMain.on("close-now", () => { closing = true; win?.close(); });

// ---------- window ----------

/** The part of the screen that a window can use. Tests always have the same one. */
const area = () => (testing ? { x: 0, y: 0, width: 1920, height: 1040 } : screen.getPrimaryDisplay().workArea);
const shape = (w: BrowserWindow) => ({ ...w.getNormalBounds(), ...(w.isMaximized() ? { maximized: true } : {}) });
/** The window as it was opened. Only one that the user has changed is remembered. */
let opened: ReturnType<typeof shape> | null = null;

function createWindow() {
  const { maximized, ...place } = placeOf(readSettings().window, screen.getAllDisplays().map((d) => d.workArea), area());
  const w = new BrowserWindow({
    ...place, minWidth: LEAST.width, minHeight: LEAST.height, show: false, title: APP_NAME, icon: ICON,
    ...(testing ? { x: -4000, y: 0, skipTaskbar: true } : {}),
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#151a18" : "#f3f4f1",
    webPreferences: { preload: join(__dirname, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false, ...(testing ? { backgroundThrottling: false } : {}) },
  });
  win = w;
  w.webContents.on("did-finish-load", zoom);
  w.once("ready-to-show", () => { if (testing) w.showInactive(); else if (maximized) w.maximize(); else w.show(); opened = shape(w); });
  const page = join(__dirname, "renderer", "index.html"), dev = process.env.APP_DEV_URL;
  // This window only ever shows the app itself.
  w.webContents.on("will-navigate", (e, url) => { if (!(dev && url.startsWith(dev)) && url !== pathToFileURL(page).href) e.preventDefault(); });
  w.webContents.setWindowOpenHandler(({ url }) => { if (url.startsWith("https://")) void shell.openExternal(url); return { action: "deny" }; });
  let stuck = false; // the window can't ask by itself then
  w.on("unresponsive", () => { stuck = true; }); w.on("responsive", () => { stuck = false; }); w.webContents.on("render-process-gone", () => { stuck = true; });
  w.on("close", (e) => {
    const now = shape(w);
    if (opened && JSON.stringify(now) !== JSON.stringify(opened)) { opened = now; writeSettings({ window: now }); }
    if (closing || !unsaved || (testing && !process.env.APP_TEST_CLOSE)) return;
    e.preventDefault(); quitting = false; // ⌘Q on a Mac, and the user may still decide to stay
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
    // The menu bar is part of the page, where it follows the theme. But on a Mac, copying and pasting only work with a menu that has them.
    const mac = process.platform === "darwin";
    Menu.setApplicationMenu(mac ? Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }, { label: "Window", submenu: [{ role: "minimize" }, { role: "zoom" }, { type: "separator" }, { role: "close" }] }]) : null);
    if (mac) app.setAboutPanelOptions({ copyright: "Copyright © 2026 Elliot Daniel, K9EO" });
    if (mac && !app.isPackaged) app.dock?.setIcon(ICON); // a packaged app brings its own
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
