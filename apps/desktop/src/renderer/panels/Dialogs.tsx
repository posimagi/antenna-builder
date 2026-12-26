import { type ReactNode, useEffect, useRef, useState } from "react";
import { type Detail, emptyProject } from "@app/core";
import { BANDS, bandOf, PARTS, STARTERS } from "@app/parts";
import { insertPart } from "../diagram/Diagram.tsx";
import { deck, useEngineAt } from "../solver.ts";
import { changeSettings, edit, load, mayLeave, openDialog, openProject, useApp } from "../store.ts";
import { NumberInput } from "./Header.tsx";
import { APP_NAME } from "../../shared/name.ts";
import { version } from "../../../package.json";
import disclaimer from "../../../../../DISCLAIMER.md?raw";
import license from "../../../../../LICENSE?raw";

function Shell({ title, children, wide }: { title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return <dialog ref={ref} className={wide ? "wide" : ""} aria-label={title} onCancel={(e) => { e.preventDefault(); openDialog(null); }} onPointerDown={(e) => { if (e.target === ref.current) openDialog(null); }}>
    <div className="sheet"><h1>{title}<button className="x" aria-label="Close" onClick={() => openDialog(null)}>×</button></h1>{children}</div></dialog>;
}

function EngineStatus() {
  const engine = useApp((s) => s.engine);
  if (engine === undefined) return <p>Looking for NEC-5…</p>;
  if (!engine) return <p className="wrong">NEC-5 wasn't found in the usual places. Choose the program file yourself: its name is usually NEC5CL_x13.exe.</p>;
  return <>
    <p className={engine.ok ? "" : "wrong"}>{engine.ok ? `NEC-5 ${engine.version ?? ""} is ready.` : engine.problem}</p>
    {engine.ok && engine.problem && <p className="wrong">{engine.problem}</p>}
    {engine.notes.map((n) => <p key={n}>{n}</p>)}
    <p className="path">{engine.path}</p></>;
}
async function chooseEngine() {
  const path = await window.app.browseEngine();
  if (!path) return;
  await changeSettings({ enginePath: path });
  useEngineAt(path);
}

function Engine() {
  return <Shell title="NEC-5">
    <EngineStatus />
    <p>NEC-5 does the calculation. It is licensed separately by Lawrence Livermore National Laboratory, so this app can't include it. You can design without it, but there won't be any results.</p>
    <div className="actions"><button className="primary" onClick={() => void chooseEngine()}>Choose the program file</button><button onClick={() => { void changeSettings({ enginePath: "" }); useEngineAt(undefined); }}>Look again</button></div>
  </Shell>;
}

function Welcome() {
  const s = useApp(), [band, setBand] = useState("20m"), firstTime = !s.settings.started;
  const ready = async () => { if (firstTime) await changeSettings({ started: true }); };
  const start = async (go: () => void) => { if (!mayLeave()) return; await ready(); go(); };
  return <Shell title={firstTime ? "Welcome" : "New antenna"} wide>
    {firstTime && <div className="setup"><div><h3>Engine</h3><EngineStatus />{!s.engine?.ok && s.engine !== undefined && <button onClick={() => void chooseEngine()}>Choose the program file</button>}</div>
      <div><h3>Units</h3><label><input type="radio" name="units" checked={s.settings.units === "metric"} onChange={() => void changeSettings({ units: "metric" })} /> Metric</label><label><input type="radio" name="units" checked={s.settings.units === "feet"} onChange={() => void changeSettings({ units: "feet" })} /> Feet and inches</label></div></div>}
    <div className="from-nothing"><h3>Start from nothing</h3><label>Band <select value={band} onChange={(e) => setBand(e.target.value)}>{BANDS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></label>
      <button className="primary" onClick={() => void start(() => load({ ...emptyProject(), bands: [band] }, null))}>Empty canvas</button><button onClick={() => void ready().then(openProject)}>Open a file</button></div>
    <h3>Or start from an antenna and take it apart</h3>
    <div className="starters">{STARTERS.map((x) => <button key={x.id} onClick={() => void start(() => load(structuredClone(x.project), null))}><b>{x.label}</b><span>{x.about}</span><small>{x.project.bands.map((b) => bandOf(b).label).join(", ")}</small></button>)}</div>
  </Shell>;
}

function QuickAdd() {
  const [q, setQ] = useState(""), [i, setI] = useState(0);
  const hits = PARTS.filter((p) => `${p.label} ${p.about} ${p.id}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => +!a.label.toLowerCase().startsWith(q.toLowerCase()) - +!b.label.toLowerCase().startsWith(q.toLowerCase()));
  const n = Math.min(i, hits.length - 1);
  return <Shell title="Add a part">
    <input autoFocus className="search" placeholder="Type a name, such as choke" aria-label="Part name" value={q} onChange={(e) => { setQ(e.target.value); setI(0); }}
      onKeyDown={(e) => { if (e.key === "ArrowDown") { setI(Math.min(n + 1, hits.length - 1)); e.preventDefault(); } if (e.key === "ArrowUp") { setI(Math.max(n - 1, 0)); e.preventDefault(); } if (e.key === "Enter" && hits[n]) insertPart(hits[n].id); }} />
    <ul className="hits" role="listbox">{hits.map((p, k) => <li key={p.id} role="option" aria-selected={k === n}><button onClick={() => insertPart(p.id)}><b>{p.label}</b><span>{p.about}</span></button></li>)}</ul>
  </Shell>;
}

function Deck() {
  const [text, setText] = useState("Preparing…"), name = useApp((s) => s.project.name);
  useEffect(() => { deck().then(setText, (e: Error) => setText(e.message)); }, []);
  return <Shell title="Engine input" wide>
    <p>This is what NEC-5 is given for the frequency being shown. Only conductors are in it: transformers, feedlines, coils, and chokes are worked out afterward by the app, so running this file on its own gives the bare antenna.</p>
    <pre className="deck" tabIndex={0}>{text}</pre>
    <div className="actions"><button onClick={() => void navigator.clipboard.writeText(text)}>Copy</button><button onClick={() => void window.app.exportText(text, name, "nec")}>Save to a file</button></div>
  </Shell>;
}

/** Overrides for how finely conductors are divided. Nothing is stored while the usual settings are in use. */
function DetailSettings() {
  const detail = useApp((s) => s.project.detail), rules = useApp((s) => s.engine?.rules), count = useApp((s) => (s.fresh ? s.answers[s.band]?.segments : undefined));
  const own = useApp((s) => s.project.blocks.filter((b) => b.segments).map((b) => s.compiled.names[b.id] ?? b.id).join(", "));
  const put = (patch: Detail) => edit((p) => { const { detail: old, ...rest } = p, next = JSON.parse(JSON.stringify({ ...old, ...patch })) as Detail; return Object.keys(next).length ? { ...rest, detail: next } : rest; });
  if (!rules) return <Shell title="Calculation detail"><p>These settings depend on the engine, and it isn't set up yet.</p><div className="actions"><button className="primary" onClick={() => openDialog("engine")}>Set up NEC-5</button></div></Shell>;
  const lengths = (key: "tips" | "feeds", label: string) => {
    const usual = rules[key] < 1, now = detail?.[key] ?? usual;
    return <label>{label} <select value={now ? "short" : "same"} onChange={(e) => { const v = e.target.value === "short"; put({ [key]: v === usual ? undefined : v }); }}>
      <option value="short">Shorter{usual ? " (usual)" : ""}</option><option value="same">Same as the rest{usual ? "" : " (usual)"}</option></select></label>;
  };
  return <Shell title="Calculation detail">
    <p>The engine divides every conductor into short segments. The usual settings suit most antennas.{count ? ` This one has ${count} segments.` : ""}</p>
    <div className="detail">
      <NumberInput label="Segments per half wavelength" value={detail?.segments ?? rules.density} min={10} max={200} put={(n) => put({ segments: Math.round(n) === rules.density ? undefined : Math.round(n) })} />
      {lengths("tips", "Segments at open ends")}{lengths("feeds", "Segments beside feedpoints")}
    </div>
    <p className="help">The usual number is {rules.density}. More segments take longer, and seldom change the answer by much. The current drops to zero at an open end, and short segments there follow it better. Beside a feedpoint they matter most for end-fed wires.</p>
    <p className="help">{own ? `With a number of their own: ${own}.` : "A single part can have its own number of segments. Select it, and look for Segments among its settings."}</p>
    <div className="actions"><button className="primary" onClick={() => openDialog(null)}>Done</button><button disabled={!detail} onClick={() => put({ segments: undefined, tips: undefined, feeds: undefined })}>Use the usual settings</button></div>
  </Shell>;
}

/** The same text as in DISCLAIMER.md: headings start with ##, and paragraphs are one line each. */
const Disclaimer = () => <>{disclaimer.split(/\r?\n/).filter((x) => x && !x.startsWith("# ")).map((x) => (x.startsWith("## ") ? <h3 key={x}>{x.slice(3)}</h3> : <p key={x}>{x}</p>))}</>;

function About() {
  const auto = useApp((s) => s.settings.autoUpdate), [said, setSaid] = useState("");
  const check = async () => { const r = await window.app.checkUpdates(); setSaid(r.state === "unsupported" ? "This version can't check for updates yet." : ""); };
  return <Shell title={`About ${APP_NAME}`} wide>
    <p>Version {version}. Copyright (C) 2026 K9EO.</p>
    <div className="actions"><button onClick={() => void check()}>Check for updates</button><label><input type="checkbox" checked={auto} onChange={(e) => void changeSettings({ autoUpdate: e.target.checked })} /> Check for updates automatically</label><span role="status">{said}</span></div>
    <p>This program is free software. You may share and change it under the terms of the GNU General Public License, version 3 or any later version. It comes with <b>absolutely no warranty</b>.</p>
    <h3>Disclaimer of warranty and limitation of liability</h3>
    <div className="legal" tabIndex={0} role="region" aria-label="Disclaimer"><Disclaimer /></div>
    <details><summary>GNU General Public License, version 3</summary><pre className="legal" tabIndex={0}>{license}</pre></details>
  </Shell>;
}

function Keys() {
  const list: [string, string][] = [["/", "Add a part"], ["Ctrl+S", "Save"], ["Ctrl+O", "Open"], ["Ctrl+N", "New"], ["Ctrl+Z, Ctrl+Y", "Undo, redo"], ["Ctrl+D", "Duplicate the selected part"], ["Delete", "Remove the selected part or line"], ["Tab, Enter", "Move between parts and select one"], ["Arrow keys", "Slide the selected part along its support, or step a number in a field"], ["?", "This list"]];
  return <Shell title="Keyboard">{<table className="keys"><tbody>{list.map(([k, d]) => <tr key={k}><td><kbd>{k}</kbd></td><td>{d}</td></tr>)}</tbody></table>}</Shell>;
}

export function Dialogs() {
  const d = useApp((s) => s.dialog);
  return d === "welcome" ? <Welcome /> : d === "engine" ? <Engine /> : d === "add" ? <QuickAdd /> : d === "deck" ? <Deck /> : d === "keys" ? <Keys /> : d === "detail" ? <DetailSettings /> : d === "about" ? <About /> : null;
}
