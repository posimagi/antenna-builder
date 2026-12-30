// The engine selector in the header: which programs can do the calculation, and which one does. NEC-2 comes with the app and is always in the list.

import { web } from "../platform.ts";
import { useEffect, useRef, useState } from "react";
import type { EngineInfo } from "@app/engines";
import type { KnownEngine, Settings } from "../../shared/protocol.ts";
import { connect, engineOf, lookForEngine } from "../solver.ts";
import { changeSettings, openDialog, useApp } from "../store.ts";

const get = useApp.getState;
const label = (e: Pick<KnownEngine, "name" | "version">) => `${e.name} ${e.version ?? "(old build)"}`.trim();
const same = (a: string, b?: string) => a.toLowerCase() === b?.toLowerCase();
const chosen = (s: Settings) => s.engines.find((e) => same(e.path, engineOf(s)));

const guidance: Record<string, string> = {
  "NEC-2": "Fastest. Decent accuracy when no elements are near the ground.",
  Sommerwire: "Typically more accurate than NEC-2 when no elements are near the ground.",
  Galerkin: "Typically more accurate for elements near, on, or below ground.",
};

/** Why there are no results while the chosen engine can't be used. */
export function lostEngine(s: Settings, problem = ""): string {
  const e = chosen(s);
  return `${e ? `${label(e)} isn't connected, so nothing can be calculated.` : "Nothing can be calculated, because no engine is connected."} ${problem}`.trim();
}

/** Opens the list from anywhere, also from a dialog. */
export function showEngines() {
  openDialog(null);
  setTimeout(() => document.getElementById("engines")?.showPopover());
}

/** An engine was picked, so the list closes once it is connected. One that connects by itself, as at the start, leaves the list alone. */
let picked = false;
function choose(path: string) {
  picked = true;
  connect(path);
  void changeSettings({ engine: path });
}
function add({ path, name, version }: EngineInfo) {
  const { engines } = get().settings;
  void changeSettings({ engines: [...engines.filter((e) => !same(e.path, path)), { path, name, version }] });
  choose(path);
}
/** Takes a program out of the list. If it was the one in use, NEC-2 is from then on. */
function remove(path: string) {
  const { settings } = get(), engines = settings.engines.filter((e) => e.path !== path), own = engines.find((e) => e.included);
  const used = same(path, engineOf(settings));
  void changeSettings({ engines });
  if (used && own) choose(own.path);
}

export function Engines() {
  const engine = useApp((s) => s.engine), settings = useApp((s) => s.settings), busy = useApp((s) => s.dialog !== null), { engines } = settings;
  const menu = useRef<HTMLDivElement>(null), [open, setOpen] = useState(false);
  const [tip, setTip] = useState<string | null>(null);
  /** The file being tried, and what was wrong with the last one. */
  const [trying, setTrying] = useState<string | null>(null), [problem, setProblem] = useState("");
  /** The one in the usual places. Undefined until that has been looked at. */
  const [found, setFound] = useState<EngineInfo | null>();
  const known = engine?.id === "manual" ? undefined : chosen(settings), own = engines.find((e) => e.included), alone = engines.every((e) => e.included), ready = engine !== undefined;

  useEffect(() => { if (engine?.ok && picked) { picked = false; menu.current?.hidePopover(); } }, [engine]);
  // The same program may have been replaced by a newer one since the last time.
  useEffect(() => {
    if (!engine?.ok || !known || !same(engine.path, known.path) || (known.name === engine.name && known.version === engine.version)) return;
    void changeSettings({ engines: engines.map((e) => (e === known ? { ...e, name: engine.name, version: engine.version } : e)) });
  }, [engine, engines, known]);
  useEffect(() => {
    if (web || !alone || !ready) return;
    let here = true;
    lookForEngine().then((x) => { if (here) setFound(x?.ok ? x : null); }, () => { if (here) setFound(null); });
    return () => { here = false; };
  }, [alone, ready]);

  const browse = async () => {
    const path = await window.app.browseEngine();
    if (!path) return;
    menu.current?.showPopover();
    const file = path.split(/[\\/]/).pop()!;
    setTrying(file); setProblem("");
    const info = await lookForEngine(path).catch((e: Error) => ({ ok: false as const, problem: e.message }));
    setTrying(null);
    if (info?.ok) add(info); else setProblem(`${file} wasn't added. ${info?.problem ?? ""}`);
  };
  const text = engine === undefined ? (known ? `Connecting to ${label(known)}…` : "Connecting…") : engine?.ok ? label(engine) : known ? `${label(known)} isn't connected` : "Choose an engine";
  const state = (e: KnownEngine) => (e !== known ? "" : engine === undefined ? "connecting…" : engine?.ok ? "in use" : "not connected");
  /** Until an engine has been chosen, the app points out that there can be others than NEC-2. NEC-5 and NEC-4.2 come as programs for Windows. */
  const first = !web && settings.engine === undefined && engine?.ok && (found || (found === null && navigator.platform.startsWith("Win"))) && own;

  return (
    <div className="engines">
      <button className={`engine ${engine?.ok ? (engine.problem ? "warn" : "ok") : engine === undefined ? "" : "bad"}`} popoverTarget="engines" title={engine?.problem}>{text} <span aria-hidden="true">▾</span></button>

      {first && !open && !busy && <div className="add-engine">
        <svg viewBox="0 0 48 66" aria-hidden="true"><path d="M24 61V9M8 26 24 8l16 18" /><path d="M24 61V9M8 26 24 8l16 18" /></svg>
        <div role="status"><b>Add an engine</b><p>NEC-2 is in use. {found ? `${label(found)} is on this computer.` : "If you have NEC-5 or NEC-4.2, it can be connected here."}</p>
          <div className="actions">{found ? <button className="primary" onClick={() => add(found)}>Use {label(found)}</button> : <button className="primary" onClick={() => void browse()}>Connect it</button>}<button onClick={() => choose(own.path)}>Keep NEC-2</button></div></div>
      </div>}

      <div id="engines" popover="auto" ref={menu} className="menu" role="group" aria-labelledby="engines-heading" onToggle={(e) => { setTip(null); setOpen(e.newState === "open"); if (e.newState === "open") setProblem(""); }}>
        <h2 id="engines-heading">Engines</h2>
        <ul>{engines.map((e) => (
          <li key={e.path}>
            <button className="pick" aria-pressed={e === known} title={e === known && engine?.ok ? "" : e === known ? "Try again" : "Use this engine"} onClick={() => { if (e === known && engine?.ok) menu.current?.hidePopover(); else choose(e.path); }}>
              <b>{label(e)}</b> <span className={state(e) === "not connected" ? "wrong" : "muted"}>{state(e)}</span><span className="path">{e.included ? "Included" : e.path}</span></button>
            {e.included && guidance[e.name] && <>
              <button className="engine-info" aria-label={"About " + e.name} aria-describedby={"tip-" + e.name}
                onPointerEnter={event => { if (event.pointerType === "mouse") setTip(e.name); }}
                onPointerLeave={event => { if (event.pointerType === "mouse" && !event.currentTarget.matches(":focus-visible")) setTip(null); }}
                onFocus={event => { if (event.currentTarget.matches(":focus-visible")) setTip(e.name); }}
                onBlur={() => setTip(null)}
                onClick={event => {
                  const touch = event.nativeEvent instanceof PointerEvent && event.nativeEvent.pointerType === "touch";
                  setTip(touch && tip === e.name ? null : e.name);
                }}
                onKeyDown={event => { if (event.key === "Escape" && tip) { event.preventDefault(); event.stopPropagation(); setTip(null); } }}>
                <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                  <circle cx="10" cy="10" r="8" /><path d="M10 9v5" /><circle cx="10" cy="6" r="1" fill="currentColor" stroke="none" />
                </svg>
              </button>
              <span className="engine-tip" role="tooltip" id={"tip-" + e.name} hidden={tip !== e.name}>{guidance[e.name]}</span>
            </>}
            {!e.included && <button className="x" aria-label={`Remove ${label(e)} from the list`} title="Remove from the list. The program isn't deleted." onClick={() => remove(e.path)}>×</button>}
          </li>))}
        {web && (["NEC-5", "NEC-4.2"] as const).map(kind => (
          <li key={kind}>
            <button className="pick" aria-haspopup="dialog" aria-label={kind + " External, copy and paste"} title="Copy input and paste a report"
              onClick={() => { menu.current?.hidePopover(); openDialog(kind); }}>
              <b>{kind}</b>{" "}
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
                <rect x="8" y="8" width="13" height="13" rx="2" /><path d="M15 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2" />
              </svg>
              <span className="path">External</span>
            </button>
          </li>
        ))}</ul>
        {known && engine?.problem && <p className="wrong">{engine.problem}{engine.ok || known.included ? "" : " Click the engine to try again."}</p>}
        {known && engine?.ok && engine.notes.map((n) => <p key={n}>{n}</p>)}

        {!web && <>
        {alone && found && <div className="found"><p><b>{label(found)}</b> is on this computer.</p><p className="path">{found.path}</p><button className="primary" onClick={() => add(found)}>Add it</button></div>}
        {alone && !found && <p><b>NEC-5 and NEC-4.2:</b> paid, from Lawrence Livermore National Laboratory. If you have one of them, <button className="link" disabled={trying !== null} title="Choose the program file, such as NEC5CL_x13.exe" onClick={() => void browse()}>click here to connect it.</button></p>}
        <div className="actions">{(!alone || found) && <button disabled={trying !== null} onClick={() => void browse()}>Add another engine</button>}
          <span role="status" className={problem ? "wrong" : ""}>{trying ? `Trying ${trying}…` : problem}</span></div>
        </>}
      </div>
    </div>
  );
}
