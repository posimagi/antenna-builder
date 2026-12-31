import { web } from "../platform.ts";
import { type ReactNode, useId, useRef, useState } from "react";
import type { Answer } from "@app/analysis";
import { type Project, SOIL_LIMITS, UNTITLED } from "@app/core";
import { bandMenu, bandOf, groundOf, mhz, SOILS } from "@app/parts";
import { beginGesture, edit, endGesture, isUnsaved, openDialog, setBand, useApp } from "../store.ts";
import { swrText } from "../diagram/Diagram.tsx";
import { APP_NAME, REPOSITORY } from "../../shared/name.ts";
import { percent, summarize } from "../charts/scale.ts";
import { useWhole } from "../charts/useWhole.ts";
import { shown } from "../commands.ts";
import { Engines } from "./Engines.tsx";
import { MenuBar } from "./MenuBar.tsx";
import { ThemePicker } from "./ThemePicker.tsx";

/** What the ground is made of now, as a starting point for custom numbers. */
const soilNumbers = (p: Project) => { const g = groundOf(p); return g.kind === "real" ? { er: g.er, sigma: g.sigma } : { er: 13, sigma: 0.005 }; };

export function NumberInput({ label, value, min, max, put }: { label: string; value: number; min: number; max: number; put: (n: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null), range = useId(), n = Number((draft ?? "").replace(",", ".")), fits = draft === null || (draft.trim() !== "" && n >= min && n <= max);
  const done = () => { if (draft !== null && fits && n !== value) put(n); if (fits) setDraft(null); };
  return <label>{label} <input className="soil" inputMode="decimal" value={draft ?? String(value)} aria-invalid={!fits} aria-describedby={fits ? undefined : range} title={`From ${min} to ${max}`} onChange={(e) => setDraft(e.target.value)} onBlur={done}
    onKeyDown={(e) => { if (e.key === "Enter") done(); if (e.key === "Escape") { setDraft(null); e.stopPropagation(); } }} />{!fits && <small id={range} role="alert" className="wrong"> From {min} to {max}</small>}</label>;
}


/** A button with a list below it, which stays open until a click somewhere else or Esc. The arrow keys go through it. */
function ListButton({ id, name, about, choose, children, list: items }: { id: string; /** For screen readers, if it is more than the text. */ name?: string; about: string; /** What the list is for. */ choose: string; children: ReactNode; list: ReactNode }) {
  const list = useRef<HTMLDivElement>(null), inputs = () => [...list.current!.querySelectorAll("input")];
  const step = (e: React.KeyboardEvent) => {
    const all = inputs(), at = all.indexOf(document.activeElement as HTMLInputElement), to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[e.key];
    if (e.key === "Enter") list.current!.hidePopover();
    else if (to === undefined || all[0]?.type === "radio") return; // the browser does this for radio buttons
    else all[(to + all.length) % all.length].focus();
    e.preventDefault();
  };
  return <>
    <button className="opens" popoverTarget={id} title={about} aria-label={name} aria-haspopup="true" onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); list.current!.showPopover({ source: e.currentTarget }); } }}>{children} <span aria-hidden="true">▾</span></button>
    <div id={id} popover="auto" ref={list} className="list" role="group" aria-label={choose} onKeyDown={step} onToggle={(e) => { if (e.newState === "open") (inputs().find((x) => x.checked) ?? inputs()[0])?.focus(); }}>{items}</div>
  </>;
}

/** The lowest SWR of a band, once all of it is calculated. */
function Lowest({ answer, solving, current }: { answer: Answer | undefined; solving: boolean; current: boolean }) {
  const { whole, late } = useWhole(answer, solving, current), best = whole && summarize(whole.points);
  return best ? <small>lowest SWR {swrText(best.best.swr)}</small> : late && <small>calculating…</small>;
}

function Bands() {
  const bands = useApp((s) => s.project.bands), band = useApp((s) => s.band), answers = useApp((s) => s.answers), unfit = useApp((s) => s.unfit), region = useApp((s) => s.settings.region), solving = useApp((s) => !!s.engine?.ok && s.compiled.ok && s.compiled.ports.length > 0 && !s.dragging), fresh = useApp((s) => s.fresh);
  const drop = (id: string) => edit((p) => ({ ...p, bands: p.bands.filter((b) => b !== id) })), add = (id: string) => { edit((p) => ({ ...p, bands: [...p.bands, id] })); setBand(id); };
  return <>
    <ListButton id="band-list" about="Choose bands" choose="Choose bands" list={bandMenu(region, bands).map((b) => {
      const on = bands.includes(b.id), last = on && bands.length === 1;
      return <label key={b.id} className={b.popular ? "popular" : undefined} title={last ? "There has to be at least one band" : undefined}><input type="checkbox" checked={on} aria-disabled={last} onChange={() => { if (!last) (on ? drop : add)(b.id); }} />{b.display}</label>;
    })}>Bands</ListButton>
    <div className="bands" role="group" aria-label="Bands">
      {bands.map((id) => {
        return <span key={id} className={`band ${id === band ? "on" : ""}`}><button aria-pressed={id === band} title={unfit[id]?.why} onClick={() => setBand(id)}>{bandOf(id).label}{unfit[id] ? <small>{unfit[id].word}</small> : <Lowest answer={answers[id]} solving={solving} current={id !== band || fresh} />}</button>
          {bands.length > 1 && <button className="x" aria-label={`Remove ${bandOf(id).label}`} title="Remove band" onClick={() => drop(id)}>×</button>}</span>;
      })}
    </div>
  </>;
}

function Ground() {
  const project = useApp((s) => s.project), focus = useApp((s) => s.answers[s.band]?.focus), soil = SOILS.find((x) => x.id === project.site.soil), numbers = soilNumbers(project);
  const lost = focus?.losses.find((l) => l.kind === "ground"), share = focus && lost ? percent(lost.watts / focus.power) : null, label = soil?.label ?? "Custom soil";
  const choose = (id: string) => edit((p) => ({ ...p, site: id === "custom" ? { ...soilNumbers(p), soil: id } : { soil: id } }));
  return <>
    <ListButton id="ground-list" name={`Ground: ${label}${share ? ` ${share} lost` : ""}`} about={`The ground below the antenna.${share ? ` It absorbs ${share} of the radio's power at ${mhz(focus!.f)} MHz.` : ""}`} choose="Choose the ground"
      list={[...SOILS, { id: "custom", label: "Custom soil", about: "Give its conductivity and dielectric constant yourself" }].map((x) => (
        <label key={x.id} title={x.about}><input type="radio" name="ground" checked={x.id === project.site.soil} onChange={() => choose(x.id)} onClick={(e) => { if (e.detail) e.currentTarget.closest<HTMLElement>("[popover]")!.hidePopover(); }} />{x.label}</label>))}>{label}{share && <> <small>{share} lost</small></>}</ListButton>
    {!soil && <>
      <NumberInput label="Conductivity (S/m)" value={numbers.sigma} {...SOIL_LIMITS.sigma} put={(sigma) => edit((p) => ({ ...p, site: { ...soilNumbers(p), sigma, soil: "custom" } }))} />
      <NumberInput label="Dielectric constant" value={numbers.er} {...SOIL_LIMITS.er} put={(er) => edit((p) => ({ ...p, site: { ...soilNumbers(p), er, soil: "custom" } }))} /></>}
  </>;
}

export function Header() {
  const s = useApp(), unsaved = isUnsaved(s);
  return (
    <header>
      <h1 className="sr">{APP_NAME}</h1>
      <div className="row">
        <MenuBar />
        <input className="title" aria-label="Project name" maxLength={200} title="Rename this antenna" placeholder={UNTITLED} value={s.project.name === UNTITLED ? "" : s.project.name} onBlur={() => endGesture()} onChange={(e) => { const name = e.target.value.trim() ? e.target.value : UNTITLED; beginGesture(false); edit((p) => ({ ...p, name })); }}
          onKeyDown={(e) => { if (e.key === "Enter") endGesture(); if (e.key === "Escape") endGesture(false); }} />
        {unsaved && <span className="unsaved" title={`Save with ${shown("Ctrl+S")}`}>• {web ? "modified" : "not saved"}</span>}
        <span className="grow" />
        {!web && (s.update?.state === "available" || s.update?.state === "ready") && s.dialog !== "about" && s.dialog !== "updates" && <button className="link" onClick={() => openDialog("about")}>{s.update.state === "ready" ? `Version ${s.update.version} will be installed when you close the app` : `Version ${s.update.version} is available`}</button>}
        {web ? <div className="engine-controls">
          <a className="desktop-download" href={REPOSITORY + "/releases"} target="_blank" rel="noopener noreferrer" title="Download for Windows, macOS, or Linux. The desktop app can run your installed NEC-5 or NEC-4.2 directly."><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 2v8m-3-3 3 3 3-3M2 10v3h12v-3" /></svg>Download desktop app</a>
          <Engines />
          <ThemePicker />
        </div> : <Engines />}
      </div>
      <div className="row"><Bands /><Ground /></div>
    </header>
  );
}
