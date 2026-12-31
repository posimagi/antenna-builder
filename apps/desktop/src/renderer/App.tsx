import { web } from "./platform.ts";
import { useEffect, useRef, useState } from "react";
import { runKey, shown, ZOOM_STEP } from "./commands.ts";
import { Diagram } from "./diagram/Diagram.tsx";
import { Checks } from "./panels/Checks.tsx";
import { Dialogs } from "./panels/Dialogs.tsx";
import { Dimensions } from "./panels/Dimensions.tsx";
import { Divider, sizesOf } from "./panels/Divider.tsx";
import { Guard } from "./panels/Guard.tsx";
import { Header } from "./panels/Header.tsx";
import { Inspector } from "./panels/Inspector.tsx";
import { NewAntenna } from "./panels/NewAntenna.tsx";
import { Palette } from "./panels/Palette.tsx";
import { Results } from "./panels/Results.tsx";
import { Tabs } from "./panels/Tabs.tsx";
import { Tip } from "./panels/Tip.tsx";
import { useWorkspace } from "./panels/Workspace.tsx";
import { isUnsaved, openDialog, type Pane, select, showDrawing, undo, useApp, zoomDrawing } from "./store.ts";
import { camera, View3d } from "./View3d.tsx";
import { APP_NAME } from "../shared/name.ts";

function keys(e: KeyboardEvent) {
  if (useApp.getState().dialog || useApp.getState().question) return;
  const el = e.target as HTMLElement;
  // A popover can leave focus on its trigger. Escape should close only the popover.
  if (el.closest("[popover]") || (e.key === "Escape" && document.querySelector("[popover=auto]:popover-open"))) return;
  // A text field keeps its keys while something is being typed. Otherwise, it only needs those without Ctrl, and so does a list.
  const text = el.matches("textarea,input:not([type=checkbox],[type=radio])");
  const field = text && (el.hasAttribute("data-draft") || useApp.getState().gesture) ? "typing" : text || el.tagName === "SELECT" ? "idle" : null;
  if (runKey(e, field) || field || e.key !== "Escape") return;
  const { choosing, big, selected, line } = useApp.getState();
  if (choosing) showDrawing(); else if (big && (big !== "blocks" || (!selected && line === null))) useApp.setState({ big: null }); else select(null);
}

/** Buttons for a picture that can be made larger. */
function Zoom({ what, more, less, fit, zoom }: { what: string; more: () => void; less: () => void; fit: () => void; /** If it is known: 1 when all of it is shown. */ zoom?: number }) {
  const most = useApp((s) => s.most);
  return (
    <span className="zoom" role="group" aria-label={`Zoom of ${what}`}>
      <button aria-label="Zoom out" title={zoom && !web ? `Zoom out (${shown("Ctrl+Minus")})` : "Zoom out"} disabled={zoom !== undefined && zoom <= 1} onClick={less}>−</button>
      <button title={zoom && !web ? `Reset zoom (${shown("Ctrl+0")})` : "Reset zoom and direction"} disabled={zoom !== undefined && zoom <= 1} onClick={fit}>Fit</button>
      <button aria-label="Zoom in" title={zoom && !web ? `Zoom in (${shown("Ctrl+Plus")})` : "Zoom in"} disabled={zoom !== undefined && zoom >= most} onClick={more}>+</button>
    </span>
  );
}

/** If the drawing can't be made, everything else stays, so nothing that isn't saved is lost. */
function Drawing() {
  const project = useApp((s) => s.project);
  return <Guard of={project} instead={<div className="empty"><p>The drawing failed. Undo the last change, or report an issue.</p><div className="actions"><button className="primary" onClick={undo}>Undo</button><button onClick={() => openDialog("report")}>Report an issue</button></div></div>}><Diagram /></Guard>;
}

export function App() {
  const { compact, nav, pane, size, editPart } = useWorkspace();
  const big = useApp((s) => s.big), setBig = (big: Pane | null) => useApp.setState({ big }), panes = useApp((s) => s.settings.panes), [shape, setShape] = useState<"view" | "dimensions">("view");
  const choosing = useApp((s) => s.choosing), empty = useApp((s) => !s.project.blocks.length), zoom = useApp((s) => s.view.zoom);
  useEffect(() => { if (choosing && big && big !== "blocks") useApp.setState({ big: null }); }, [choosing, big]); // it would be out of sight
  // The keyboard goes on in the drawing when the start page is left.
  const main = useRef<HTMLElement>(null), was = useRef(choosing);
  useEffect(() => { if (was.current && !choosing && document.activeElement === document.body) main.current?.focus({ preventScroll: true }); was.current = choosing; }, [choosing]);
  const title = useApp((s) => s.project.name), unsaved = useApp(isUnsaved);
  useEffect(() => { window.addEventListener("keydown", keys); return () => window.removeEventListener("keydown", keys); }, []);
  useEffect(() => window.app.setTitle(`${title} – ${APP_NAME}`, unsaved), [title, unsaved]);
  const enlarge = (pane: Pane, name: string) => !compact && <button className="link" aria-label={big === pane ? undefined : `Enlarge ${name}`} onClick={() => setBig(big === pane ? null : pane)}>{big === pane ? "Back to all panes" : "Enlarge"}</button>;
  return (
    <div className={`app ${big && !compact ? `big-${big}` : ""}`} data-layout={web ? size : undefined} data-pane={compact ? pane : undefined} style={compact ? undefined : sizesOf(panes)}>
      <Header />
      {nav}
      <aside className="left"><Palette /><Inspector />{!compact && <Divider name="parts" />}</aside>
      {choosing ? <main className="blocks" aria-label="New antenna"><h2>New antenna<span className="grow" />{!empty && <button className="link" onClick={showDrawing}>Cancel</button>}</h2><NewAntenna /></main>
        : <main className="blocks" aria-label="Blocks" ref={main} tabIndex={-1}><h2>Blocks <span className="key"><span><i className="support" />Support</span><span><i className="metal" />Conductor</span><span><i className="elec" />Feed system</span></span><span className="grow" />{editPart}<Zoom what="the drawing" zoom={zoom} more={() => zoomDrawing(ZOOM_STEP)} less={() => zoomDrawing(1 / ZOOM_STEP)} fit={() => zoomDrawing(0)} />{enlarge("blocks", "the blocks")}</h2><Drawing /></main>}
      <section className="view" role={big === "view" || (compact && pane === "view") ? "main" : undefined} aria-label="3D view and dimensions"><div className="tab-row">
        <Tabs label="Antenna" panel="view-panel" now={shape} onPick={setShape} all={[["view", "3D view"], ["dimensions", "Dimensions"]]} /><span className="grow" />
        {shape === "view" && <Zoom what="the 3D view" more={() => camera.current?.("+")} less={() => camera.current?.("-")} fit={() => camera.current?.("0")} />}{enlarge("view", shape === "view" ? "the 3D view" : "the dimensions")}</div>
        <div className="panel" role="tabpanel" id="view-panel" aria-labelledby={`tab-${shape}`}><View3d hidden={shape !== "view"} />{shape === "dimensions" && <Dimensions />}</div></section>
      <Results main={big === "results" || (compact && pane === "results")} tools={enlarge("results", "the results")} />
      <Checks />
      {!compact && <div className="dividers" role="region" aria-label="Sizes of the panes"><Divider name="left" />{!big && <><Divider name="right" /><Divider name="view" /></>}<Divider name="checks" /></div>}
      <Dialogs />
      <Tip />
    </div>
  );
}
