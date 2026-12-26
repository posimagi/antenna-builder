import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { startSolver } from "./solver.ts";
import { mayLeave, useApp } from "./store.ts";
import "./style.css";

const settings = await window.app.settings();
// Without an engine, adding one comes first. The sheet with antennas follows after that.
useApp.setState({ settings, dialog: settings.engines.length ? "welcome" : null });
window.app.onClosing(() => { void mayLeave().then((ok) => { if (ok) window.app.closeNow(); }); });
window.app.onSolverGone(() => useApp.setState({ busy: false, fresh: false, answers: {}, failure: { message: "The part of the app that runs the calculations keeps stopping. Save your work and start the app again.", raw: "" } }));
startSolver();
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
