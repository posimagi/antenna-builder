import { useState } from "react";
import type { Project } from "@app/core";
import { bandMenu, bandOf, groundOf, SOILS } from "@app/parts";
import { beginGesture, changeSettings, edit, endGesture, isUnsaved, openDialog, openProject, redo, saveProject, setBand, undo, useApp } from "../store.ts";
import { swrText } from "../diagram/Diagram.tsx";
import { summarize } from "../charts/scale.ts";
import { Engines } from "./Engines.tsx";

/** What the ground is made of now, as a starting point for custom numbers. */
const soilNumbers = (p: Project) => { const g = groundOf(p); return g.kind === "real" ? { er: g.er, sigma: g.sigma } : { er: 13, sigma: 0.005 }; };

export function NumberInput({ label, value, min, max, put }: { label: string; value: number; min: number; max: number; put: (n: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null), n = Number((draft ?? "").replace(",", ".")), fits = draft === null || (draft.trim() !== "" && n >= min && n <= max);
  const done = () => { if (draft !== null && fits && n !== value) put(n); if (fits) setDraft(null); };
  return <label>{label} <input className="soil" inputMode="decimal" value={draft ?? String(value)} aria-invalid={!fits} title={`From ${min} to ${max}`} onChange={(e) => setDraft(e.target.value)} onBlur={done}
    onKeyDown={(e) => { if (e.key === "Enter") done(); if (e.key === "Escape") { setDraft(null); e.stopPropagation(); } }} /></label>;
}

export function BandOptions({ leaveOut }: { leaveOut?: string[] }) {
  const region = useApp((s) => s.settings.region);
  return <>{bandMenu(region, [], leaveOut).map((g) => <optgroup key={g.label} label={g.label}>{g.bands.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</optgroup>)}</>;
}

export function Header() {
  const s = useApp(), soil = SOILS.find((x) => x.id === s.project.site.soil), unsaved = isUnsaved(s);
  return (
    <header>
      <div className="row">
        <input className="title" aria-label="Project name" maxLength={200} value={s.project.name} onFocus={() => beginGesture(false)} onBlur={() => endGesture()} onChange={(e) => edit((p) => ({ ...p, name: e.target.value }))} />
        <div className="group"><button onClick={() => openDialog("welcome")}>New</button><button onClick={() => void openProject()}>Open</button>
          <button onClick={() => void saveProject()} title="Ctrl+S">{unsaved ? "Save •" : "Save"}</button><button onClick={() => void saveProject(true)}>Save as</button></div>
        <div className="group"><button disabled={!s.past.length && !s.gesture} onClick={undo} title="Ctrl+Z">Undo</button><button disabled={!s.future.length} onClick={redo} title="Ctrl+Y">Redo</button></div>
        <span className="grow" />
        <label>Units <select value={s.settings.units} onChange={(e) => void changeSettings({ units: e.target.value as "metric" | "feet" })}><option value="metric">Metric</option><option value="feet">Feet</option></select></label>
        <label title="Which bands to choose from, and where each mode is used">Band plan <select value={s.settings.region} onChange={(e) => void changeSettings({ region: e.target.value as "us" })}><option value="us">US</option><option value="global">Global</option></select></label>
        <label>Theme <select value={s.settings.theme} onChange={(e) => void changeSettings({ theme: e.target.value as "system" })}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
        <button onClick={() => openDialog("about")}>About</button>
        <button onClick={() => openDialog("deck")} disabled={!s.compiled.ok}>Engine input</button>
        <Engines />
      </div>
      <div className="row">
        <span className="label">Bands</span>
        <div className="bands" role="group" aria-label="Bands">
          {s.project.bands.map((id) => {
            const best = s.answers[id] && summarize(s.answers[id].points);
            return <span key={id} className={`band ${id === s.band ? "on" : ""}`}><button aria-pressed={id === s.band} onClick={() => setBand(id)}>{bandOf(id).label}{best && <small>SWR {swrText(best.best.swr)}</small>}</button>
              {s.project.bands.length > 1 && <button className="x" aria-label={`Remove ${bandOf(id).label}`} title="Remove band" onClick={() => edit((p) => ({ ...p, bands: p.bands.filter((b) => b !== id) }))}>×</button>}</span>;
          })}
          <select aria-label="Add a band" value="" onChange={(e) => { const id = e.target.value; edit((p) => ({ ...p, bands: [...p.bands, id] })); setBand(id); }}><option value="">Add band…</option><BandOptions leaveOut={s.project.bands} /></select>
        </div>
        <label>Ground <select value={s.project.site.soil} onChange={(e) => { const id = e.target.value; edit((p) => ({ ...p, site: id === "custom" ? { ...soilNumbers(p), soil: id } : { soil: id } })); }}>{SOILS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}<option value="custom">Custom soil…</option></select></label>
        {soil ? <span className="muted">{soil.about}</span> : <>
          <NumberInput label="Conductivity (S/m)" value={soilNumbers(s.project).sigma} min={0.00001} max={10} put={(sigma) => edit((p) => ({ ...p, site: { ...soilNumbers(p), sigma, soil: "custom" } }))} />
          <NumberInput label="Dielectric constant" value={soilNumbers(s.project).er} min={1} max={100} put={(er) => edit((p) => ({ ...p, site: { ...soilNumbers(p), er, soil: "custom" } }))} /></>}
      </div>
    </header>
  );
}
