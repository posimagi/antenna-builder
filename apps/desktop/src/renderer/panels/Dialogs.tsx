import { web } from "../platform.ts";
import icon from "../../../icons/icon.svg";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Detail } from "@app/core";
import { findParts } from "@app/parts";
import { mac, MENUS, shown } from "../commands.ts";
import { focusSelected, insertPart } from "../diagram/Diagram.tsx";
import { deck, showReport } from "../solver.ts";
import { changeSettings, type Dialog, edit, exportText, openDialog, openProject, type Reply, resetInterface, useApp } from "../store.ts";
import { checkUpdates, getUpdate } from "../updates.ts";
import { showEngines } from "./Engines.tsx";
import { NumberInput } from "./Header.tsx";
import { APP_NAME, REPOSITORY } from "../../shared/name.ts";
import type { Bridge, License, LocalFile } from "../../shared/protocol.ts";
import { type Category, CATEGORIES, issueFor } from "../../shared/report.ts";
import { version } from "../../../package.json";
import disclaimer from "../../../../../DISCLAIMER.md?raw";
import license from "../../../../../LICENSE?raw";

function Shell({ title, children, wide, close = () => openDialog(null) }: { title: string; children: ReactNode; wide?: boolean; close?: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => { // closed while it is still in the page, or the keyboard wouldn't go back to where it was
    const d = ref.current!;
    if (!d.open) d.showModal();
    [...d.querySelectorAll<HTMLElement>("input,select,textarea,button,a,[tabindex]")].find((x) => !x.classList.contains("x"))?.focus(); // not the button that closes it
    return () => d.close();
  }, []);
  return <dialog ref={ref} className={wide ? "wide" : ""} aria-label={title} onCancel={(e) => { e.preventDefault(); close(); }} onPointerDown={(e) => { if (e.target === ref.current) close(); }}>
    <div className="sheet"><h1>{title}<button className="x" aria-label="Close" onClick={close}>×</button></h1>{children}</div></dialog>;
}

function Recent() {
  const storage = window.app.localFiles!, keep = useApp(s => !!s.settings.keepLocal);
  const [entries, setEntries] = useState<LocalFile[] | null>(null), [error, setError] = useState(false), [forget, setForget] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void storage.list().then(list => { if (active) setEntries(list); }, () => { if (active) setError(true); });
    return () => { active = false; };
  }, [storage]);
  const remove = async (entry?: LocalFile) => {
    try {
      if (entry) await entry.forget();
      else {
        await changeSettings({ keepLocal: false });
        if (useApp.getState().settings.keepLocal) throw new Error();
        await storage.clear();
      }
      setEntries(await storage.list());
      setForget(null);
    } catch { setError(true); }
  };
  return <Shell title="Recent files and drafts">
    <label><input type="checkbox" checked={keep} disabled={!entries || error} onChange={e => void changeSettings({ keepLocal: e.target.checked })} /> Keep drafts and recent files in this browser</label>
    <p className="help">Anyone using this browser profile can see them. A draft opens as a new copy. Use File → Save for a permanent copy.</p>
    {!entries && !error && <p role="status">Looking for files…</p>}
    {error && <p role="alert">Check that this site can store data in your browser.</p>}
    {(["Drafts", "Recent files"] as const).map(group => {
      const list = entries?.filter(x => x.draft === (group === "Drafts")) ?? [];
      return list.length > 0 && <section key={group}><h2>{group}</h2>{list.map(x =>
        <div className="local-file" key={x.id}>
          <button className="link" onClick={() => { openDialog(null); void openProject(x.choose); }}>{x.name}</button>
          <small>{new Date(x.when).toLocaleString()}</small>
          {forget === x.id ? <><button className="danger" onClick={() => void remove(x)}>Confirm</button><button onClick={() => setForget(null)}>Cancel</button></>
            : <button onClick={() => setForget(x.id)}>{x.draft ? "Delete draft" : "Forget"}</button>}
        </div>)}</section>;
    })}
    {forget === "all" && <p>Stop keeping drafts and recent files and clear them for this site? Your saved files stay on disk.</p>}
    <div className="actions">
      {forget === "all" ? <><button onClick={() => setForget(null)}>Cancel</button><button className="danger" onClick={() => void remove()}>Clear and turn off</button></>
        : <><button onClick={() => openDialog(null)}>Done</button><button disabled={!entries} onClick={() => setForget("all")}>Clear all…</button></>}
    </div>
  </Shell>;
}

function QuickAdd() {
  const [q, setQ] = useState(""), [i, setI] = useState(0);
  const hits = findParts(q);
  const n = Math.min(i, hits.length - 1), pick = (id: (typeof hits)[number]["id"]) => { insertPart(id); focusSelected(); };
  return <Shell title="Add a part">
    <input className="search" placeholder="Type a name, such as choke" aria-label="Part name" role="combobox" aria-expanded="true" aria-controls="part-hits" aria-activedescendant={hits[n] && `hit-${hits[n].id}`} value={q} onChange={(e) => { setQ(e.target.value); setI(0); }}
      onKeyDown={(e) => { if (e.key === "ArrowDown") { setI(Math.min(n + 1, hits.length - 1)); e.preventDefault(); } if (e.key === "ArrowUp") { setI(Math.max(n - 1, 0)); e.preventDefault(); } if (e.key === "Enter" && hits[n]) pick(hits[n].id); }} />
    <ul className="hits" role="listbox" id="part-hits" aria-label="Parts">{hits.map((p, k) => <li key={p.id} id={`hit-${p.id}`} role="option" aria-selected={k === n}><button tabIndex={-1} onClick={() => pick(p.id)}><b>{p.label}</b><span>{p.about}</span></button></li>)}{!hits.length && <li className="none" role="option" aria-disabled="true" aria-selected="false">No part matches “{q}”.</li>}</ul>
  </Shell>;
}

function Exchange({ kind }: { kind: "NEC-5" | "NEC-4.2" }) {
  const [session, setSession] = useState<ReturnType<NonNullable<Bridge["external"]>>>();
  const [input, setInput] = useState(""), [text, setText] = useState(""), [error, setError] = useState("");
  const [status, setStatus] = useState("Preparing input…"), [busy, setBusy] = useState(false);
  const source = useRef<HTMLTextAreaElement>(null), report = useRef<HTMLTextAreaElement>(null);
  const [start] = useState(useApp.getState);
  const fail = (e: unknown) => { setStatus(""); setError(e instanceof Error ? e.message : String(e)); };
  useEffect(() => {
    const { project, band, focus, settings } = start;
    let run: ReturnType<NonNullable<Bridge["external"]>>;
    try { run = window.app.external!(kind, { project, band, focus, quality: "fine", units: settings.units }); }
    catch (e) { fail(e); return; }
    let live = true;
    run.deck.then(value => { if (live) { setInput(value); setSession(run); setStatus(""); } }, e => { if (live) fail(e); });
    return () => { live = false; run.close(); };
  }, [kind, start]);
  const copy = async () => {
    setError("");
    try { await navigator.clipboard.writeText(input); setStatus("Input copied."); }
    catch { source.current?.select(); setStatus("Copy the selected input with Ctrl+C or ⌘C."); }
  };
  const display = async (value: string) => {
    if (!session || busy || !value.trim()) return;
    setBusy(true); setError(""); setStatus("Reading the report…");
    try {
      const result = await session.read(value);
      const now = useApp.getState();
      if (now.dialog !== kind || !report.current) return;
      if (now.project !== start.project || now.band !== start.band || now.focus !== start.focus)
        throw new Error("The antenna or frequency changed. Close this window and start again.");
      showReport(result);
    } catch (e) { fail(e); setBusy(false); }
  };
  const paste = async () => {
    try {
      const value = await navigator.clipboard.readText();
      if (!value.trim()) throw new Error();
      setText(value); await display(value);
    } catch { report.current?.focus(); setStatus("Paste into the report box with Ctrl+V or ⌘V, then choose Show results."); }
  };
  return <Shell title={kind + " copy and paste"} wide>
    <p>Copy the input for {start.band} to a plain text file. Run it with your own {kind} {kind === "NEC-5" ? "x13 or newer " : ""}in a separate folder. Leave this window open.</p>
    {kind === "NEC-4.2" && <p>Experimental. This reader has yet to be verified with a real NEC-4.2 installation.</p>}
    {input && <>
      <textarea className="exchange" aria-label="Engine input" readOnly value={input} ref={source} rows={4} />
      <div className="actions"><button onClick={() => void copy()}>Copy input</button></div>
      <p>Copy the complete text report, including its title. Pasting keeps the results in this tab until you change the model, band, or frequency.</p>
      <textarea className="exchange" ref={report} aria-label="Engine report" placeholder="Paste the complete output here" rows={5} spellCheck={false} value={text} disabled={busy} onChange={e => { setText(e.target.value); setError(""); setStatus(""); }} />
      <div className="actions"><button disabled={busy} onClick={() => void paste()}>Paste report</button>
        <button className="primary" disabled={busy || !text.trim()} onClick={() => void display(text)}>Show results</button></div>
    </>}
    {status && <p role="status">{status}</p>}{error && <p role="alert" className="wrong">{error}</p>}
  </Shell>;
}

function Deck() {
  const [text, setText] = useState("Preparing…"), [problem, setProblem] = useState(""), name = useApp((s) => s.project.name), engine = useApp((s) => s.engine?.name ?? "the engine");
  const extension = useApp(s => s.engine?.id === "galerkin" || s.engine?.id === "sommerwire" ? "json" : "nec");
  useEffect(() => { deck().then(setText, (e: Error) => setProblem(e.message)); }, []);
  if (problem) return <Shell title="Engine input"><p>{problem}</p><div className="actions"><button onClick={() => openDialog(null)}>Close</button></div></Shell>;
  return <Shell title="Engine input" wide>
    <p>This is what {engine} is given for the frequency being shown. It contains conductors only. Transformers, feedlines, coils, chokes, and tuners are computed by the app.</p>
    <pre className="deck" tabIndex={0}>{text}</pre>
    <div className="actions"><button onClick={() => void navigator.clipboard.writeText(text)}>Copy</button><button onClick={() => void exportText(text, name, extension)}>Save to a file</button></div>
  </Shell>;
}

/** Overrides for how finely conductors are divided. Nothing is stored while the usual settings are in use. */
function DetailSettings() {
  const detail = useApp((s) => s.project.detail), rules = useApp((s) => s.engine?.rules), count = useApp((s) => (s.fresh ? s.answers[s.band]?.segments : undefined));
  const own = useApp((s) => s.project.blocks.filter((b) => b.segments).map((b) => s.compiled.names[b.id] ?? b.id).join(", "));
  const put = (patch: Detail) => edit((p) => { const { detail: old, ...rest } = p, next = JSON.parse(JSON.stringify({ ...old, ...patch })) as Detail; return Object.keys(next).length ? { ...rest, detail: next } : rest; });
  if (!rules && web) return <Shell title="Calculation detail"><p>The engine is starting…</p></Shell>;
  if (!rules) return <Shell title="Calculation detail"><p>These settings depend on the engine, and none is connected.</p><div className="actions"><button className="primary" onClick={showEngines}>Show engines</button></div></Shell>;
  const lengths = (key: "tips" | "feeds", label: string) => {
    const usual = rules[key] < 1, now = detail?.[key] ?? usual;
    return <label>{label} <select value={now ? "short" : "same"} onChange={(e) => { const v = e.target.value === "short"; put({ [key]: v === usual ? undefined : v }); }}>
      <option value="short">Shorter{usual ? " (usual)" : ""}</option><option value="same">Same as the rest{usual ? "" : " (usual)"}</option></select></label>;
  };
  return <Shell title="Calculation detail">
    <p>The engine divides every conductor into short segments.{count ? ` This antenna has ${count} segments.` : ""}</p>
    <div className="detail">
      <NumberInput label="Segments per half wavelength" value={detail?.segments ?? rules.density} min={10} max={200} put={(n) => put({ segments: Math.round(n) === rules.density ? undefined : Math.round(n) })} />
      {lengths("tips", "Segments at open ends")}{lengths("feeds", "Segments beside feedpoints")}
    </div>
    <p className="help">The usual number is {rules.density}{rules.loads && `, and up to ${rules.loads.density} for a conductor with a coil or a trap in it`}. Adding segments has diminishing returns.</p>
    <p className="help">{own ? `Parts with their own number of segments: ${own}.` : "A single part can have its own number of segments. Select it, and look for Segments among its settings."}</p>
    <div className="actions"><button className="primary" onClick={() => openDialog(null)}>Done</button><button disabled={!detail} onClick={() => put({ segments: undefined, tips: undefined, feeds: undefined })}>Use the usual settings</button></div>
  </Shell>;
}

/** The copies that come with the app, so that they can be read without a connection. Closing one leads back to About. */
const Legal = ({ title, children }: { title: string; children: ReactNode }) => <Shell title={title} wide close={() => openDialog("about")}>
  <div className="legal" tabIndex={0} role="region" aria-label={title}>{children}</div>
  <div className="actions"><button onClick={() => openDialog("about")}>Back</button></div></Shell>;
/** The same text as in DISCLAIMER.md: headings start with ##, and paragraphs are one line each. */
const Disclaimer = () => <>{disclaimer.split(/\r?\n/).filter((x) => x && !x.startsWith("# ")).map((x) => (x.startsWith("## ") ? <h2 key={x}>{x.slice(3)}</h2> : <p key={x}>{x}</p>))}</>;

/** What the build found in the app. Electron contains much more, for which it brings a list of its own. */
function Others() {
  const [list, setList] = useState<License[]>([]), [said, setSaid] = useState("");
  useEffect(() => { window.app.licenses().then(setList, (e: Error) => setSaid(`The licenses couldn't be read. ${e.message}`)); }, []);
  return <>{said && <p role="status">{said}</p>}{list.map((x) => <details key={x.name}><summary><b>{x.name}</b> {x.version}, {x.license}</summary>
    {x.url && <p><a href={x.url} target="_blank" rel="noreferrer">{x.url}</a></p>}
    {x.name === "electron" && <p>Electron contains Chromium and Node.js, which have a list of their own. <button className="link" onClick={() => void window.app.openChromiumLicenses().catch((e: Error) => setSaid(`The list couldn't be opened. ${e.message}`))}>Open it in the browser</button></p>}
    <pre>{x.text}</pre></details>)}</>;
}

const DOWNLOADS = `${REPOSITORY}/releases/latest`;

/** What is known about a newer release, and what can be done about it. */
function Updates() {
  const u = useApp((s) => s.update);
  if (!u) return null;
  const said = u.state === "checking" ? "Checking…" : u.state === "none" ? "There is no newer release." : u.state === "failed" ? u.why : u.state === "available" ? `Version ${u.version} is available.`
    : u.state === "loading" ? `Downloading version ${u.version}: ${Math.floor(u.share * 100)}%` : `Version ${u.version} will be installed when you close the app.`;
  return <div className="actions"><span role={u.state === "loading" ? undefined : "status"}>{said}</span>
    {u.state === "available" && (u.own ? <button className="primary" onClick={() => void getUpdate()}>Download</button> : <a href={DOWNLOADS} target="_blank" rel="noreferrer">Download page</a>)}
    {u.state === "failed" && <a href={DOWNLOADS} target="_blank" rel="noreferrer">Download page</a>}</div>;
}

function About({ checking = false }) {
  const auto = useApp((s) => s.settings.autoUpdate);
  useEffect(() => { if (!web && checking) void checkUpdates(); }, [checking]);
  return <Shell title={APP_NAME}>
    <div className="maker"><img src={icon} alt="" width={64} height={64} /><p>Version {version}. Copyright © 2026 Elliot Daniel, K9EO.<br /><a href={REPOSITORY} target="_blank" rel="noreferrer">{APP_NAME} on GitHub</a></p></div>
    {web && <p>Web build {String(import.meta.env.WEB_COMMIT).slice(0, 8)} · <a href={REPOSITORY + "/tree/" + import.meta.env.WEB_COMMIT} target="_blank" rel="noreferrer">Source code</a> · <a href={REPOSITORY + "/tree/" + import.meta.env.WEB_COMMIT + "/vendor"} target="_blank" rel="noreferrer">Engine sources</a></p>}
    {!web && <><div className="actions"><button onClick={() => void checkUpdates()}>Check for updates</button><label title="Each time the app starts, it asks GitHub for the latest release."><input type="checkbox" checked={auto} onChange={(e) => void changeSettings({ autoUpdate: e.target.checked })} /> Check for updates automatically</label></div>
    <Updates /></>}
    <p>This software comes with <b>absolutely no warranty</b>. <button className="link" onClick={() => openDialog("disclaimer")}>Read the full disclaimer</button></p>
    <p>It is free software. You may share and change it under the terms of the GNU General Public License, version 3 or any later version. <button className="link" onClick={() => openDialog("license")}>Read the full license</button></p>
    <p>It includes open-source software by others. <button className="link" onClick={() => openDialog("others")}>Read their licenses</button></p>
  </Shell>;
}

/** Kept while the app runs, so that closing the window by accident loses nothing. */
const emptyReport = { category: "" as Category | "", observed: "", expected: "" };
let draft = emptyReport;
const system = () => /Windows|Mac OS|Linux/.exec(navigator.userAgent)?.[0].replace("Mac OS", "macOS") ?? "unknown system";

function ReportIssue() {
  const [r, setR] = useState(draft), [error, setError] = useState(""), engine = useApp(s => s.engine);
  const ready = r.category !== "" && r.observed.trim() !== "" && r.expected.trim() !== "";
  const put = (patch: Partial<typeof draft>) => { draft = { ...r, ...patch }; setR(draft); setError(""); };
  const go = async () => {
    if (!ready || !r.category) return;
    const about = `Version ${version}${web ? " web " + String(import.meta.env.WEB_COMMIT).slice(0, 8) : ""}, ${engine ? `${engine.name}${engine.version ? ` ${engine.version}` : ""}` : "no engine"}, ${system()}`;
    const issue = issueFor({ ...r, category: r.category, about });
    if (!issue.whole) {
      try { await navigator.clipboard.writeText(issue.body); }
      catch { setError("Allow clipboard access or shorten the report."); return; }
    }
    const tab = window.open(issue.url);
    if (web && !tab) { setError("Allow pop-ups to open the issue on GitHub."); return; }
    if (tab) tab.opener = null;
    draft = emptyReport;
    openDialog(null);
  };
  return <Shell title="Report an issue">
    <form className="report" onSubmit={e => { e.preventDefault(); void go(); }}>
      {error && <p className="wrong" role="alert">{error}</p>}
      <label>Category<select required value={r.category} onChange={e => put({ category: e.target.value as Category })}>
        <option value="" disabled>Choose one</option>
        {CATEGORIES.map(c => <option key={c}>{c}</option>)}
      </select></label>
      <label>Observed behavior<textarea required rows={4} maxLength={20_000} value={r.observed} onChange={e => put({ observed: e.target.value })} /></label>
      <label>Expected behavior<textarea required rows={4} maxLength={20_000} value={r.expected} onChange={e => put({ expected: e.target.value })} /></label>
      <div className="actions"><button type="submit" className="primary" disabled={!ready}>Submit</button><button type="button" onClick={() => openDialog(null)}>Cancel</button></div>
    </form>
  </Shell>;
}

function Keys() {
  const list = [
    ...MENUS.flatMap((m) => m.sections.flatMap((x) => x.items)).flatMap((c): [string, string][] => (c.keys ? [[[c.keys, ...(c.also ?? []).filter((k) => !/(Plus|=)$/.test(k))].map(shown).join(", "), c.label.replace("…", "")]] : [])),
    [mac ? "F10" : "Alt, F10", "Go to the menus"], ["Tab, Enter", "Move between parts and select one"], ["Enter, Esc", "Go from the selected part to its settings, and back"], ["Arrow keys", "Slide the selected part along its support, or step a number in a field"], ["Esc", "Put back what is being dragged, close what is open, go back to all panes, or select nothing"],
  ];
  return <Shell title="Keyboard shortcuts">{<table className="keys"><tbody>{list.map(([k, d]) => <tr key={k}><td><kbd>{k}</kbd></td><td>{d}</td></tr>)}</tbody></table>}</Shell>;
}

const Reset = () => <Shell title="Reset all elements to default sizes?">
  <div className="actions"><button className="primary" onClick={() => void resetInterface()}>Reset</button><button onClick={() => openDialog(null)}>Cancel</button></div></Shell>;

/** Goes on top of any other dialog. */
function Leave({ answer }: { answer: (a: Reply) => void }) {
  const name = useApp((s) => s.project.name);
  return <Shell title="Save your changes?" close={() => answer("stay")}>
    <p>“{name}” has changes that aren't saved.</p>
    <div className="actions"><button className="primary" onClick={() => answer("save")}>Save</button><button onClick={() => answer("leave")}>Don't save</button><button onClick={() => answer("stay")}>Cancel</button></div>
  </Shell>;
}

function Download({ name, answer }: { name?: string; answer: (a: Reply) => void }) {
  return <Shell title="Did the file finish downloading?" close={() => answer("stay")}>
    <p>Check your downloads for “{name}”. This browser saves a new copy each time.</p>
    <div className="actions"><button onClick={() => answer("stay")}>Keep editing</button><button className="primary" onClick={() => answer("save")}>Yes, it's saved</button></div>
  </Shell>;
}

/** The file has something else in it than when it was opened or saved here. */
function Changed({ answer }: { answer: (a: Reply) => void }) {
  const file = useApp((s) => s.path?.split(/[\\/]/).pop());
  return <Shell title="Replace the file?" close={() => answer("stay")}>
    <p>“{file}” was changed by another program after it was opened or saved here.</p>
    <div className="actions"><button className="primary" onClick={() => answer("as")}>Save as…</button><button onClick={() => answer("replace")}>Replace</button><button onClick={() => answer("stay")}>Cancel</button></div>
  </Shell>;
}

export function Dialogs() {
  const d = useApp((s) => s.dialog), question = useApp((s) => s.question);
  return <><Opened d={d} />{question && (question.about === "leave" ? <Leave answer={question.answer} /> : question.about === "download" ? <Download {...question} /> : <Changed answer={question.answer} />)}</>;
}
function Opened({ d }: { d: Dialog }) {
  if (web && (d === "NEC-5" || d === "NEC-4.2")) return <Exchange key={d} kind={d} />;
  if (web && d === "local") return <Recent />;
  return d === "add" ? <QuickAdd /> : d === "deck" ? <Deck /> : d === "keys" ? <Keys /> : d === "report" ? <ReportIssue /> : d === "detail" ? <DetailSettings /> : d === "reset" ? <Reset /> : d === "about" || d === "updates" ? <About checking={d === "updates"} />
    : d === "disclaimer" ? <Legal key={d} title="Disclaimer of warranty and limitation of liability"><Disclaimer /></Legal> : d === "license" ? <Legal key={d} title="GNU General Public License, version 3"><pre>{license}</pre></Legal> : d === "others" ? <Legal key={d} title="Licenses of included software"><Others /></Legal> : null;
}
