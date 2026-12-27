import { type ReactNode, useEffect, useRef, useState } from "react";
import { type Detail, emptyProject } from "@app/core";
import { bandOf, PARTS, STARTERS } from "@app/parts";
import { MENUS, shown } from "../commands.ts";
import { insertPart } from "../diagram/Diagram.tsx";
import { deck } from "../solver.ts";
import { changeSettings, type Dialog, edit, load, mayLeave, openDialog, openProject, useApp } from "../store.ts";
import { showEngines } from "./Engines.tsx";
import { BandOptions, NumberInput } from "./Header.tsx";
import { APP_NAME, REPOSITORY } from "../../shared/name.ts";
import { type Component, COMPONENTS, issueFor } from "../../shared/report.ts";
import { version } from "../../../package.json";
import disclaimer from "../../../../../DISCLAIMER.md?raw";
import license from "../../../../../LICENSE?raw";

function Shell({ title, children, wide, close = () => openDialog(null) }: { title: string; children: ReactNode; wide?: boolean; close?: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return <dialog ref={ref} className={wide ? "wide" : ""} aria-label={title} onCancel={(e) => { e.preventDefault(); close(); }} onPointerDown={(e) => { if (e.target === ref.current) close(); }}>
    <div className="sheet"><h1>{title}<button className="x" aria-label="Close" onClick={close}>×</button></h1>{children}</div></dialog>;
}

function Welcome() {
  const s = useApp(), [band, setBand] = useState("20m"), firstTime = !s.settings.started;
  const ready = async () => { if (firstTime) await changeSettings({ started: true }); };
  const start = async (go: () => void) => { if (!(await mayLeave())) return; await ready(); go(); };
  return <Shell title={firstTime ? "Welcome" : "New antenna"} wide>
    {firstTime && <div className="setup"><h3>Units</h3><label><input type="radio" name="units" checked={s.settings.units === "metric"} onChange={() => void changeSettings({ units: "metric" })} /> Metric</label><label><input type="radio" name="units" checked={s.settings.units === "feet"} onChange={() => void changeSettings({ units: "feet" })} /> Feet and inches</label></div>}
    <div className="from-nothing"><h3>Start from nothing</h3><label>Band <select value={band} onChange={(e) => setBand(e.target.value)}><BandOptions /></select></label>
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
  const [text, setText] = useState("Preparing…"), name = useApp((s) => s.project.name), engine = useApp((s) => s.engine?.name ?? "the engine");
  useEffect(() => { deck().then(setText, (e: Error) => setText(e.message)); }, []);
  return <Shell title="Engine input" wide>
    <p>This is what {engine} is given for the frequency being shown. Only conductors are in it: transformers, feedlines, coils, chokes, and tuners are worked out afterward by the app, so running this file on its own gives the bare antenna.</p>
    <pre className="deck" tabIndex={0}>{text}</pre>
    <div className="actions"><button onClick={() => void navigator.clipboard.writeText(text)}>Copy</button><button onClick={() => void window.app.exportText(text, name, "nec")}>Save to a file</button></div>
  </Shell>;
}

/** Overrides for how finely conductors are divided. Nothing is stored while the usual settings are in use. */
function DetailSettings() {
  const detail = useApp((s) => s.project.detail), rules = useApp((s) => s.engine?.rules), count = useApp((s) => (s.fresh ? s.answers[s.band]?.segments : undefined));
  const own = useApp((s) => s.project.blocks.filter((b) => b.segments).map((b) => s.compiled.names[b.id] ?? b.id).join(", "));
  const put = (patch: Detail) => edit((p) => { const { detail: old, ...rest } = p, next = JSON.parse(JSON.stringify({ ...old, ...patch })) as Detail; return Object.keys(next).length ? { ...rest, detail: next } : rest; });
  if (!rules) return <Shell title="Calculation detail"><p>These settings depend on the engine, and none is connected.</p><div className="actions"><button className="primary" onClick={showEngines}>Show engines</button></div></Shell>;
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

/** The copies that come with the app, so that they can be read without a connection. Closing one leads back to About. */
const Legal = ({ title, children }: { title: string; children: ReactNode }) => <Shell title={title} wide close={() => openDialog("about")}>
  <div className="legal" tabIndex={0} role="region" aria-label={title}>{children}</div>
  <div className="actions"><button onClick={() => openDialog("about")}>Back</button></div></Shell>;
/** The same text as in DISCLAIMER.md: headings start with ##, and paragraphs are one line each. */
const Disclaimer = () => <>{disclaimer.split(/\r?\n/).filter((x) => x && !x.startsWith("# ")).map((x) => (x.startsWith("## ") ? <h3 key={x}>{x.slice(3)}</h3> : <p key={x}>{x}</p>))}</>;

function About({ checking = false }) {
  const auto = useApp((s) => s.settings.autoUpdate), [said, setSaid] = useState("");
  const check = async () => { const r = await window.app.checkUpdates(); setSaid(r.state === "unsupported" ? "This version can't check for updates yet." : ""); };
  useEffect(() => { if (checking) void check(); }, [checking]);
  return <Shell title={`About ${APP_NAME}`}>
    <p>Version {version}. Copyright © 2026 Elliot Daniel, K9EO.<br /><a href={REPOSITORY} target="_blank" rel="noreferrer">{APP_NAME} on GitHub</a></p>
    <div className="actions"><button onClick={() => void check()}>Check for updates</button><label><input type="checkbox" checked={auto} onChange={(e) => void changeSettings({ autoUpdate: e.target.checked })} /> Check for updates automatically</label><span role="status">{said}</span></div>
    <p>This software comes with <b>absolutely no warranty</b>. <button className="link" onClick={() => openDialog("disclaimer")}>Read the full disclaimer</button></p>
    <p>It is free software. You may share and change it under the terms of the GNU General Public License, version 3 or any later version. <button className="link" onClick={() => openDialog("license")}>Read the full license</button></p>
  </Shell>;
}

/** Kept while the app runs, so that closing the window by accident loses nothing. */
let draft: { component: Component | ""; text: string } = { component: "", text: "" };
const system = () => /Windows|Mac OS|Linux/.exec(navigator.userAgent)?.[0].replace("Mac OS", "macOS") ?? "unknown system";

function ReportIssue() {
  const [r, setR] = useState(draft), [said, setSaid] = useState(""), engine = useApp((s) => s.engine), ready = r.component !== "" && r.text.trim() !== "";
  const about = `Version ${version}, ${engine ? `${engine.name}${engine.version ? ` ${engine.version}` : ""}` : "no engine"}, ${system()}`;
  const put = (patch: Partial<typeof draft>) => { draft = { ...r, ...patch }; setR(draft); setSaid(""); };
  const go = async () => {
    if (!ready) return;
    const issue = issueFor({ component: r.component as Component, text: r.text, about });
    if (!issue.whole) await navigator.clipboard.writeText(issue.body);
    window.open(issue.url);
    draft = { component: "", text: "" }; // the next one starts empty
    setSaid(issue.whole ? "The issue is open in your browser. Send it from there." : "The issue is open in your browser. Your description is too long to send along, so it was copied: paste it there.");
  };
  return <Shell title="Report an issue">
    <form className="report" onSubmit={(e) => { e.preventDefault(); void go(); }}>
      <label>What is it about?<select autoFocus required value={r.component} onChange={(e) => put({ component: e.target.value as Component })}><option value="" disabled>Choose one</option>{COMPONENTS.map((c) => <option key={c}>{c}</option>)}</select></label>
      <label>What happened, and what did you expect?<textarea required rows={8} maxLength={20_000} value={r.text} onChange={(e) => put({ text: e.target.value })} /></label>
      <p className="help">This opens an issue on GitHub in your browser, filled in. You can add pictures there before you send it, and you need a GitHub account. Everyone can read it. The app adds this line: {about}.</p>
      <div className="actions"><button type="submit" className="primary" disabled={!ready}>Continue on GitHub</button><button type="button" onClick={() => openDialog(null)}>Close</button></div>
      <p role="status">{said}</p>
    </form>
  </Shell>;
}

function Keys() {
  const list = [
    ...MENUS.flatMap((m) => m.sections.flatMap((x) => x.items)).flatMap((c): [string, string][] => (c.keys ? [[[c.keys, ...(c.also ?? [])].map(shown).join(", "), c.label.replace("…", "")]] : [])),
    ["Alt, F10", "Go to the menus"], ["Tab, Enter", "Move between parts and select one"], ["Arrow keys", "Slide the selected part along its support, or step a number in a field"], ["Esc", "Close what is open, or select nothing"],
  ];
  return <Shell title="Keyboard">{<table className="keys"><tbody>{list.map(([k, d]) => <tr key={k}><td><kbd>{k}</kbd></td><td>{d}</td></tr>)}</tbody></table>}</Shell>;
}

/** Goes on top of any other dialog. */
function Leave({ answer }: { answer: (a: "save" | "leave" | "stay") => void }) {
  const name = useApp((s) => s.project.name);
  return <Shell title="Save your changes?" close={() => answer("stay")}>
    <p>“{name}” has changes that aren't saved.</p>
    <div className="actions"><button className="primary" autoFocus onClick={() => answer("save")}>Save</button><button onClick={() => answer("leave")}>Don't save</button><button onClick={() => answer("stay")}>Cancel</button></div>
  </Shell>;
}

export function Dialogs() {
  const d = useApp((s) => s.dialog), question = useApp((s) => s.question);
  return <><Opened d={d} />{question && <Leave answer={question} />}</>;
}
function Opened({ d }: { d: Dialog }) {
  return d === "welcome" ? <Welcome /> : d === "add" ? <QuickAdd /> : d === "deck" ? <Deck /> : d === "keys" ? <Keys /> : d === "report" ? <ReportIssue /> : d === "detail" ? <DetailSettings /> : d === "about" || d === "updates" ? <About checking={d === "updates"} />
    : d === "disclaimer" ? <Legal key={d} title="Disclaimer of warranty and limitation of liability"><Disclaimer /></Legal> : d === "license" ? <Legal key={d} title="GNU General Public License, version 3"><pre>{license}</pre></Legal> : null;
}
