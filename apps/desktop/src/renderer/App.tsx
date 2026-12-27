import { useEffect, useState } from "react";
import { runKey } from "./commands.ts";
import { Diagram } from "./diagram/Diagram.tsx";
import { Checks } from "./panels/Checks.tsx";
import { Dialogs } from "./panels/Dialogs.tsx";
import { Header } from "./panels/Header.tsx";
import { Inspector } from "./panels/Inspector.tsx";
import { Palette } from "./panels/Palette.tsx";
import { Results } from "./panels/Results.tsx";
import { isUnsaved, select, useApp } from "./store.ts";
import { Coordinates } from "./panels/Coordinates.tsx";
import { View3d } from "./View3d.tsx";
import { APP_NAME } from "../shared/name.ts";

type Pane = "blocks" | "view" | "results";

function keys(e: KeyboardEvent) {
  if (useApp.getState().dialog || useApp.getState().question) return;
  const el = e.target as HTMLElement;
  if (el.closest("[popover]")) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
  if (!runKey(e, typing) && !typing && e.key === "Escape") select(null);
}

export function App() {
  const [big, setBig] = useState<Pane | null>(null);
  const title = useApp((s) => s.project.name), unsaved = useApp(isUnsaved);
  useEffect(() => { window.addEventListener("keydown", keys); return () => window.removeEventListener("keydown", keys); }, []);
  useEffect(() => window.app.setTitle(`${title} – ${APP_NAME}`, unsaved), [title, unsaved]);
  const enlarge = (pane: Pane) => <button className="link" onClick={() => setBig(big === pane ? null : pane)}>{big === pane ? "Back to all panes" : "Enlarge"}</button>;
  return (
    <div className={`app ${big ? `big-${big}` : ""}`}>
      <Header />
      <aside className="left"><Palette /><Inspector /></aside>
      <main className="blocks" aria-label="Blocks"><h2>Blocks <span className="key"><span><i className="support" />Support</span><span><i className="metal" />Conductor</span><span><i className="elec" />Feed system</span></span><span className="grow" />{enlarge("blocks")}</h2><Diagram /></main>
      <section className="view" aria-label="3D view"><h2>3D view<span className="grow" />{enlarge("view")}</h2><View3d /><Coordinates /></section>
      <Results tools={enlarge("results")} />
      <Checks />
      <Dialogs />
    </div>
  );
}
