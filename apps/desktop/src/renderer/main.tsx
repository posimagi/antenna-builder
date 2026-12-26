import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { startSolver } from "./solver.ts";
import { isUnsaved, saveProject, useApp } from "./store.ts";
import "./style.css";

const settings = await window.app.settings();
// Without an engine, adding one comes first. The sheet with antennas follows after that.
useApp.setState({ settings, dialog: settings.engines.length ? "welcome" : null });
// An edit made while the file was being written keeps the window open.
window.app.onSaveAndClose(() => { void saveProject().then((ok) => { if (ok && !isUnsaved(useApp.getState())) window.app.closeNow(); }); });
startSolver();
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
