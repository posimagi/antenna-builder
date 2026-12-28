import { contextBridge, ipcRenderer } from "electron";
import type { Bridge } from "../shared/protocol.ts";

const bridge: Bridge = {
  settings: () => ipcRenderer.invoke("settings"),
  saveSettings: (patch) => ipcRenderer.invoke("save-settings", patch),
  browseEngine: () => ipcRenderer.invoke("browse-engine"),
  checkUpdates: () => ipcRenderer.invoke("check-updates"),
  getUpdate: () => ipcRenderer.invoke("get-update"),
  onUpdate: (run) => { ipcRenderer.on("update-share", (_e, share: number) => run(share)); },
  licenses: () => ipcRenderer.invoke("licenses"),
  openChromiumLicenses: () => ipcRenderer.invoke("chromium-licenses"),
  openFile: () => ipcRenderer.invoke("open-file"),
  saveFile: (path, text, name, replace) => ipcRenderer.invoke("save-file", path, text, name, replace),
  exportText: (text, name, extension) => ipcRenderer.invoke("export-text", text, name, extension),
  setTitle: (title, unsaved) => ipcRenderer.send("title", title, unsaved),
  onClosing: (run) => { ipcRenderer.on("closing", () => run()); },
  onSolverGone: (run) => { ipcRenderer.on("solver-gone", () => run()); },
  closeNow: () => ipcRenderer.send("close-now"),
  exit: () => ipcRenderer.send("exit"),
  resetWindow: () => ipcRenderer.send("reset-window"),
  connectSolver: () => ipcRenderer.send("connect-solver"),
};
contextBridge.exposeInMainWorld("app", bridge);

// The solver talks to the interface directly. Passing the port on is all that happens here.
ipcRenderer.on("solver-port", (e) => window.postMessage("solver-port", "*", e.ports));
