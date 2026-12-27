// The engine selector in the header: which programs can do the calculation, and which one does.

import { useEffect, useRef, useState } from "react";
import type { EngineInfo } from "@app/engines";
import type { KnownEngine } from "../../shared/protocol.ts";
import { connect, lookForEngine } from "../solver.ts";
import { changeSettings, openDialog, useApp } from "../store.ts";

const get = useApp.getState;
const label = (e: Pick<KnownEngine, "name" | "version">) => `${e.name} ${e.version ?? "(old build)"}`;
const same = (a: string, b?: string) => a.toLowerCase() === b?.toLowerCase();

/** Opens the list from anywhere, also from a dialog. */
export function showEngines() {
  openDialog(null);
  setTimeout(() => document.getElementById("engines")?.showPopover());
}

function choose(path?: string) {
  connect(path);
  void changeSettings({ engine: path });
}
function add({ path, name, version }: EngineInfo) {
  const { settings: { engines }, project } = get();
  void changeSettings({ engines: [...engines.filter((e) => !same(e.path, path)), { path, name, version }] });
  choose(path);
  if (!engines.length && !project.blocks.length) openDialog("welcome"); // now there is something to do
}
function remove(path: string) {
  const { engines, engine } = get().settings;
  void changeSettings({ engines: engines.filter((e) => e.path !== path) });
  if (same(path, engine)) choose(undefined);
}

export function Engines() {
  const engine = useApp((s) => s.engine), { engines, engine: current } = useApp((s) => s.settings), busy = useApp((s) => s.dialog !== null);
  const menu = useRef<HTMLDivElement>(null), [open, setOpen] = useState(false), [later, setLater] = useState(false);
  /** The file being tried, and what was wrong with the last one. */
  const [trying, setTrying] = useState<string | null>(null), [problem, setProblem] = useState("");
  /** The one in the usual places. Undefined until that has been looked at. */
  const [found, setFound] = useState<EngineInfo | null>();
  const known = engines.find((e) => same(e.path, current)), none = engine === null && !engines.length;

  useEffect(() => { if (engine?.ok) menu.current?.hidePopover(); }, [engine]);
  // The same program may have been replaced by a newer one since the last time.
  useEffect(() => {
    if (!engine?.ok || !known || !same(engine.path, known.path) || (known.name === engine.name && known.version === engine.version)) return;
    void changeSettings({ engines: engines.map((e) => (e === known ? { ...e, name: engine.name, version: engine.version } : e)) });
  }, [engine, engines, known]);
  useEffect(() => {
    if (!none) return;
    let here = true;
    setFound(undefined);
    lookForEngine().then((x) => { if (here) setFound(x?.ok ? x : null); }, () => { if (here) setFound(null); });
    return () => { here = false; };
  }, [none]);

  const browse = async () => {
    const path = await window.app.browseEngine();
    if (!path) return;
    const file = path.split(/[\\/]/).pop()!;
    setTrying(file); setProblem("");
    const info = await lookForEngine(path).catch((e: Error) => ({ ok: false as const, problem: e.message }));
    setTrying(null);
    if (info?.ok) add(info); else setProblem(`${file} wasn't added. ${info?.problem ?? ""}`);
  };
  const getNec2 = async () => {
    menu.current?.showPopover();
    setTrying("NEC-2"); setProblem("");
    const got = await window.app.installNec2().catch((e: Error) => ({ problem: e.message }));
    const info = "path" in got ? await lookForEngine(got.path).catch((e: Error) => ({ ok: false as const, problem: e.message })) : null;
    setTrying(null);
    if (info?.ok) add(info); else setProblem("problem" in got ? got.problem : `NEC-2 was fetched, but doesn't work here. ${info?.problem ?? ""}`);
  };
  const text = engine === undefined ? (known ? `Connecting to ${label(known)}…` : "Connecting…") : engine?.ok ? label(engine) : known ? `${label(known)} isn't connected` : none ? "No engine" : "Choose an engine";
  const state = (e: KnownEngine) => (e !== known ? "" : engine === undefined ? "connecting…" : engine?.ok ? "in use" : "not connected");

  return (
    <div className="engines">
      <button className={`engine ${engine?.ok ? (engine.problem ? "warn" : "ok") : engine === undefined ? "" : "bad"}`} popoverTarget="engines" title={engine?.problem}>{text} <span aria-hidden="true">▾</span></button>

      {none && !later && !open && !busy && <div className="add-engine">
        <svg viewBox="0 0 48 66" aria-hidden="true"><path d="M24 61V9M8 26 24 8l16 18" /><path d="M24 61V9M8 26 24 8l16 18" /></svg>
        <div role="status"><b>Add an engine</b><p>It does the calculation, so there are no results without one.</p>
          <div className="actions">{found && <button className="primary" onClick={() => add(found)}>Add {label(found)}</button>}<button className={found ? "" : "primary"} onClick={() => void getNec2()}>Get NEC-2, it's free</button></div><p>You can also <button className="link" onClick={() => { setLater(true); openDialog("welcome"); }}>look around first</button>.</p></div>
      </div>}

      <div id="engines" popover="auto" ref={menu} className="menu" role="group" aria-label="Engines" onToggle={(e) => { setOpen(e.newState === "open"); if (e.newState === "open") setProblem(""); }}>
        {engines.length > 0 && <ul>{engines.map((e) => (
          <li key={e.path}>
            <button className="pick" aria-pressed={e === known} title={e === known && engine?.ok ? "" : e === known ? "Try again" : "Use this engine"} onClick={() => { if (e === known && engine?.ok) menu.current?.hidePopover(); else choose(e.path); }}>
              <b>{label(e)}</b> <span className={state(e) === "not connected" ? "wrong" : "muted"}>{state(e)}</span><span className="path">{e.path}</span></button>
            <button className="x" aria-label={`Remove ${label(e)} from the list`} title="Remove from the list. The program itself stays where it is." onClick={() => remove(e.path)}>×</button>
          </li>))}</ul>}
        {known && engine?.problem && <p className="wrong">{engine.problem}{engine.ok ? "" : " Click the engine to try again."}</p>}
        {known && engine?.ok && engine.notes.map((n) => <p key={n}>{n}</p>)}

        {none && (found ? <div className="found"><p><b>{label(found)}</b> is on this computer.</p><p className="path">{found.path}</p><button className="primary" onClick={() => add(found)}>Add it</button></div>
          : found === undefined && <p>Looking on this computer…</p>)}
        {none && <div className="found"><p><b>NEC-2</b> is free, and suits most antennas above the ground. The app can fetch it from npm, a public software library, and install it for you. That is 0.6 MB.</p>
          <button className={found ? "" : "primary"} disabled={trying !== null} onClick={() => void getNec2()}>Fetch and install NEC-2</button></div>}
        {none && <p className="help"><b>NEC-5</b> is more exact, and can calculate buried radials. It is licensed separately by Lawrence Livermore National Laboratory, so this app can't include it.{found ? "" : " If you have it, choose the program file. Its name is usually NEC5CL_x13.exe."}</p>}
        <div className="actions"><button disabled={trying !== null} onClick={() => void browse()}>{engines.length ? "Add another engine" : "Choose the program file"}</button>
          {engines.length > 0 && !engines.some((e) => /nec2c\.wasm$/i.test(e.path)) && <button disabled={trying !== null} onClick={() => void getNec2()}>Get NEC-2, it's free</button>}
          <span role="status" className={problem ? "wrong" : ""}>{trying === "NEC-2" ? "Fetching NEC-2…" : trying ? `Trying ${trying}…` : problem}</span></div>
      </div>
    </div>
  );
}
