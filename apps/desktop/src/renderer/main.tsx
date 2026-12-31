import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { disconnectSolver, startSolver } from "./solver.ts";
import { mayLeave, useApp } from "./store.ts";
import "./style.css";
import { checkUpdates } from "./updates.ts";

const settings = await window.app.settings();
useApp.setState({ settings });
const dark = matchMedia("(prefers-color-scheme: dark)");
function applyTheme() {
  const { theme } = useApp.getState().settings;
  document.documentElement.dataset.theme = theme === "system" ? (dark.matches ? "dark" : "light") : theme;
}
applyTheme();
dark.addEventListener("change", applyTheme);
useApp.subscribe((s, before) => { if (s.settings.theme !== before.settings.theme) applyTheme(); });
window.app.onClosing(() => { void mayLeave().then((ok) => { if (ok) window.app.closeNow(); }); });
window.app.onSolverGone(() => {
  disconnectSolver();
  if (useApp.getState().engine?.id === "manual") return;
  useApp.setState({ engine: null, busy: false, fresh: false, answers: {}, engineIssues: [], unfit: {}, stability: null,
    failure: { message: "The part of the app that runs the calculations keeps stopping. Save your work and start the app again.", raw: "" } });
});
startSolver();
if (settings.autoUpdate) void checkUpdates(true);
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
