import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { startSolver } from "./solver.ts";
import { isUnsaved, saveProject, useApp } from "./store.ts";
import "./style.css";

const settings = await window.app.settings();
useApp.setState({ settings, dialog: "welcome" });
// An edit made while the file was being written keeps the window open.
window.app.onSaveAndClose(() => { void saveProject().then((ok) => { if (ok && !isUnsaved(useApp.getState())) window.app.closeNow(); }); });
startSolver();
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
