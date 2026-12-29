import type { Bridge, Settings } from "../../desktop/src/shared/protocol.ts";
import { isUnsaved, useApp } from "../../desktop/src/renderer/store.ts";

const key = "antenna-builder.settings";
const settings: Settings = { ...useApp.getState().settings, started: false, engine: "nec2" };
try {
  const { units, theme, region, zoom, started, panes } = JSON.parse(localStorage.getItem(key) ?? "null") ?? settings;
  Object.assign(settings, { units, theme, region, zoom, started, panes });
} catch { /* Storage is optional. */ }

const openFile: Bridge["openFile"] = () => new Promise(resolve => {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".yaml,.yml";
  input.oncancel = () => resolve(null);
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return resolve(null);
    if (file.size > 4_000_000) return resolve({ problem: "The file is larger than 4 MB." });
    try {
      const bytes = await file.arrayBuffer();
      const decoder = new TextDecoder(new Uint8Array(bytes)[0] === 0xff ? "utf-16le" : "utf-8");
      resolve({ path: file.name, text: decoder.decode(bytes) });
    } catch { resolve({ problem: "The file couldn't be read." }); }
  };
  input.click();
});

async function download(text: string, name: string, extension: string) {
  const link = document.createElement("a");
  link.download = (name.replace(/[^\p{L}\p{N} ._()-]/gu, "_").trim().slice(0, 120) || "antenna") + "." + extension;
  link.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
  return link.download;
}

let gone = () => {};
window.app = {
  settings: async () => settings,
  async saveSettings(patch) {
    const next = { ...settings, ...patch };
    localStorage.setItem(key, JSON.stringify(next));
    Object.assign(settings, next);
  },
  openFile,
  // A download request cannot confirm a write. Keep the leave prompt until the user chooses to leave.
  async saveFile(_path, text, name) { await download(text, name, "yaml"); return null; },
  exportText: download,
  setTitle(title) { document.title = title; },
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
