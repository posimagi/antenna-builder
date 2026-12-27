import { type ReactNode, useRef, useState } from "react";
import type { Project } from "@app/core";
import { bandMenu, bandOf, groundOf, SOILS } from "@app/parts";
import { beginGesture, edit, endGesture, isUnsaved, setBand, useApp } from "../store.ts";
import { swrText } from "../diagram/Diagram.tsx";
import { summarize } from "../charts/scale.ts";
import { Engines } from "./Engines.tsx";
import { MenuBar } from "./MenuBar.tsx";

/** What the ground is made of now, as a starting point for custom numbers. */
const soilNumbers = (p: Project) => { const g = groundOf(p); return g.kind === "real" ? { er: g.er, sigma: g.sigma } : { er: 13, sigma: 0.005 }; };

export function NumberInput({ label, value, min, max, put }: { label: string; value: number; min: number; max: number; put: (n: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null), n = Number((draft ?? "").replace(",", ".")), fits = draft === null || (draft.trim() !== "" && n >= min && n <= max);
  const done = () => { if (draft !== null && fits && n !== value) put(n); if (fits) setDraft(null); };
  return <label>{label} <input className="soil" inputMode="decimal" value={draft ?? String(value)} aria-invalid={!fits} title={`From ${min} to ${max}`} onChange={(e) => setDraft(e.target.value)} onBlur={done}
    onKeyDown={(e) => { if (e.key === "Enter") done(); if (e.key === "Escape") { setDraft(null); e.stopPropagation(); } }} /></label>;
}

export function BandOptions() {
  const region = useApp((s) => s.settings.region);
  return <>{bandMenu(region).map((b) => <option key={b.id} value={b.id} className={b.popular ? "popular" : undefined}>{b.label}</option>)}</>;
}

/** A button with a list below it, which stays open until a click somewhere else or Esc. The arrow keys go through it. */
function ListButton({ id, label, about, children }: { id: string; label: string; about: string; children: ReactNode }) {
  const list = useRef<HTMLDivElement>(null), inputs = () => [...list.current!.querySelectorAll("input")];
  const step = (e: React.KeyboardEvent) => {
    const all = inputs(), at = all.indexOf(document.activeElement as HTMLInputElement), to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[e.key];
    if (e.key === "Enter") list.current!.hidePopover();
    else if (to === undefined || all[0]?.type === "radio") return; // the browser does this for radio buttons
    else all[(to + all.length) % all.length].focus();
    e.preventDefault();
  };
  return <>
    <button popoverTarget={id} title={about} aria-haspopup="true" onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); list.current!.showPopover({ source: e.currentTarget }); } }}>{label} <span aria-hidden="true">▾</span></button>
    <div id={id} popover="auto" ref={list} className="list" role="group" aria-label={about} onKeyDown={step} onToggle={(e) => { if (e.newState === "open") (inputs().find((x) => x.checked) ?? inputs()[0])?.focus(); }}>{children}</div>
  </>;
}

function Bands() {
  const bands = useApp((s) => s.project.bands), band = useApp((s) => s.band), answers = useApp((s) => s.answers), region = useApp((s) => s.settings.region);
  const drop = (id: string) => edit((p) => ({ ...p, bands: p.bands.filter((b) => b !== id) })), add = (id: string) => { edit((p) => ({ ...p, bands: [...p.bands, id] })); setBand(id); };
  return <>
    <ListButton id="band-list" label="Bands" about="Choose bands">
      {bandMenu(region, bands).map((b) => {
        const on = bands.includes(b.id), last = on && bands.length === 1;
        return <label key={b.id} className={b.popular ? "popular" : undefined} title={last ? "There has to be at least one band" : undefined}><input type="checkbox" checked={on} aria-disabled={last} onChange={() => { if (!last) (on ? drop : add)(b.id); }} />{b.label}</label>;
      })}
    </ListButton>
    <div className="bands" role="group" aria-label="Bands">
      {bands.map((id) => {
        const best = answers[id] && summarize(answers[id].points);
        return <span key={id} className={`band ${id === band ? "on" : ""}`}><button aria-pressed={id === band} onClick={() => setBand(id)}>{bandOf(id).label}{best && <small>SWR {swrText(best.best.swr)}</small>}</button>
          {bands.length > 1 && <button className="x" aria-label={`Remove ${bandOf(id).label}`} title="Remove band" onClick={() => drop(id)}>×</button>}</span>;
      })}
    </div>
  </>;
}

function Ground() {
  const project = useApp((s) => s.project), focus = useApp((s) => s.answers[s.band]?.focus), soil = SOILS.find((x) => x.id === project.site.soil), numbers = soilNumbers(project);
  const lost = focus?.losses.find((l) => l.kind === "ground"), part = focus && lost ? Math.round((100 * lost.watts) / focus.power) : null, share = part === null ? undefined : part < 1 ? "under 1%" : `${part}%`;
  const choose = (id: string) => edit((p) => ({ ...p, site: id === "custom" ? { ...soilNumbers(p), soil: id } : { soil: id } }));
  return <>
    <ListButton id="ground-list" label="Ground" about="Choose the ground">
      {[...SOILS, { id: "custom", label: "Custom soil", about: "Give its conductivity and dielectric constant yourself" }].map((x) => (
        <label key={x.id} title={x.about}><input type="radio" name="ground" checked={x.id === project.site.soil} onChange={() => choose(x.id)} onClick={(e) => { if (e.detail) e.currentTarget.closest<HTMLElement>("[popover]")!.hidePopover(); }} />{x.label}</label>))}
    </ListButton>
    <span className="band ground" title={share && `${share[0].toUpperCase()}${share.slice(1)} of the radio's power warms the soil at ${focus!.f.toFixed(3)} MHz.`}>{soil?.label ?? "Custom soil"}{share && <small>{share} lost</small>}</span>
    {!soil && <>
      <NumberInput label="Conductivity (S/m)" value={numbers.sigma} min={0.00001} max={10} put={(sigma) => edit((p) => ({ ...p, site: { ...soilNumbers(p), sigma, soil: "custom" } }))} />
      <NumberInput label="Dielectric constant" value={numbers.er} min={1} max={100} put={(er) => edit((p) => ({ ...p, site: { ...soilNumbers(p), er, soil: "custom" } }))} /></>}
  </>;
}

export function Header() {
  const s = useApp(), unsaved = isUnsaved(s);
  return (
    <header>
      <div className="row">
        <MenuBar />
        <input className="title" aria-label="Project name" maxLength={200} value={s.project.name} onFocus={() => beginGesture(false)} onBlur={() => endGesture()} onChange={(e) => edit((p) => ({ ...p, name: e.target.value }))} />
        {unsaved && <span className="unsaved" title="Save with Ctrl+S">• not saved</span>}
        <span className="grow" />
        <Engines />
      </div>
      <div className="row"><Bands /><Ground /></div>
    </header>
  );
}
