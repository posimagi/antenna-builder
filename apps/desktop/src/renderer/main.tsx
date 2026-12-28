import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { startSolver } from "./solver.ts";
import { mayLeave, useApp } from "./store.ts";
import "./style.css";
import { checkUpdates } from "./updates.ts";

const settings = await window.app.settings();
useApp.setState({ settings });
window.app.onClosing(() => { void mayLeave().then((ok) => { if (ok) window.app.closeNow(); }); });
window.app.onSolverGone(() => useApp.setState({ busy: false, fresh: false, answers: {}, failure: { message: "The part of the app that runs the calculations keeps stopping. Save your work and start the app again.", raw: "" } }));
startSolver();
if (settings.autoUpdate) void checkUpdates(true);
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
