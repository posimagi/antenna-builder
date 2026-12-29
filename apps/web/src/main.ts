import { isUnsaved, openProject, useApp } from "../../desktop/src/renderer/store.ts";
import { BrowserFiles, download, type Pickers } from "./files.ts";
import { Preferences } from "./settings.ts";
import { LocalFiles } from "./storage.ts";
import "./web.css";

const scope = "antenna-builder:" + new URL(".", location.href).pathname;
const prefs = new Preferences(scope);
const files = new BrowserFiles(window as Pickers, handle => { void localFiles.remember(handle); });
const localFiles = new LocalFiles(scope, prefs, files);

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

let gone = () => {};
window.app = {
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
  licenses: async () => (await fetch("./licenses.json")).json(),
  onSolverGone(run) { gone = run; },
  connectSolver() {
    const worker = new Worker(new URL("./solver.ts", import.meta.url), { type: "module" });
    worker.onerror = () => gone();
    const { port1, port2 } = new MessageChannel();
    worker.postMessage("connect", [port1]);
    window.postMessage("solver-port", location.origin, [port2]);
  },
  // The browser owns the window and updates. There is only one built-in engine.
  resetWindow() {}, onClosing() {}, closeNow() {}, exit() {},
  browseEngine: async () => null, openChromiumLicenses: async () => {},
  checkUpdates: async () => ({ state: "none" }), getUpdate: async () => {}, onUpdate() {},
};
window.addEventListener("beforeunload", e => {
  if (isUnsaved(useApp.getState())) { e.preventDefault(); e.returnValue = true; }
});

await import("../../desktop/src/renderer/main.tsx");
localFiles.watch();
