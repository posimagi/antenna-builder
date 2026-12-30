import { useState } from "react";
import { emptyProject, type Project } from "@app/core";
import { bandMenu, bandOf, design, DESIGNS, inFeet } from "@app/parts";
import { web } from "../platform.ts";
import { changeSettings, load, mayLeave, openDialog, openProject, useApp } from "../store.ts";

/** Where every antenna begins. It takes the place of the drawing until something is chosen. */
export function NewAntenna() {
  const settings = useApp((s) => s.settings), [bands, setBands] = useState<string[]>([]), [picked, setPicked] = useState<string | null>(null), [first] = useState(!settings.started);
  const ready = async () => { if (!settings.started) await changeSettings({ started: true }); };
  const start = async (p: () => Project) => { if (!(await mayLeave())) return; await ready(); load(p(), null); };
  /** A dish for shortwave would be as large as a stadium. */
  const fits = (d: (typeof DESIGNS)[number]) => !d.from || bands.every((b) => bandOf(b).to >= d.from!);
  const chosen = DESIGNS.find((d) => d.id === picked && fits(d)), possible = !!chosen && bands.length > 0;
  const low = bandMenu("global").find((b) => bands.includes(b.id))?.label, note = bands.length < 2 ? undefined : picked === "fan" ? "Makes a dipole for each of the bands" : `Makes it for ${low}, the lowest of the bands`;
  return (
    <form className="new" onSubmit={(e) => { e.preventDefault(); if (possible) void start(() => (settings.units === "feet" ? inFeet(design(chosen, bands)) : design(chosen, bands))); }}>
      <div className="top-row"><button type="button" className="primary blank" onClick={() => void start(() => ({ ...emptyProject(), ...(bands.length ? { bands: bandMenu("global").map((b) => b.id).filter((b) => bands.includes(b)) } : {}) }))}>Blank slate</button>
        <button type="button" onClick={() => void ready().then(() => openProject())}>Open a file</button></div>
      {web && <button className="link" type="button" onClick={() => openDialog("local")}>Recent files and drafts…</button>}
      {first && <fieldset className="units"><legend>Units</legend>{([["metric", "Metric"], ["feet", "Feet and inches"]] as const).map(([k, l]) => <label key={k}><input type="radio" name="units" checked={settings.units === k} onChange={() => void changeSettings({ units: k })} />{l}</label>)}</fieldset>}
      <div className="choices">
        <fieldset title="Made for the lowest band. A fan dipole has one dipole per band."><legend>Bands</legend>
          <div className="pick-bands">{bandMenu(settings.region, bands).map((b) => <label key={b.id} className={b.popular ? "popular" : undefined}><input type="checkbox" checked={bands.includes(b.id)} onChange={(e) => setBands(e.target.checked ? [...bands, b.id] : bands.filter((x) => x !== b.id))} />{b.display}</label>)}</div></fieldset>
        <fieldset><legend>Designs</legend>
          <div className="pick-design">{DESIGNS.map((d) => <label key={d.id} title={fits(d) ? undefined : "For 70 cm and shorter bands"}><input type="radio" name="design" className="sr" disabled={!fits(d)} checked={chosen?.id === d.id} onChange={() => setPicked(d.id)} />{d.label}</label>)}</div></fieldset>
      </div>
      <button className="primary go" disabled={!possible} title={possible ? note : `Choose ${!chosen && !bands.length ? "a band and a design" : chosen ? "a band" : "a design"} first`}>From design</button>
    </form>
  );
}
