import { isUnsaved, openProject, useApp } from "../../desktop/src/renderer/store.ts";
import { BrowserFiles, download, type Pickers } from "./files.ts";
import { Connection } from "./connection.ts";
import { Preferences, siteTheme, themeKey } from "./settings.ts";
import { LocalFiles } from "./storage.ts";

import "./web.css";

const scope = "antenna-builder:" + new URL(".", location.href).pathname;
const prefs = new Preferences(scope);
const files = new BrowserFiles(window as Pickers, handle => { void localFiles.remember(handle); });
const localFiles = new LocalFiles(scope, prefs, files);

// Follow changes made in another tab, including a return to System.
function followTheme() {
  const { settings } = useApp.getState(), theme = siteTheme();
  if (theme !== settings.theme) useApp.setState({ settings: { ...settings, theme } });
}
window.addEventListener("storage", e => { if (e.key === themeKey || e.key === null) followTheme(); });
window.cookieStore?.addEventListener("change", e => {
  if ([...e.changed, ...e.deleted].some(c => c.name === themeKey)) followTheme();
});
window.addEventListener("focus", followTheme);
window.addEventListener("pageshow", followTheme);

window.addEventListener("dragover", e => {
  if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
});
window.addEventListener("drop", e => {
  const list = e.dataTransfer?.files;
  if (!list?.length) return;
  e.preventDefault();
  if (useApp.getState().dialog || useApp.getState().question) return;
  if (list.length !== 1) { useApp.setState({ message: "Drop one antenna file at a time." }); return; }
  const file = list[0];
  void openProject(async () => files.select(file));
});

const solver = new Connection();
window.app = {
  external(kind, q) {
    // Each open dialog owns its marker, input, and parser. Never persist the report.
    const worker = new Worker(new URL("./report.ts", import.meta.url), { type: "module" });
    const request = <T>(message: unknown) => new Promise<T>((resolve, reject) => {
      worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data.value);
      worker.onerror = worker.onmessageerror = () => reject(new Error("The report reader stopped. Reopen the dialog and try again."));
      worker.postMessage(message);
    });
    return { deck: request<string>({ kind, q }), read: text => request(text), close: () => worker.terminate() };
  },
  settings: async () => prefs.read(useApp.getState().settings),
  async saveSettings(patch) {
    try { prefs.save(patch); }
    catch {
      if (patch.keepLocal !== undefined) {
        useApp.setState(s => ({ settings: { ...s.settings, keepLocal: prefs.allowed() } }));
        throw new Error("Check your browser’s site storage settings.");
      }
      // Continue with in-memory preferences when site storage is blocked.
    }
  },
  localFiles,
  openFile: files.open,
  saveFile: files.save,
  exportText: download,
  setTitle(title, unsaved) { document.title = (unsaved ? "• " : "") + title; },
  async licenses() {
    const running = document.querySelector<HTMLMetaElement>('meta[name="antenna-builder"]')!.content;
    const response = await fetch("./assets/licenses-" + running + ".json");
    if (!response.ok) throw new Error("Try again when connected.");
    return response.json();
  },
  onSolverGone: solver.onSolverGone,
  connectSolver: solver.connect,
  checkUpdates: async () => ({ state: "none" }), async getUpdate() {}, onUpdate() {},
  // The browser owns the window.
  resetWindow() {}, onClosing() {}, closeNow() {}, exit() {},
  browseEngine: async () => null, openChromiumLicenses: async () => {},
};
window.addEventListener("beforeunload", e => {
  if (isUnsaved(useApp.getState())) { e.preventDefault(); e.returnValue = true; }
});

try {
  await import("../../desktop/src/renderer/main.tsx");
  localFiles.watch();
} catch (error) {
  const status = document.querySelector(".loading p");
  if (status) status.textContent = "The editor couldn't load. Try a fresh copy of the page in an up-to-date browser.";
  console.error(error);
}
